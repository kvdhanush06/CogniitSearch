import { StatusCodes } from 'http-status-codes';
import type { Request, Response } from 'express';

import { logger } from '../config/logger.js';
import { env } from '../config/env.js';
import { redis } from '../config/redis.js';
import { searchService } from '../services/search.service.js';
import { answerService } from '../services/answer.service.js';
import { Orchestrator } from '../services/orchestrator.service.js';
import { followUpsService } from '../services/followups.service.js';
import { citationService } from '../services/citation.service.js';
import { messageProvenanceRepository } from '../repositories/message-provenance.repository.js';
import { titleService } from '../services/title.service.js';
import { StreamSubscriber } from '../services/stream.subscriber.js';
import { completedAnswerForRequest } from '../services/completed-stream-replay.js';
import { researchAdmission, type ResearchAdmissionLease } from '../services/research-admission.js';
import {
  ResearchRequestRegistry,
  type ResearchRequestHandle,
  type ResearchRequestRecord,
} from '../services/research-request.registry.js';
import {
  conversationRepository,
  messageRepository,
  userRepository,
} from '../repositories/index.js';
import type { ChatRequest } from '../controllers/validators/index.js';
import type { BuiltContext, SearchMode, SearchPipelineConfig } from '../services/search.types.js';
import type { Source } from '../repositories/message.repository.js';

const researchRequestRegistry = new ResearchRequestRegistry(redis);

function startEventStream(response: Response): void {
  response.setHeader('Content-Type', 'text/event-stream');
  response.setHeader('Cache-Control', 'no-cache');
  response.setHeader('Connection', 'keep-alive');
  response.setHeader('X-Accel-Buffering', 'no');
  response.flushHeaders();
}

function writeEvent(response: Response, payload: unknown): void {
  response.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function buildAssistantSources(answer: string, context: BuiltContext) {
  return citationService
    .buildSourceAttribution(context, citationService.extractCitations(answer, context))
    .map((source) => ({ ...source, snippet: source.evidence }));
}

export async function chat(req: Request, res: Response): Promise<void> {
  let reservationHandle: ResearchRequestHandle | undefined;
  let admissionLease: ResearchAdmissionLease | undefined;
  try {
    const request = req.body as ChatRequest;
    const {
      query,
      conversationId,
      requestId,
      model,
      temperature,
      maxTokens,
      stream,
      messages,
      mode,
    } = request;
    // Never accept a client-controlled identity header for authorization,
    // persistence, rate limiting, or ownership decisions.
    const userId = req.user?.id ?? 'anonymous';
    const searchConfig = searchConfigFromRequest(request);

    logger.info(
      { queryLength: query.length, userId, stream, useBullMQ: env.USE_BULLMQ },
      'Chat request received',
    );

    if (conversationId && userId === 'anonymous') {
      res.status(StatusCodes.UNAUTHORIZED).json({
        success: false,
        error: {
          message: 'Authentication required for existing conversations',
          code: 'UNAUTHENTICATED',
        },
      });
      return;
    }

    if (conversationId && userId !== 'anonymous') {
      const ownedConversation = await conversationRepository.findByIdForUser(
        conversationId,
        userId,
      );
      if (!ownedConversation) {
        res.status(StatusCodes.NOT_FOUND).json({
          success: false,
          error: { message: 'Conversation not found', code: 'CONVERSATION_NOT_FOUND' },
        });
        return;
      }
    }

    if (stream === false) {
      const searchResult = await searchService.executePlannedPipeline(
        query,
        userId,
        searchConfig,
        mode,
      );
      const answer = await answerService.generateAnswer(
        query,
        searchResult.context,
        { model, temperature, maxTokens, enableCitationValidation: true, mode },
        messages,
      );
      const followUpResult = await followUpsService
        .generate(query, answer.answer, searchResult.context)
        .catch(() => ({ questions: [] as string[], duration: 0, model: '' }));
      res.status(StatusCodes.OK).json({
        success: true,
        data: {
          query: answer.query,
          answer: answer.answer,
          citations: answer.citations,
          sources: answer.sources,
          followUps: followUpResult.questions,
          model: answer.model,
          usage: answer.usage,
          searchMetadata: searchResult.metadata,
          answerMetadata: answer.metadata,
        },
      });
      return;
    }

    if (env.USE_BULLMQ) {
      if (!requestId) {
        res.status(StatusCodes.BAD_REQUEST).json({
          success: false,
          error: {
            message: 'A UUID requestId is required for streaming chat',
            code: 'REQUEST_ID_REQUIRED',
          },
        });
        return;
      }

      let reservation: Awaited<ReturnType<ResearchRequestRegistry['reserve']>>;
      try {
        reservation = await researchRequestRegistry.reserve(userId, requestId, conversationId);
      } catch (error) {
        logger.error({ err: error, userId, requestId }, 'Could not reserve research request');
        res.status(StatusCodes.SERVICE_UNAVAILABLE).json({
          success: false,
          error: {
            message: 'Research is temporarily unavailable',
            code: 'IDEMPOTENCY_UNAVAILABLE',
          },
        });
        return;
      }

      if (!reservation.claimed) {
        if (reservation.record?.status === 'running' && reservation.record.answerJobId) {
          await relayReservedAnswer(res, reservation.record);
          return;
        }
        const record = reservation.record;
        const alreadyRunning = !record || record.status === 'running';
        res.status(StatusCodes.CONFLICT).json({
          success: false,
          error: {
            message: alreadyRunning
              ? 'This research request is already running'
              : 'This research request has already been processed',
            code: alreadyRunning ? 'RESEARCH_ALREADY_RUNNING' : 'RESEARCH_ALREADY_PROCESSED',
            details: {
              requestId,
              status: record?.status ?? 'running',
              conversationId: record?.conversationId ?? conversationId ?? null,
              messageId: record?.messageId ?? null,
              reattachUrl:
                record?.conversationId && record.messageId
                  ? `/api/v1/conversations/${record.conversationId}/messages/${record.messageId}/stream`
                  : null,
            },
          },
        });
        return;
      }
      reservationHandle = reservation.handle;

      try {
        admissionLease = (await researchAdmission.reserve()) ?? undefined;
      } catch (error) {
        await releaseUnstartedReservation(reservationHandle);
        reservationHandle = undefined;
        logger.error({ err: error, userId, requestId }, 'Research admission check failed');
        res.status(StatusCodes.SERVICE_UNAVAILABLE).json({
          success: false,
          error: {
            message: 'Research is temporarily unavailable',
            code: 'RESEARCH_ADMISSION_UNAVAILABLE',
          },
        });
        return;
      }

      if (!admissionLease) {
        await releaseUnstartedReservation(reservationHandle);
        reservationHandle = undefined;
        res.setHeader('Retry-After', '5');
        res.status(StatusCodes.TOO_MANY_REQUESTS).json({
          success: false,
          error: {
            message: 'Research capacity is temporarily full',
            code: 'RESEARCH_CAPACITY_REACHED',
            details: { retryAfterSeconds: 5 },
          },
        });
        return;
      }
    }

    startEventStream(res);

    const write = (payload: unknown): void => {
      writeEvent(res, payload);
    };

    if (env.USE_BULLMQ) {
      await runAsyncPipeline({
        res,
        write,
        userId,
        query,
        conversationId,
        model,
        temperature,
        maxTokens,
        mode,
        searchConfig,
        reservation: reservationHandle,
      });
    } else {
      await runSyncPipeline({
        res,
        write,
        userId,
        query,
        model,
        temperature,
        maxTokens,
        messages,
        conversationId,
        mode,
        searchConfig,
      });
    }
  } catch (error) {
    if (reservationHandle) {
      await researchRequestRegistry
        .finish(reservationHandle, 'failed')
        .catch((registryError: unknown) => {
          logger.warn({ err: registryError }, 'Could not finalize failed research reservation');
        });
    }
    logger.error(
      { err: error instanceof Error ? error.message : String(error) },
      'Chat request failed',
    );
    if (res.headersSent) {
      writeEvent(res, { type: 'error', error: 'Chat failed' });
      res.end();
      return;
    }
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: { message: 'Chat failed', code: 'CHAT_ERROR' },
    });
  } finally {
    if (admissionLease) {
      await admissionLease.release().catch((error: unknown) => {
        logger.warn({ err: error }, 'Research admission lease release failed; it will expire');
      });
    }
  }
}

async function releaseUnstartedReservation(handle: ResearchRequestHandle): Promise<void> {
  await researchRequestRegistry.release(handle).catch((error: unknown) => {
    logger.warn({ err: error }, 'Unstarted research request reservation release failed');
  });
}

async function relayReservedAnswer(res: Response, record: ResearchRequestRecord): Promise<void> {
  const answerJobId = record.answerJobId;
  if (!answerJobId) return;

  if (record.conversationId && record.messageId) {
    try {
      const messages = await messageRepository.findByConversationId(record.conversationId);
      const completedChunks = completedAnswerForRequest(messages, record.messageId);
      if (completedChunks) {
        startEventStream(res);
        for (const chunk of completedChunks) {
          writeEvent(res, chunk);
        }
        res.end();
        return;
      }
    } catch (error) {
      logger.warn(
        { err: error, conversationId: record.conversationId },
        'Could not check saved answer before stream reattach',
      );
    }
  }

  startEventStream(res);
  const write = (payload: unknown): void => {
    if (!res.writableEnded) writeEvent(res, payload);
  };
  if (record.conversationId) {
    write({
      type: 'conversation',
      conversationId: record.conversationId,
      ...(record.messageId ? { messageId: record.messageId } : {}),
    });
  }

  const subscriber = new StreamSubscriber();
  let closed = false;
  let resolveFinished!: () => void;
  const finished = new Promise<void>((resolve) => {
    resolveFinished = resolve;
  });
  const cleanup = async (endResponse: boolean): Promise<void> => {
    if (closed) return;
    closed = true;
    res.removeListener('close', onClose);
    try {
      await subscriber.close();
    } catch (error) {
      logger.debug({ err: error, answerJobId }, 'Duplicate stream subscriber cleanup failed');
    }
    if (endResponse && !res.writableEnded) res.end();
    resolveFinished();
  };
  const onClose = (): void => {
    void cleanup(false);
  };
  res.once('close', onClose);

  try {
    await subscriber.subscribe(answerJobId, (chunk) => {
      write(chunk);
      if (chunk.type === 'done' || chunk.type === 'error') void cleanup(true);
    });
    await finished;
  } catch (error) {
    logger.error({ err: error, answerJobId }, 'Could not reattach duplicate research stream');
    write({ type: 'error', error: 'Research stream could not be reattached' });
    await cleanup(true);
  }
}

async function runAsyncPipeline(opts: {
  res: Response;
  write: (payload: unknown) => void;
  userId: string;
  query: string;
  conversationId?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  mode?: SearchMode;
  searchConfig?: Partial<SearchPipelineConfig>;
  reservation?: ResearchRequestHandle;
}): Promise<void> {
  const {
    res,
    write,
    userId,
    query,
    conversationId,
    model,
    temperature,
    maxTokens,
    mode,
    searchConfig,
    reservation,
  } = opts;

  let convId = conversationId;
  try {
    convId = await ensureConversation({ existingId: conversationId, userId, query });
  } catch (err) {
    logger.warn({ err }, 'Failed to ensure conversation');
    convId = undefined;
  }

  if (convId) {
    let userMessageId: string | undefined;
    try {
      const created = await messageRepository.createForUser(userId, {
        conversation_id: convId,
        role: 'user',
        content: query,
      });
      userMessageId = created.id;
    } catch (err) {
      logger.warn({ err }, 'Failed to persist user message');
    }
    if (reservation && userMessageId) {
      await researchRequestRegistry.linkMessage(reservation, convId, userMessageId);
    }
    write({ type: 'conversation', conversationId: convId, messageId: userMessageId });
    (opts as { _userMessageId?: string })._userMessageId = userMessageId;
  }

  const HISTORY_LIMIT = 12;
  let conversationHistory: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
  if (convId) {
    try {
      const prior = await messageRepository.findByConversationId(convId);
      conversationHistory = prior
        .filter((m) => (m.role as string) !== 'system')
        .filter((m) => m.content && m.content.trim().length > 0)
        .slice(0, -1)
        .slice(-HISTORY_LIMIT)
        .map((m) => ({
          role: m.role as 'user' | 'assistant',
          content: m.content.length > 1500 ? `${m.content.slice(0, 1500)}…` : m.content,
        }));
    } catch (err) {
      logger.warn({ err }, 'Failed to load conversation history; continuing without memory');
    }
  }

  let streamedAnswer = '';
  const writeAndCapture = (payload: unknown): void => {
    if (
      payload &&
      typeof payload === 'object' &&
      (payload as { type?: string }).type === 'content'
    ) {
      const content = (payload as { content?: string }).content;
      if (typeof content === 'string') streamedAnswer += content;
    }
    write(payload);
  };

  const orchestrator = new Orchestrator(
    writeAndCapture,
    async (result, signal, ensureWithinDeadline) => {
      if (!convId || !result.ok || signal.aborted) return;
      try {
        const sources = result.sources ?? [];
        const context = {
          query,
          retrievedAt: result.retrievedAt,
          sources,
          totalSources: sources.length,
          contextLength: sources.reduce((total, source) => total + source.content.length, 0),
          metadata: { searchDuration: 0, crawlDuration: 0, rankingDuration: 0, totalDuration: 0 },
        };
        const assistantMessage = await messageRepository.createForUser(
          userId,
          {
            conversation_id: convId,
            role: 'assistant',
            content: streamedAnswer,
            sources: buildAssistantSources(streamedAnswer, context),
            model: env.GROQ_MODEL,
          },
          signal,
          ensureWithinDeadline,
        );
        ensureWithinDeadline();
        await persistProvenanceSafely(
          userId,
          assistantMessage.id,
          assistantMessage.sources ?? [],
          signal,
          ensureWithinDeadline,
        );
      } catch (err) {
        if (!signal.aborted) logger.warn({ err }, 'Failed to persist assistant message');
      }
    },
  );

  let cancelled = false;
  res.on('close', () => {
    if (!cancelled && !res.writableEnded) {
      cancelled = true;
      orchestrator.cancel();
      logger.info({ userId }, 'Client disconnected; cancelling orchestrator');
    }
  });

  const result = await orchestrator
    .run({
      userId,
      query,
      conversationId: convId,
      messageId: (opts as { _userMessageId?: string })._userMessageId,
      model,
      temperature,
      maxTokens,
      mode,
      searchConfig,
      messages: conversationHistory,
      onAnswerJobId: reservation
        ? (answerJobId): Promise<void> =>
            researchRequestRegistry.linkAnswerJob(reservation, answerJobId)
        : undefined,
    })
    .catch((err) => {
      logger.error(
        { err: err instanceof Error ? err.message : String(err) },
        'Orchestrator.run failed',
      );
      return { ok: false, error: 'pipeline failed', durationMs: 0 };
    });
  if (reservation) {
    const status = result.ok ? 'completed' : result.error === 'cancelled' ? 'cancelled' : 'failed';
    await researchRequestRegistry.finish(reservation, status);
  }
  res.end();
}

async function runSyncPipeline(opts: {
  res: Response;
  write: (payload: unknown) => void;
  userId: string;
  query: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  messages?: ChatRequest['messages'];
  conversationId?: string;
  mode?: SearchMode;
  searchConfig?: Partial<SearchPipelineConfig>;
}): Promise<void> {
  const {
    res,
    write,
    userId,
    query,
    model,
    temperature,
    maxTokens,
    messages,
    conversationId,
    mode,
    searchConfig,
  } = opts;

  let convId = conversationId;
  try {
    convId = await ensureConversation({ existingId: conversationId, userId, query });
  } catch (err) {
    logger.warn({ err }, 'ensureConversation failed in sync path');
    convId = undefined;
  }

  try {
    write({ type: 'progress', stage: 'search', message: 'Searching the web…', ratio: 0 });
    const pipeline = await searchService.executePlannedPipeline(query, userId, searchConfig, mode);
    write({
      type: 'progress',
      stage: 'rank',
      message: `Found ${pipeline.rankedResults.length} sources`,
      count: pipeline.rankedResults.length,
      ratio: 0.2,
    });
    write({ type: 'progress', stage: 'context', message: 'Composing context…', ratio: 0.4 });

    let fullAnswer = '';
    write({ type: 'progress', stage: 'answer', message: 'Generating answer…', ratio: 0.6 });
    for await (const chunk of answerService.generateAnswerStream(
      query,
      pipeline.context,
      {
        model,
        temperature,
        maxTokens,
        enableStreaming: true,
        enableCitationValidation: true,
        mode,
      },
      messages,
    )) {
      if (chunk.type === 'content' && chunk.content) {
        fullAnswer += chunk.content;
        write({ type: 'content', content: chunk.content });
      } else if (chunk.type === 'done' && chunk.content) {
        write({ type: 'done', content: chunk.content });
      } else if (chunk.type === 'error') {
        write({ type: 'error', error: 'Answer failed' });
        res.end();
        return;
      }
    }
    write({ type: 'progress', stage: 'citation', message: 'Citations ready', ratio: 0.85 });

    try {
      const fu = await followUpsService.generate(query, fullAnswer, pipeline.context);
      if (fu.questions.length > 0) write({ type: 'follow_ups', questions: fu.questions });
    } catch (err) {
      logger.warn({ err }, 'Follow-up generation failed in sync path');
    }

    if (convId) {
      try {
        const assistantMessage = await messageRepository.createForUser(userId, {
          conversation_id: convId,
          role: 'user',
          content: query,
        });
        await messageRepository.createForUser(userId, {
          conversation_id: convId,
          role: 'assistant',
          content: fullAnswer,
          sources: buildAssistantSources(fullAnswer, pipeline.context),
          model: env.GROQ_MODEL,
        });
        await persistProvenanceSafely(userId, assistantMessage.id, assistantMessage.sources ?? []);
      } catch (err) {
        logger.warn({ err }, 'Persist messages failed in sync path');
      }
    }

    res.end();
  } catch (err) {
    logger.error({ err }, 'Sync streaming failed');
    write({ type: 'error', error: 'Stream failed' });
    res.end();
  }
}

async function persistProvenanceSafely(
  userId: string,
  messageId: string,
  sources: Source[],
  signal?: AbortSignal,
  ensureWithinDeadline?: () => void,
): Promise<void> {
  try {
    await messageProvenanceRepository.persistForMessage(
      userId,
      messageId,
      sources,
      signal,
      ensureWithinDeadline,
    );
  } catch (err) {
    if (!signal?.aborted) {
      logger.warn({ err, messageId }, 'Failed to persist normalized citation provenance');
    }
  }
}

function searchConfigFromRequest(request: ChatRequest): Partial<SearchPipelineConfig> {
  const {
    maxResults,
    enableCrawl,
    enableRanking,
    dateFrom,
    dateTo,
    domain,
    sourceType,
    language,
    contentType,
    country,
    region,
    freshness,
  } = request;

  return {
    ...(maxResults !== undefined && { maxSearchResults: maxResults }),
    ...(enableCrawl !== undefined && { enableCrawl }),
    ...(enableRanking !== undefined && { enableRanking }),
    dateFrom,
    dateTo,
    domain,
    sourceType,
    language,
    contentType,
    country,
    region,
    freshness,
  };
}

async function ensureConversation(opts: {
  existingId?: string;
  userId: string;
  query: string;
}): Promise<string | undefined> {
  if (opts.existingId) {
    if (opts.userId === 'anonymous') return undefined;
    const existing = await conversationRepository.findByIdForUser(opts.existingId, opts.userId);
    return existing?.id;
  }

  if (opts.userId === 'anonymous') return undefined;

  try {
    const existingUser = await userRepository.findById(opts.userId);
    if (!existingUser) {
      await userRepository.create({ id: opts.userId, email: `${opts.userId}@unknown.local` });
    }
  } catch (err) {
    logger.warn({ err }, 'Failed to ensure user record');
    return undefined;
  }

  const title = await titleService.generate(opts.query);
  const conv = await conversationRepository.create({
    user_id: opts.userId,
    title,
    query: opts.query,
    status: 'completed',
  });
  return conv.id;
}
