import { logger } from '../config/logger.js';

export interface ManagedWorker {
  start(): Promise<void>;
  close(): Promise<void>;
}

export class WorkerManager {
  constructor(private readonly workers: ManagedWorker[]) {}

  async start(): Promise<void> {
    logger.info('Starting all workers...');

    await Promise.all(
      this.workers.map(async (worker) => {
        try {
          await worker.start();
        } catch (error) {
          logger.error({ worker: worker.constructor.name, error }, 'Failed to start worker');
          throw error;
        }
      }),
    );

    logger.info('All workers started successfully');
  }

  async close(): Promise<void> {
    logger.info('Closing all workers...');

    const results = await Promise.allSettled(
      this.workers.map(async (worker) => {
        await worker.close();
      }),
    );
    const errors: unknown[] = [];

    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        const worker = this.workers[index];
        logger.error(
          { worker: worker?.constructor.name, error: result.reason },
          'Error closing worker',
        );
        errors.push(result.reason);
      }
    });

    if (errors.length > 0) {
      throw new AggregateError(errors, 'Failed to close one or more workers');
    }

    logger.info('All workers closed');
  }
}
