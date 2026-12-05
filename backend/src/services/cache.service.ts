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
   * Read-through: returns the cached value if present, otherwise calls
   * `loader()`, stores its result, and returns it. `loader` is only
   * invoked on miss.
   */
  getOrSet<T>(role: CacheRole, keyParts: string[], loader: () => Promise<T>): Promise<T>;
}

interface CacheRedisClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, expiryMode: 'EX', ttlSeconds: number): Promise<unknown>;
  del(key: string): Promise<unknown>;
}

export class RedisCacheService implements CacheService {
  private readonly inFlightLoads = new Map<string, Promise<unknown>>();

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

  async getOrSet<T>(role: CacheRole, keyParts: string[], loader: () => Promise<T>): Promise<T> {
    const cached = await this.get<T>(role, keyParts);
    if (cached !== null) {
      logger.debug({ role }, 'Cache hit');
      return cached;
    }

    const flightKey = `${role}:${cacheKeyDigest(keyParts)}`;
    const current = this.inFlightLoads.get(flightKey);
    if (current) return current as Promise<T>;

    // Defer loader execution until after the promise is registered so even
    // synchronous loader work cannot race a second caller in this process.
    const pending = Promise.resolve()
      .then(loader)
      .then(async (value) => {
        await this.set(role, keyParts, value);
        return value;
      });
    this.inFlightLoads.set(flightKey, pending);

    try {
      return (await pending) as T;
    } finally {
      if (this.inFlightLoads.get(flightKey) === pending) {
        this.inFlightLoads.delete(flightKey);
      }
    }
  }
}

export const cacheService: CacheService = new RedisCacheService();
