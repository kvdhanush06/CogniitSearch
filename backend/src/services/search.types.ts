// Ranked search result with relevance score
export interface RankedResult {
  url: string;
  title: string;
  snippet: string;
  domain: string;
  favicon?: string;
  publishedDate?: string;

  // Scoring
  searchScore: number; // Original search API score
  relevanceScore: number; // Query relevance score
  qualityScore: number; // Content quality score
  freshnessScore: number; // Recency score
  finalScore: number; // Weighted composite score

  // Metadata
  wordCount?: number;
  hasContent: boolean;
}

// Crawl result with extracted content
export interface CrawledPage {
  url: string;
  title: string;
  content: string;
  markdown: string;
  metadata: {
    description?: string;
    author?: string;
    publishedDate?: string;
    siteName?: string;
    ogImage?: string;
    wordCount: number;
  };
  links: Array<{
    url: string;
    text: string;
    type: 'internal' | 'external';
  }>;
}

// Context builder output for LLM
export interface BuiltContext {
  query: string;
  /** UTC timestamp when this bounded extracted context was assembled. */
  retrievedAt?: string;
  sources: Array<{
    url: string;
    title: string;
    content: string;
    relevanceScore: number;
    domain?: string;
    publishedDate?: string;
    sourceType?: 'paper' | 'news' | 'docs' | 'web';
  }>;
  totalSources: number;
  contextLength: number;
  metadata: {
    searchDuration: number;
    crawlDuration: number;
    rankingDuration: number;
    totalDuration: number;
  };
}

// Search pipeline configuration with filters
export interface SearchPipelineConfig {
  domainBoosts: Record<string, number>;
  maxSearchResults: number;
  maxCrawlPages: number;
  maxContextSources: number;
  minRelevanceScore: number;
  enableCrawl: boolean;
  enableRanking: boolean;
  freshnessWeight: number;
  relevanceWeight: number;
  qualityWeight: number;
  /** Date range filters for search results */
  dateFrom?: string;
  dateTo?: string;
  /** Domain filtering (e.g., 'github.com', 'arxiv.org') */
  domain?: string;
  /** Source type filter (article, paper, news, blog, etc.) */
  sourceType?: string;
  /** Language filter (ISO 639-1 code, e.g., 'en', 'fr', 'de') */
  language?: string;
  /** Content type filter (web, pdf, article, paper, news, etc.) */
  contentType?: string;
  /** Country/region filter (ISO 3166-1 alpha-2, e.g., 'US', 'GB', 'DE') */
  country?: string;
  /** Provider language and region preferences */
  region?: string;
  /** Apply a local publication-date constraint only when source dates exist */
  freshness?: 'day' | 'week' | 'month' | 'none';
}

// Default configuration with filters
export const DEFAULT_PIPELINE_CONFIG: SearchPipelineConfig = {
  domainBoosts: {},
  maxSearchResults: 10,
  maxCrawlPages: 5,
  maxContextSources: 5,
  minRelevanceScore: 0.3,
  enableCrawl: true,
  enableRanking: true,
  freshnessWeight: 0.2,
  relevanceWeight: 0.5,
  qualityWeight: 0.3,
  /** Date range filters default to undefined (no filtering) */
  dateFrom: undefined,
  dateTo: undefined,
  /** Domain filtering default to no restriction */
  domain: undefined,
  /** Source type filtering default to no restriction */
  sourceType: undefined,
  /** Language filtering default to no restriction */
  language: undefined,
  /** Content type filtering default to no restriction */
  contentType: undefined,
  /** Country filtering default to no restriction */
  country: undefined,
  region: undefined,
  freshness: 'none',
};

// Search modes that meaningfully change retrieval strategy, source preferences, depth, answer format, and citation expectations
export const SearchMode = {
  Quick: 'quick',
  Deep: 'deep',
  Technical: 'technical',
  Academic: 'academic',
  News: 'news',
  Developer: 'developer',
  Compare: 'compare',
} as const;
export type SearchMode = (typeof SearchMode)[keyof typeof SearchMode];

// Mode presets that define pipeline configuration per search mode
export const MODE_PRESETS: Record<SearchMode, Partial<SearchPipelineConfig>> = {
  [SearchMode.Quick]: {
    maxSearchResults: 5,
    maxCrawlPages: 1,
    maxContextSources: 3,
    minRelevanceScore: 0.5,
    enableCrawl: true,
    freshnessWeight: 0.1,
    relevanceWeight: 0.8,
    qualityWeight: 0.1,
  },
  [SearchMode.Deep]: {
    maxSearchResults: 20,
    maxCrawlPages: 10,
    maxContextSources: 10,
    minRelevanceScore: 0.3,
    enableCrawl: true,
    freshnessWeight: 0.3,
    relevanceWeight: 0.3,
    qualityWeight: 0.4,
  },
  [SearchMode.Technical]: {
    maxSearchResults: 15,
    maxCrawlPages: 8,
    maxContextSources: 5,
    minRelevanceScore: 0.4,
    enableCrawl: true,
    freshnessWeight: 0.1,
    relevanceWeight: 0.4,
    qualityWeight: 0.5,
    domainBoosts: { 'github.com': 1.5, 'docs.microsoft.com': 1.4, 'npmjs.com': 1.3 },
  },
  [SearchMode.Academic]: {
    maxSearchResults: 15,
    maxCrawlPages: 8,
    maxContextSources: 8,
    minRelevanceScore: 0.3,
    enableCrawl: true,
    freshnessWeight: 0.2,
    relevanceWeight: 0.3,
    qualityWeight: 0.5,
    domainBoosts: { 'arxiv.org': 1.8, 'ieee.org': 1.7, 'acm.org': 1.6, 'scholar.google.com': 1.5 },
  },
  [SearchMode.News]: {
    maxSearchResults: 10,
    maxCrawlPages: 5,
    maxContextSources: 5,
    minRelevanceScore: 0.3,
    enableCrawl: true,
    freshnessWeight: 0.4,
    relevanceWeight: 0.3,
    qualityWeight: 0.3,
    domainBoosts: {
      'reuters.com': 1.5,
      'apnews.com': 1.5,
      'bbc.com': 1.3,
      'bbc.co.uk': 1.3,
      'theguardian.com': 1.2,
      'npr.org': 1.2,
    },
  },
  [SearchMode.Developer]: {
    maxSearchResults: 12,
    maxCrawlPages: 6,
    maxContextSources: 5,
    minRelevanceScore: 0.3,
    enableCrawl: true,
    freshnessWeight: 0.2,
    relevanceWeight: 0.4,
    qualityWeight: 0.4,
    domainBoosts: {
      'docs.microsoft.com': 1.5,
      'stackoverflow.com': 1.4,
      'github.com': 1.6,
      'npmjs.com': 1.3,
    },
  },
  [SearchMode.Compare]: {
    maxSearchResults: 16,
    maxCrawlPages: 8,
    maxContextSources: 8,
    minRelevanceScore: 0.3,
    enableCrawl: true,
    freshnessWeight: 0.15,
    relevanceWeight: 0.4,
    qualityWeight: 0.45,
  },
};
