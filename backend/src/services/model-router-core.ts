export type ModelTier = 'primary' | 'fast' | 'rewrite';

export interface ModelAdapter<Input, Output, Chunk> {
  complete(model: string, input: Input): Promise<Output>;
  stream(model: string, input: Input): AsyncIterable<Chunk>;
}

export interface ModelRouterConfig {
  models: Record<ModelTier | 'fallback', string>;
  fallbackEnabled: boolean;
}

export interface RoutedResult<Output> {
  response: Output;
  model: string;
  fallbackUsed: boolean;
}

function retryable(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  if (
    ('name' in error && (error.name === 'AbortError' || error.name === 'CanceledError')) ||
    ('code' in error && error.code === 'ERR_CANCELED')
  )
    return false;
  const status = 'status' in error ? Number(error.status) : NaN;
  return status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;
}

export class ModelRouter<Input, Output, Chunk> {
  constructor(
    private readonly adapter: ModelAdapter<Input, Output, Chunk>,
    private readonly config: ModelRouterConfig,
  ) {}

  async complete(
    input: Input,
    tier: ModelTier = 'primary',
    modelOverride?: string,
  ): Promise<RoutedResult<Output>> {
    const model = modelOverride ?? this.config.models[tier];
    try {
      return { response: await this.adapter.complete(model, input), model, fallbackUsed: false };
    } catch (error) {
      const fallback = this.config.models.fallback;
      if (!this.canFallback(error, model, fallback)) throw error;
      return {
        response: await this.adapter.complete(fallback, input),
        model: fallback,
        fallbackUsed: true,
      };
    }
  }

  async *stream(
    input: Input,
    tier: ModelTier = 'primary',
    modelOverride?: string,
  ): AsyncIterable<Chunk> {
    const model = modelOverride ?? this.config.models[tier];
    let yielded = false;
    try {
      for await (const chunk of this.adapter.stream(model, input)) {
        yielded = true;
        yield chunk;
      }
    } catch (error) {
      const fallback = this.config.models.fallback;
      if (yielded || !this.canFallback(error, model, fallback)) throw error;
      for await (const chunk of this.adapter.stream(fallback, input)) yield chunk;
    }
  }

  modelFor(tier: ModelTier = 'primary', modelOverride?: string): string {
    return modelOverride ?? this.config.models[tier];
  }

  private canFallback(error: unknown, model: string, fallback: string): boolean {
    return this.config.fallbackEnabled && fallback !== model && retryable(error);
  }
}
