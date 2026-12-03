const evaluationEnvironment = {
  SUPABASE_URL: 'https://evaluation.example.test',
  SUPABASE_ANON_KEY: 'synthetic-offline-evaluation-anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'synthetic-offline-evaluation-service-key',
  SUPABASE_JWT_SECRET: 'synthetic-offline-evaluation-jwt-secret',
  GROQ_API_KEY: 'synthetic-offline-evaluation-groq-key',
  TINYFISH_API_KEY: 'synthetic-offline-evaluation-tinyfish-key',
  SESSION_SECRET: 'synthetic-offline-evaluation-session-secret-32chars',
  GOOGLE_OAUTH_REDIRECT_URI: 'https://frontend.example.test/auth/callback',
  FRONTEND_PUBLIC_URL: 'https://frontend.example.test',
};

for (const [key, value] of Object.entries(evaluationEnvironment)) {
  process.env[key] ??= value;
}

function printHumanReport(
  report: import('./retrieval-evaluation.types.js').RetrievalEvaluationReport,
): void {
  console.log('CogniitSearch offline retrieval ranking evaluation');
  console.log(`Corpus: ${report.corpus.version} (${report.counts.cases} synthetic cases)`);
  console.log(
    `Answerable: ${report.counts.answerable}; unanswerable: ${report.counts.unanswerable}`,
  );
  console.log(report.disclaimer);
  for (const k of report.kValues) {
    const metrics = report.overall.metricsByK[String(k)]!;
    console.log(
      `@${k}: Recall=${metrics.recall === null ? 'n/a' : metrics.recall.toFixed(3)} ` +
        `Precision=${metrics.precision.toFixed(3)} MRR=${metrics.mrr.toFixed(3)} ` +
        `nDCG=${metrics.ndcg.toFixed(3)} Coverage=${metrics.answerableCoverage.toFixed(3)} ` +
        `Diversity=${metrics.domainDiversity.toFixed(3)} Duplicates=${metrics.duplicateRate.toFixed(3)}`,
    );
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  const jsonOnly = args.includes('--json');
  const unknownArgs = args.filter((arg) => arg !== '--json');
  if (unknownArgs.length > 0) throw new Error(`Unknown argument(s): ${unknownArgs.join(', ')}`);

  const [{ loadDefaultRetrievalEvaluationCorpus }, { runRetrievalEvaluation }] = await Promise.all([
    import('./retrieval-evaluation.corpus.js'),
    import('./retrieval-evaluation.js'),
  ]);
  const report = runRetrievalEvaluation(loadDefaultRetrievalEvaluationCorpus());
  if (jsonOnly) console.log(JSON.stringify(report, null, 2));
  else printHumanReport(report);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Retrieval evaluation failed: ${message}`);
  process.exitCode = 1;
});
