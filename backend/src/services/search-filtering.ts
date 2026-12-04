import type { RankedResult, SearchPipelineConfig } from './search.types.js';
import { validatedPublicationTimestamp } from './publication-date.js';

const PAPER_HOSTS = ['arxiv.org', 'doi.org', 'pubmed.ncbi.nlm.nih.gov', 'ieee.org', 'acm.org'];
const NEWS_HOSTS = [
  'reuters.com',
  'apnews.com',
  'bbc.com',
  'bbc.co.uk',
  'theguardian.com',
  'npr.org',
];

export function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

export function sourceCategory(url: string): 'paper' | 'news' | 'docs' | 'web' {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (PAPER_HOSTS.some((domain) => hostMatches(host, domain))) return 'paper';
    if (NEWS_HOSTS.some((domain) => hostMatches(host, domain))) return 'news';
    if (/^(docs?|developer|developers)\./.test(host) || hostMatches(host, 'github.com'))
      return 'docs';
  } catch {
    return 'web';
  }
  return 'web';
}

function hasPdfPath(url: string): boolean {
  try {
    return /\.pdf$/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

function dateCutoff(freshness: SearchPipelineConfig['freshness']): number | undefined {
  const ageMs =
    freshness === 'day'
      ? 24 * 60 * 60 * 1000
      : freshness === 'week'
        ? 7 * 24 * 60 * 60 * 1000
        : freshness === 'month'
          ? 31 * 24 * 60 * 60 * 1000
          : undefined;
  return ageMs === undefined ? undefined : Date.now() - ageMs;
}

/** Apply only filters that can be evaluated from current provider metadata. */
export function filterSearchResults(
  results: RankedResult[],
  config: SearchPipelineConfig,
): RankedResult[] {
  const from = config.dateFrom ? new Date(config.dateFrom).getTime() : undefined;
  const to = config.dateTo ? new Date(config.dateTo).getTime() : undefined;
  const cutoff = dateCutoff(config.freshness);

  return results.filter((result) => {
    let host: string;
    try {
      host = new URL(result.url).hostname.toLowerCase();
    } catch {
      return false;
    }

    if (config.domain?.trim() && !hostMatches(host, config.domain.trim().toLowerCase()))
      return false;
    if (config.contentType === 'pdf' && !hasPdfPath(result.url)) return false;
    if (config.contentType === 'web' && hasPdfPath(result.url)) return false;
    if (config.sourceType && sourceCategory(result.url) !== config.sourceType) return false;

    if (from !== undefined || to !== undefined || cutoff !== undefined) {
      const published = validatedPublicationTimestamp(result.publishedDate);
      if (published === undefined) return false;
      if (from !== undefined && published < from) return false;
      if (to !== undefined && published > to + 24 * 60 * 60 * 1000 - 1) return false;
      if (cutoff !== undefined && published < cutoff) return false;
    }

    return true;
  });
}
