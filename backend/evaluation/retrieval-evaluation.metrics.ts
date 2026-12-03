import { canonicalizeSearchUrl } from '../src/services/search-deduplication.js';
import type { RankedResult } from '../src/services/search.types.js';
import type {
  AggregateMetrics,
  CaseMetrics,
  MetricAtK,
  RetrievalEvaluationCandidate,
  RetrievalEvaluationCase,
} from './retrieval-evaluation.types.js';

function countRepeatedCanonicalUrls(urls: string[]): number {
  const seen = new Set<string>();
  let duplicates = 0;
  for (const url of urls) {
    const canonical = canonicalizeSearchUrl(url);
    if (!canonical) continue;
    if (seen.has(canonical)) duplicates += 1;
    else seen.add(canonical);
  }
  return duplicates;
}

export function calculateExactCanonicalDuplicateCounts(
  candidates: RetrievalEvaluationCandidate[],
): number {
  return countRepeatedCanonicalUrls(candidates.map(({ result }) => result.url));
}

function hostname(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return '';
  }
}

function judgmentsByCanonicalUrl(
  judgments: RetrievalEvaluationCandidate[],
): Map<string, RetrievalEvaluationCandidate[]> {
  const byUrl = new Map<string, RetrievalEvaluationCandidate[]>();
  for (const judgment of judgments) {
    const canonical = canonicalizeSearchUrl(judgment.result.url);
    if (!canonical) continue;
    const matches = byUrl.get(canonical) ?? [];
    matches.push(judgment);
    byUrl.set(canonical, matches);
  }
  return byUrl;
}

function aggregateMean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function evaluateRankingCase(
  ranked: RankedResult[],
  evaluationCase: RetrievalEvaluationCase,
  kValues: number[],
): CaseMetrics {
  const judgments = evaluationCase.candidates;
  const matchesByUrl = judgmentsByCanonicalUrl(judgments);
  const allRelevantCount = judgments.filter((item) => item.relevance > 0).length;
  const candidateExactCanonicalDuplicateCount = calculateExactCanonicalDuplicateCounts(judgments);
  const atK: Record<string, MetricAtK> = {};

  for (const k of kValues) {
    const topResults = ranked.slice(0, k);
    const cursorByUrl = new Map<string, number>();
    const topJudgments = topResults.map((result) => {
      const canonical = canonicalizeSearchUrl(result.url);
      if (!canonical) return undefined;
      const matches = matchesByUrl.get(canonical) ?? [];
      const cursor = cursorByUrl.get(canonical) ?? 0;
      cursorByUrl.set(canonical, cursor + 1);
      return matches[Math.min(cursor, Math.max(0, matches.length - 1))];
    });
    const availableResults = topResults.length;
    const relevantRetrieved = topJudgments.filter(
      (judgment) => (judgment?.relevance ?? 0) > 0,
    ).length;
    const firstRelevantRank = topJudgments.findIndex((judgment) => (judgment?.relevance ?? 0) > 0);
    const idealGrades = judgments
      .map((judgment) => judgment.relevance)
      .sort((a, b) => b - a)
      .slice(0, k);
    const dcg = topJudgments.reduce((sum, judgment, index) => {
      const grade = judgment?.relevance ?? 0;
      return sum + (Math.pow(2, grade) - 1) / Math.log2(index + 2);
    }, 0);
    const idealDcg = idealGrades.reduce(
      (sum, grade, index) => sum + (Math.pow(2, grade) - 1) / Math.log2(index + 2),
      0,
    );
    const uniqueDomains = new Set(topResults.map((result) => hostname(result.url)).filter(Boolean));
    const seenDuplicateGroups = new Set<string>();
    let repeatedDuplicateGroups = 0;
    for (const judgment of topJudgments) {
      const group = judgment?.duplicateGroupId;
      if (!group) continue;
      if (seenDuplicateGroups.has(group)) repeatedDuplicateGroups += 1;
      else seenDuplicateGroups.add(group);
    }
    const rankedExactCanonicalDuplicateCount = countRepeatedCanonicalUrls(
      topResults.map((result) => result.url),
    );
    atK[String(k)] = {
      recall: allRelevantCount === 0 ? null : relevantRetrieved / allRelevantCount,
      precision: availableResults === 0 ? 0 : relevantRetrieved / availableResults,
      mrr: firstRelevantRank < 0 ? 0 : 1 / (firstRelevantRank + 1),
      ndcg: idealDcg === 0 ? 0 : dcg / idealDcg,
      domainDiversity: availableResults === 0 ? 0 : uniqueDomains.size / availableResults,
      duplicateRate: availableResults === 0 ? 0 : repeatedDuplicateGroups / availableResults,
      relevantRetrieved,
      availableResults,
      candidateExactCanonicalDuplicateCount,
      rankedExactCanonicalDuplicateCount,
      rankedExactCanonicalDuplicateRate:
        availableResults === 0 ? 0 : rankedExactCanonicalDuplicateCount / availableResults,
    };
  }

  return {
    caseId: evaluationCase.id,
    queryClass: evaluationCase.queryClass,
    answerable: evaluationCase.answerable,
    rankedUrls: ranked.map((result) => result.url),
    atK,
  };
}

export function aggregateCaseMetrics(cases: CaseMetrics[], kValues: number[]): AggregateMetrics {
  const answerable = cases.filter((item) => item.answerable);
  const unanswerable = cases.filter((item) => !item.answerable);
  const metricsByK: AggregateMetrics['metricsByK'] = {};

  for (const k of kValues) {
    const key = String(k);
    const values = cases.map((item) => item.atK[key]).filter((item): item is MetricAtK => !!item);
    const recallValues = cases
      .filter((item) => item.answerable)
      .map((item) => item.atK[key]?.recall)
      .filter((recall): recall is number => recall !== null && recall !== undefined);
    const eligibleAnswerable = answerable.filter((item) => item.atK[key] !== undefined);
    metricsByK[key] = {
      recall: recallValues.length === 0 ? null : aggregateMean(recallValues),
      recallEligibleCaseCount: recallValues.length,
      precision: aggregateMean(values.map((item) => item.precision)),
      mrr: aggregateMean(values.map((item) => item.mrr)),
      ndcg: aggregateMean(values.map((item) => item.ndcg)),
      domainDiversity: aggregateMean(values.map((item) => item.domainDiversity)),
      duplicateRate: aggregateMean(values.map((item) => item.duplicateRate)),
      candidateExactCanonicalDuplicateCount: values.reduce(
        (sum, item) => sum + item.candidateExactCanonicalDuplicateCount,
        0,
      ),
      rankedExactCanonicalDuplicateCount: values.reduce(
        (sum, item) => sum + item.rankedExactCanonicalDuplicateCount,
        0,
      ),
      rankedExactCanonicalDuplicateRate: aggregateMean(
        values.map((item) => item.rankedExactCanonicalDuplicateRate),
      ),
      answerableCoverage:
        eligibleAnswerable.length === 0
          ? 0
          : eligibleAnswerable.filter((item) => item.atK[key]!.relevantRetrieved > 0).length /
            eligibleAnswerable.length,
    };
  }

  return {
    caseCount: cases.length,
    answerableCaseCount: answerable.length,
    unanswerableCaseCount: unanswerable.length,
    metricsByK,
  };
}
