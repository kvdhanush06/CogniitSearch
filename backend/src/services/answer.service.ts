import { logger } from '../config/logger.js';
import { GroqClientError } from '../integrations/groq/groq.client.js';
import type {
  GroqStreamChunk,
  GroqChatCompletionResponse,
} from '../integrations/groq/groq.types.js';
import { citationService } from './citation.service.js';
import { filterUnsupportedClaims } from './citation-validation.js';
import { buildAnswerMessages } from './prompts/answer.prompt.js';
import type { BuiltContext } from './search.types.js';
import type { SearchMode } from './search.types.js';
import { SourceType, type CitationAnalysis, type SourceAttribution } from './citation.service.js';
import { modelRouter } from './model-router.js';

export interface AnswerEngineConfig {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  enableStreaming?: boolean;
  enableCitationValidation?: boolean;
  mode?: SearchMode;
}

export interface AnswerResult {
  query: string;
  answer: string;
  citations: CitationAnalysis;
  sources: SourceAttribution[];
  model: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  metadata: {
    generateDuration: number;
    citationDuration: number;
    totalDuration: number;
    streamed: boolean;
  };
}

export interface StreamChunk {
  type: 'content' | 'done' | 'error' | 'progress';
  stage?: 'search' | 'rank' | 'crawl' | 'context' | 'answer' | 'citation';
  message?: string;
  count?: number;
  content?: string;
  error?: string;
}

export interface StreamProgress {
  type: 'progress';
  stage: 'search' | 'rank' | 'crawl' | 'context' | 'answer' | 'citation';
  message: string;
  count?: number;
  ratio?: number;
}

export class AnswerService {
  /** Generate answer with full context and citations (non-streaming) */
  async generateAnswer(
    query: string,
    context: BuiltContext,
    config: AnswerEngineConfig = {},
    conversationHistory?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  ): Promise<AnswerResult> {
    const totalStartTime = Date.now();
    const { enableCitationValidation = true } = config;

    logger.info(
      {
        queryLength: query.length,
        sourceCount: context.sources.length,
        model: config.model ?? 'default',
      },
      'Answer generation started',
    );

    // Build messages
    const messages = buildAnswerMessages({
      query,
      context,
      mode: config.mode,
      conversationHistory,
    });

    // Generate answer via Groq
    const { response, duration: generateDuration } = await this.callGroq(messages, config);

    const generatedAnswer = response.choices[0]?.message.content ?? '';
    const answer = enableCitationValidation
      ? filterUnsupportedClaims(generatedAnswer, context.sources)
      : generatedAnswer;

    // Extract and validate citations
    let citations: CitationAnalysis;
    let sources: SourceAttribution[];
    let citationDuration = 0;

    if (enableCitationValidation) {
      const citationStartTime = Date.now();
      citations = citationService.extractCitations(answer, context);
      sources = citationService.buildSourceAttribution(context, citations);
      citationDuration = Date.now() - citationStartTime;
    } else {
      citations = {
        citations: [],
        uncitedClaims: [],
        invalidCitations: [],
        totalCitations: 0,
        uniqueSources: 0,
        citationDensity: 0,
        sourceQualityScores: {},
        sourceTypeCounts: {
          [SourceType.Primary]: 0,
          [SourceType.Secondary]: 0,
          [SourceType.Tertiary]: 0,
        },
      };
      sources = [];
    }

    const totalDuration = Date.now() - totalStartTime;

    const result: AnswerResult = {
      query,
      answer,
      citations,
      sources,
      model: response.model,
      usage: response.usage,
      metadata: {
        generateDuration,
        citationDuration,
        totalDuration,
        streamed: false,
      },
    };

    logger.info(
      {
        queryLength: query.length,
        answerLength: answer.length,
        totalCitations: citations.totalCitations,
        uniqueSources: citations.uniqueSources,
        totalDuration,
      },
      'Answer generation completed',
    );

    return result;
  }

  /** Generate answer with streaming support */
  async *generateAnswerStream(
    query: string,
    context: BuiltContext,
    config: AnswerEngineConfig = {},
    conversationHistory?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  ): AsyncIterableIterator<StreamChunk> {
    const totalStartTime = Date.now();

    logger.info(
      {
        queryLength: query.length,
        sourceCount: context.sources.length,
        streaming: true,
      },
      'Answer streaming started',
    );

    // Build messages
    const messages = buildAnswerMessages({
      query,
      context,
      mode: config.mode,
      conversationHistory,
    });

    let fullAnswer = '';

    try {
      // Stream from Groq API
      let lastProgress = Date.now();
      for await (const chunk of this.streamFromGroq(messages, config)) {
        const content = chunk.choices[0]?.delta?.content;
        if (content) {
          fullAnswer += content;

          // Publish progress every 100ms
          if (Date.now() - lastProgress > 100) {
            const progressRatio = fullAnswer.length / Math.max(1, config.maxTokens ?? 4096);
            yield {
              type: 'progress' as const,
              stage: 'answer' as const,
              message: `Generating answer... ${Math.round(progressRatio * 100)}%`,
              count: fullAnswer.length,
            };
            lastProgress = Date.now();
          }
        }
      }

      // Do not expose model prose until its citations have been checked.
      // The provider still streams internally; validated text is emitted in
      // bounded chunks after the complete answer is available.
      const validatedAnswer =
        config.enableCitationValidation === false
          ? fullAnswer
          : filterUnsupportedClaims(fullAnswer, context.sources);
      for (let offset = 0; offset < validatedAnswer.length; offset += 128) {
        yield {
          type: 'content' as const,
          content: validatedAnswer.slice(offset, offset + 128),
        };
      }

      // Extract citations after stream completes
      const citationStartTime = Date.now();
      const citations = citationService.extractCitations(validatedAnswer, context);
      const sources = citationService.buildSourceAttribution(context, citations);
      const citationDuration = Date.now() - citationStartTime;

      // Generate follow-up questions based on the answer and sources
      const followUps = await this.generateFollowUpQuestions(query, citations);

      const totalDuration = Date.now() - totalStartTime;

      logger.info(
        {
          query,
          answerLength: validatedAnswer.length,
          totalCitations: citations.totalCitations,
          totalDuration,
        },
        'Answer streaming completed',
      );

      // Send completion metadata with citations, sources, and follow-ups
      yield {
        type: 'done' as const,
        content: JSON.stringify({
          citations,
          sources,
          metadata: {
            generateDuration: totalDuration - citationDuration,
            citationDuration,
            totalDuration,
            streamed: true,
            followUps,
          },
        }),
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      logger.error({ error: errorMessage }, 'Answer streaming failed');
      yield {
        type: 'error' as const,
        error: errorMessage,
      };
    }
  }

  /** Generate follow-up questions based on the answer and sources */
  private async generateFollowUpQuestions(
    query: string,
    citations: CitationAnalysis,
  ): Promise<Array<{ question: string; rationale: string }>> {
    const prompt = [
      'You are generating follow-up questions for a user based on the answer and its sources.',
      '',
      `Query: ${query}`,
      '',
      `Answer: ${citations.citations.length > 0 ? citations.citations[0]?.sourceTitle || 'N/A' : 'N/A'}`,
      '',
      'Sources:',
      ...citations.citations.map((c) => `- ${c.marker}: ${c.sourceTitle} (${c.sourceUrl})`),
      '',
      'Generate 3-5 thoughtful follow-up questions that the user might want to explore further. Each question should:',
      '- Be specific and actionable',
      '- Reference the sources where relevant',
      '- Encourage deeper exploration of the topic',
      '- Not simply repeat the original query',
      '',
      'Format as a JSON array of objects with "question" and "rationale" fields.',
    ].join('\n');

    try {
      const messages = [
        {
          role: 'system' as const,
          content:
            'You are a helpful assistant that generates thoughtful follow-up questions based on provided answers and citations. Output only valid JSON array.',
        },
        {
          role: 'user' as const,
          content: prompt,
        },
      ];

      const { response } = await this.callGroq(messages, {});
      const content = response.choices[0]?.message.content ?? '[]';

      // Try to parse as JSON array
      let parsed: any[];
      try {
        parsed = JSON.parse(content);
      } catch {
        // Fallback: create basic questions from citations
        parsed = citations.citations.map((c: any) => ({
          question: `What does ${c.sourceTitle} say about ${query.toLowerCase()}?`,
          rationale: 'User wants to explore this source further',
        }));
      }

      // Ensure we have at least 3 questions
      while (parsed.length < 3) {
        const last = parsed[parsed.length - 1];
        if (last) {
          parsed.push({
            question: `What else can you tell me about ${last.question.toLowerCase()}?`,
            rationale: 'Additional exploration question',
          });
        } else {
          parsed.push({
            question: `Can you provide more details about ${query}?`,
            rationale: 'User wants more information',
          });
        }
      }

      return parsed.slice(0, 5);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      logger.error({ error: errorMessage }, 'Follow-up question generation failed');
      // Return default follow-ups
      return [
        {
          question: `Can you tell me more about ${query}?`,
          rationale: 'User wants more information',
        },
        { question: `What are the key takeaways?`, rationale: 'User wants summary' },
        { question: `How does this relate to other topics?`, rationale: 'User wants connections' },
      ];
    }
  }

  /** Call Groq API for non-streaming answer */
  private async callGroq(
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    config: AnswerEngineConfig,
  ): Promise<{ response: GroqChatCompletionResponse; duration: number }> {
    const startTime = Date.now();

    try {
      const routed = await modelRouter.complete(
        {
          messages,
          temperature: config.temperature ?? 0.7,
          maxTokens: config.maxTokens ?? 4096,
        },
        'primary',
        config.model,
      );
      const response = routed.response;

      const duration = Date.now() - startTime;
      logger.debug({ duration, model: response.model }, 'Groq completion successful');

      return { response, duration };
    } catch (error) {
      const duration = Date.now() - startTime;
      const errorMessage = error instanceof GroqClientError ? error.message : 'Unknown error';

      logger.error(
        {
          error: errorMessage,
          status: (error as GroqClientError).status,
          duration,
        },
        'Groq completion failed',
      );

      throw error;
    }
  }

  /** Stream from Groq API */
  private async *streamFromGroq(
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    config: AnswerEngineConfig,
  ): AsyncIterableIterator<GroqStreamChunk> {
    try {
      for await (const chunk of modelRouter.stream(
        {
          messages,
          temperature: config.temperature ?? 0.7,
          maxTokens: config.maxTokens ?? 4096,
          stream: true,
        },
        'primary',
        config.model,
      )) {
        yield chunk;
      }
    } catch (error) {
      const errorMessage = error instanceof GroqClientError ? error.message : 'Unknown error';
      logger.error({ error: errorMessage }, 'Groq streaming failed');
      throw error;
    }
  }
}

export const answerService = new AnswerService();
