import type { Request, Response, NextFunction } from 'express';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { redis } from '../config/redis.js';
import { getUserFromToken, type SessionUser } from '../integrations/supabase/auth.client.js';

const SESSION_VERIFY_RATE_LIMIT_KEY = 'cogniit:session-verify:';
const INCREMENT_SESSION_VERIFY_COUNT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return count
`;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
      sessionToken?: string;
    }
  }
}

export async function loadSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const token = req.cookies?.[env.SESSION_COOKIE_NAME] as string | undefined;
    if (!token) {
      next();
      return;
    }

    let verificationCount: number;
    try {
      verificationCount = Number(
        await redis.eval(
          INCREMENT_SESSION_VERIFY_COUNT,
          1,
          `${SESSION_VERIFY_RATE_LIMIT_KEY}${req.ip || req.socket.remoteAddress || 'unknown'}`,
          env.SESSION_VERIFY_WINDOW_MS,
        ),
      );
    } catch (err) {
      logger.error({ err }, 'Session verification rate limit unavailable');
      res.status(503).json({
        success: false,
        error: { message: 'Service temporarily unavailable', code: 'RATE_LIMIT_UNAVAILABLE' },
      });
      return;
    }

    if (verificationCount > env.SESSION_VERIFY_MAX_REQUESTS) {
      res.setHeader('Retry-After', String(Math.ceil(env.SESSION_VERIFY_WINDOW_MS / 1000)));
      res.status(429).json({
        success: false,
        error: { message: 'Too many session checks. Try again shortly.', code: 'RATE_LIMITED' },
      });
      return;
    }

    const user = await getUserFromToken(token);
    if (!user) {
      res.clearCookie(env.SESSION_COOKIE_NAME, {
        httpOnly: true,
        secure: env.COOKIE_SECURE,
        sameSite: env.COOKIE_SAMESITE,
        domain: env.COOKIE_DOMAIN || undefined,
      });
      next();
      return;
    }

    req.user = user;
    req.sessionToken = token;
    next();
  } catch (err) {
    logger.debug({ err }, 'Session verification failed');
    res.clearCookie(env.SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: env.COOKIE_SECURE,
      sameSite: env.COOKIE_SAMESITE,
      domain: env.COOKIE_DOMAIN || undefined,
    });
    next();
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function validateRequestOrigin(req: Request, res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  const origin = req.get('origin');
  const hasSessionCookie = Boolean(req.cookies?.[env.SESSION_COOKIE_NAME]);
  let isTrustedOrigin = false;

  if (origin) {
    try {
      isTrustedOrigin = new URL(origin).origin === new URL(env.CORS_ORIGIN).origin;
    } catch {
      isTrustedOrigin = false;
    }
  }

  if (!isTrustedOrigin && (origin || hasSessionCookie)) {
    res.status(403).json({
      success: false,
      error: { message: 'Request origin is not allowed', code: 'CSRF_ORIGIN_INVALID' },
    });
    return;
  }

  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({
      success: false,
      error: {
        message: 'Authentication required',
        code: 'UNAUTHENTICATED',
      },
    });
    return;
  }
  next();
}
