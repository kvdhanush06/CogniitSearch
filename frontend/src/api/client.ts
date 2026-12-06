import axios, { type AxiosInstance, type AxiosError } from 'axios';
import { fetchStream } from './stream-request.js';
import { parseStreamErrorResponse } from './stream-error.js';

// API Response envelope — every backend response uses this shape.
export interface ApiResponse<T = unknown> {
  success: boolean;
  data: T;
  error?: {
    message: string;
    code: string;
    details?: Record<string, unknown>;
  };
}

export interface ApiError {
  message: string;
  code: string;
  status: number;
  details?: Record<string, unknown>;
}

export class ApiClientError extends Error implements ApiError {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly details?: Record<string, unknown>,
    message = 'Request failed',
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

// API Client class.
//
// Sessions are httpOnly cookies issued by the backend. The browser sends
// them automatically because we set `withCredentials: true` (axios) and
// `credentials: 'include'` (raw fetch, used for SSE).
//
// The frontend NEVER talks to Supabase, Groq, Tinyfish, or Google directly.
export class ApiClient {
  private client: AxiosInstance;

  constructor(baseURL: string) {
    this.client = axios.create({
      baseURL,
      timeout: 30000,
      headers: { 'Content-Type': 'application/json' },
      withCredentials: true,
    });
    this.setupInterceptors();
  }

  private setupInterceptors(): void {
    this.client.interceptors.response.use(
      (response) => response,
      (error: AxiosError<ApiError>) => {
        return Promise.reject(
          new ApiClientError(
            error.response?.data?.code ?? 'UNKNOWN_ERROR',
            error.response?.status ?? 0,
            error.response?.data?.details,
            error.response?.data?.message ?? error.message,
          ),
        );
      },
    );
  }

  async get<T>(url: string, params?: Record<string, unknown>): Promise<T> {
    const response = await this.client.get<ApiResponse<T>>(url, { params });
    return response.data.data;
  }

  async post<T>(url: string, data?: unknown): Promise<T> {
    const response = await this.client.post<ApiResponse<T>>(url, data);
    return response.data.data;
  }

  async upload<T>(url: string, file: File): Promise<T> {
    const form = new FormData();
    form.append('file', file);
    const response = await this.client.post<ApiResponse<T>>(url, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
    });
    return response.data.data;
  }

  async download(url: string): Promise<{ blob: Blob; filename: string }> {
    try {
      const response = await this.client.get<Blob>(url, { responseType: 'blob' });
      const disposition = response.headers['content-disposition'] as string | undefined;
      const encoded = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
      const plain = disposition?.match(/filename="?([^";]+)"?/i)?.[1];
      let filename = plain ?? 'download';
      if (encoded) {
        try {
          filename = decodeURIComponent(encoded);
        } catch {
          filename = plain ?? filename;
        }
      }
      return { blob: response.data, filename };
    } catch (error) {
      const axiosError = error as AxiosError<ApiError>;
      if (axiosError.response?.data instanceof Blob) {
        try {
          const parsed = JSON.parse(await axiosError.response.data.text()) as ApiError;
          throw new ApiClientError(
            parsed.code,
            axiosError.response.status,
            parsed.details,
            parsed.message,
          );
        } catch {
          /* preserve the transport error */
        }
      }
      if (error instanceof Error) throw error;
      throw new Error('The file download failed.');
    }
  }

  async put<T>(url: string, data?: unknown): Promise<T> {
    const response = await this.client.put<ApiResponse<T>>(url, data);
    return response.data.data;
  }

  async patch<T>(url: string, data?: unknown): Promise<T> {
    const response = await this.client.patch<ApiResponse<T>>(url, data);
    return response.data.data;
  }

  async delete<T>(url: string): Promise<T> {
    const response = await this.client.delete<ApiResponse<T>>(url);
    return response.data.data;
  }

  /**
   * Streaming method (raw fetch; axios can't stream response bodies).
   * The session cookie is sent via `credentials: 'include'`.
   */
  async *stream(
    url: string,
    data?: unknown,
    options: { signal?: AbortSignal } = {},
  ): AsyncIterableIterator<string> {
    const response = await fetchStream(
      `${this.client.defaults.baseURL}${url}`,
      data,
      options.signal,
    );

    if (!response.ok) {
      const error = await parseStreamErrorResponse(response);
      throw new ApiClientError(error.code, response.status, error.details, error.message);
    }
    yield* this.readSseStream(response);
  }

  /**
   * GET variant of `stream` for SSE endpoints (e.g. the reattach
   * endpoint). Identical parsing; only the method differs.
   */
  async *streamGet(
    url: string,
    options: { signal?: AbortSignal } = {},
  ): AsyncIterableIterator<string> {
    const response = await fetch(`${this.client.defaults.baseURL}${url}`, {
      method: 'GET',
      credentials: 'include',
      signal: options.signal,
    });
    if (!response.ok) {
      throw new Error(`Stream failed: ${response.statusText}`);
    }
    yield* this.readSseStream(response);
  }

  private async *readSseStream(response: Response): AsyncIterableIterator<string> {
    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error('ReadableStream not supported');
    }
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed.startsWith('data: ')) {
            yield trimmed.slice(6);
          }
        }
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
}

// In dev, the Vite dev server's proxy is bypassed because we hit the absolute
// URL directly. In prod, VITE_API_URL is empty and we fall back to the
// relative origin (nginx serves the SPA and proxies /api/* to the backend).
const API_URL = import.meta.env.VITE_API_URL ?? '';
const API_PREFIX = import.meta.env.VITE_API_PREFIX ?? '/api/v1';

export const apiClient = new ApiClient(`${API_URL}${API_PREFIX}`);
