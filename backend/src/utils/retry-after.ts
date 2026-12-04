const MAX_RETRY_AFTER_MS = 15_000;
const BASE_BACKOFF_MS = 500;

export function getProviderRetryDelayMs(
  status: number | undefined,
  retryAfterHeader: unknown,
  attempt: number,
  now = Date.now(),
): number {
  const exponentialDelay = Math.min(
    MAX_RETRY_AFTER_MS,
    BASE_BACKOFF_MS * 2 ** Math.max(0, attempt - 1),
  );
  if (status !== 429 && status !== 503) return exponentialDelay;

  const header = typeof retryAfterHeader === 'string' ? retryAfterHeader.trim() : '';
  if (!header) return exponentialDelay;

  let requestedDelay: number | undefined;
  if (/^\d+$/.test(header)) {
    requestedDelay = Number(header) * 1000;
  } else {
    const retryAt = Date.parse(header);
    if (Number.isFinite(retryAt)) requestedDelay = Math.max(0, retryAt - now);
  }

  if (requestedDelay === undefined || !Number.isFinite(requestedDelay)) return exponentialDelay;
  return Math.min(MAX_RETRY_AFTER_MS, requestedDelay);
}
