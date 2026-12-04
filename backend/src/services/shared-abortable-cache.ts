interface CacheEntry<T> {
  controller: AbortController;
  promise: Promise<T>;
  expiresAt: number;
  settled: boolean;
  waiters: number;
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('Operation cancelled', 'AbortError');
}

export function awaitWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortReason(signal));

  return new Promise<T>((resolve, reject) => {
    const finish = (): void => {
      signal.removeEventListener('abort', onAbort);
    };
    const onAbort = (): void => {
      finish();
      reject(abortReason(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        finish();
        resolve(value);
      },
      (error: unknown) => {
        finish();
        reject(error);
      },
    );
  });
}

export function awaitWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) return Promise.reject(abortReason(signal));
  return new Promise<T>((resolve, reject) => {
    const finish = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = (): void => {
      finish();
      reject(abortReason(signal!));
    };
    const timer = setTimeout(() => {
      finish();
      reject(new Error('Operation timed out'));
    }, timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        finish();
        resolve(value);
      },
      (error: unknown) => {
        finish();
        reject(error);
      },
    );
  });
}

export class SharedAbortableCache<T> {
  private readonly entries = new Map<string, CacheEntry<T>>();

  constructor(
    private readonly loader: (key: string, signal: AbortSignal) => Promise<T>,
    private readonly ttlMs: number,
    private readonly maxEntries = 512,
  ) {}

  get(key: string, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(abortReason(signal));

    let entry = this.entries.get(key);
    if (entry && entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      entry = undefined;
    }

    if (!entry) {
      const controller = new AbortController();
      const created: CacheEntry<T> = {
        controller,
        promise: Promise.resolve().then(() => this.loader(key, controller.signal)),
        expiresAt: Number.POSITIVE_INFINITY,
        settled: false,
        waiters: 0,
      };
      this.entries.set(key, created);
      created.promise.then(
        () => {
          created.settled = true;
          created.expiresAt = Date.now() + this.ttlMs;
        },
        () => {
          created.settled = true;
          if (this.entries.get(key) === created) this.entries.delete(key);
        },
      );
      this.evictOldestEntries();
      entry = created;
    }

    return this.waitForEntry(key, entry, signal);
  }

  private waitForEntry(key: string, entry: CacheEntry<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(abortReason(signal));
    entry.waiters += 1;

    return new Promise<T>((resolve, reject) => {
      const finish = (): void => {
        signal?.removeEventListener('abort', onAbort);
      };
      const onAbort = (): void => {
        finish();
        reject(abortReason(signal!));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      entry.promise.then(
        (value) => {
          finish();
          resolve(value);
        },
        (error: unknown) => {
          finish();
          reject(error);
        },
      );
    }).finally(() => {
      entry.waiters -= 1;
      if (entry.waiters !== 0 || entry.settled) return;
      if (this.entries.get(key) === entry) this.entries.delete(key);
      entry.controller.abort(new DOMException('No callers remain', 'AbortError'));
    });
  }

  private evictOldestEntries(): void {
    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) return;
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (oldest && oldest.waiters === 0 && !oldest.settled) {
        oldest.controller.abort(new DOMException('Cache entry evicted', 'AbortError'));
      }
    }
  }
}
