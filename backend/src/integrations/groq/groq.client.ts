import axios, { type AxiosInstance, type AxiosError } from 'axios';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import type { GroqApiError } from './groq.types.js';
import { getProviderRetryDelayMs } from '../../utils/retry-after.js';
import { CircuitBreaker, CircuitBreakerOpenError } from '../../utils/circuit-breaker.js';

const MAX_RETRIES = 3;
const groqCircuitBreaker = new CircuitBreaker();

const RETRYABLE_STATUS_CODES = new Set([429, 500, 502, 503]);
const NON_RETRYABLE_STATUS_CODES = new Set([400, 401, 403]);

export class GroqClientError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly type: string;

  constructor(message: string, code: string, status: number, type: string) {
    super(message);
    this.name = 'GroqClientError';
    this.code = code;
    this.status = status;
    this.type = type;
  }
}

function createGroqAxiosInstance(): AxiosInstance {
  return axios.create({
    baseURL: 'https://api.groq.com/openai/v1',
    timeout: env.GROQ_TIMEOUT_MS,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.GROQ_API_KEY}`,
    },
  });
}

function isRetryableError(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false;
  if (axios.isCancel(error) || error.code === 'ERR_CANCELED') return false;
  const status = error.response?.status;
  if (!status) return true; // network errors are retryable
  if (NON_RETRYABLE_STATUS_CODES.has(status)) return false;
  return RETRYABLE_STATUS_CODES.has(status);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  context: string,
  signal?: AbortSignal,
  wait: (ms: number, signal?: AbortSignal) => Promise<void> = sleep,
  breaker: CircuitBreaker = groqCircuitBreaker,
): Promise<T> {
  if (signal?.aborted) throw signal.reason;

  return breaker.execute(
    async () => {
      let lastError: unknown;

      for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
          if (signal?.aborted) throw signal.reason;
          return await fn();
        } catch (error: unknown) {
          lastError = error;

          const retryable = isRetryableError(error);
          if (signal?.aborted || !retryable || attempt === MAX_RETRIES) {
            break;
          }

          const delay = getProviderRetryDelayMs(
            axios.isAxiosError(error) ? error.response?.status : undefined,
            axios.isAxiosError(error) ? error.response?.headers['retry-after'] : undefined,
            attempt,
          );
          logger.warn(
            { attempt, maxRetries: MAX_RETRIES, delay, context },
            `Groq API request failed, retrying...`,
          );
          await wait(delay, signal);
        }
      }

      throw lastError;
    },
    (error) => isRetryableError(error) && !signal?.aborted,
  );
}

export function handleGroqError(error: unknown): never {
  if (error instanceof CircuitBreakerOpenError) {
    throw new GroqClientError(error.message, error.code, error.status, 'provider_unavailable');
  }

  if (axios.isAxiosError(error)) {
    const axiosErr = error as AxiosError<GroqApiError>;
    const status = axiosErr.response?.status ?? 0;
    const data = axiosErr.response?.data;
    const message = data?.error?.message ?? axiosErr.message;
    const code = data?.error?.code ?? axiosErr.code ?? 'UNKNOWN_ERROR';
    const type = data?.error?.type ?? 'api_error';

    logger.error({ code, status, type, message }, 'Groq API request failed');
    throw new GroqClientError(message, code, status, type);
  }

  if (error instanceof GroqClientError) {
    throw error;
  }

  if (error instanceof Error) {
    logger.error({ message: error.message }, 'Groq API unexpected error');
    throw new GroqClientError(error.message, 'UNKNOWN_ERROR', 0, 'unexpected_error');
  }

  throw new GroqClientError('An unknown error occurred', 'UNKNOWN_ERROR', 0, 'unexpected_error');
}

export const groqHttpClient: AxiosInstance = createGroqAxiosInstance();
export const __test__ = { withRetry };
