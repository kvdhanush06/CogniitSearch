import { StatusCodes } from 'http-status-codes';
import type { Request, Response } from 'express';

type QueueStats = Record<string, unknown>;
type QueueStatsReader = () => Promise<QueueStats>;

export function createReadinessHandler(
  readQueueStats: QueueStatsReader,
  onDependencyFailure: (error: unknown) => void = () => undefined,
) {
  return async (_req: Request, res: Response): Promise<void> => {
    try {
      const queues = await readQueueStats();
      res.status(StatusCodes.OK).json({
        success: true,
        data: { status: 'ready', queues },
      });
    } catch (error: unknown) {
      onDependencyFailure(error);
      res.status(StatusCodes.SERVICE_UNAVAILABLE).json({
        success: false,
        data: { status: 'not_ready' },
      });
    }
  };
}
