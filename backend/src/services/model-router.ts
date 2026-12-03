import { env } from '../config/env.js';
import { groqChatClient } from '../integrations/groq/groq.chat.js';
import type {
  GroqChatCompletionParams,
  GroqChatCompletionResponse,
  GroqStreamChunk,
} from '../integrations/groq/groq.types.js';
import { ModelRouter } from './model-router-core.js';

const adapter = {
  complete: (
    model: string,
    params: GroqChatCompletionParams,
  ): Promise<GroqChatCompletionResponse> => groqChatClient.complete({ ...params, model }),
  stream: (model: string, params: GroqChatCompletionParams): AsyncIterable<GroqStreamChunk> =>
    groqChatClient.streamComplete({ ...params, model }),
};

export const modelRouter = new ModelRouter(adapter, {
  models: {
    primary: env.GROQ_MODEL,
    fast: env.GROQ_FOLLOWUP_MODEL,
    rewrite: env.GROQ_REWRITE_MODEL,
    fallback: env.GROQ_FALLBACK_MODEL,
  },
  fallbackEnabled: env.GROQ_FALLBACK_ENABLED,
});
