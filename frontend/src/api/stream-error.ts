export interface StreamErrorInfo {
  message: string;
  code: string;
  details?: Record<string, unknown>;
}

export async function parseStreamErrorResponse(response: Response): Promise<StreamErrorInfo> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = undefined;
  }

  const envelope =
    payload && typeof payload === 'object' && 'error' in payload
      ? (payload as { error?: unknown }).error
      : payload;
  const error =
    envelope && typeof envelope === 'object' ? (envelope as Record<string, unknown>) : {};
  const message =
    typeof error.message === 'string' ? error.message : `Stream failed: ${response.statusText}`;
  const code = typeof error.code === 'string' ? error.code : 'STREAM_ERROR';
  const details =
    error.details && typeof error.details === 'object'
      ? (error.details as Record<string, unknown>)
      : undefined;
  return { message, code, details };
}
