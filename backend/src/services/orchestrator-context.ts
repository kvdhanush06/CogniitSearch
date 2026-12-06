import type { CrawlJobResult, SearchJobRanked, SearchJobResult } from '../jobs/index.js';
import type { BuiltContext } from './search.types.js';
import { sourceCategory } from './search-filtering.js';

// Keep the answer payload within the model request limit.
const MAX_SOURCE_CHARS = 3000;

export function buildAnswerContext(
  query: string,
  searchResult: SearchJobResult,
  crawlResult: CrawlJobResult,
  contextLimit: number,
): BuiltContext {
  const rankedByUrl = new Map<string, SearchJobRanked>();
  for (const result of searchResult.ranked) rankedByUrl.set(result.url, result);

  const sources = crawlResult.pages
    .slice(0, contextLimit)
    .flatMap((page) => {
      const result = rankedByUrl.get(page.url);
      if (!result) return [];

      const fullContent = page.content || '';
      const content =
        fullContent.length > MAX_SOURCE_CHARS
          ? `${fullContent.slice(0, MAX_SOURCE_CHARS)}\n…[truncated]`
          : fullContent;

      return [
        {
          url: page.url,
          title: page.title,
          content,
          relevanceScore: result.finalScore ?? 0,
          publishedDate: result.publishedDate,
          sourceType: sourceCategory(page.url),
        },
      ];
    });

  const contextString = sources
    .map(
      (source, index) =>
        `[Source ${index + 1}]: ${source.title}\nURL: ${source.url}\n\n${source.content}\n---`,
    )
    .join('\n\n');

  return {
    query,
    retrievedAt: new Date().toISOString(),
    sources: sources.map((source) => ({
      url: source.url,
      title: source.title,
      content: source.content,
      relevanceScore: source.relevanceScore,
      domain: new URL(source.url).hostname,
      publishedDate: source.publishedDate,
      sourceType: source.sourceType,
    })),
    totalSources: sources.length,
    contextLength: contextString.length,
    metadata: {
      searchDuration: 0,
      crawlDuration: 0,
      rankingDuration: 0,
      totalDuration: 0,
    },
  };
}
