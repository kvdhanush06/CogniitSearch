import { useState } from 'react';
import { LinkIcon } from '@/components/icons';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Button } from '@/components/ui/button';
import { cn, safeHttpUrl } from '@/lib/utils';
import { sourceCollectionApi } from '@/api';
import type { SourceCollection } from '@/api';
import { collectionTypeForSource, formatSourceCitation } from '@/lib/source-provenance';
import { classifyPublicationFreshness } from '@/lib/publication-freshness';

interface Source {
  url: string;
  title: string;
  relevanceScore?: number;
  citationCount?: number;
  claims?: string[];
  domain?: string;
  sourceType?: string;
  sourceKind?: string;
  qualityScore?: number;
  evidence?: string;
  evidenceStartOffset?: number | null;
  evidenceEndOffset?: number | null;
  claimEvidence?: Array<{
    claim: string;
    evidence: string;
    startOffset: number;
    endOffset: number;
  }>;
  snippet?: string;
  publishedDate?: string;
  retrievedAt?: string;
  'why this source?'?: string;
}

interface SourceListProps {
  sources: Source[];
  className?: string;
}

export function SourceList({ sources, className = '' }: SourceListProps) {
  const [collections, setCollections] = useState<SourceCollection[]>([]);
  const [collectionsLoaded, setCollectionsLoaded] = useState(false);
  const [collectionsLoading, setCollectionsLoading] = useState(false);
  const [savingSource, setSavingSource] = useState<Source | null>(null);
  const [collectionId, setCollectionId] = useState('');
  const [feedback, setFeedback] = useState('');

  if (sources.length === 0) return null;

  async function openSave(source: Source): Promise<void> {
    setSavingSource(source);
    setFeedback('');
    if (collectionsLoaded) return;
    setCollectionsLoading(true);
    try {
      const result = await sourceCollectionApi.list();
      setCollections(result.collections);
      setCollectionsLoaded(true);
      setCollectionId(result.collections[0]?.id ?? '');
      if (result.collections.length === 0) setFeedback('Create a source collection first.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not load your collections.');
    } finally {
      setCollectionsLoading(false);
    }
  }

  async function saveSource(): Promise<void> {
    if (!savingSource || !collectionId) return;
    try {
      await sourceCollectionApi.addItem(collectionId, {
        title: savingSource.title,
        url: savingSource.url,
        canonicalUrl: savingSource.url,
        domain: savingSource.domain,
        sourceType: collectionTypeForSource(savingSource.sourceKind),
        excerpt: (savingSource.evidence ?? savingSource.snippet ?? '').slice(0, 12000),
        note: (savingSource['why this source?'] ?? '').slice(0, 4000),
      });
      setFeedback('Source saved to collection.');
      setSavingSource(null);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not save this source.');
    }
  }

  async function copyCitation(source: Source): Promise<void> {
    try {
      await navigator.clipboard.writeText(formatSourceCitation(source));
      setFeedback('Citation copied.');
    } catch {
      setFeedback('Clipboard access is unavailable in this browser.');
    }
  }

  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <LinkIcon className="h-3.5 w-3.5" />
        Sources
      </div>
      <div className="grid gap-2">
        {sources.map((source, index) => (
          <Card key={`${source.url}-${index}`} className="transition-colors hover:bg-accent/20">
            <div className="flex items-start gap-3 p-3">
              <div className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground">
                {index + 1}
              </div>
              <div className="min-w-0 flex-1">
                {safeHttpUrl(source.url) ? (
                  <a
                    className="text-sm font-medium text-primary hover:underline"
                    href={safeHttpUrl(source.url) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {source.title}
                  </a>
                ) : (
                  <span className="text-sm font-medium">{source.title}</span>
                )}
                <p className="mt-0.5 break-all text-xs text-muted-foreground">
                  {source.domain || source.url}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <Badge variant="secondary" className="text-[10px]">
                    Relevance {Math.round((source.relevanceScore ?? 0) * 100)}%
                  </Badge>
                  {(source.citationCount ?? 0) > 0 && (
                    <Badge variant="outline" className="text-[10px]">
                      {source.citationCount} citation{source.citationCount !== 1 ? 's' : ''}
                    </Badge>
                  )}
                  {source.sourceType && (
                    <Badge variant="outline" className="text-[10px]">
                      {source.sourceType} source
                    </Badge>
                  )}
                  {source.sourceKind && (
                    <Badge variant="outline" className="text-[10px]">
                      {source.sourceKind}
                    </Badge>
                  )}
                  {typeof source.qualityScore === 'number' && (
                    <Badge variant="secondary" className="text-[10px]">
                      Heuristic quality {Math.round(source.qualityScore)}%
                    </Badge>
                  )}
                  {classifyPublicationFreshness(source.publishedDate) !== 'unknown' &&
                    source.publishedDate && (
                      <Badge variant="outline" className="text-[10px]">
                        Published {source.publishedDate}
                      </Badge>
                    )}
                  <Badge
                    variant={
                      classifyPublicationFreshness(source.publishedDate) === 'stale'
                        ? 'destructive'
                        : 'outline'
                    }
                    className="text-[10px]"
                  >
                    {classifyPublicationFreshness(source.publishedDate) === 'unknown'
                      ? 'Publication date unknown'
                      : classifyPublicationFreshness(source.publishedDate) === 'stale'
                        ? 'Stale publication date'
                        : 'Current publication date'}
                  </Badge>
                  {source.retrievedAt && (
                    <Badge variant="outline" className="text-[10px]">
                      Retrieved {new Date(source.retrievedAt).toLocaleString()}
                    </Badge>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void copyCitation(source)}
                  >
                    Copy citation
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void openSave(source)}
                    disabled={collectionsLoading}
                  >
                    Save source
                  </Button>
                </div>
                {(source.evidence ||
                  source.snippet ||
                  source['why this source?'] ||
                  (source.claimEvidence?.length ?? 0) > 0 ||
                  (source.claims?.length ?? 0) > 0) && (
                  <details className="mt-3 rounded-md border p-3 text-sm">
                    <summary className="cursor-pointer font-medium">
                      Evidence and source rationale
                    </summary>
                    {source.claimEvidence && source.claimEvidence.length > 0 ? (
                      <ol className="mt-2 space-y-2">
                        {source.claimEvidence.map((match, matchIndex) => (
                          <li key={`${index}-evidence-${matchIndex}`} className="text-sm">
                            <p className="font-medium">{match.claim}</p>
                            <blockquote className="mt-1 border-l-2 pl-3 text-muted-foreground">
                              {match.evidence}
                            </blockquote>
                            <p className="mt-1 text-xs text-muted-foreground">
                              UTF-16 offsets {match.startOffset}–{match.endOffset} in extracted
                              context
                            </p>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <>
                        {(source.evidence || source.snippet) && (
                          <blockquote className="mt-2 border-l-2 pl-3 text-muted-foreground">
                            {source.evidence || source.snippet}
                          </blockquote>
                        )}
                        {typeof source.evidenceStartOffset === 'number' &&
                          typeof source.evidenceEndOffset === 'number' && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              UTF-16 offsets {source.evidenceStartOffset}–{source.evidenceEndOffset}{' '}
                              in extracted context
                            </p>
                          )}
                      </>
                    )}
                    {source['why this source?'] && (
                      <p className="mt-2">
                        <span className="font-medium">Why this source:</span>{' '}
                        {source['why this source?']}
                      </p>
                    )}
                    {(!source.claimEvidence || source.claimEvidence.length === 0) &&
                      (source.claims?.length ?? 0) > 0 && (
                        <ul className="mt-2 list-disc space-y-1 pl-5">
                          {source.claims?.map((claim, claimIndex) => (
                            <li key={`${index}-claim-${claimIndex}`}>{claim}</li>
                          ))}
                        </ul>
                      )}
                  </details>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>
      {savingSource && collectionsLoaded && collections.length > 0 && (
        <form
          className="flex flex-wrap items-center gap-2 rounded-md border p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void saveSource();
          }}
        >
          <label className="text-sm" htmlFor="citation-collection">
            Save “{savingSource.title}” to
          </label>
          <select
            id="citation-collection"
            className="min-w-48 rounded-md border bg-background px-3 py-2 text-sm"
            value={collectionId}
            onChange={(event) => setCollectionId(event.target.value)}
          >
            <option value="">Choose collection</option>
            {collections.map((collection) => (
              <option key={collection.id} value={collection.id}>
                {collection.name} · {collection.scope}
              </option>
            ))}
          </select>
          <Button size="sm" type="submit" disabled={!collectionId}>
            Save
          </Button>
          <Button size="sm" type="button" variant="ghost" onClick={() => setSavingSource(null)}>
            Cancel
          </Button>
        </form>
      )}
      {feedback && (
        <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
          {feedback}
        </p>
      )}
      <Separator className="mt-3" />
    </div>
  );
}
