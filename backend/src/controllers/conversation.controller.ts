import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { logger } from '../config/logger.js';
import { conversationRepository, messageRepository } from '../repositories/index.js';
import type { CreateMessageData } from '../repositories/message.repository.js';
import type { PaginationQuery } from './validators/index.js';

export async function listConversations(req: Request, res: Response): Promise<void> {
  try {
    const userId = req.user!.id;
    const { limit, offset, includeArchived } = req.query as unknown as PaginationQuery;

    const [conversations, total] = await Promise.all([
      conversationRepository.findByUserId(userId, { limit, offset, includeArchived }),
      conversationRepository.countVisibleByUserId(userId, includeArchived),
    ]);

    res.status(StatusCodes.OK).json({
      success: true,
      data: {
        conversations,
        pagination: {
          page: Math.floor(offset / limit) + 1,
          limit,
          total,
          hasMore: offset + conversations.length < total,
        },
      },
    });
  } catch (err) {
    logger.error({ err }, 'listConversations failed');
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: { message: 'Failed to list conversations', code: 'CONVERSATION_ERROR' },
    });
  }
}

export async function createConversation(req: Request, res: Response): Promise<void> {
  try {
    const conversation = await conversationRepository.create({
      user_id: req.user!.id,
      title: req.body.title,
      query: req.body.query,
    });
    res.status(StatusCodes.CREATED).json({ success: true, data: { conversation } });
  } catch (err) {
    logger.error({ err }, 'createConversation failed');
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: { message: 'Failed to create conversation', code: 'CONVERSATION_ERROR' },
    });
  }
}

async function mutateConversation(
  req: Request,
  res: Response,
  operation: (id: string, userId: string) => ReturnType<typeof conversationRepository.archive>,
  operationName: string,
): Promise<void> {
  try {
    const conversation = await operation(req.params.id as string, req.user!.id);
    if (!conversation) {
      res.status(StatusCodes.NOT_FOUND).json({
        success: false,
        error: { message: 'Conversation not found', code: 'CONVERSATION_NOT_FOUND' },
      });
      return;
    }
    res.status(StatusCodes.OK).json({ success: true, data: { conversation } });
  } catch (err) {
    logger.error({ err, id: req.params.id }, `${operationName} failed`);
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: {
        message: `Failed to ${operationName.toLowerCase()} conversation`,
        code: 'CONVERSATION_ERROR',
      },
    });
  }
}

export function renameConversation(req: Request, res: Response): Promise<void> {
  return mutateConversation(
    req,
    res,
    (id, userId) => conversationRepository.rename(id, userId, req.body.title),
    'renameConversation',
  );
}

export function archiveConversation(req: Request, res: Response): Promise<void> {
  return mutateConversation(
    req,
    res,
    (id, userId) => conversationRepository.archive(id, userId),
    'archiveConversation',
  );
}

export function unarchiveConversation(req: Request, res: Response): Promise<void> {
  return mutateConversation(
    req,
    res,
    (id, userId) => conversationRepository.unarchive(id, userId),
    'unarchiveConversation',
  );
}

export function pinConversation(req: Request, res: Response): Promise<void> {
  return mutateConversation(
    req,
    res,
    (id, userId) => conversationRepository.pin(id, userId),
    'pinConversation',
  );
}

export function unpinConversation(req: Request, res: Response): Promise<void> {
  return mutateConversation(
    req,
    res,
    (id, userId) => conversationRepository.unpin(id, userId),
    'unpinConversation',
  );
}

export async function searchConversations(req: Request, res: Response): Promise<void> {
  try {
    const { query, includeArchived } = req.query as unknown as {
      query: string;
      includeArchived: boolean;
    };
    const conversations = await conversationRepository.searchConversations(req.user!.id, {
      query,
      includeArchived,
    });
    res.status(StatusCodes.OK).json({ success: true, data: { conversations } });
  } catch (err) {
    logger.error({ err }, 'searchConversations failed');
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: { message: 'Failed to search conversations', code: 'CONVERSATION_ERROR' },
    });
  }
}

export async function branchConversation(req: Request, res: Response): Promise<void> {
  try {
    const conversation = await conversationRepository.branchConversation(
      req.params.id as string,
      req.user!.id,
      req.body.title,
      req.body.query,
    );
    if (!conversation) {
      res
        .status(StatusCodes.NOT_FOUND)
        .json({
          success: false,
          error: { message: 'Conversation not found', code: 'CONVERSATION_NOT_FOUND' },
        });
      return;
    }
    res.status(StatusCodes.CREATED).json({ success: true, data: { conversation } });
  } catch (err) {
    logger.error({ err, id: req.params.id }, 'branchConversation failed');
    res
      .status(StatusCodes.INTERNAL_SERVER_ERROR)
      .json({
        success: false,
        error: { message: 'Failed to branch conversation', code: 'CONVERSATION_ERROR' },
      });
  }
}

export async function duplicateConversation(req: Request, res: Response): Promise<void> {
  try {
    const original = await conversationRepository.findByIdForUser(
      req.params.id as string,
      req.user!.id,
    );
    if (!original) {
      res
        .status(StatusCodes.NOT_FOUND)
        .json({
          success: false,
          error: { message: 'Conversation not found', code: 'CONVERSATION_NOT_FOUND' },
        });
      return;
    }
    const title =
      typeof req.body?.title === 'string' ? req.body.title : `Copy of ${original.title}`;
    const conversation = await conversationRepository.duplicateConversation(
      req.params.id as string,
      req.user!.id,
      title,
    );
    if (!conversation) {
      res
        .status(StatusCodes.NOT_FOUND)
        .json({
          success: false,
          error: { message: 'Conversation not found', code: 'CONVERSATION_NOT_FOUND' },
        });
      return;
    }
    res.status(StatusCodes.CREATED).json({ success: true, data: { conversation } });
  } catch (err) {
    logger.error({ err, id: req.params.id }, 'duplicateConversation failed');
    res
      .status(StatusCodes.INTERNAL_SERVER_ERROR)
      .json({
        success: false,
        error: { message: 'Failed to duplicate conversation', code: 'CONVERSATION_ERROR' },
      });
  }
}

export async function getConversationStats(req: Request, res: Response): Promise<void> {
  try {
    const stats = await conversationRepository.getConversationStats(req.user!.id);
    res.status(StatusCodes.OK).json({ success: true, data: { stats } });
  } catch (err) {
    logger.error({ err }, 'getConversationStats failed');
    res
      .status(StatusCodes.INTERNAL_SERVER_ERROR)
      .json({
        success: false,
        error: { message: 'Failed to get conversation stats', code: 'CONVERSATION_ERROR' },
      });
  }
}

export async function getConversationDetail(req: Request, res: Response): Promise<void> {
  try {
    const userId = req.user!.id;
    const id = req.params.id as string;
    const conversation = await conversationRepository.findByIdForUser(id, userId);
    if (!conversation) {
      res.status(StatusCodes.NOT_FOUND).json({
        success: false,
        error: { message: 'Conversation not found', code: 'CONVERSATION_NOT_FOUND' },
      });
      return;
    }

    const messages = await messageRepository.findByConversationId(id);
    res.status(StatusCodes.OK).json({
      success: true,
      data: {
        id: conversation.id,
        title: conversation.title,
        query: conversation.query,
        status: conversation.status,
        createdAt: conversation.created_at,
        updatedAt: conversation.updated_at,
        messages: messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          sources: m.sources,
          model: m.model,
          createdAt: m.created_at,
        })),
      },
    });
  } catch (err) {
    logger.error({ err, id: req.params.id }, 'getConversationDetail failed');
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: { message: 'Failed to fetch conversation', code: 'CONVERSATION_ERROR' },
    });
  }
}

export async function deleteConversation(req: Request, res: Response): Promise<void> {
  try {
    const userId = req.user!.id;
    const id = req.params.id as string;
    const deleted = await conversationRepository.deleteForUser(id, userId);
    if (!deleted) {
      res.status(StatusCodes.NOT_FOUND).json({
        success: false,
        error: { message: 'Conversation not found', code: 'CONVERSATION_NOT_FOUND' },
      });
      return;
    }

    res.status(StatusCodes.OK).json({ success: true, data: { ok: true } });
  } catch (err) {
    logger.error({ err, id: req.params.id }, 'deleteConversation failed');
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      error: { message: 'Failed to delete conversation', code: 'CONVERSATION_ERROR' },
    });
  }
}

export async function persistMessage(
  userId: string,
  conversationId: string,
  message: Omit<CreateMessageData, 'conversation_id'>,
): Promise<void> {
  try {
    await messageRepository.createForUser(userId, { ...message, conversation_id: conversationId });
  } catch (err) {
    logger.error({ err, conversationId }, 'persistMessage failed');
  }
}
