import { logger } from '../config/logger.js';
import { tinyfishSearchClient } from '../integrations/tinyfish/search.client.js';
import { TinyfishSearchError } from '../integrations/tinyfish/search.client.js';
import { rankingService, type CrawledContentForRanking } from './ranking.service.js';
import { retrievalService } from './retrieval.service.js';
import { cacheService } from './cache.service.js';
import type {
  RankedResult,
  CrawledPage,
  BuiltContext,
  SearchPipelineConfig,
} from './search.types.js';
import { DEFAULT_PIPELINE_CONFIG, MODE_PRESETS, SearchMode } from './search.types.js';
import type {
  TinyfishSearchParams,
  TinyfishSearchResult,
} from '../integrations/tinyfish/search.types.js';
import { filterSearchResults, hostMatches } from './search-filtering.js';
import { deduplicateSearchResults } from './search-deduplication.js';
import { mergePlannedResults, planResearchQueries } from './query-planner.js';

export interface SearchPipelineResult {
  query: string;
  rankedResults: RankedResult[];
  crawledPages: Map<string, CrawledPage>;
  context: BuiltContext;
  metadata: {
    totalResults: number;
    searchDuration: number;
    rankingDuration: number;
    crawlDuration: number;
    contextBuildDuration: number;
    totalDuration: number;
    config: SearchPipelineConfig;
  };
}

interface SearchExecutionResult {
  searchResults: TinyfishSearchResult[];
  duration: number;
  fromCache: boolean;
}

interface RankingExecutionResult {
  rankedResults: RankedResult[];
  duration: number;
}

interface CrawlExecutionResult {
  crawledPages: Map<string, CrawledPage>;
  crawlResponses: Map<string, CrawledContentForRanking>;
  duration: number;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Research cancelled', 'AbortError');
}

export class SearchService {
  /** Run bounded query branches concurrently, then merge evidence without allowing one branch to dominate. */
  async executePlannedPipeline(
    query: string,
    userId: string,
    config: Partial<SearchPipelineConfig> = {},
    mode?: SearchMode,
    planningQuery = query,
    signal?: AbortSignal,
  ): Promise<SearchPipelineResult> {
    throwIfAborted(signal);
    const startedAt = Date.now();
    const plan = planResearchQueries(planningQuery, query);
    logger.info(
      { intent: plan.intent, queryCount: plan.queries.length },
      'Research query plan created',
    );
    const branches = await Promise.allSettled(
      plan.queries.map((plannedQuery) =>
        this.executePipeline(plannedQuery, userId, config, mode, signal),
      ),
    );
    const successful = branches.flatMap((branch) =>
      branch.status === 'fulfilled' ? [branch.value] : [],
    );
    const failed = branches.length - successful.length;
    if (failed > 0) {
      logger.warn(
        { intent: plan.intent, failedBranches: failed, successfulBranches: successful.length },
        'Some planned search branches failed; continuing with available results',
      );
    }
    if (successful.length === 0) throw new Error('All planned search branches failed');

    const rankedResults = mergePlannedResults(
      successful.map((branch) => branch.rankedResults),
    ).slice(0, successful[0]?.metadata.config.maxSearchResults ?? 20);
    const contextSources = mergePlannedResults(
      successful.map((branch) => branch.context.sources),
    ).slice(0, successful[0]?.metadata.config.maxContextSources ?? 5);
    const crawled = mergePlannedResults(
      successful.map((branch) => [...branch.crawledPages.values()]),
    );
    const metadata = {
      totalResults: successful.reduce((total, branch) => total + branch.metadata.totalResults, 0),
      searchDuration: Math.max(...successful.map((branch) => branch.metadata.searchDuration)),
      rankingDuration: Math.max(...successful.map((branch) => branch.metadata.rankingDuration)),
      crawlDuration: Math.max(...successful.map((branch) => branch.metadata.crawlDuration)),
      contextBuildDuration: Math.max(
        ...successful.map((branch) => branch.metadata.contextBuildDuration),
      ),
      totalDuration: Date.now() - startedAt,
      config: successful[0]!.metadata.config,
    };
    const context: BuiltContext = {
      query,
      retrievedAt: new Date().toISOString(),
      sources: contextSources,
      totalSources: contextSources.length,
      contextLength: contextSources.reduce((total, source) => total + source.content.length, 0),
      metadata: {
        searchDuration: metadata.searchDuration,
        rankingDuration: metadata.rankingDuration,
        crawlDuration: metadata.crawlDuration,
        totalDuration: metadata.totalDuration,
      },
    };
    return {
      query,
      rankedResults,
      crawledPages: new Map(crawled.map((page) => [page.url, page])),
      context,
      metadata,
    };
  }

  /** Execute the complete search pipeline: Search → Rank → Crawl → Build Context */
  async executePipeline(
    query: string,
    _userId: string,
    config: Partial<SearchPipelineConfig> = {},
    mode?: SearchMode,
    signal?: AbortSignal,
  ): Promise<SearchPipelineResult> {
    throwIfAborted(signal);
    const totalStartTime = Date.now();
    const modePreset = mode ? (MODE_PRESETS[mode] ?? {}) : {};
    const pipelineConfig = { ...DEFAULT_PIPELINE_CONFIG, ...modePreset, ...config };

    logger.info(
      {
        queryLength: query.length,
        config: pipelineConfig,
      },
      'Search pipeline started',
    );

    // Step 1: Execute search
    const { searchResults, duration: searchDuration } = await this.executeSearch(
      query,
      pipelineConfig,
      signal,
    );
    throwIfAborted(signal);

    const uniqueSearchResults = deduplicateSearchResults(searchResults);
    logger.debug(
      {
        resultCount: searchResults.length,
        duplicateCount: searchResults.length - uniqueSearchResults.length,
      },
      'Duplicate search results removed before ranking',
    );
    if (uniqueSearchResults.length === 0) {
      logger.warn({ queryLength: query.length }, 'No search results found');
      return this.buildEmptyResult(query, pipelineConfig, totalStartTime);
    }

    // Step 2: Rank results
    const { rankedResults: initiallyRankedResults, duration: rankingDuration } =
      this.executeRanking(uniqueSearchResults, query, pipelineConfig);
    const rankedResults = filterSearchResults(initiallyRankedResults, pipelineConfig);

    // Step 3: Crawl top pages (if enabled)
    let crawledPages = new Map<string, CrawledPage>();
    let crawlDuration = 0;

    if (pipelineConfig.enableCrawl && rankedResults.length > 0) {
      const crawlResult = await this.executeCrawl(rankedResults, pipelineConfig, signal);
      throwIfAborted(signal);
      crawledPages = crawlResult.crawledPages;
      crawlDuration = crawlResult.duration;

      // Enhance rankings with crawl data
      const enhancedRankings = rankingService.enhanceWithCrawlData(
        rankedResults,
        crawlResult.crawlResponses,
      );

      // Re-sort after enhancement
      enhancedRankings.sort((a, b) => b.finalScore - a.finalScore);
      rankedResults.length = 0;
      rankedResults.push(...enhancedRankings);
    }

    // Step 4: Build context
    const { context, duration: contextBuildDuration } = this.executeContextBuild(
      query,
      crawledPages,
      rankedResults,
      pipelineConfig,
    );

    const totalDuration = Date.now() - totalStartTime;

    const result: SearchPipelineResult = {
      query,
      rankedResults,
      crawledPages,
      context,
      metadata: {
        totalResults: searchResults.length,
        searchDuration,
        rankingDuration,
        crawlDuration,
        contextBuildDuration,
        totalDuration,
        config: pipelineConfig,
      },
    };

    logger.info(
      {
        totalDuration,
        resultCount: rankedResults.length,
        crawledCount: crawledPages.size,
        contextSources: context.sources.length,
      },
      'Search pipeline completed',
    );

    return result;
  }

  /** Step 1: Execute search via Tinyfish (with search-cache). */
  private async executeSearch(
    query: string,
    config: SearchPipelineConfig,
    signal?: AbortSignal,
  ): Promise<SearchExecutionResult> {
    const startTime = Date.now();
    const providerQuery = config.domain ? `${query} site:${config.domain}` : query;
    const cacheKey = [
      providerQuery.trim().toLowerCase(),
      String(config.maxSearchResults),
      config.language,
      config.region ?? config.country,
      config.freshness,
      config.dateFrom,
      config.dateTo,
      config.contentType,
      config.sourceType,
    ].filter((part): part is string => typeof part === 'string');

    try {
      const response = await cacheService.getOrSet(
        'search',
        cacheKey,
        async (loaderSignal) => {
          const params: TinyfishSearchParams = {
            query: providerQuery,
            maxResults: config.maxSearchResults,
            language: config.language,
            region: config.region ?? config.country,
          };
          return tinyfishSearchClient.search(params, loaderSignal);
        },
        signal,
      );

      const duration = Date.now() - startTime;
      logger.debug(
        {
          queryLength: query.length,
          resultCount: response.results.length,
          totalResults: response.totalResults,
          duration,
        },
        'Search completed',
      );

      return { searchResults: response.results, duration, fromCache: false };
    } catch (error) {
      const duration = Date.now() - startTime;
      const errorMessage =
        error instanceof TinyfishSearchError ? error.message : 'Unknown search error';

      logger.error(
        {
          queryLength: query.length,
          error: errorMessage,
          status: (error as TinyfishSearchError).status,
          duration,
        },
        'Search failed',
      );

      throw error;
    }
  }

  /** Step 2: Rank search results */
  private executeRanking(
    searchResults: TinyfishSearchResult[],
    query: string,
    config: SearchPipelineConfig,
  ): RankingExecutionResult {
    const startTime = Date.now();

    const scored = rankingService.rankSearchResults(searchResults, query, {
      relevance: config.relevanceWeight,
      quality: config.qualityWeight,
      freshness: config.freshnessWeight,
    });

    const rankedResults = scored.map((result) => {
      let resultHost = result.domain.toLowerCase();
      try {
        resultHost = new URL(result.url).hostname.toLowerCase();
      } catch {
        // Keep the provider's host fallback for the public ranking only.
      }
      const matchedBoost = Object.entries(config.domainBoosts).find(([domain]) =>
        hostMatches(resultHost, domain.toLowerCase()),
      )?.[1];
      return matchedBoost
        ? { ...result, finalScore: Math.min(1, result.finalScore * matchedBoost) }
        : result;
    });

    // Filter by minimum score
    const filteredResults = rankingService.filterByMinScore(
      rankedResults,
      config.minRelevanceScore,
    );

    const duration = Date.now() - startTime;
    logger.debug(
      {
        originalCount: searchResults.length,
        rankedCount: rankedResults.length,
        filteredCount: filteredResults.length,
        duration,
      },
      'Ranking completed',
    );

    return {
      rankedResults: filteredResults,
      duration,
    };
  }

  /** Step 3: Crawl top-ranked pages */
  private async executeCrawl(
    rankedResults: RankedResult[],
    config: SearchPipelineConfig,
    signal?: AbortSignal,
  ): Promise<CrawlExecutionResult> {
    const startTime = Date.now();

    // Crawl pages
    const crawledPages = await retrievalService.crawlPages(
      rankedResults,
      config.maxCrawlPages,
      signal,
    );

    // Build crawl responses map for ranking enhancement
    const crawlResponses = new Map<string, CrawledContentForRanking>();
    for (const [url, page] of crawledPages) {
      crawlResponses.set(url, {
        content: page.content,
        metadata: page.metadata,
      });
    }

    const duration = Date.now() - startTime;
    logger.debug(
      {
        pagesToCrawl: Math.min(rankedResults.length, config.maxCrawlPages),
        crawledCount: crawledPages.size,
        duration,
      },
      'Crawl completed',
    );

    return {
      crawledPages,
      crawlResponses,
      duration,
    };
  }

  /** Step 4: Build context from crawled pages */
  private executeContextBuild(
    query: string,
    crawledPages: Map<string, CrawledPage>,
    rankedResults: RankedResult[],
    config: SearchPipelineConfig,
  ): { context: BuiltContext; duration: number } {
    const startTime = Date.now();

    const { context, sources } = retrievalService.buildContext(
      crawledPages,
      rankedResults,
      config.maxContextSources,
    );

    const duration = Date.now() - startTime;

    const builtContext: BuiltContext = {
      query,
      retrievedAt: new Date().toISOString(),
      sources,
      totalSources: sources.length,
      contextLength: context.length,
      metadata: {
        searchDuration: 0, // Will be set by caller
        crawlDuration: 0, // Will be set by caller
        rankingDuration: 0, // Will be set by caller
        totalDuration: 0, // Will be set by caller
      },
    };

    logger.debug(
      {
        sourceCount: sources.length,
        contextLength: context.length,
        duration,
      },
      'Context build completed',
    );

    return {
      context: builtContext,
      duration,
    };
  }

  /** Build empty result when no search results found */
  private buildEmptyResult(
    query: string,
    config: SearchPipelineConfig,
    startTime: number,
  ): SearchPipelineResult {
    const totalDuration = Date.now() - startTime;

    return {
      query,
      rankedResults: [],
      crawledPages: new Map(),
      context: {
        query,
        sources: [],
        totalSources: 0,
        contextLength: 0,
        metadata: {
          searchDuration: 0,
          crawlDuration: 0,
          rankingDuration: 0,
          totalDuration,
        },
      },
      metadata: {
        totalResults: 0,
        searchDuration: 0,
        rankingDuration: 0,
        crawlDuration: 0,
        contextBuildDuration: 0,
        totalDuration,
        config,
      },
    };
  }
}

export const searchService = new SearchService();
