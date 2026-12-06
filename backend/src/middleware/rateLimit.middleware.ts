import type { Request, RequestHandler } from 'express';

import { env } from '../config/env.js';
import { redis } from '../config/redis.js';
import { logger } from '../config/logger.js';

const KEY_PREFIX = 'cogniit:rl:';
const INCREMENT_WINDOW_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return { count, redis.call('PTTL', KEYS[1]) }
`;

const CONSUME_TOKEN_SCRIPT = `
local capacity = tonumber(ARGV[1])
local refillPerHour = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local ttlSeconds = tonumber(ARGV[4])
local refillPerMs = refillPerHour / 3600000
local state = redis.call('GET', KEYS[1])
local tokens = capacity
local lastRefillMs = now

if state then
  local ok, bucket = pcall(cjson.decode, state)
  if ok then
    tokens = tonumber(bucket.tokens) or 0
    lastRefillMs = tonumber(bucket.lastRefillMs) or now
  else
    tokens = 0
  end
end

local elapsedMs = math.max(0, now - lastRefillMs)
tokens = math.min(capacity, tokens + elapsedMs * refillPerMs)

if tokens < 1 then
  redis.call('SET', KEYS[1], cjson.encode({ tokens = tokens, lastRefillMs = now }), 'EX', ttlSeconds)
  return { 0, math.ceil((1 - tokens) / refillPerMs / 1000) }
end

tokens = tokens - 1
redis.call('SET', KEYS[1], cjson.encode({ tokens = tokens, lastRefillMs = now }), 'EX', ttlSeconds)
return { 1, math.floor(tokens) }
`;

function identityFor(req: Request): string {
  if (req.user?.id) return `user:${req.user.id}`;
  // Express derives req.ip from the configured trust-proxy policy. Do not
  // trust a raw X-Forwarded-For header in application code.
  return `ip:${req.ip || req.socket.remoteAddress || 'unknown'}`;
}

export const rateLimit: RequestHandler = (req, res, next) => {
  const searchRequest =
    req.path === '/chat' || req.path === '/search' || req.path.startsWith('/search/');
  const windowMs = searchRequest ? env.RATE_LIMIT_SEARCH_WINDOW_MS : env.RATE_LIMIT_WINDOW_MS;
  const maxRequests = searchRequest
    ? env.RATE_LIMIT_SEARCH_MAX_REQUESTS
    : env.RATE_LIMIT_MAX_REQUESTS;
  const capacity = env.RATE_LIMIT_BUCKET_CAPACITY;
  const refillPerHour = env.RATE_LIMIT_REFILL_PER_HOUR;
  const identity = identityFor(req);
  const windowKey = `${KEY_PREFIX}window:${searchRequest ? 'search' : 'general'}:${identity}`;
  const bucketKey = `${KEY_PREFIX}bucket:${identity}`;

  void (async (): Promise<void> => {
    try {
      const now = Date.now();
      const [requestCount, windowTtlMs] = (await redis.eval(
        INCREMENT_WINDOW_SCRIPT,
        1,
        windowKey,
        windowMs,
      )) as [number, number];
      if (requestCount > maxRequests) {
        const retryAfter = Math.max(1, Math.ceil(windowTtlMs / 1000));
        res.setHeader('Retry-After', String(retryAfter));
        res.setHeader('X-RateLimit-Remaining', '0');
        res.status(429).json({
          success: false,
          error: {
            message: 'Rate limit exceeded. Try again shortly.',
            code: 'RATE_LIMITED',
            details: { retryAfterSeconds: retryAfter },
          },
        });
        return;
      }

      const [allowed, remaining] = (await redis.eval(
        CONSUME_TOKEN_SCRIPT,
        1,
        bucketKey,
        capacity,
        refillPerHour,
        now,
        2 * 60 * 60,
      )) as [number, number];
      if (allowed !== 1) {
        const retryAfter = Math.max(1, remaining);
        res.setHeader('Retry-After', String(retryAfter));
        res.setHeader('X-RateLimit-Remaining', '0');
        res.status(429).json({
          success: false,
          error: {
            message: 'Rate limit exceeded. Try again shortly.',
            code: 'RATE_LIMITED',
            details: { retryAfterSeconds: retryAfter },
          },
        });
        return;
      }

      res.setHeader('X-RateLimit-Remaining', String(remaining));
      next();
    } catch (err) {
      // Redis protects an expensive external-API operation. Failing open
      // during an outage can turn a Redis incident into an unbounded cost
      // incident, so reject the request instead.
      logger.error({ err }, 'Rate limit check failed; rejecting request');
      res.status(503).json({
        success: false,
        error: { message: 'Service temporarily unavailable', code: 'RATE_LIMIT_UNAVAILABLE' },
      });
    }
  })();
};
