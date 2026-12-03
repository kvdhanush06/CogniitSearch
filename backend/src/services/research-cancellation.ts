interface CancellationReader {
  get(key: string): Promise<string | null>;
}

interface CancellationWriter {
  set(key: string, value: string, expiryMode: 'EX', seconds: number): Promise<unknown>;
}

export function researchCancellationKey(correlationId: string): string {
  return `cogniit:research:cancel:${correlationId}`;
}

export async function markResearchCancelled(
  client: CancellationWriter,
  correlationId: string,
): Promise<void> {
  await client.set(researchCancellationKey(correlationId), '1', 'EX', 1800);
}

export function createResearchCancellationMonitor(
  correlationId: string,
  client: CancellationReader,
  intervalMs = 250,
): { signal: AbortSignal; stop: () => void } {
  const controller = new AbortController();
  const key = researchCancellationKey(correlationId);
  const timer = setInterval(() => {
    void client
      .get(key)
      .then((value) => {
        if (value === '1') {
          controller.abort(new DOMException('Research cancelled', 'AbortError'));
          clearInterval(timer);
        }
      })
      .catch(() => undefined);
  }, intervalMs);
  timer.unref?.();
  return { signal: controller.signal, stop: () => clearInterval(timer) };
}
