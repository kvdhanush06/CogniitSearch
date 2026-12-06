import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { redis } from '../config/redis.js';

interface AdmissionRedisClient {
  eval(
    script: string,
    keyCount: number,
    key: string,
    ...args: Array<string | number>
  ): Promise<unknown>;
}

export interface ResearchAdmissionLease {
  release(): Promise<void>;
}

const ADMISSION_KEY = 'cogniit:research:admission';
const RESERVE_SCRIPT = `
local key = KEYS[1]
local token = ARGV[1]
local now = tonumber(ARGV[2])
local leaseMs = tonumber(ARGV[3])
local limit = tonumber(ARGV[4])
redis.call('ZREMRANGEBYSCORE', key, '-inf', now)
local active = redis.call('ZCARD', key)
if active >= limit then return 0 end
redis.call('ZADD', key, now + leaseMs, token)
redis.call('PEXPIRE', key, leaseMs)
return 1
`;
const RELEASE_SCRIPT = `
return redis.call('ZREM', KEYS[1], ARGV[1])
`;

export class ResearchAdmission {
  constructor(
    private readonly client: AdmissionRedisClient,
    private readonly maximumRuns: number,
    private readonly leaseMs: number,
  ) {}

  async reserve(): Promise<ResearchAdmissionLease | null> {
    const token = randomUUID();
    const reserved = await this.client.eval(
      RESERVE_SCRIPT,
      1,
      ADMISSION_KEY,
      token,
      Date.now(),
      this.leaseMs,
      this.maximumRuns,
    );
    if (Number(reserved) !== 1) return null;

    let released = false;
    return {
      release: async (): Promise<void> => {
        if (released) return;
        await this.client.eval(RELEASE_SCRIPT, 1, ADMISSION_KEY, token);
        released = true;
      },
    };
  }
}

export const researchAdmission = new ResearchAdmission(
  redis,
  env.RESEARCH_MAX_ADMITTED_RUNS,
  env.RESEARCH_ADMISSION_LEASE_SECONDS * 1000,
);
