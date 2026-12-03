export function fetchStream(
  url: string,
  data: unknown,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  return fetcher(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(data),
    signal,
  });
}
