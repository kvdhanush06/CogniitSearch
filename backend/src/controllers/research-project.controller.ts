import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { logger } from '../config/logger.js';
import {
  conversationRepository,
  researchProjectRepository as projects,
} from '../repositories/index.js';
import type { ResearchProject } from '../repositories/index.js';
import { answerService } from '../services/answer.service.js';
import type { BuiltContext } from '../services/search.types.js';
import { researchProjectFileRepository as projectFiles } from '../repositories/research-project-file.repository.js';

function fail(res: Response, message: string, status = StatusCodes.INTERNAL_SERVER_ERROR): void {
  res.status(status).json({ success: false, error: { message, code: 'RESEARCH_PROJECT_ERROR' } });
}

async function ownedProject(req: Request, res: Response): Promise<ResearchProject | null> {
  const project = await projects.get(req.user!.id, req.params.id as string);
  if (!project) fail(res, 'Research project not found', StatusCodes.NOT_FOUND);
  return project;
}

export async function listResearchProjects(req: Request, res: Response): Promise<void> {
  try {
    const { includeArchived } = req.query as unknown as { includeArchived: boolean };
    const data = await projects.list(req.user!.id, includeArchived);
    res.json({ success: true, data: { projects: data } });
  } catch (error) {
    logger.error({ err: error }, 'listResearchProjects failed');
    fail(res, 'Failed to list research projects');
  }
}

export async function searchResearchProjects(req: Request, res: Response): Promise<void> {
  try {
    const { query, includeArchived } = req.query as unknown as {
      query: string;
      includeArchived: boolean;
    };
    const data = await projects.search(req.user!.id, query, includeArchived);
    res.json({ success: true, data: { projects: data } });
  } catch (error) {
    logger.error({ err: error }, 'searchResearchProjects failed');
    fail(res, 'Failed to search research projects');
  }
}

export async function createResearchProject(req: Request, res: Response): Promise<void> {
  try {
    const project = await projects.create(req.user!.id, req.body);
    res.status(StatusCodes.CREATED).json({ success: true, data: { project } });
  } catch (error) {
    logger.error({ err: error }, 'createResearchProject failed');
    fail(res, 'Failed to create research project');
  }
}

export async function updateResearchProject(req: Request, res: Response): Promise<void> {
  try {
    const project = await projects.update(req.user!.id, req.params.id as string, req.body);
    if (!project) return fail(res, 'Research project not found', StatusCodes.NOT_FOUND);
    res.json({ success: true, data: { project } });
  } catch (error) {
    logger.error({ err: error }, 'updateResearchProject failed');
    fail(res, 'Failed to update research project');
  }
}

export async function deleteResearchProject(req: Request, res: Response): Promise<void> {
  try {
    const project = await projects.get(req.user!.id, req.params.id as string);
    if (!project) return fail(res, 'Research project not found', StatusCodes.NOT_FOUND);
    await projectFiles.removeProjectObjects(req.user!.id, project.id);
    const deleted = await projects.delete(req.user!.id, req.params.id as string);
    if (!deleted) return fail(res, 'Research project not found', StatusCodes.NOT_FOUND);
    res.status(StatusCodes.NO_CONTENT).end();
  } catch (error) {
    logger.error({ err: error }, 'deleteResearchProject failed');
    fail(res, 'Failed to delete research project');
  }
}

export async function getResearchProject(req: Request, res: Response): Promise<void> {
  try {
    const project = await ownedProject(req, res);
    if (!project) return;
    const userId = req.user!.id;
    const [conversations, sources, notes, findings, reports, files] = await Promise.all([
      projects.listConversations(userId, project.id),
      projects.listSources(userId, project.id),
      projects.listNotes(userId, project.id),
      projects.listFindings(userId, project.id),
      projects.listReports(userId, project.id),
      projectFiles.list(userId, project.id),
    ]);
    res.json({
      success: true,
      data: { project, conversations, sources, notes, findings, reports, files },
    });
  } catch (error) {
    logger.error({ err: error }, 'getResearchProject failed');
    fail(res, 'Failed to load research project');
  }
}

export async function listProjectFindings(req: Request, res: Response): Promise<void> {
  try {
    const project = await ownedProject(req, res);
    if (!project) return;
    const findings = await projects.listFindings(req.user!.id, project.id);
    res.json({ success: true, data: { findings } });
  } catch (error) {
    logger.error({ err: error }, 'listProjectFindings failed');
    fail(res, 'Could not load project findings');
  }
}

export async function createProjectFinding(req: Request, res: Response): Promise<void> {
  try {
    const project = await ownedProject(req, res);
    if (!project) return;
    const finding = await projects.createFinding(req.user!.id, project.id, req.body);
    if (!finding) {
      return fail(
        res,
        'One or more linked sources are not saved in this project',
        StatusCodes.UNPROCESSABLE_ENTITY,
      );
    }
    res.status(StatusCodes.CREATED).json({ success: true, data: { finding } });
  } catch (error) {
    logger.error({ err: error }, 'createProjectFinding failed');
    fail(res, 'Could not create project finding');
  }
}

export async function updateProjectFinding(req: Request, res: Response): Promise<void> {
  try {
    const project = await ownedProject(req, res);
    if (!project) return;
    const finding = await projects.updateFinding(
      req.user!.id,
      project.id,
      req.params.findingId as string,
      req.body,
    );
    if (!finding) return fail(res, 'Project finding not found', StatusCodes.NOT_FOUND);
    res.json({ success: true, data: { finding } });
  } catch (error) {
    logger.error({ err: error }, 'updateProjectFinding failed');
    fail(res, 'Could not update project finding');
  }
}

export async function deleteProjectFinding(req: Request, res: Response): Promise<void> {
  try {
    const project = await ownedProject(req, res);
    if (!project) return;
    const deleted = await projects.deleteFinding(
      req.user!.id,
      project.id,
      req.params.findingId as string,
    );
    if (!deleted) return fail(res, 'Project finding not found', StatusCodes.NOT_FOUND);
    res.status(StatusCodes.NO_CONTENT).end();
  } catch (error) {
    logger.error({ err: error }, 'deleteProjectFinding failed');
    fail(res, 'Could not delete project finding');
  }
}

export async function generateProjectReport(req: Request, res: Response): Promise<void> {
  try {
    const project = await ownedProject(req, res);
    if (!project) return;
    const storedSources = (await projects.listSources(req.user!.id, project.id)) as Array<{
      id: string;
      url: string;
      canonical_url: string | null;
      title: string;
      domain: string | null;
      source_type: string;
      evidence_excerpt: string | null;
    }>;
    const sources = storedSources.filter((source) => source.evidence_excerpt?.trim());
    if (sources.length === 0) {
      return fail(
        res,
        'Save at least one source with an evidence excerpt before generating a report',
        StatusCodes.UNPROCESSABLE_ENTITY,
      );
    }
    const selectedSources = sources.slice(0, 10);
    const context: BuiltContext = {
      query: req.body.query,
      sources: selectedSources.map((source) => ({
        url: source.canonical_url || source.url,
        title: source.title,
        content: source.evidence_excerpt?.slice(0, 3000) ?? '',
        relevanceScore: 1,
        domain: source.domain || new URL(source.url).hostname,
        sourceType: ['paper', 'news', 'docs'].includes(source.source_type)
          ? (source.source_type as 'paper' | 'news' | 'docs')
          : 'web',
      })),
      totalSources: selectedSources.length,
      contextLength: selectedSources.reduce(
        (sum, source) => sum + Math.min(source.evidence_excerpt?.length ?? 0, 3000),
        0,
      ),
      metadata: { searchDuration: 0, crawlDuration: 0, rankingDuration: 0, totalDuration: 0 },
    };
    const answer = await answerService.generateAnswer(req.body.query, context, {
      enableCitationValidation: true,
      mode: 'deep',
    });
    if (!answer.answer.trim()) {
      return fail(
        res,
        'The saved evidence did not support a report. Add stronger source excerpts and try again.',
        StatusCodes.UNPROCESSABLE_ENTITY,
      );
    }
    const report = await projects.createReport(req.user!.id, project.id, {
      title: req.body.title,
      content: answer.answer,
      sourceIds: selectedSources.map((source) => source.id),
    });
    res.status(StatusCodes.CREATED).json({ success: true, data: { report, answer } });
  } catch (error) {
    logger.error({ err: error }, 'generateProjectReport failed');
    fail(res, 'Could not generate project report', StatusCodes.BAD_GATEWAY);
  }
}

export async function addProjectConversation(req: Request, res: Response): Promise<void> {
  try {
    const project = await ownedProject(req, res);
    if (!project) return;
    const conversation = await conversationRepository.findByIdForUser(
      req.body.conversationId,
      req.user!.id,
    );
    if (!conversation) return fail(res, 'Conversation not found', StatusCodes.NOT_FOUND);
    await projects.addConversation(req.user!.id, project.id, req.body.conversationId);
    res.status(StatusCodes.CREATED).json({ success: true });
  } catch (error) {
    logger.error({ err: error }, 'addProjectConversation failed');
    fail(res, 'Could not add conversation');
  }
}

export async function removeProjectConversation(req: Request, res: Response): Promise<void> {
  try {
    const project = await ownedProject(req, res);
    if (!project) return;
    const removed = await projects.removeConversation(
      req.user!.id,
      project.id,
      req.params.conversationId as string,
    );
    if (!removed) return fail(res, 'Project conversation not found', StatusCodes.NOT_FOUND);
    res.status(StatusCodes.NO_CONTENT).end();
  } catch (error) {
    logger.error({ err: error }, 'removeProjectConversation failed');
    fail(res, 'Could not remove conversation');
  }
}

export async function saveProjectSource(req: Request, res: Response): Promise<void> {
  try {
    const project = await ownedProject(req, res);
    if (!project) return;
    const source = await projects.saveSource(req.user!.id, project.id, req.body);
    res.status(StatusCodes.CREATED).json({ success: true, data: { source } });
  } catch (error) {
    logger.error({ err: error }, 'saveProjectSource failed');
    fail(res, 'Could not save source');
  }
}

export async function removeProjectSource(req: Request, res: Response): Promise<void> {
  try {
    const project = await ownedProject(req, res);
    if (!project) return;
    const removed = await projects.removeSource(
      req.user!.id,
      project.id,
      req.params.sourceId as string,
    );
    if (!removed) return fail(res, 'Project source not found', StatusCodes.NOT_FOUND);
    res.status(StatusCodes.NO_CONTENT).end();
  } catch (error) {
    logger.error({ err: error }, 'removeProjectSource failed');
    fail(res, 'Could not remove source');
  }
}

export async function createProjectNote(req: Request, res: Response): Promise<void> {
  try {
    const project = await ownedProject(req, res);
    if (!project) return;
    const note = await projects.createNote(req.user!.id, project.id, req.body);
    res.status(StatusCodes.CREATED).json({ success: true, data: { note } });
  } catch (error) {
    logger.error({ err: error }, 'createProjectNote failed');
    fail(res, 'Could not create project note');
  }
}

export async function updateProjectNote(req: Request, res: Response): Promise<void> {
  try {
    const project = await ownedProject(req, res);
    if (!project) return;
    const note = await projects.updateNote(
      req.user!.id,
      project.id,
      req.params.noteId as string,
      req.body,
    );
    if (!note) return fail(res, 'Project note not found', StatusCodes.NOT_FOUND);
    res.json({ success: true, data: { note } });
  } catch (error) {
    logger.error({ err: error }, 'updateProjectNote failed');
    fail(res, 'Could not update project note');
  }
}

export async function deleteProjectNote(req: Request, res: Response): Promise<void> {
  try {
    const project = await ownedProject(req, res);
    if (!project) return;
    const deleted = await projects.deleteNote(
      req.user!.id,
      project.id,
      req.params.noteId as string,
    );
    if (!deleted) return fail(res, 'Project note not found', StatusCodes.NOT_FOUND);
    res.status(StatusCodes.NO_CONTENT).end();
  } catch (error) {
    logger.error({ err: error }, 'deleteProjectNote failed');
    fail(res, 'Could not delete project note');
  }
}
