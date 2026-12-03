import type { CollectionSourceType } from '../api/source-collection.api.js';

export interface CitationSourceReference {
  title: string;
  url: string;
  domain?: string;
}

export function formatSourceCitation(source: CitationSourceReference): string {
  let domain = source.domain?.trim() ?? '';
  if (!domain) {
    try {
      domain = new URL(source.url).hostname;
    } catch {
      domain = '';
    }
  }
  return [source.title.trim(), domain, source.url.trim()].filter(Boolean).join('. ') + '.';
}

export function collectionTypeForSource(sourceKind: string | undefined): CollectionSourceType {
  if (
    sourceKind === 'paper' ||
    sourceKind === 'news' ||
    sourceKind === 'docs' ||
    sourceKind === 'dataset' ||
    sourceKind === 'file' ||
    sourceKind === 'other'
  ) {
    return sourceKind;
  }
  return 'web';
}
