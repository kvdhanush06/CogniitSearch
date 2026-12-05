import { createHash } from 'node:crypto';
import type { Source } from './message.repository.js';

interface RpcError {
  message: string;
}

interface RpcResult {
  data: unknown;
  error: RpcError | null;
}

export interface ProvenanceRpcClient {
  rpc(name: string, args: Record<string, unknown>): Promise<RpcResult>;
}

function hash(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export class MessageProvenanceRepository {
  constructor(private readonly client?: ProvenanceRpcClient) {}

  async persistForMessage(
    userId: string,
    messageId: string,
    sources: Source[],
    signal?: AbortSignal,
    ensureWithinDeadline?: () => void,
  ): Promise<number> {
    signal?.throwIfAborted();
    if (sources.length === 0) return 0;
    if (sources.length > 50) throw new Error('Provenance source count exceeds the limit');

    let claimCount = 0;
    const normalizedSources = sources.map((source, index) => {
      if (!isHttpUrl(source.url) || !source.title.trim() || source.title.length > 1000) {
        throw new Error('Provenance source metadata is invalid');
      }
      if (!source.retrievedAt || !Number.isFinite(Date.parse(source.retrievedAt))) {
        throw new Error('Provenance retrieval timestamp is invalid');
      }
      if (!source.sourceContentHash || !/^[a-f0-9]{64}$/.test(source.sourceContentHash)) {
        throw new Error('Provenance source context hash is invalid');
      }
      if (
        !Number.isInteger(source.sourceContentLength) ||
        (source.sourceContentLength ?? -1) < 0 ||
        (source.sourceContentLength ?? 100001) > 100000
      ) {
        throw new Error('Provenance source context length is invalid');
      }
      if (source.extractorVersion !== 'bounded-context-v1') {
        throw new Error('Provenance extractor version is invalid');
      }

      const claimEvidence = source.claimEvidence ?? [];
      if (claimEvidence.length > 50) throw new Error('Provenance claim count exceeds the limit');
      claimCount += claimEvidence.length;
      const normalizedClaimEvidence = claimEvidence.map((match) => {
        const validOffsets =
          Number.isInteger(match.startOffset) &&
          Number.isInteger(match.endOffset) &&
          match.startOffset >= 0 &&
          match.endOffset <= source.sourceContentLength! &&
          match.endOffset - match.startOffset === match.evidence.length;
        if (
          !match.claim.trim() ||
          match.claim.length > 4000 ||
          !match.evidence.trim() ||
          match.evidence.length > 500 ||
          !validOffsets
        ) {
          throw new Error('Provenance evidence locator is invalid');
        }
        return {
          claim: match.claim,
          claimHash: hash(match.claim),
          evidence: match.evidence,
          evidenceLength: match.evidence.length,
          evidenceHash: hash(match.evidence),
          startOffset: match.startOffset,
          endOffset: match.endOffset,
        };
      });

      return {
        sourceIndex: index + 1,
        sourceUrl: source.url,
        canonicalUrl: source.canonicalUrl ?? null,
        finalUrl: null,
        title: source.title,
        domain: source.domain ?? null,
        sourceKind: normalizeSourceKind(source.sourceKind),
        retrievedAt: new Date(source.retrievedAt).toISOString(),
        publishedDate: source.publishedDate ?? null,
        contentHash: source.sourceContentHash,
        contextLength: source.sourceContentLength,
        extractorVersion: source.extractorVersion,
        claimEvidence: normalizedClaimEvidence,
      };
    });

    if (claimCount > 200) throw new Error('Provenance total claim count exceeds the limit');

    const client = this.client ?? (await defaultRpcClient());
    signal?.throwIfAborted();
    ensureWithinDeadline?.();
    const { data, error } = await client.rpc('persist_message_provenance', {
      p_user_id: userId,
      p_message_id: messageId,
      p_sources: normalizedSources,
    });
    if (error)
      throw new Error(`MessageProvenanceRepository.persistForMessage failed: ${error.message}`);

    const persisted = typeof data === 'number' ? data : Number(data ?? 0);
    if (!Number.isInteger(persisted) || persisted < 0 || persisted > claimCount) {
      throw new Error('MessageProvenanceRepository.persistForMessage returned an invalid count');
    }
    return persisted;
  }
}

async function defaultRpcClient(): Promise<ProvenanceRpcClient> {
  const { supabaseAdmin } = await import('../db/client.js');
  return supabaseAdmin as unknown as ProvenanceRpcClient;
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

function normalizeSourceKind(value: string | undefined): 'paper' | 'news' | 'docs' | 'web' {
  if (value === 'paper' || value === 'news' || value === 'docs') return value;
  return 'web';
}

export const messageProvenanceRepository = new MessageProvenanceRepository();
