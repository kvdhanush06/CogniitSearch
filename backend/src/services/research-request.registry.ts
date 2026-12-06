import { createHash, randomUUID } from 'node:crypto';

export type ResearchRequestStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface ResearchRequestRecord {
  requestId: string;
  claimToken: string;
  status: ResearchRequestStatus;
  conversationId?: string;
  messageId?: string;
  answerJobId?: string;
}

export interface ResearchRequestHandle {
  key: string;
  claimToken: string;
}

interface RegistryRedisClient {
  set(
    key: string,
    value: string,
    expiryMode: 'EX',
    seconds: number,
    condition?: 'NX',
  ): Promise<'OK' | null>;
  get(key: string): Promise<string | null>;
  eval(
    script: string,
    keyCount: number,
    key: string,
    ...args: Array<string | number>
  ): Promise<unknown>;
}

const ACTIVE_TTL_SECONDS = 30 * 60;
const TERMINAL_TTL_SECONDS = 24 * 60 * 60;
const UPDATE_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local current = cjson.decode(raw)
if current.claimToken ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
return 1
`;
const RELEASE_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local current = cjson.decode(raw)
if current.claimToken ~= ARGV[1] then return 0 end
return redis.call('DEL', KEYS[1])
`;

export function researchRequestKey(
  userId: string,
  conversationId: string | undefined,
  requestId: string,
): string {
  const scope = JSON.stringify([userId, conversationId ?? null, requestId]);
  const digest = createHash('sha256').update(scope).digest('hex');
  return `cogniit:research:request:${digest}`;
}

function decodeRecord(value: string): ResearchRequestRecord {
  const record: unknown = JSON.parse(value);
  if (
    !record ||
    typeof record !== 'object' ||
    !('requestId' in record) ||
    typeof record.requestId !== 'string' ||
    !('claimToken' in record) ||
    typeof record.claimToken !== 'string' ||
    !('status' in record) ||
    !['running', 'completed', 'failed', 'cancelled'].includes(String(record.status))
  ) {
    throw new Error('Invalid research request reservation record');
  }
  return record as ResearchRequestRecord;
}

export class ResearchRequestRegistry {
  constructor(private readonly client: RegistryRedisClient) {}

  async reserve(
    userId: string,
    requestId: string,
    conversationId: string | undefined,
  ): Promise<
    | { claimed: true; handle: ResearchRequestHandle }
    | { claimed: false; record: ResearchRequestRecord | null }
  > {
    const key = researchRequestKey(userId, conversationId, requestId);
    const claimToken = randomUUID();
    const initial: ResearchRequestRecord = {
      requestId,
      claimToken,
      status: 'running',
      ...(conversationId ? { conversationId } : {}),
    };
    const result = await this.client.set(
      key,
      JSON.stringify(initial),
      'EX',
      ACTIVE_TTL_SECONDS,
      'NX',
    );
    if (result === 'OK') return { claimed: true, handle: { key, claimToken } };

    const existing = await this.client.get(key);
    return { claimed: false, record: existing ? decodeRecord(existing) : null };
  }

  linkMessage(
    handle: ResearchRequestHandle,
    conversationId: string,
    messageId: string,
  ): Promise<void> {
    return this.update(handle, { conversationId, messageId }, ACTIVE_TTL_SECONDS);
  }

  linkAnswerJob(handle: ResearchRequestHandle, answerJobId: string): Promise<void> {
    return this.update(handle, { answerJobId }, ACTIVE_TTL_SECONDS);
  }

  finish(
    handle: ResearchRequestHandle,
    status: Exclude<ResearchRequestStatus, 'running'>,
  ): Promise<void> {
    return this.update(handle, { status }, TERMINAL_TTL_SECONDS);
  }

  async release(handle: ResearchRequestHandle): Promise<void> {
    const result = await this.client.eval(RELEASE_SCRIPT, 1, handle.key, handle.claimToken);
    if (Number(result) !== 1) throw new Error('Research request reservation could not be released');
  }

  private async update(
    handle: ResearchRequestHandle,
    patch: Partial<ResearchRequestRecord>,
    ttlSeconds: number,
  ): Promise<void> {
    const raw = await this.client.get(handle.key);
    if (!raw) throw new Error('Research request reservation expired before update');
    const record = decodeRecord(raw);
    if (record.claimToken !== handle.claimToken)
      throw new Error('Research request reservation is no longer owned by this run');

    const result = await this.client.eval(
      UPDATE_SCRIPT,
      1,
      handle.key,
      handle.claimToken,
      JSON.stringify({ ...record, ...patch }),
      ttlSeconds,
    );
    if (Number(result) !== 1) throw new Error('Research request reservation could not be updated');
  }
}
