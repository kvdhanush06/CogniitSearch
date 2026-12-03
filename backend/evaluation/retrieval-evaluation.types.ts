import type { RankedResult } from '../src/services/search.types.js';
import type { TinyfishSearchResult } from '../src/integrations/tinyfish/search.types.js';

export interface RetrievalEvaluationCandidate {
  result: TinyfishSearchResult;
  relevance: number;
  duplicateGroupId?: string;
}

export interface RetrievalEvaluationCase {
  id: string;
  queryClass: string;
  query: string;
  answerable: boolean;
  candidates: RetrievalEvaluationCandidate[];
}

export interface RetrievalEvaluationCorpus {
  version: string;
  origin: string;
  kValues: number[];
  cases: RetrievalEvaluationCase[];
}

export interface MetricAtK {
  recall: number | null;
  precision: number;
  mrr: number;
  ndcg: number;
  domainDiversity: number;
  duplicateRate: number;
  relevantRetrieved: number;
  availableResults: number;
  candidateExactCanonicalDuplicateCount: number;
  rankedExactCanonicalDuplicateCount: number;
  rankedExactCanonicalDuplicateRate: number;
}

export interface CaseMetrics {
  caseId: string;
  queryClass: string;
  answerable: boolean;
  rankedUrls: string[];
  atK: Record<string, MetricAtK>;
}

export interface AggregateMetrics {
  caseCount: number;
  answerableCaseCount: number;
  unanswerableCaseCount: number;
  metricsByK: Record<
    string,
    {
      recall: number | null;
      recallEligibleCaseCount: number;
      precision: number;
      mrr: number;
      ndcg: number;
      domainDiversity: number;
      duplicateRate: number;
      candidateExactCanonicalDuplicateCount: number;
      rankedExactCanonicalDuplicateCount: number;
      rankedExactCanonicalDuplicateRate: number;
      answerableCoverage: number;
    }
  >;
}

export interface RetrievalEvaluationReport {
  disclaimer: string;
  corpus: { version: string; origin: string };
  evaluatedAt: string;
  rankingWeights: { relevance: number; quality: number; freshness: number };
  kValues: number[];
  counts: { cases: number; answerable: number; unanswerable: number };
  overall: AggregateMetrics;
  byQueryClass: Record<string, AggregateMetrics>;
  cases: CaseMetrics[];
}

export interface RankedEvaluationCase {
  evaluationCase: RetrievalEvaluationCase;
  ranked: RankedResult[];
}
