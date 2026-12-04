export type PublicationFreshness = 'current' | 'stale' | 'unknown';

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_AFTER_DAYS = 365;

export function classifyPublicationFreshness(
  publishedDate: string | undefined,
  now: Date = new Date(),
): PublicationFreshness {
  if (!publishedDate) return 'unknown';

  const parsed = new Date(publishedDate);
  if (!Number.isFinite(parsed.getTime()) || parsed.getTime() > now.getTime()) return 'unknown';

  if (
    /^\d{4}-\d{2}-\d{2}$/.test(publishedDate) &&
    parsed.toISOString().slice(0, 10) !== publishedDate
  ) {
    return 'unknown';
  }

  return now.getTime() - parsed.getTime() > STALE_AFTER_DAYS * DAY_MS ? 'stale' : 'current';
}
