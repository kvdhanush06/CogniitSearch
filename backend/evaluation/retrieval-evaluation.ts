import { rankingService } from '../src/services/ranking.service.js';
import { DEFAULT_PIPELINE_CONFIG } from '../src/services/search.types.js';
import { aggregateCaseMetrics, evaluateRankingCase } from './retrieval-evaluation.metrics.js';
import type {
  AggregateMetrics,
  CaseMetrics,
  RetrievalEvaluationCorpus,
  RetrievalEvaluationReport,
} from './retrieval-evaluation.types.js';

export const SYNTHETIC_EVALUATION_DISCLAIMER =
  'Synthetic offline ranking regression only; these results do not measure live provider recall or establish product retrieval quality.';

export function runRetrievalEvaluation(
  corpus: RetrievalEvaluationCorpus,
  evaluatedAt = new Date(),
): RetrievalEvaluationReport {
  const rankingWeights = {
    relevance: DEFAULT_PIPELINE_CONFIG.relevanceWeight,
    quality: DEFAULT_PIPELINE_CONFIG.qualityWeight,
    freshness: DEFAULT_PIPELINE_CONFIG.freshnessWeight,
  };
  const cases: CaseMetrics[] = corpus.cases.map((evaluationCase) => {
    const ranked = rankingService.rankSearchResults(
      evaluationCase.candidates.map((candidate) => candidate.result),
      evaluationCase.query,
      rankingWeights,
    );
    return evaluateRankingCase(ranked, evaluationCase, corpus.kValues);
  });

  const byQueryClass: Record<string, AggregateMetrics> = {};
  for (const queryClass of [...new Set(cases.map((item) => item.queryClass))]) {
    byQueryClass[queryClass] = aggregateCaseMetrics(
      cases.filter((item) => item.queryClass === queryClass),
      corpus.kValues,
    );
  }
  const answerable = corpus.cases.filter((item) => item.answerable).length;

  return {
    disclaimer: SYNTHETIC_EVALUATION_DISCLAIMER,
    corpus: { version: corpus.version, origin: corpus.origin },
    evaluatedAt: evaluatedAt.toISOString(),
    rankingWeights,
    kValues: [...corpus.kValues],
    counts: {
      cases: corpus.cases.length,
      answerable,
      unanswerable: corpus.cases.length - answerable,
    },
    overall: aggregateCaseMetrics(cases, corpus.kValues),
    byQueryClass,
    cases,
  };
}
