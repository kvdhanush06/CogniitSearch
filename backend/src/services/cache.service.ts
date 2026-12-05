import { logger } from '../config/logger.js';
import { cacheKeyDigest } from './cache-key.js';

/**
 * Redis-backed JSON cache with TTLs and content-hash keys.
 *
 * Two roles today:
 *   1. Search cache — `searchCache.getOrSet({query, freshness}, loader)`
 *      keyed by sha256 of normalized query + freshness. 1h TTL.
 *   2. Context cache — `contextCache.getOrSet(url, loader)`
 *      keyed by sha256 of the URL. 24h TTL.
 *
 * Future roles (rate-limit, conversation cache) plug into the same primitives.
 *
 * Cache miss/hit is logged at debug level; a hit/miss counter is in the
 * service-level metrics hook (deferred).
 */

const NS = 'cogniit:cache:';

export type CacheRole = 'search' | 'context';

const DEFAULT_TTL_SECONDS: Record<CacheRole, number> = {
  search: 60 * 60, // 1 hour
  context: 60 * 60 * 24, // 24 hours
};

function namespaceFor(role: CacheRole): string {
  return `${NS}${role}:`;
}

export interface CacheService {
  get<T>(role: CacheRole, keyParts: string[]): Promise<T | null>;
  set<T>(role: CacheRole, keyParts: string[], value: T, ttlSeconds?: number): Promise<void>;
  delete(role: CacheRole, keyParts: string[]): Promise<void>;
  /**
   * Read-through: returns a cached value if present. Concurrent misses in
   * this process share one loader and cache write. Each caller signal only
   * cancels that caller's wait; the loader signal aborts after the last
   * waiter cancels.
   */
  getOrSet<T>(
    role: CacheRole,
    keyParts: string[],
    loader: (sharedSignal: AbortSignal) => Promise<T>,
    callerSignal?: AbortSignal,
  ): Promise<T>;
}

interface CacheRedisClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, expiryMode: 'EX', ttlSeconds: number): Promise<unknown>;
  del(key: string): Promise<unknown>;
}

interface CacheFlight<T> {
  controller: AbortController;
  promise: Promise<T>;
  waiters: Set<symbol>;
  abandoned: boolean;
  settled: boolean;
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('Cache request canceled', 'AbortError');
}

function withAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortReason(signal));

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cleanup = (): void => signal.removeEventListener('abort', onAbort);
    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(abortReason(signal));
    };

    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      },
    );
  });
}

export class RedisCacheService implements CacheService {
  private readonly inFlightLoads = new Map<string, CacheFlight<unknown>>();

  constructor(private readonly redisClient?: CacheRedisClient) {}

  private async getRedisClient(): Promise<CacheRedisClient> {
    if (this.redisClient) return this.redisClient;
    const { redis } = await import('../config/redis.js');
    return redis;
  }

  async get<T>(role: CacheRole, keyParts: string[]): Promise<T | null> {
    const key = `${namespaceFor(role)}${cacheKeyDigest(keyParts)}`;
    try {
      const raw = await (await this.getRedisClient()).get(key);
      if (!raw) return null;
      return JSON.parse(raw) as T;
    } catch (err) {
      logger.warn({ err, key, role }, 'Cache get failed');
      return null;
    }
  }

  async set<T>(role: CacheRole, keyParts: string[], value: T, ttlSeconds?: number): Promise<void> {
    const key = `${namespaceFor(role)}${cacheKeyDigest(keyParts)}`;
    const ttl = ttlSeconds ?? DEFAULT_TTL_SECONDS[role];
    try {
      await (await this.getRedisClient()).set(key, JSON.stringify(value), 'EX', ttl);
    } catch (err) {
      logger.warn({ err, key, role }, 'Cache set failed');
    }
  }

  async delete(role: CacheRole, keyParts: string[]): Promise<void> {
    const key = `${namespaceFor(role)}${cacheKeyDigest(keyParts)}`;
    try {
      await (await this.getRedisClient()).del(key);
    } catch (err) {
      logger.warn({ err, key, role }, 'Cache delete failed');
    }
  }

  async getOrSet<T>(
    role: CacheRole,
    keyParts: string[],
    loader: (sharedSignal: AbortSignal) => Promise<T>,
    callerSignal?: AbortSignal,
  ): Promise<T> {
    if (callerSignal?.aborted) throw abortReason(callerSignal);

    const cached = await withAbort(this.get<T>(role, keyParts), callerSignal);
    if (cached !== null) {
      logger.debug({ role }, 'Cache hit');
      return cached;
    }

    const flightKey = `${role}:${cacheKeyDigest(keyParts)}`;
    let flight = this.inFlightLoads.get(flightKey) as CacheFlight<T> | undefined;
    if (!flight || flight.abandoned) {
      flight = {
        controller: new AbortController(),
        promise: Promise.resolve(undefined as T),
        waiters: new Set(),
        abandoned: false,
        settled: false,
      };
      this.inFlightLoads.set(flightKey, flight);
      this.startFlight(flightKey, role, keyParts, flight, loader);
    }

    return this.waitForFlight(flight, flightKey, callerSignal);
  }

  private startFlight<T>(
    flightKey: string,
    role: CacheRole,
    keyParts: string[],
    flight: CacheFlight<T>,
    loader: (sharedSignal: AbortSignal) => Promise<T>,
  ): void {
    let removeAbortListener: () => void = () => {};
    const loaderAborted = new Promise<T>((_, reject) => {
      const rejectForAbort = (): void => reject(abortReason(flight.controller.signal));
      if (flight.controller.signal.aborted) {
        rejectForAbort();
        return;
      }
      flight.controller.signal.addEventListener('abort', rejectForAbort, { once: true });
      removeAbortListener = (): void =>
        flight.controller.signal.removeEventListener('abort', rejectForAbort);
    });

    // Defer loader execution until the registry entry and first waiter exist.
    const operation = Promise.resolve().then(() => loader(flight.controller.signal));
    flight.promise = Promise.race([operation, loaderAborted])
      .then(async (value) => {
        // Once the loader fulfills, the result is no longer cancelable. A
        // caller may stop waiting while the best-effort Redis write finishes.
        flight.settled = true;
        if (!flight.abandoned && flight.waiters.size > 0 && !flight.controller.signal.aborted) {
          await this.set(role, keyParts, value);
        }
        return value;
      })
      .finally(() => {
        flight.settled = true;
        removeAbortListener();
        if (this.inFlightLoads.get(flightKey) === flight) {
          this.inFlightLoads.delete(flightKey);
        }
      });
  }

  private waitForFlight<T>(
    flight: CacheFlight<T>,
    flightKey: string,
    callerSignal?: AbortSignal,
  ): Promise<T> {
    if (callerSignal?.aborted) return Promise.reject(abortReason(callerSignal));

    const waiter = Symbol('cache-waiter');
    flight.waiters.add(waiter);

    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const cleanup = (): void => {
        callerSignal?.removeEventListener('abort', onCallerAbort);
        flight.waiters.delete(waiter);
      };
      const onCallerAbort = (): void => {
        if (settled || !callerSignal) return;
        settled = true;
        cleanup();
        const reason = abortReason(callerSignal);
        reject(reason);

        if (flight.waiters.size === 0 && !flight.settled) {
          flight.abandoned = true;
          if (this.inFlightLoads.get(flightKey) === flight) {
            this.inFlightLoads.delete(flightKey);
          }
          flight.controller.abort(reason);
        }
      };

      callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
      flight.promise.then(
        (value) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(value);
        },
        (error: unknown) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(error);
        },
      );
    });
  }
}

export const cacheService: CacheService = new RedisCacheService();
