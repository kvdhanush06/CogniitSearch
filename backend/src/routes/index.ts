import { Router } from 'express';
import {
  exportAccountData,
  search,
  getSearchFilterResponse,
  chat,
  health,
  readiness,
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
  listProjectFiles,
  uploadProjectFile,
  downloadProjectFile,
  deleteProjectFile,
  askProjectFiles,
  listResearchProjects,
  searchResearchProjects,
  createResearchProject,
  updateResearchProject,
  deleteResearchProject,
  getResearchProject,
  addProjectConversation,
  removeProjectConversation,
  saveProjectSource,
  removeProjectSource,
  createProjectNote,
  updateProjectNote,
  deleteProjectNote,
  listProjectFindings,
  createProjectFinding,
  updateProjectFinding,
  deleteProjectFinding,
  generateProjectReport,
  listSourceCollections,
  createSourceCollection,
  getSourceCollection,
  updateSourceCollection,
  deleteSourceCollection,
  listSourceCollectionItems,
  addSourceCollectionItem,
  importProjectSourceToCollection,
  deleteSourceCollectionItem,
  listQueryTemplates,
  createQueryTemplate,
  updateQueryTemplate,
  deleteQueryTemplate,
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
  projectParamsSchema,
  projectCreateSchema,
  projectUpdateSchema,
  projectSearchSchema,
  projectNoteCreateSchema,
  projectFindingCreateSchema,
  projectFindingUpdateSchema,
  projectFindingParamsSchema,
  projectSourceCreateSchema,
  projectConversationCreateSchema,
  projectReportCreateSchema,
  sourceCollectionCreateSchema,
  sourceCollectionUpdateSchema,
  sourceCollectionItemCreateSchema,
  sourceCollectionProjectSourceImportSchema,
  sourceCollectionParamsSchema,
  sourceCollectionItemParamsSchema,
  projectFileParamsSchema,
  projectFileAskSchema,
  queryTemplateCreateSchema,
  queryTemplateUpdateSchema,
  queryTemplateIdParamsSchema,
  queryTemplateListQuerySchema,
} from '../controllers/validators/index.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { rateLimit } from '../middleware/rateLimit.middleware.js';
import {
  uploadSingleDocument,
  uploadTwoDocuments,
} from '../middleware/document-upload.middleware.js';

const router: Router = Router();

router.get('/health', health);
router.get('/ready', readiness);

router.post('/auth/google', startGoogleSignIn);
router.get('/auth/callback', handleOAuthCallback);
router.post('/auth/logout', logout);
router.get('/auth/me', requireAuth, me);

router.get('/account/export', requireAuth, rateLimit, exportAccountData);

router.use('/projects', requireAuth, rateLimit);
router.get('/projects/search', validateQuery(projectSearchSchema), searchResearchProjects);
router.get('/projects', listResearchProjects);
router.post('/projects', validateBody(projectCreateSchema), createResearchProject);
router.get('/projects/:id', validateParams(projectParamsSchema), getResearchProject);
router.patch(
  '/projects/:id',
  validateParams(projectParamsSchema),
  validateBody(projectUpdateSchema),
  updateResearchProject,
);
router.delete('/projects/:id', validateParams(projectParamsSchema), deleteResearchProject);
router.get('/projects/:id/files', validateParams(projectParamsSchema), listProjectFiles);
router.post(
  '/projects/:id/files/ask',
  validateParams(projectParamsSchema),
  validateBody(projectFileAskSchema),
  askProjectFiles,
);
router.post(
  '/projects/:id/files',
  validateParams(projectParamsSchema),
  uploadSingleDocument,
  uploadProjectFile,
);
router.get(
  '/projects/:id/files/:fileId/download',
  validateParams(projectFileParamsSchema),
  downloadProjectFile,
);
router.delete(
  '/projects/:id/files/:fileId',
  validateParams(projectFileParamsSchema),
  deleteProjectFile,
);
router.post(
  '/projects/:id/conversations',
  validateParams(projectParamsSchema),
  validateBody(projectConversationCreateSchema),
  addProjectConversation,
);
router.delete(
  '/projects/:id/conversations/:conversationId',
  validateParams(
    projectParamsSchema.extend({
      conversationId: projectConversationCreateSchema.shape.conversationId,
    }),
  ),
  removeProjectConversation,
);
router.post(
  '/projects/:id/sources',
  validateParams(projectParamsSchema),
  validateBody(projectSourceCreateSchema),
  saveProjectSource,
);
router.delete(
  '/projects/:id/sources/:sourceId',
  validateParams(projectParamsSchema.extend({ sourceId: projectParamsSchema.shape.id })),
  removeProjectSource,
);
router.post(
  '/projects/:id/notes',
  validateParams(projectParamsSchema),
  validateBody(projectNoteCreateSchema),
  createProjectNote,
);
router.get('/projects/:id/findings', validateParams(projectParamsSchema), listProjectFindings);
router.post(
  '/projects/:id/findings',
  validateParams(projectParamsSchema),
  validateBody(projectFindingCreateSchema),
  createProjectFinding,
);
router.patch(
  '/projects/:id/findings/:findingId',
  validateParams(projectFindingParamsSchema),
  validateBody(projectFindingUpdateSchema),
  updateProjectFinding,
);
router.delete(
  '/projects/:id/findings/:findingId',
  validateParams(projectFindingParamsSchema),
  deleteProjectFinding,
);
router.post(
  '/projects/:id/reports/generate',
  validateParams(projectParamsSchema),
  validateBody(projectReportCreateSchema),
  generateProjectReport,
);
router.patch(
  '/projects/:id/notes/:noteId',
  validateParams(projectParamsSchema.extend({ noteId: projectParamsSchema.shape.id })),
  validateBody(projectNoteCreateSchema.partial()),
  updateProjectNote,
);
router.delete(
  '/projects/:id/notes/:noteId',
  validateParams(projectParamsSchema.extend({ noteId: projectParamsSchema.shape.id })),
  deleteProjectNote,
);

router.use('/collections', requireAuth, rateLimit);
router.get('/collections', listSourceCollections);
router.post('/collections', validateBody(sourceCollectionCreateSchema), createSourceCollection);
router.get('/collections/:id', validateParams(sourceCollectionParamsSchema), getSourceCollection);
router.patch(
  '/collections/:id',
  validateParams(sourceCollectionParamsSchema),
  validateBody(sourceCollectionUpdateSchema),
  updateSourceCollection,
);
router.delete(
  '/collections/:id',
  validateParams(sourceCollectionParamsSchema),
  deleteSourceCollection,
);
router.get(
  '/collections/:id/items',
  validateParams(sourceCollectionParamsSchema),
  listSourceCollectionItems,
);
router.post(
  '/collections/:id/items',
  validateParams(sourceCollectionParamsSchema),
  validateBody(sourceCollectionItemCreateSchema),
  addSourceCollectionItem,
);
router.post(
  '/collections/:id/items/project-source',
  validateParams(sourceCollectionParamsSchema),
  validateBody(sourceCollectionProjectSourceImportSchema),
  importProjectSourceToCollection,
);
router.delete(
  '/collections/:id/items/:itemId',
  validateParams(sourceCollectionItemParamsSchema),
  deleteSourceCollectionItem,
);

router.use('/query-templates', requireAuth, rateLimit);
router.get('/query-templates', validateQuery(queryTemplateListQuerySchema), listQueryTemplates);
router.post('/query-templates', validateBody(queryTemplateCreateSchema), createQueryTemplate);
router.patch(
  '/query-templates/:id',
  validateParams(queryTemplateIdParamsSchema),
  validateBody(queryTemplateUpdateSchema),
  updateQueryTemplate,
);
router.delete(
  '/query-templates/:id',
  validateParams(queryTemplateIdParamsSchema),
  deleteQueryTemplate,
);

router.post('/search', rateLimit, validateBody(searchRequestSchema), search);

router.get('/search/filters', rateLimit, (_req, res) => {
  res.json(getSearchFilterResponse());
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
router.post(
  '/file-analysis/key-points',
  requireAuth,
  rateLimit,
  uploadSingleDocument,
  getKeyPoints,
);
router.post('/file-analysis/compare', requireAuth, rateLimit, uploadTwoDocuments, compareDocuments);
router.post('/file-analysis/ask', requireAuth, rateLimit, uploadSingleDocument, answerFromDocument);

export default router;
