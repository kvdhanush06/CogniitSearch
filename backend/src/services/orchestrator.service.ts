import { Redis } from 'ioredis';
import { QueueEvents } from 'bullmq';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import type {
  PipelineStage,
  StreamChunk,
  StreamChunkDone,
  StreamChunkProgress,
} from './stream.types.js';
import type {
  AnswerJobData,
  CrawlJobData,
  CrawlJobResult,
  JobName,
  SearchJobData,
  SearchJobResult,
} from '../jobs/index.js';
import type { BuiltContext, SearchMode, SearchPipelineConfig } from './search.types.js';
import { sourceCategory } from './search-filtering.js';
import { isRemovableQueuedJobState } from './queue-cancellation.js';
import { markResearchCancelled } from './research-cancellation.js';
import { ResearchRunTimeoutError, RunDeadline, type DeadlineScheduler } from './run-deadline.js';
import type { RankedResult, CrawledPage } from './search.types.js';

interface OrchestratorJob {
  id?: string;
  returnvalue: unknown;
  failedReason?: string;
  getState(): Promise<string>;
  remove(): Promise<void>;
}

interface OrchestratorQueue<Data> {
  add(name: string, data: Data): Promise<OrchestratorJob>;
  getJob(jobId: string): Promise<OrchestratorJob | undefined>;
}

interface OrchestratorQueueEvents {
  waitUntilReady(): Promise<unknown>;
  on(
    event: 'completed',
    listener: (event: { jobId: string; returnvalue: unknown }) => void,
  ): unknown;
  on(event: 'failed', listener: (event: { jobId: string; failedReason: string }) => void): unknown;
  close(): Promise<void>;
}

interface OrchestratorSubscriber<Chunk> {
  subscribe(jobId: string, onChunk: (chunk: Chunk) => void): Promise<void>;
  close(): Promise<void>;
}

export interface OrchestratorDependencies {
  queues: {
    search: OrchestratorQueue<SearchJobData>;
    crawl: OrchestratorQueue<CrawlJobData>;
    answer: OrchestratorQueue<AnswerJobData>;
  };
  createQueueEvents(queueName: JobName): OrchestratorQueueEvents;
  createProgressSubscriber(): OrchestratorSubscriber<StreamChunkProgress>;
  createStreamSubscriber(): OrchestratorSubscriber<StreamChunk>;
  registerAnswerJob(conversationId: string, messageId: string, answerJobId: string): Promise<void>;
  publishCancellation(correlationId: string): Promise<void>;
  close?(): Promise<void>;
  scheduler: DeadlineScheduler;
}

const defaultScheduler: DeadlineScheduler<ReturnType<typeof setTimeout>> = {
  now: () => performance.now(),
  setTimeout,
  clearTimeout,
};

class ClosableQueueEvents extends QueueEvents {
  override async close(): Promise<void> {
    // BullMQ's QueueEvents.close() waits for readiness before disconnecting.
    if (this.connection.status === 'initializing') await this.connection.close(true);
    await super.close();
  }
}

async function createDefaultDependencies(): Promise<OrchestratorDependencies> {
  // These modules own Redis singletons. Load them only for the production adapter.
  const [
    { searchQueue, crawlQueue, answerQueue },
    { createProgressSubscriber },
    { StreamSubscriber },
    { streamSessionRegistry },
  ] = await Promise.all([
    import('../queues/index.js'),
    import('./progress.publisher.js'),
    import('./stream.subscriber.js'),
    import('./stream-session.registry.js'),
  ]);
  const connection = {
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    password: env.REDIS_PASSWORD || undefined,
    db: env.REDIS_DB,
  };
  const jobClient = new Redis({
    ...connection,
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
  });
  jobClient.on('error', (err: Error) =>
    logger.error({ err: err.message }, 'Orchestrator job client error'),
  );
  return {
    queues: { search: searchQueue, crawl: crawlQueue, answer: answerQueue },
    createQueueEvents(queueName) {
      return new ClosableQueueEvents(queueName, { connection }).on('error', (err) => {
        logger.warn({ err, queueName }, 'Orchestrator queue events error');
      });
    },
    createProgressSubscriber,
    createStreamSubscriber: () => new StreamSubscriber(),
    registerAnswerJob: (conversationId, messageId, answerJobId) =>
      streamSessionRegistry.register(conversationId, messageId, answerJobId),
    publishCancellation: (correlationId) => markResearchCancelled(jobClient, correlationId),
    async close() {
      try {
        await jobClient.quit();
      } catch {
        jobClient.disconnect();
      }
    },
    scheduler: defaultScheduler,
  };
}

const STAGE_LABELS: Record<PipelineStage, string> = {
  search: 'Understanding the question and searching sources…',
  rank: 'Ranking sources…',
  crawl: 'Reading pages…',
  context: 'Composing context…',
  answer: 'Generating answer…',
  citation: 'Attaching citations…',
};

// Max characters per source when building the answer-job context.
// 5 sources × 3000 chars = 15K chars (~4K tokens) for context alone,
// leaving headroom for the system prompt + question + completion within
// Groq's 32K request limit. Without this cap a single beefy page can
// push the request past the limit and return 413.
const MAX_SOURCE_CHARS = 3000;
const RUN_TIMEOUT_MS = 15 * 60 * 1000;
const STAGE_TIMEOUT_MS = 5 * 60 * 1000;
const USER_CANCELLED = Symbol('Request cancelled');

/**
 * Per-request orchestrator. Owns the search → crawl → answer chain for a
 * single user query. Responsibilities:
 *
 *  1. Enqueue the search job.
 *  2. Subscribe to the per-job progress channel; forward every event to
 *     the SSE writer.
 *  3. On search completion, enqueue the crawl job with the ranked URLs.
 *  4. On crawl completion, build a `BuiltContext` and enqueue the answer
 *     job with the context in its payload.
 *  5. Subscribe to the answer worker's per-job stream channel; forward
 *     every chunk to the SSE writer.
 *  6. Stop when the answer worker emits a `done` (or `error`) frame.
 *  7. Honour client disconnects — if the request was aborted before a
 *     stage was enqueued, don't enqueue it.
 *
 * The orchestrator never touches Groq/Tinyfish directly. It composes
 * workers and forwards events. If a worker is missing (e.g. Redis blip
 * during enqueue), the orchestrator surfaces the error to the SSE.
 */
export class Orchestrator {
  private readonly cancellation = new AbortController();
  private timedOut = false;
  private activeCorrelationId: string | null = null;
  private cancellationWrite: Promise<void> | null = null;
  private currentJob: OrchestratorJob | null = null;
  // Fresh subscriber per stage — ioredis won't let one connection toggle
  // between subscribe and regular commands cleanly mid-flight.
  private progressSubs: OrchestratorSubscriber<StreamChunkProgress>[] = [];
  private streamSub: OrchestratorSubscriber<StreamChunk> | null = null;
  private dependencies: Promise<OrchestratorDependencies> | null = null;

  constructor(
    private readonly write: (chunk: StreamChunk) => void,
    private readonly onComplete: (
      result: OrchestratorResult,
      signal: AbortSignal,
      ensureWithinDeadline: () => void,
    ) => Promise<void> | void,
    private readonly injectedDependencies?: OrchestratorDependencies,
  ) {}

  /** Stop orchestration and signal workers for this request. */
  cancel(): void {
    if (this.timedOut || this.cancellation.signal.aborted) return;
    this.cancellation.abort(USER_CANCELLED);
    this.publishCancellation();
  }

  /** Run the full chain. Resolves when the answer is `done` or an error fires. */
  async run(opts: {
    userId: string;
    query: string;
    conversationId?: string;
    messageId?: string;
    model?: string;
    temperature?: number;
    maxTokens?: number;
    mode?: SearchMode;
    searchConfig?: Partial<SearchPipelineConfig>;
    /** Prior user/assistant turns in this conversation, oldest first. The
     *  answer worker prepends them to the system+context prompt so the
     *  LLM has memory of what was already discussed. */
    messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    onAnswerJobId?: (answerJobId: string) => Promise<void>;
  }): Promise<OrchestratorResult> {
    const scheduler = this.injectedDependencies?.scheduler ?? defaultScheduler;
    const startedAt = scheduler.now();
    const deadlineAt = startedAt + RUN_TIMEOUT_MS;
    const deadline = new RunDeadline(deadlineAt, {
      now: () => scheduler.now(),
      setTimeout: (callback, delayMs) =>
        scheduler.setTimeout(() => {
          // Abort completion work in the timer callback, before it can resume ahead of run's catch.
          if (scheduler.now() >= deadlineAt) this.cancellation.abort(new ResearchRunTimeoutError());
          callback();
        }, delayMs),
      clearTimeout: (handle) => scheduler.clearTimeout(handle),
    });
    const durationMs = () => Math.round(scheduler.now() - startedAt);
    const correlationId = `corr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.activeCorrelationId = correlationId;
    logger.info({ correlationId, queryLength: opts.query.length }, 'Orchestrator.run START');

    try {
      this.checkRunning(deadline);
      this.dependencies = this.injectedDependencies
        ? Promise.resolve(this.injectedDependencies)
        : createDefaultDependencies();
      const dependencies = this.dependencies;
      const deps = await this.awaitBoundary(deadline, () => dependencies);

      // --- Stage 1: search ---
      const searchId = await this.enqueue(deadline, deps.queues.search, 'search', {
        query: opts.query,
        userId: opts.userId,
        conversationId: opts.conversationId,
        messageId: opts.messageId,
        correlationId,
        createdAt: new Date().toISOString(),
        mode: opts.mode,
        searchConfig: opts.searchConfig,
        // The search worker uses the recent history to rewrite the
        // query so the search engine sees a self-contained phrase
        // (e.g. "Harkirat Singh age" instead of "what is his age").
        // Same shape as the answer job's history; capped by the caller.
        messages: opts.messages ?? [],
      });
      logger.info({ correlationId, searchId }, 'Orchestrator: search job enqueued');

      const searchProgressSub = deps.createProgressSubscriber();
      this.progressSubs.push(searchProgressSub);
      await this.awaitBoundary(deadline, () =>
        searchProgressSub.subscribe(searchId, (chunk) => this.forward(deadline, chunk)),
      );
      this.emit('search', STAGE_LABELS.search);

      const searchResult = await this.awaitJob<SearchJobResult>(deadline, deps, 'search', searchId);
      logger.info(
        { correlationId, searchId, hasResult: !!searchResult },
        'Orchestrator: search awaitJob returned',
      );
      if (!searchResult) {
        logger.warn(
          { correlationId, searchId },
          'Orchestrator: search awaitJob returned null — bailing out as failed',
        );
        this.fail('Search job failed');
        return this.failed();
      }

      this.emit('rank', `Found ${searchResult.ranked.length} sources`, searchResult.ranked.length);

      // --- Stage 2: crawl ---
      const crawlLimit = Math.max(1, Math.min(20, searchResult.maxCrawlPages || 5));
      const contextLimit = Math.max(
        1,
        Math.min(crawlLimit, searchResult.maxContextSources || crawlLimit),
      );
      const urls = searchResult.ranked.slice(0, crawlLimit).map((r) => r.url);
      if (urls.length === 0) {
        this.fail('No URLs to crawl after ranking');
        return this.failed();
      }
      const crawlId = await this.enqueue(deadline, deps.queues.crawl, 'crawl', {
        urls,
        userId: opts.userId,
        conversationId: opts.conversationId,
        messageId: opts.messageId,
        correlationId,
        createdAt: new Date().toISOString(),
        extractContent: true,
      });

      // Use a fresh subscriber for crawl stage (don't reuse the search one;
      // ioredis pub/sub clients are sticky).
      const crawlProgressSub = deps.createProgressSubscriber();
      this.progressSubs.push(crawlProgressSub);
      await this.awaitBoundary(deadline, () =>
        crawlProgressSub.subscribe(crawlId, (chunk) => this.forward(deadline, chunk)),
      );
      this.emit('crawl', `Reading ${urls.length} pages…`, urls.length);

      const crawlResult = await this.awaitJob<CrawlJobResult>(deadline, deps, 'crawl', crawlId);
      if (!crawlResult) {
        this.fail('Crawl job failed');
        return this.failed();
      }

      this.emit('context', 'Composing context…', crawlResult.totalPages);

      // --- Build context from crawl result ---
      const rankedByUrl = new Map<string, RankedResult>();
      for (const r of searchResult.ranked) {
        rankedByUrl.set(r.url, r as unknown as RankedResult);
      }
      const crawledByUrl = new Map<string, CrawledPage>();
      for (const page of crawlResult.pages) {
        crawledByUrl.set(page.url, {
          url: page.url,
          title: page.title,
          content: page.content,
          markdown: page.content,
          metadata: {
            description: page.metadata.description,
            author: page.metadata.author,
            publishedDate: page.metadata.publishedDate,
            siteName: page.metadata.siteName,
            ogImage: page.metadata.ogImage,
            wordCount: page.metadata.wordCount,
          },
          links: [],
        });
      }
      // Drop sources that didn't crawl.
      const validUrls = crawlResult.pages.slice(0, contextLimit).map((p) => p.url);
      const ranked = validUrls
        .map((u) => rankedByUrl.get(u))
        .filter((r): r is RankedResult => Boolean(r));

      const sources = ranked.map((r, i) => {
        const page = crawledByUrl.get(r.url)!;
        const fullContent = page.markdown || page.content || '';
        // Cap each source to ~3000 chars so the answer-job payload
        // stays well under Groq's 32K request limit even with 5
        // sources, a long system prompt, and citation guidance. Without
        // this cap, large pages stack up and Groq returns 413.
        const content =
          fullContent.length > MAX_SOURCE_CHARS
            ? `${fullContent.slice(0, MAX_SOURCE_CHARS)}\n…[truncated]`
            : fullContent;
        return {
          url: page.url,
          title: page.title,
          content,
          relevanceScore: r.finalScore ?? 0,
          publishedDate: r.publishedDate,
          sourceType: sourceCategory(page.url),
          index: i + 1,
        };
      });

      const contextString = sources
        .map((s, i) => `[Source ${i + 1}]: ${s.title}\nURL: ${s.url}\n\n${s.content}\n---`)
        .join('\n\n');

      const builtContext: BuiltContext = {
        query: opts.query,
        retrievedAt: new Date().toISOString(),
        sources: sources.map((s) => ({
          url: s.url,
          title: s.title,
          content: s.content,
          relevanceScore: s.relevanceScore,
          domain: new URL(s.url).hostname,
          publishedDate: s.publishedDate,
          sourceType: s.sourceType,
        })),
        totalSources: sources.length,
        contextLength: contextString.length,
        metadata: {
          searchDuration: 0,
          crawlDuration: 0,
          rankingDuration: 0,
          totalDuration: 0,
        },
      };

      // --- Stage 3: answer ---
      logger.info({ correlationId, sources: builtContext.sources.length }, 'Enqueuing answer job');
      const answerId = await this.enqueue(deadline, deps.queues.answer, 'answer', {
        query: opts.query,
        context: builtContext,
        userId: opts.userId,
        conversationId: opts.conversationId,
        messageId: opts.messageId,
        correlationId,
        createdAt: new Date().toISOString(),
        messages: opts.messages ?? [],
        model: opts.model,
        temperature: opts.temperature,
        maxTokens: opts.maxTokens,
        mode: opts.mode,
        stream: true,
      });

      // Register the (conversationId, messageId) → answerJobId mapping
      // so the reattach SSE endpoint can rejoin this stream after a
      // route change or hard reload. Best-effort — the original POST
      // is unaffected by a failed SET.
      const { conversationId, messageId, onAnswerJobId } = opts;
      if (conversationId && messageId && answerId) {
        await this.awaitBoundary(deadline, () =>
          deps.registerAnswerJob(conversationId, messageId, answerId),
        );
      }
      if (onAnswerJobId && answerId) {
        await this.awaitBoundary(deadline, () => onAnswerJobId(answerId));
      }

      // Subscribe to the answer worker's stream channel.
      logger.info({ answerId, correlationId }, 'Subscribing to answer stream channel');
      const streamSub = deps.createStreamSubscriber();
      this.streamSub = streamSub;
      let finishAnswerStream!: (chunk: StreamChunkDone) => void;
      const answerStreamFinished = new Promise<StreamChunkDone>((resolve) => {
        finishAnswerStream = resolve;
      });
      await this.awaitBoundary(deadline, () =>
        streamSub.subscribe(answerId, (chunk) => {
          if (chunk.type === 'done') {
            finishAnswerStream(chunk);
          } else {
            this.forward(deadline, chunk);
          }
        }),
      );
      this.emit('answer', STAGE_LABELS.answer);

      // Wait for the answer job to reach a terminal state.
      const answerResult = await this.awaitJob(deadline, deps, 'answer', answerId);
      if (!answerResult) {
        this.fail('Answer job failed');
        return this.failed();
      }

      // The worker can send its success frame before the job reaches completed.
      const done = await this.awaitBoundary(deadline, () => answerStreamFinished);

      this.emit('citation', 'Citations ready');
      const result: OrchestratorResult = {
        ok: true,
        query: opts.query,
        rankedCount: searchResult.ranked.length,
        crawledCount: crawlResult.totalPages,
        sources: builtContext.sources,
        retrievedAt: builtContext.retrievedAt,
        correlationId,
        durationMs: durationMs(),
      };
      await this.awaitBoundary(deadline, async () =>
        this.onComplete(result, this.cancellation.signal, () => this.checkRunning(deadline)),
      );
      this.checkRunning(deadline);
      this.write(done);
      return result;
    } catch (err) {
      if (err instanceof ResearchRunTimeoutError) {
        this.timedOut = true;
        this.cancellation.abort(err);
        this.publishCancellation();
        if (this.currentJob) void this.removeQueuedJob(this.currentJob);
        logger.warn({ correlationId, jobId: this.currentJob?.id }, 'Research run timed out');
        this.fail(err.code);
        return { ok: false, error: err.code, durationMs: durationMs() };
      }
      if (err === USER_CANCELLED) {
        if (this.currentJob) void this.removeQueuedJob(this.currentJob);
        return this.aborted();
      }
      const message = err instanceof Error ? err.message : 'Pipeline failed';
      const stack = err instanceof Error ? err.stack : undefined;
      logger.error({ err: message, stack }, 'Orchestrator failed');
      this.write({ type: 'error', error: message });
      return { ok: false, error: message, durationMs: durationMs() };
    } finally {
      this.activeCorrelationId = null;
      // The stream result is final. A stuck unsubscribe or Redis quit cannot delay it.
      void this.cleanup().catch((err: unknown) => {
        logger.debug({ err, correlationId }, 'Orchestrator cleanup failed');
      });
    }
  }

  private checkRunning(deadline: RunDeadline): void {
    this.cancellation.signal.throwIfAborted();
    if (this.timedOut || deadline.expired()) {
      const timeout = new ResearchRunTimeoutError();
      this.cancellation.abort(timeout);
      throw timeout;
    }
  }

  private async awaitBoundary<T>(deadline: RunDeadline, operation: () => Promise<T>): Promise<T> {
    this.checkRunning(deadline);
    const signal = this.cancellation.signal;
    let stop!: () => void;
    const pending = new Promise<T>((resolve, reject) => {
      stop = () => reject(signal.reason);
      signal.addEventListener('abort', stop, { once: true });
      // Observe even a late rejection from a queue request or callback.
      void operation().then(resolve, reject);
    });
    try {
      const result = await deadline.race(pending);
      this.checkRunning(deadline);
      return result;
    } finally {
      signal.removeEventListener('abort', stop);
    }
  }

  private async enqueue<Data>(
    deadline: RunDeadline,
    queue: OrchestratorQueue<Data>,
    name: JobName,
    data: Data,
  ): Promise<string> {
    let pendingJob: Promise<OrchestratorJob> | undefined;
    try {
      const job = await this.awaitBoundary(deadline, () => {
        this.currentJob = null;
        pendingJob = queue.add(name, data);
        return pendingJob;
      });
      this.currentJob = job;
      return job.id ?? '';
    } catch (err) {
      if (err instanceof ResearchRunTimeoutError || err === USER_CANCELLED) {
        // The queue add cannot be aborted and may return a job after we have stopped.
        void pendingJob?.then(
          (job) => this.removeQueuedJob(job),
          () => undefined,
        );
      }
      throw err;
    }
  }

  private publishCancellation(): void {
    const correlationId = this.activeCorrelationId;
    if (!correlationId || !this.dependencies || this.cancellationWrite) return;
    this.cancellationWrite = this.dependencies
      .then((deps) => deps.publishCancellation(correlationId))
      .catch((error: unknown) => {
        logger.warn({ error, correlationId }, 'Could not publish run cancellation');
      });
  }

  private async removeQueuedJob(job: OrchestratorJob): Promise<void> {
    try {
      if (isRemovableQueuedJobState(await job.getState())) await job.remove();
    } catch (error) {
      logger.debug({ jobId: job.id, error }, 'Could not remove cancelled queued job');
    }
  }

  private forward(deadline: RunDeadline, chunk: StreamChunk): void {
    if (
      this.activeCorrelationId &&
      !this.timedOut &&
      !this.cancellation.signal.aborted &&
      !deadline.expired()
    ) {
      this.write(chunk);
    }
  }

  private emit(stage: PipelineStage, message: string, count?: number): void {
    const chunk: StreamChunkProgress = {
      type: 'progress',
      stage,
      message,
      count,
      ratio: stageRatio(stage),
    };
    this.write(chunk);
  }

  private fail(message: string): void {
    this.write({ type: 'error', error: message });
  }

  private async awaitJob<T>(
    deadline: RunDeadline,
    deps: OrchestratorDependencies,
    queueName: JobName,
    jobId: string,
  ): Promise<T | null> {
    this.checkRunning(deadline);
    const scheduler = deps.scheduler;
    const waitStartedAt = scheduler.now();
    const stageDeadline =
      deadline.remainingMs() <= STAGE_TIMEOUT_MS
        ? deadline
        : new RunDeadline(waitStartedAt + STAGE_TIMEOUT_MS, scheduler);
    const queue = deps.queues[queueName];
    const queueEvents = deps.createQueueEvents(queueName);
    let waiting = true;
    let result: T | null = null;
    let close: Promise<void>;

    try {
      result = await this.awaitBoundary(stageDeadline, async () => {
        await queueEvents.waitUntilReady();
        if (!waiting) return null;
        this.checkRunning(stageDeadline);

        return new Promise<T | null>((resolve) => {
          // Listen before reading state so a fast worker cannot finish in between.
          queueEvents.on('completed', ({ jobId: eventJobId, returnvalue }) => {
            if (!waiting || eventJobId !== jobId) return;
            try {
              const parsed =
                typeof returnvalue === 'string' ? JSON.parse(returnvalue) : returnvalue;
              resolve((parsed as T) ?? null);
            } catch {
              resolve(null);
            }
          });
          queueEvents.on('failed', ({ jobId: eventJobId, failedReason }) => {
            if (!waiting || eventJobId !== jobId) return;
            logger.warn({ queueName, jobId, failedReason }, 'awaitJob: queue event failed');
            resolve(null);
          });
          void queue
            .getJob(jobId)
            .then(async (existing) => {
              if (!waiting || !existing) return;
              const state = await existing.getState();
              if (!waiting) return;
              if (state === 'completed') {
                // The snapshot may have been read before the worker saved its result.
                const completed =
                  existing.returnvalue == null ? await queue.getJob(jobId) : existing;
                if (waiting && completed) resolve((completed.returnvalue as T) ?? null);
              } else if (state === 'failed') {
                logger.warn(
                  { queueName, jobId, failedReason: existing.failedReason },
                  'awaitJob: job already failed at subscribe time',
                );
                resolve(null);
              }
            })
            .catch((err: unknown) => {
              // The listeners can still receive a terminal event if the read fails.
              logger.warn({ queueName, jobId, err }, 'awaitJob: initial state read failed');
            });
        });
      });
    } catch (err) {
      if (err instanceof ResearchRunTimeoutError || err === USER_CANCELLED) throw err;
      logger.warn({ err, queueName, jobId }, 'awaitJob error');
    } finally {
      waiting = false;
      close = closeResource(queueEvents);
    }
    await this.awaitBoundary(deadline, () => close);
    return result;
  }

  private async cleanup(): Promise<void> {
    const closing = this.progressSubs.splice(0).map(closeResource);
    if (this.streamSub) {
      closing.push(closeResource(this.streamSub));
      this.streamSub = null;
    }
    const dependencies = this.dependencies;
    this.dependencies = null;
    this.currentJob = null;
    const closeDependencies = async () => {
      await this.cancellationWrite;
      const deps = await dependencies;
      await deps?.close?.();
    };
    closing.push(closeDependencies().catch(() => undefined));
    await Promise.all(closing);
  }

  private aborted(): OrchestratorResult {
    this.write({ type: 'error', error: 'Request cancelled' });
    return { ok: false, error: 'cancelled', durationMs: 0 };
  }

  private failed(): OrchestratorResult {
    return { ok: false, error: 'pipeline failed', durationMs: 0 };
  }
}

export interface OrchestratorResult {
  ok: boolean;
  query?: string;
  rankedCount?: number;
  crawledCount?: number;
  sources?: BuiltContext['sources'];
  retrievedAt?: string;
  correlationId?: string;
  durationMs: number;
  error?: string;
}

async function closeResource(resource: { close(): Promise<void> }): Promise<void> {
  try {
    await resource.close();
  } catch {
    // Closing a subscriber is best-effort.
  }
}

const STAGE_ORDER: PipelineStage[] = ['search', 'rank', 'crawl', 'context', 'answer', 'citation'];
function stageRatio(stage: PipelineStage): number {
  const idx = STAGE_ORDER.indexOf(stage);
  if (idx < 0) return 0;
  return idx / (STAGE_ORDER.length - 1);
}
