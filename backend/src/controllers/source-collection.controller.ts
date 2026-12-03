import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { sourceCollectionItemCreateSchema } from './validators/source-collection.validator.js';
import {
  sourceCollectionRepository,
  type SourceCollectionRepository,
} from '../repositories/source-collection.repository.js';

function sendError(
  res: Response,
  message: string,
  status: number,
  code = 'SOURCE_COLLECTION_ERROR',
): void {
  res.status(status).json({ success: false, error: { message, code } });
}

async function logFailure(operation: string, error: unknown): Promise<void> {
  const { logger } = await import('../config/logger.js');
  logger.error({ err: error }, `${operation} failed`);
}

export function createSourceCollectionController(repository: SourceCollectionRepository) {
  async function requireOwnedCollection(
    userId: string,
    id: string,
    res: Response,
  ): Promise<boolean> {
    const collection = await repository.get(userId, id);
    if (collection) return true;
    sendError(res, 'Source collection not found', StatusCodes.NOT_FOUND, 'NOT_FOUND');
    return false;
  }

  return {
    async list(_req: Request, res: Response): Promise<void> {
      try {
        const collections = await repository.list(_req.user!.id);
        res.json({ success: true, data: { collections } });
      } catch (error) {
        await logFailure('listSourceCollections', error);
        sendError(res, 'Could not list source collections', StatusCodes.INTERNAL_SERVER_ERROR);
      }
    },

    async create(req: Request, res: Response): Promise<void> {
      try {
        const userId = req.user!.id;
        if (
          req.body.scope === 'project' &&
          !(await repository.projectExistsForUser(userId, req.body.projectId))
        ) {
          return sendError(res, 'Research project not found', StatusCodes.NOT_FOUND, 'NOT_FOUND');
        }
        if (
          req.body.scope === 'conversation' &&
          !(await repository.conversationExistsForUser(userId, req.body.conversationId))
        ) {
          return sendError(res, 'Conversation not found', StatusCodes.NOT_FOUND, 'NOT_FOUND');
        }
        const collection = await repository.create(userId, req.body);
        res.status(StatusCodes.CREATED).json({ success: true, data: { collection } });
      } catch (error) {
        await logFailure('createSourceCollection', error);
        sendError(res, 'Could not create source collection', StatusCodes.INTERNAL_SERVER_ERROR);
      }
    },

    async get(req: Request, res: Response): Promise<void> {
      try {
        const collection = await repository.get(req.user!.id, req.params.id as string);
        if (!collection)
          return sendError(res, 'Source collection not found', StatusCodes.NOT_FOUND, 'NOT_FOUND');
        res.json({ success: true, data: { collection } });
      } catch (error) {
        await logFailure('getSourceCollection', error);
        sendError(res, 'Could not load source collection', StatusCodes.INTERNAL_SERVER_ERROR);
      }
    },

    async update(req: Request, res: Response): Promise<void> {
      try {
        const collection = await repository.update(req.user!.id, req.params.id as string, req.body);
        if (!collection)
          return sendError(res, 'Source collection not found', StatusCodes.NOT_FOUND, 'NOT_FOUND');
        res.json({ success: true, data: { collection } });
      } catch (error) {
        await logFailure('updateSourceCollection', error);
        sendError(res, 'Could not update source collection', StatusCodes.INTERNAL_SERVER_ERROR);
      }
    },

    async delete(req: Request, res: Response): Promise<void> {
      try {
        const deleted = await repository.delete(req.user!.id, req.params.id as string);
        if (!deleted)
          return sendError(res, 'Source collection not found', StatusCodes.NOT_FOUND, 'NOT_FOUND');
        res.status(StatusCodes.NO_CONTENT).end();
      } catch (error) {
        await logFailure('deleteSourceCollection', error);
        sendError(res, 'Could not delete source collection', StatusCodes.INTERNAL_SERVER_ERROR);
      }
    },

    async listItems(req: Request, res: Response): Promise<void> {
      try {
        const userId = req.user!.id;
        const collectionId = req.params.id as string;
        if (!(await requireOwnedCollection(userId, collectionId, res))) return;
        const items = await repository.listItems(userId, collectionId);
        res.json({ success: true, data: { items } });
      } catch (error) {
        await logFailure('listSourceCollectionItems', error);
        sendError(res, 'Could not list source collection items', StatusCodes.INTERNAL_SERVER_ERROR);
      }
    },

    async addItem(req: Request, res: Response): Promise<void> {
      try {
        const userId = req.user!.id;
        const collectionId = req.params.id as string;
        if (!(await requireOwnedCollection(userId, collectionId, res))) return;
        const item = await repository.addItem(userId, collectionId, req.body);
        res.status(StatusCodes.CREATED).json({ success: true, data: { item } });
      } catch (error) {
        await logFailure('addSourceCollectionItem', error);
        sendError(res, 'Could not add source collection item', StatusCodes.INTERNAL_SERVER_ERROR);
      }
    },

    async importProjectSource(req: Request, res: Response): Promise<void> {
      try {
        const userId = req.user!.id;
        const collectionId = req.params.id as string;
        if (!(await requireOwnedCollection(userId, collectionId, res))) return;
        const source = await repository.getProjectSource(
          userId,
          req.body.projectId,
          req.body.sourceId,
        );
        if (!source)
          return sendError(
            res,
            'Saved project source not found',
            StatusCodes.NOT_FOUND,
            'NOT_FOUND',
          );

        const supportedTypes = ['web', 'paper', 'news', 'docs', 'dataset', 'file', 'other'];
        const parsedItem = sourceCollectionItemCreateSchema.safeParse({
          title: source.title,
          url: source.url,
          canonicalUrl: source.canonical_url ?? undefined,
          domain: source.domain ?? undefined,
          sourceType: supportedTypes.includes(source.source_type) ? source.source_type : 'other',
          evidenceExcerpt: source.evidence_excerpt ?? undefined,
          note: source.note,
        });
        if (!parsedItem.success) {
          return sendError(
            res,
            'Saved source metadata cannot be safely added to a collection',
            StatusCodes.UNPROCESSABLE_ENTITY,
            'INVALID_SOURCE_METADATA',
          );
        }
        const item = await repository.addItem(userId, collectionId, parsedItem.data);
        res.status(StatusCodes.CREATED).json({ success: true, data: { item } });
      } catch (error) {
        await logFailure('importProjectSourceToCollection', error);
        sendError(res, 'Could not import saved project source', StatusCodes.INTERNAL_SERVER_ERROR);
      }
    },

    async deleteItem(req: Request, res: Response): Promise<void> {
      try {
        const userId = req.user!.id;
        const collectionId = req.params.id as string;
        if (!(await requireOwnedCollection(userId, collectionId, res))) return;
        const deleted = await repository.deleteItem(
          userId,
          collectionId,
          req.params.itemId as string,
        );
        if (!deleted)
          return sendError(
            res,
            'Source collection item not found',
            StatusCodes.NOT_FOUND,
            'NOT_FOUND',
          );
        res.status(StatusCodes.NO_CONTENT).end();
      } catch (error) {
        await logFailure('deleteSourceCollectionItem', error);
        sendError(
          res,
          'Could not delete source collection item',
          StatusCodes.INTERNAL_SERVER_ERROR,
        );
      }
    },
  };
}

const sourceCollectionController = createSourceCollectionController(sourceCollectionRepository);

export const listSourceCollections = sourceCollectionController.list;
export const createSourceCollection = sourceCollectionController.create;
export const getSourceCollection = sourceCollectionController.get;
export const updateSourceCollection = sourceCollectionController.update;
export const deleteSourceCollection = sourceCollectionController.delete;
export const listSourceCollectionItems = sourceCollectionController.listItems;
export const addSourceCollectionItem = sourceCollectionController.addItem;
export const importProjectSourceToCollection = sourceCollectionController.importProjectSource;
export const deleteSourceCollectionItem = sourceCollectionController.deleteItem;
