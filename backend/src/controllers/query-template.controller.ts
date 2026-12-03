import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import {
  queryTemplateRepository,
  type QueryTemplateRepository,
} from '../repositories/query-template.repository.js';
import type {
  QueryTemplateCreateInput,
  QueryTemplateUpdateInput,
} from './validators/query-template.validator.js';

function sendError(
  res: Response,
  message: string,
  status: number,
  code = 'QUERY_TEMPLATE_ERROR',
): void {
  res.status(status).json({ success: false, error: { message, code } });
}

function hasDatabaseCode(error: unknown, code: string): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === code);
}

type FailureLogger = (operation: string, error: unknown) => void | Promise<void>;

interface QueryTemplateController {
  list(req: Request, res: Response): Promise<void>;
  create(req: Request, res: Response): Promise<void>;
  update(req: Request, res: Response): Promise<void>;
  delete(req: Request, res: Response): Promise<void>;
}

async function logFailure(operation: string, error: unknown): Promise<void> {
  const { logger } = await import('../config/logger.js');
  logger.error({ err: error }, `${operation} failed`);
}

export function createQueryTemplateController(
  repository: QueryTemplateRepository,
  log: FailureLogger = logFailure,
): QueryTemplateController {
  return {
    async list(req: Request, res: Response): Promise<void> {
      try {
        const userId = req.user!.id;
        const projectId = (req.query as { projectId?: string }).projectId;
        if (projectId && !(await repository.projectExistsForUser(userId, projectId))) {
          sendError(res, 'Research project not found', StatusCodes.NOT_FOUND, 'NOT_FOUND');
          return;
        }
        const templates = await repository.list(userId, projectId);
        res.json({ success: true, data: { templates } });
      } catch (error) {
        await log('listQueryTemplates', error);
        sendError(res, 'Could not list query templates', StatusCodes.INTERNAL_SERVER_ERROR);
      }
    },

    async create(req: Request, res: Response): Promise<void> {
      try {
        const userId = req.user!.id;
        const input = req.body as QueryTemplateCreateInput;
        if (input.projectId && !(await repository.projectExistsForUser(userId, input.projectId))) {
          sendError(res, 'Research project not found', StatusCodes.NOT_FOUND, 'NOT_FOUND');
          return;
        }
        const template = await repository.create(userId, input);
        res.status(StatusCodes.CREATED).json({ success: true, data: { template } });
      } catch (error) {
        if (hasDatabaseCode(error, '23505')) {
          sendError(
            res,
            'A query template with that name already exists in this scope',
            StatusCodes.CONFLICT,
            'QUERY_TEMPLATE_NAME_CONFLICT',
          );
          return;
        }
        await log('createQueryTemplate', error);
        sendError(res, 'Could not create query template', StatusCodes.INTERNAL_SERVER_ERROR);
      }
    },

    async update(req: Request, res: Response): Promise<void> {
      try {
        const template = await repository.update(
          req.user!.id,
          req.params.id as string,
          req.body as QueryTemplateUpdateInput,
        );
        if (!template) {
          sendError(res, 'Query template not found', StatusCodes.NOT_FOUND, 'NOT_FOUND');
          return;
        }
        res.json({ success: true, data: { template } });
      } catch (error) {
        if (hasDatabaseCode(error, '23505')) {
          sendError(
            res,
            'A query template with that name already exists in this scope',
            StatusCodes.CONFLICT,
            'QUERY_TEMPLATE_NAME_CONFLICT',
          );
          return;
        }
        await log('updateQueryTemplate', error);
        sendError(res, 'Could not update query template', StatusCodes.INTERNAL_SERVER_ERROR);
      }
    },

    async delete(req: Request, res: Response): Promise<void> {
      try {
        const deleted = await repository.delete(req.user!.id, req.params.id as string);
        if (!deleted) {
          sendError(res, 'Query template not found', StatusCodes.NOT_FOUND, 'NOT_FOUND');
          return;
        }
        res.status(StatusCodes.NO_CONTENT).end();
      } catch (error) {
        await log('deleteQueryTemplate', error);
        sendError(res, 'Could not delete query template', StatusCodes.INTERNAL_SERVER_ERROR);
      }
    },
  };
}

const queryTemplateController = createQueryTemplateController(queryTemplateRepository);

export const listQueryTemplates = queryTemplateController.list;
export const createQueryTemplate = queryTemplateController.create;
export const updateQueryTemplate = queryTemplateController.update;
export const deleteQueryTemplate = queryTemplateController.delete;
