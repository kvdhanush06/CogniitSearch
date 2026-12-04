/** Return a publication timestamp only when it is parseable, calendar-valid, and not future-dated. */
export function validatedPublicationTimestamp(
  value: string | undefined,
  now = Date.now(),
): number | undefined {
  if (!value) return undefined;

  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || timestamp > now) return undefined;

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(timestamp);
    if (parsed.toISOString().slice(0, 10) !== value) return undefined;
  }

  return timestamp;
}
