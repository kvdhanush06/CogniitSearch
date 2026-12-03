export interface CitationSourceInput {
  url: string;
  title: string;
  content: string;
}

export interface ValidatedCitation {
  marker: string;
  sourceIndex: number;
  sourceUrl: string;
  sourceTitle: string;
  claims: string[];
  evidence: string;
}

export interface CitationValidationResult {
  citations: ValidatedCitation[];
  uncitedClaims: string[];
  invalidCitations: string[];
  totalCitations: number;
  uniqueSources: number;
  citationDensity: number;
}

export interface EvidenceMatch {
  supported: boolean;
  evidence: string;
  coverage: number;
}

const stopWords = new Set([
  'a',
  'about',
  'after',
  'all',
  'also',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'been',
  'before',
  'being',
  'but',
  'by',
  'can',
  'could',
  'did',
  'do',
  'does',
  'for',
  'from',
  'had',
  'has',
  'have',
  'he',
  'her',
  'here',
  'his',
  'how',
  'i',
  'if',
  'in',
  'into',
  'is',
  'it',
  'its',
  'may',
  'might',
  'more',
  'most',
  'of',
  'on',
  'or',
  'our',
  'over',
  'she',
  'should',
  'so',
  'some',
  'such',
  'than',
  'that',
  'the',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'through',
  'to',
  'under',
  'up',
  'us',
  'was',
  'we',
  'were',
  'what',
  'when',
  'where',
  'which',
  'while',
  'who',
  'will',
  'with',
  'would',
  'you',
  'your',
]);

function meaningfulTerms(text: string): string[] {
  const normalized = text
    .toLowerCase()
    .replace(/n't\b/g, ' not')
    .replace(/[^a-z0-9]+/g, ' ');
  return normalized.split(/\s+/).filter((term) => term && !stopWords.has(term));
}

function splitSentences(text: string): string[] {
  return (
    text
      .match(/[^.!?\n]+(?:[.!?]+|$)/g)
      ?.map((part) => part.trim())
      .filter(Boolean) ?? []
  );
}

function isSubstantiveClaim(sentence: string): boolean {
  if (/^\s*#{1,6}\s/.test(sentence)) return false;
  return meaningfulTerms(sentence.replace(/\[\d+\]/g, '')).length >= 4;
}

/** Conservative lexical support check; semantic entailment still needs evaluation. */
export function findSupportingEvidence(sourceContent: string, claim: string): EvidenceMatch {
  const claimTerms = [...new Set(meaningfulTerms(claim))];
  if (claimTerms.length < 2) return { supported: false, evidence: '', coverage: 0 };

  let bestEvidence = '';
  let bestCoverage = 0;
  for (const sentence of splitSentences(sourceContent)) {
    const evidenceTerms = new Set(meaningfulTerms(sentence));
    const matchingTerms = claimTerms.filter((term) => evidenceTerms.has(term));
    const coverage = matchingTerms.length / claimTerms.length;
    if (coverage > bestCoverage) {
      bestCoverage = coverage;
      bestEvidence = sentence.trim().slice(0, 500);
    }
  }

  const minimumMatches = Math.min(3, claimTerms.length);
  const matchingCount = Math.round(bestCoverage * claimTerms.length);
  const supported = bestCoverage >= 0.9 && matchingCount >= minimumMatches;
  return {
    supported,
    evidence: supported ? bestEvidence : '',
    coverage: bestCoverage,
  };
}

/** Parse numbered markers and retain only claims with a conservative evidence match. */
export function analyzeCitations(
  answer: string,
  sources: CitationSourceInput[],
): CitationValidationResult {
  const citationsBySource = new Map<number, ValidatedCitation>();
  const uncitedClaims: string[] = [];
  const invalidCitations = new Set<string>();
  let totalCitations = 0;

  for (const sentence of splitSentences(answer)) {
    if (!isSubstantiveClaim(sentence)) continue;
    const claim = sentence.replace(/\s*\[\d+\]/g, '').trim();
    const markers = [...sentence.matchAll(/\[(\d+)\]/g)].map((match) => match[1] ?? '');
    if (markers.length === 0) {
      uncitedClaims.push(claim);
      continue;
    }

    for (const markerNumber of markers) {
      totalCitations += 1;
      const sourceIndex = Number(markerNumber);
      const source = sources[sourceIndex - 1];
      const marker = `[${markerNumber}]`;
      if (!source || sourceIndex < 1) {
        invalidCitations.add(marker);
        continue;
      }

      const match = findSupportingEvidence(source.content, claim);
      if (!match.supported) {
        invalidCitations.add(marker);
        continue;
      }

      const existing = citationsBySource.get(sourceIndex);
      if (existing) {
        if (!existing.claims.includes(claim)) existing.claims.push(claim);
        if (match.evidence.length > existing.evidence.length) existing.evidence = match.evidence;
      } else {
        citationsBySource.set(sourceIndex, {
          marker,
          sourceIndex,
          sourceUrl: source.url,
          sourceTitle: source.title,
          claims: [claim],
          evidence: match.evidence,
        });
      }
    }
  }

  const citations = [...citationsBySource.values()];
  const wordCount = answer.trim() ? answer.trim().split(/\s+/).length : 0;
  return {
    citations,
    uncitedClaims,
    invalidCitations: [...invalidCitations],
    totalCitations,
    uniqueSources: citations.length,
    citationDensity: wordCount ? (totalCitations / wordCount) * 100 : 0,
  };
}
