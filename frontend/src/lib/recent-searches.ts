export interface RecentSearchRecord {
  id: string;
  query: string;
  updated_at: string;
}

export function getRecentSearchSuggestions(
  conversations: readonly RecentSearchRecord[],
  input: string,
  limit = 5,
): RecentSearchRecord[] {
  if (!Number.isFinite(limit) || limit <= 0) return [];

  const normalizedInput = input.trim().toLowerCase();
  const seen = new Set<string>();
  const suggestions: RecentSearchRecord[] = [];

  const newestFirst = [...conversations].sort((left, right) => {
    const leftTime = Date.parse(left.updated_at);
    const rightTime = Date.parse(right.updated_at);
    return (
      (Number.isFinite(rightTime) ? rightTime : 0) - (Number.isFinite(leftTime) ? leftTime : 0)
    );
  });

  for (const conversation of newestFirst) {
    const query = conversation.query.trim();
    const normalizedQuery = query.toLowerCase();
    if (!normalizedQuery || seen.has(normalizedQuery)) continue;
    if (normalizedInput && !normalizedQuery.includes(normalizedInput)) continue;

    seen.add(normalizedQuery);
    suggestions.push({ ...conversation, query });
    if (suggestions.length >= Math.floor(limit)) break;
  }

  return suggestions;
}
