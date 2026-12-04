import { createHash } from 'node:crypto';

export function cacheKeyDigest(parts: string[]): string {
  return createHash('sha256').update(JSON.stringify(parts), 'utf8').digest('hex').slice(0, 32);
}
