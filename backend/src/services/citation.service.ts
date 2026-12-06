import { createHash } from 'node:crypto';
import { logger } from '../config/logger.js';
import type { BuiltContext } from './search.types.js';
import { analyzeCitations } from './citation-validation.js';

export enum SourceType {
  Primary = 'primary',
  Secondary = 'secondary',
  Tertiary = 'tertiary',
}

interface CitationSource {
  url: string;
  title: string;
  content?: string;
  metadata?: unknown;
}

/** Classify sources using title and content indicators. */
export function classifySourceType(source: CitationSource): SourceType {
  const titleLower = (source.title || '').toLowerCase();
  const contentLower = (source.content || '').toLowerCase().substring(0, 500);

  const primaryIndicators = [
    'arxiv',
    'ieee.org',
    'acm.org',
    'journal',
    'proceedings',
    'patent',
    'official',
  ];
  if (primaryIndicators.some((ind) => titleLower.includes(ind) || contentLower.includes(ind))) {
    return SourceType.Primary;
  }

  const secondaryIndicators = ['analysis', 'review', 'summary', 'commentary', 'blog', 'article'];
  if (secondaryIndicators.some((ind) => titleLower.includes(ind) || contentLower.includes(ind))) {
    return SourceType.Secondary;
  }

  const tertiaryIndicators = ['wikipedia', 'encyclopedia', 'handbook', 'textbook'];
  if (tertiaryIndicators.some((ind) => titleLower.includes(ind) || contentLower.includes(ind))) {
    return SourceType.Tertiary;
  }

  return SourceType.Secondary;
}

/** Calculate source quality score (0-100) based on various factors */
export function calculateSourceQuality(source: CitationSource): number {
  let score = 50;

  const titleLower = (source.title || '').toLowerCase();
  const domain = source.url.replace(/^https?:\/\//, '').split('/')[0];

  const highQualityDomains = [
    'arxiv.org',
    'ieee.org',
    'acm.org',
    'scholar.google.com',
    'nature.com',
    'science.org',
    'pubmed.ncbi.nlm.nih.gov',
  ];
  const mediumQualityDomains = ['medium.com', 'dev.to', 'steemit.com', 'blogspot.com'];

  if (highQualityDomains.includes(domain)) {
    score += 30;
  } else if (mediumQualityDomains.includes(domain)) {
    score += 10;
  }

  if (titleLower.length > 10) {
    score += 5;
  }
  if (titleLower.match(/\b(research|study|analysis|investigation)\b/)) {
    score += 10;
  }

  const contentLength = source.content?.length || 0;
  if (contentLength > 1000) {
    score += 10;
  }
  if (contentLength > 5000) {
    score += 15;
  }

  return Math.min(score, 100);
}

/** Extract evidence excerpt from source content that supports the claim */
export function extractEvidence(sourceContent: string, answerText: string): string {
  if (!sourceContent) {
    return '';
  }

  const sourceSentences = sourceContent.split(/[.!?]+/).filter((s: string) => s.trim().length > 20);
  const answerSentences = answerText.split(/[.!?]+/).filter((s: string) => s.trim().length > 20);

  let bestMatch = '';
  let bestMatchScore = 0;

  for (const sourceSent of sourceSentences) {
    for (const answerSent of answerSentences) {
      const sourceWords = sourceSent
        .toLowerCase()
        .split(/\s+/)
        .filter((w: string) => w.length > 3);
      const answerWords = answerSent
        .toLowerCase()
        .split(/\s+/)
        .filter((w: string) => w.length > 3);
      const matchingWords = sourceWords.filter((w: string) => answerWords.includes(w));
      const score = matchingWords.length;

      if (score > bestMatchScore && score >= 2) {
        bestMatchScore = score;
        bestMatch = sourceSent.trim();
      }
    }
  }

  if (bestMatchScore < 2 && sourceSentences.length > 0) {
    return sourceSentences[0].trim();
  }

  return bestMatch;
}

/** Citation with evidence and source metadata */
export interface Citation {
  marker: string; // e.g., "[1]"
  sourceIndex: number; // 1-based index
  sourceUrl: string;
  sourceTitle: string;
  sourceType: SourceType; // primary, secondary, or tertiary
  claims: string[]; // Claims supported by this source
  evidence: string; // Key evidence excerpt from source
  evidenceStartOffset: number | null; // Character offset within bounded extracted context
  evidenceEndOffset: number | null;
  claimEvidence: Array<{
    claim: string;
    evidence: string;
    startOffset: number;
    endOffset: number;
  }>;
}

/** Analysis of citations in an answer */
export interface CitationAnalysis {
  citations: Citation[];
  uncitedClaims: string[];
  invalidCitations: string[];
  totalCitations: number;
  uniqueSources: number;
  citationDensity: number; // Citations per 100 words
  sourceQualityScores: Record<string, number>; // source URL -> quality score
  sourceTypeCounts: Record<SourceType, number>; // count by source type
}

/** Attribution summary for UI display */
export interface SourceAttribution {
  url: string;
  canonicalUrl?: string;
  retrievedAt: string;
  title: string;
  domain: string;
  relevanceScore: number;
  citationCount: number;
  claims: string[];
  sourceType: SourceType;
  sourceKind: 'paper' | 'news' | 'docs' | 'web';
  publishedDate?: string;
  qualityScore: number;
  evidence: string;
  evidenceStartOffset: number | null;
  evidenceEndOffset: number | null;
  sourceContentHash: string;
  sourceContentLength: number;
  extractorVersion: 'bounded-context-v1';
  claimEvidence: Array<{
    claim: string;
    evidence: string;
    startOffset: number;
    endOffset: number;
  }>;
  'why this source?': string; // Explanation of why this source was selected
}

/** Validate that all citations are properly attributed */
export function validateCitations(analysis: CitationAnalysis): {
  isValid: boolean;
  issues: string[];
} {
  const issues: string[] = [];

  if (analysis.invalidCitations.length > 0) {
    issues.push(
      `Found ${analysis.invalidCitations.length} invalid citations: ${analysis.invalidCitations.join(', ')}`,
    );
  }

  if (analysis.uncitedClaims.length > 0) {
    issues.push(`Found ${analysis.uncitedClaims.length} claims without citations`);
  }

  if (analysis.citationDensity < 0.5) {
    issues.push(
      `Low citation density (${analysis.citationDensity.toFixed(2)}%). Consider adding more citations.`,
    );
  }

  if (Object.keys(analysis.sourceQualityScores).length === 0) {
    issues.push('No source quality scores calculated');
  }

  return {
    isValid: issues.length === 0,
    issues,
  };
}

/** Format citations for display with full metadata */
export function formatCitations(analysis: CitationAnalysis): string {
  if (analysis.citations.length === 0) {
    return 'No citations found.';
  }

  const formatted = analysis.citations
    .map((citation) => {
      const qualityInfo = citation.evidence
        ? ` (Quality: ${analysis.sourceQualityScores[citation.sourceUrl] || 0}%)`
        : '';
      return `${citation.marker} ${citation.sourceTitle} (${citation.sourceType})${qualityInfo} - ${citation.evidence || 'no evidence excerpt'}`;
    })
    .join('\n');

  return `Citations (${analysis.uniqueSources} sources, ${analysis.sourceTypeCounts[SourceType.Primary] || 0} primary, ${analysis.sourceTypeCounts[SourceType.Secondary] || 0} secondary, ${analysis.sourceTypeCounts[SourceType.Tertiary] || 0} tertiary):\n${formatted}`;
}

function splitCitationSentences(text: string): string[] {
  return text.split(/[.!?]+/).filter((sentence) => sentence.trim().length > 0);
}

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ENTITIES[character] ?? character);
}

function safeCitationUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * CitationService class - handles citation validation, evidence extraction,
 * source quality scoring, and UI formatting
 */
export class CitationService {
  /** Return only numbered references whose source text passes the support check. */
  extractCitations(answer: string, context: BuiltContext): CitationAnalysis {
    const analyzed = analyzeCitations(answer, context.sources);
    const citations: Citation[] = analyzed.citations.map((citation) => {
      const source = context.sources[citation.sourceIndex - 1];
      return {
        ...citation,
        sourceType: source ? classifySourceType(source) : SourceType.Secondary,
      };
    });
    const sourceQualityScores = Object.fromEntries(
      citations.map((citation) => {
        const source = context.sources[citation.sourceIndex - 1];
        return [citation.sourceUrl, source ? calculateSourceQuality(source) : 0];
      }),
    );

    return {
      ...analyzed,
      citations,
      sourceQualityScores,
      sourceTypeCounts: this.calculateSourceTypeCounts(citations),
    };
  }

  /** Extract claims (sentences) associated with a citation marker */
  extractClaimsForCitation(text: string, marker: string): string[] {
    const claims: string[] = [];

    for (const sentence of splitCitationSentences(text)) {
      if (sentence.includes(marker)) {
        claims.push(sentence.trim() + '.');
      }
    }

    return claims;
  }

  /** Extract sentences that don't have any citations */
  extractUncitedClaims(text: string): string[] {
    const uncited: string[] = [];

    for (const sentence of splitCitationSentences(text)) {
      // Check if sentence contains a citation marker [n] pattern using string methods
      const hasOpenBracket = sentence.includes('[');
      const hasCloseBracket = sentence.includes(']');
      const hasDigitsBetween = /\[\d+\]/.test(sentence);
      if (!hasDigitsBetween && hasOpenBracket && hasCloseBracket && sentence.trim().length > 20) {
        uncited.push(sentence.trim() + '.');
      }
    }

    return uncited;
  }

  /** Build source attribution list with quality scoring and 'why this source' explanations */
  buildSourceAttribution(
    context: BuiltContext,
    citationAnalysis: CitationAnalysis,
  ): SourceAttribution[] {
    const attributions: SourceAttribution[] = [];

    const sourceTypeCounts: Record<SourceType, number> = {
      [SourceType.Primary]: 0,
      [SourceType.Secondary]: 0,
      [SourceType.Tertiary]: 0,
    };

    for (const source of context.sources) {
      const sourceIndex = context.sources.indexOf(source) + 1;
      const citation = citationAnalysis.citations.find((c) => c.sourceIndex === sourceIndex);

      const qualityScore = calculateSourceQuality(source);
      const sourceType = classifySourceType(source);

      sourceTypeCounts[sourceType] = (sourceTypeCounts[sourceType] || 0) + 1;

      const evidence = citation?.evidence || extractEvidence(source.content || '', '');

      const whyThisSource = this.generateWhyThisSourceExplanation(source, citation, qualityScore);

      attributions.push({
        url: source.url,
        retrievedAt: context.retrievedAt ?? new Date().toISOString(),
        title: source.title,
        domain: source.url.replace(/^https?:\/\//, '').split('/')[0],
        relevanceScore: source.relevanceScore,
        citationCount: citation ? 1 : 0,
        claims: citation?.claims ?? [],
        sourceType,
        sourceKind:
          source.sourceType === 'paper' ||
          source.sourceType === 'news' ||
          source.sourceType === 'docs'
            ? source.sourceType
            : 'web',
        ...(source.publishedDate ? { publishedDate: source.publishedDate } : {}),
        qualityScore,
        evidence,
        evidenceStartOffset: citation?.evidenceStartOffset ?? null,
        evidenceEndOffset: citation?.evidenceEndOffset ?? null,
        sourceContentHash: createHash('sha256').update(source.content, 'utf8').digest('hex'),
        sourceContentLength: source.content.length,
        extractorVersion: 'bounded-context-v1',
        claimEvidence: citation?.claimEvidence ?? [],
        'why this source?': whyThisSource,
      });
    }

    // Preserve retrieval order: inline [N] markers index directly into this array.

    // Attach type counts to analysis for reporting
    citationAnalysis.sourceTypeCounts = sourceTypeCounts;

    logger.debug(
      { sourceCount: attributions.length, typeCounts: sourceTypeCounts },
      'Source attribution built',
    );

    return attributions;
  }

  /** Generate explanation of why a source was selected for the answer */
  generateWhyThisSourceExplanation(
    source: CitationSource,
    citation: Citation | undefined,
    qualityScore: number,
  ): string {
    const parts: string[] = [];

    if (qualityScore >= 80) {
      parts.push('high-quality source');
    } else if (qualityScore >= 50) {
      parts.push('reliable source');
    } else {
      parts.push('source requires verification');
    }

    const domain = source.url.replace(/^https?:\/\//, '').split('/')[0];
    if (domain.includes('.edu') || domain.includes('.gov')) {
      parts.push('educational/government domain');
    }

    if (citation && citation.claims?.length) {
      parts.push(`supports ${citation.claims.length} claims`);
    }

    const titleLower = (source.title || '').toLowerCase();
    if (titleLower.includes('study') || titleLower.includes('research')) {
      parts.push('peer-reviewed study');
    }
    if (titleLower.includes('2024') || titleLower.includes('2023')) {
      parts.push('recent publication');
    }

    return parts.length > 0 ? parts.join('. ') : 'selected source';
  }

  /** Validate that a citation has supporting evidence from its source */
  validateClaimHasSupport(
    claim: string,
    citation: Citation,
    sourceContent: string,
  ): { supported: boolean; evidence: string; qualityScore: number } {
    const qualityScore = calculateSourceQuality({
      url: citation.sourceUrl,
      title: citation.sourceTitle,
      content: sourceContent,
    });

    const evidence = extractEvidence(sourceContent, claim);

    const hasEvidence = evidence.length > 10 && evidence.length < 500;

    const claimWords = claim
      .toLowerCase()
      .split(/\s+/)
      .filter((w: string) => w.length > 3);
    const evidenceLower = evidence.toLowerCase();
    const matchingTerms = claimWords.filter((w: string) => evidenceLower.includes(w));

    const isSupported = hasEvidence && matchingTerms.length >= 1;

    return {
      supported: isSupported,
      evidence,
      qualityScore,
    };
  }

  /** Deduplicate citations - merge citations from the same source */
  deduplicateCitations(analysis: CitationAnalysis): CitationAnalysis {
    const sourceGroups: Map<string, Citation[]> = new Map();

    for (const citation of analysis.citations) {
      if (!sourceGroups.has(citation.sourceUrl)) {
        sourceGroups.set(citation.sourceUrl, []);
      }
      sourceGroups.get(citation.sourceUrl)!.push(citation);
    }

    const deduplicatedCitations: Citation[] = [];
    const mergedSourceQualityScores: Record<string, number> = {};

    for (const [sourceUrl, citations] of sourceGroups) {
      const primaryCitation = citations.sort((a, b) => b.claims.length - a.claims.length)[0];

      const allClaimSets = new Set<string>();

      for (const citation of citations) {
        for (const claim of citation.claims) {
          allClaimSets.add(claim);
        }
        if (
          !primaryCitation.evidence ||
          citation.evidence.length > primaryCitation.evidence.length
        ) {
          primaryCitation.evidence = citation.evidence;
          primaryCitation.evidenceStartOffset = citation.evidenceStartOffset;
          primaryCitation.evidenceEndOffset = citation.evidenceEndOffset;
        }
      }

      deduplicatedCitations.push({
        marker: primaryCitation.marker,
        sourceIndex: primaryCitation.sourceIndex,
        sourceUrl,
        sourceTitle: primaryCitation.sourceTitle,
        sourceType: primaryCitation.sourceType,
        claims: Array.from(allClaimSets),
        evidence: primaryCitation.evidence,
        evidenceStartOffset: primaryCitation.evidenceStartOffset,
        evidenceEndOffset: primaryCitation.evidenceEndOffset,
        claimEvidence: citations
          .flatMap((citation) => citation.claimEvidence)
          .filter(
            (match, index, all) =>
              all.findIndex(
                (candidate) =>
                  candidate.claim === match.claim &&
                  candidate.startOffset === match.startOffset &&
                  candidate.endOffset === match.endOffset,
              ) === index,
          ),
      });

      mergedSourceQualityScores[sourceUrl] = calculateSourceQuality({
        url: sourceUrl,
        title: primaryCitation.sourceTitle,
      });
    }

    const uniqueSources = new Set(deduplicatedCitations.map((c) => c.sourceUrl)).size;

    return {
      ...analysis,
      citations: deduplicatedCitations,
      uniqueSources,
      sourceQualityScores: mergedSourceQualityScores,
      sourceTypeCounts: this.calculateSourceTypeCounts(deduplicatedCitations),
    };
  }

  /** Calculate source type counts from citations */
  calculateSourceTypeCounts(citations: Citation[]): Record<SourceType, number> {
    const counts: Record<SourceType, number> = {
      [SourceType.Primary]: 0,
      [SourceType.Secondary]: 0,
      [SourceType.Tertiary]: 0,
    };

    for (const citation of citations) {
      counts[citation.sourceType] = (counts[citation.sourceType] || 0) + 1;
    }

    return counts;
  }

  /** Format a single citation for UI display */
  formatSingleCitation(citation: Citation, analysis: CitationAnalysis): string {
    const qualityScore = analysis.sourceQualityScores[citation.sourceUrl] || 0;
    const sourceUrl = safeCitationUrl(citation.sourceUrl);
    const typeLabels: Record<SourceType, string> = {
      [SourceType.Primary]: 'Primary',
      [SourceType.Secondary]: 'Secondary',
      [SourceType.Tertiary]: 'Tertiary',
    };

    return `
    <div class="citation-item">
      <strong>${escapeHtml(citation.marker)}</strong> ${escapeHtml(citation.sourceTitle)}
      <span class="citation-type">${typeLabels[citation.sourceType]}</span>
      <span class="citation-quality">Quality: ${qualityScore}%</span>
      <p class="citation-evidence">Evidence: "${escapeHtml(citation.evidence || 'N/A')}"</p>
      <p class="citation-claims">${citation.claims.length > 0 ? `Supports ${citation.claims.length} claims` : 'No specific claims'}</p>
      ${sourceUrl ? `<a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer" class="citation-url">View source</a>` : ''}
    </div>
  `;
  }

  /** Get the 'why this source?' explanation for display */
  getWhyThisSourceExplanation(attribution: SourceAttribution): string {
    return attribution['why this source?'];
  }
}

/** Singleton instance */
export const citationService = new CitationService();
