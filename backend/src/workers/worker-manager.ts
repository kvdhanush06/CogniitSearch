import { LazyWorkerManager } from './lazy-worker-manager.js';
import { WorkerManager } from './worker-manager-core.js';

export { WorkerManager } from './worker-manager-core.js';

export const workerManager = new LazyWorkerManager(async () => {
  const [search, crawl, answer, deadLetter] = await Promise.all([
    import('./search.worker.js'),
    import('./crawl.worker.js'),
    import('./answer.worker.js'),
    import('./dead-letter.worker.js'),
  ]);

  return new WorkerManager([
    search.searchWorker,
    crawl.crawlWorker,
    answer.answerWorker,
    deadLetter.deadLetterWorker,
  ]);
});
