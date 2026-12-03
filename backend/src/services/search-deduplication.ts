import type { TinyfishSearchResult } from '../integrations/tinyfish/search.types.js';

const TRACKING_PARAMETERS = /^(utm_[^=]*|gclid|dclid|fbclid|msclkid|mc_cid|mc_eid|ref_src)$/i;

export function canonicalizeSearchUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
      return null;
    }
    url.hash = '';
    url.hostname = url.hostname.toLowerCase();
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAMETERS.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
    return url.toString();
  } catch {
    return null;
  }
}

export function deduplicateSearchResults(results: TinyfishSearchResult[]): TinyfishSearchResult[] {
  const unique = new Map<string, TinyfishSearchResult>();
  for (const result of results) {
    const canonical = canonicalizeSearchUrl(result.url);
    if (!canonical) continue;
    const existing = unique.get(canonical);
    if (
      !existing ||
      result.score > existing.score ||
      (result.score === existing.score && result.snippet.length > existing.snippet.length)
    ) {
      unique.set(canonical, { ...result, url: canonical });
    }
  }
  return [...unique.values()];
}
