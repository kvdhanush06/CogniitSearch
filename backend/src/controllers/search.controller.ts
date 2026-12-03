import { type Request, type Response } from 'express';
import { StatusCodes } from 'http-status-codes';

import { logger } from '../config/logger.js';
import { searchService } from '../services/search.service.js';
import type { SearchPipelineConfig } from '../services/search.types.js';
import type { SearchRequest } from './validators/index.js';

export async function search(req: Request, res: Response): Promise<void> {
  try {
    const {
      query,
      maxResults,
      enableCrawl,
      enableRanking,
      mode,
      dateFrom,
      dateTo,
      domain,
      sourceType,
      language,
      contentType,
      country,
      region,
      freshness,
    } = req.body as SearchRequest;
    const userId = req.user?.id ?? 'anonymous';

    logger.info({ queryLength: query.length, userId }, 'Search request received');

    const config: Partial<SearchPipelineConfig> = {
      ...(maxResults !== undefined && { maxSearchResults: maxResults }),
      ...(enableCrawl !== undefined && { enableCrawl }),
      ...(enableRanking !== undefined && { enableRanking }),
      dateFrom,
      dateTo,
      domain,
      sourceType,
      language,
      contentType,
      country,
      region,
      freshness,
    };
    const result = await searchService.executePlannedPipeline(query, userId, config, mode);

    res.status(StatusCodes.OK).json({
      success: true,
      data: {
        query: result.query,
        results: result.rankedResults,
        context: result.context,
        metadata: result.metadata,
      },
    });
  } catch (error) {
    logger.error({ err: error instanceof Error ? error.message : String(error) }, 'Search failed');

    const statusCode =
      error &&
      typeof error === 'object' &&
      'status' in error &&
      typeof (error as { status?: unknown }).status === 'number'
        ? (error as { status: number }).status
        : StatusCodes.INTERNAL_SERVER_ERROR;

    const safeStatus =
      statusCode >= 400 && statusCode < 500 ? statusCode : StatusCodes.INTERNAL_SERVER_ERROR;
    res.status(safeStatus).json({
      success: false,
      error: {
        message:
          safeStatus === StatusCodes.INTERNAL_SERVER_ERROR
            ? 'Search failed'
            : 'Search request could not be processed',
        code: 'SEARCH_ERROR',
      },
    });
  }
}
