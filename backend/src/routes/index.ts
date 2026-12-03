import { Router } from 'express';
import { z } from 'zod';
import {
  search,
  chat,
  health,
  startGoogleSignIn,
  handleOAuthCallback,
  logout,
  me,
  listConversations,
  getConversationDetail,
  deleteConversation,
  createConversation,
  renameConversation,
  archiveConversation,
  unarchiveConversation,
  pinConversation,
  unpinConversation,
  searchConversations,
  branchConversation,
  duplicateConversation,
  getConversationStats,
  reattachStream,
  uploadDocument,
  getSummary,
  getKeyPoints,
  compareDocuments,
  answerFromDocument,
} from '../controllers/index.js';
import {
  validateBody,
  validateParams,
  validateQuery,
  searchRequestSchema,
  chatRequestSchema,
  conversationParamsSchema,
  reattachStreamParamsSchema,
  paginationQuerySchema,
  conversationCreateSchema,
  conversationRenameSchema,
  conversationSearchSchema,
  conversationBranchSchema,
  conversationDuplicateSchema,
  strictObject,
} from '../controllers/validators/index.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { rateLimit } from '../middleware/rateLimit.middleware.js';
import { uploadSingleDocument, uploadTwoDocuments } from '../middleware/document-upload.middleware.js';

const router: Router = Router();

router.get('/health', health);

router.post('/auth/google', startGoogleSignIn);
router.get('/auth/callback', handleOAuthCallback);
router.post('/auth/logout', logout);
router.get('/auth/me', requireAuth, me);

router.post('/search', rateLimit, validateBody(searchRequestSchema), search);

// Apply filter schema for query parameters
const searchFilterSchema = strictObject({
  dateFrom: z.string().trim().optional(),
  dateTo: z.string().trim().optional(),
  domain: z.string().trim().max(100).optional(),
  sourceType: z.string().trim().max(50).optional(),
  language: z.string().trim().max(10).optional(),
  contentType: z.string().trim().max(50).optional(),
  country: z.string().trim().max(10).optional(),
});

// Filter query parameters (optional, passed as query string)
router.get('/search/filters', rateLimit, validateQuery(searchFilterSchema), async (req, res) => {
  const { dateFrom, dateTo, domain, sourceType, language, contentType, country } = req.query;
  res.json({ filters: { dateFrom, dateTo, domain, sourceType, language, contentType, country } });
});
router.post('/chat', rateLimit, validateBody(chatRequestSchema), chat);

router.use('/conversations', requireAuth, rateLimit);
router.get(
  '/conversations/search',
  requireAuth,
  validateQuery(conversationSearchSchema),
  searchConversations,
);
router.get('/conversations/stats', requireAuth, getConversationStats);
router.post(
  '/conversations',
  requireAuth,
  validateBody(conversationCreateSchema),
  createConversation,
);
router.patch(
  '/conversations/:id',
  requireAuth,
  validateParams(conversationParamsSchema),
  validateBody(conversationRenameSchema),
  renameConversation,
);
router.post(
  '/conversations/:id/archive',
  requireAuth,
  validateParams(conversationParamsSchema),
  archiveConversation,
);
router.post(
  '/conversations/:id/unarchive',
  requireAuth,
  validateParams(conversationParamsSchema),
  unarchiveConversation,
);
router.post(
  '/conversations/:id/pin',
  requireAuth,
  validateParams(conversationParamsSchema),
  pinConversation,
);
router.post(
  '/conversations/:id/unpin',
  requireAuth,
  validateParams(conversationParamsSchema),
  unpinConversation,
);
router.post(
  '/conversations/:id/branch',
  requireAuth,
  validateParams(conversationParamsSchema),
  validateBody(conversationBranchSchema),
  branchConversation,
);
router.post(
  '/conversations/:id/duplicate',
  requireAuth,
  validateParams(conversationParamsSchema),
  validateBody(conversationDuplicateSchema),
  duplicateConversation,
);

router.get('/conversations', requireAuth, validateQuery(paginationQuerySchema), listConversations);
router.get(
  '/conversations/:id',
  requireAuth,
  validateParams(conversationParamsSchema),
  getConversationDetail,
);
router.delete(
  '/conversations/:id',
  requireAuth,
  validateParams(conversationParamsSchema),
  deleteConversation,
);
router.get(
  '/conversations/:id/messages/:messageId/stream',
  requireAuth,
  validateParams(reattachStreamParamsSchema),
  reattachStream,
);

// Legacy alias remains protected by the same authentication boundary.
router.get(
  '/conversation/:id',
  requireAuth,
  rateLimit,
  validateParams(conversationParamsSchema),
  getConversationDetail,
);

router.post('/file-analysis/upload', requireAuth, rateLimit, uploadSingleDocument, uploadDocument);
router.post('/file-analysis/summary', requireAuth, rateLimit, uploadSingleDocument, getSummary);
router.post('/file-analysis/key-points', requireAuth, rateLimit, uploadSingleDocument, getKeyPoints);
router.post('/file-analysis/compare', requireAuth, rateLimit, uploadTwoDocuments, compareDocuments);
router.post('/file-analysis/ask', requireAuth, rateLimit, uploadSingleDocument, answerFromDocument);

export default router;
