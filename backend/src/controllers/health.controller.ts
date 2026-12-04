import { type Request, type Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { logger } from '../config/logger.js';
import { queueManager } from '../queues/index.js';
import { createReadinessHandler } from './readiness-handler.js';

/**
 * GET /health
 * Health check endpoint with system status
 */
export async function health(_req: Request, res: Response): Promise<void> {
  res.status(StatusCodes.OK).json({
    success: true,
    data: {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      memory: process.memoryUsage(),
      nodeVersion: process.version,
    },
  });
}

export const readiness = createReadinessHandler(
  () => queueManager.getQueueStats(),
  (error) => logger.warn({ error }, 'Readiness check failed'),
);
