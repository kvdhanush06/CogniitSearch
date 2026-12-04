import { canonicalizeSearchUrl } from './search-deduplication.js';

export type ResearchQueryIntent =
  | 'factual'
  | 'current_events'
  | 'technical'
  | 'academic'
  | 'comparison'
  | 'multi_part'
  | 'ambiguous';

export interface ResearchQueryPlan {
  intent: ResearchQueryIntent;
  queries: string[];
}

const AMBIGUOUS_REFERENCES =
  /^(?:and\s+)?(?:what|how|why|when|where|who)\s+(?:about|is|was|does|did|can|could|would)\s+(?:it|this|that|they|he|she|those|these)\??$/i;

export function classifyResearchQuery(query: string): ResearchQueryIntent {
  const normalized = query.trim().toLowerCase();
  if (!normalized || normalized.split(/\s+/).length <= 4 || AMBIGUOUS_REFERENCES.test(normalized)) {
    return 'ambiguous';
  }
  if (
    /\b(compare|comparison|versus|\bvs\.?\b|differences? between|pros and cons)\b/i.test(normalized)
  ) {
    return 'comparison';
  }
  if (
    /\b(debug|troubleshoot|implementation|implement|code|api|sdk|stack trace|error|exception|migration|changelog|release notes|version compatibility)\b/i.test(
      normalized,
    )
  ) {
    return 'technical';
  }
  if (
    /\b(research papers?|academic|literature review|meta-analysis|systematic review|peer-reviewed|study|studies|scholarly)\b/i.test(
      normalized,
    )
  ) {
    return 'academic';
  }
  if (
    /\b(latest|today|currently|breaking|this week|this month|recent news|current events|as of \d{4})\b/i.test(
      normalized,
    )
  ) {
    return 'current_events';
  }
  return 'factual';
}

function extractQuestionParts(query: string): string[] {
  const questionParts = query
    .split(/(?<=\?)\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 12);
  if (questionParts.length > 1) return questionParts;

  return query
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, ''))
    .filter((line, index, lines) => line.length >= 8 && lines[index] !== query.trim());
}

export function planResearchQueries(query: string, contextQuery = query): ResearchQueryPlan {
  const intent = classifyResearchQuery(query);
  const parts = extractQuestionParts(query);
  const distinctParts = [...new Set(parts)].slice(0, 3);
  if (distinctParts.length < 2) return { intent, queries: [contextQuery.trim()] };

  const queries = distinctParts.map((part) => `${contextQuery.trim()} Focus on this part: ${part}`);
  return { intent: 'multi_part', queries };
}

const RRF_RANK_OFFSET = 60;

/** Fuse bounded query-branch rankings while retaining first-seen metadata and stable ties. */
export function mergePlannedResults<T extends { url: string }>(branches: T[][]): T[] {
  const fused = new Map<string, { result: T; score: number; firstSeen: number }>();
  let firstSeen = 0;

  for (const branch of branches) {
    const seenInBranch = new Set<string>();
    branch.forEach((result, rank) => {
      const canonical = canonicalizeSearchUrl(result.url);
      if (!canonical || seenInBranch.has(canonical)) return;
      seenInBranch.add(canonical);

      const current = fused.get(canonical);
      const score = 1 / (RRF_RANK_OFFSET + rank + 1);
      if (current) {
        current.score += score;
      } else {
        fused.set(canonical, {
          result: { ...result, url: canonical },
          score,
          firstSeen: firstSeen++,
        });
      }
    });
  }

  return [...fused.values()]
    .sort((a, b) => b.score - a.score || a.firstSeen - b.firstSeen)
    .map(({ result }) => result);
}
