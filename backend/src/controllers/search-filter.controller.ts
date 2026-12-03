export interface SearchFilterResponse {
  filters: {
    modes: string[];
    sourceTypes: string[];
    contentTypes: string[];
    freshness: string[];
  };
}

export function getSearchFilterResponse(): SearchFilterResponse {
  return {
    filters: {
      modes: ['quick', 'deep', 'technical', 'academic', 'news', 'developer', 'compare'],
      sourceTypes: ['paper', 'news', 'docs', 'web'],
      contentTypes: ['web', 'pdf'],
      freshness: ['day', 'week', 'month', 'none'],
    },
  };
}
