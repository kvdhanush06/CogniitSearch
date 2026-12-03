import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { logger } from '../config/logger.js';
import { researchProjectFileRepository as files } from '../repositories/research-project-file.repository.js';
import { researchProjectRepository as projects } from '../repositories/research-project.repository.js';
import { fileAnalysisService } from '../services/file-analysis.service.js';

type UploadedRequest = Request & { file?: Express.Multer.File };

function fail(res: Response, message: string, status = StatusCodes.INTERNAL_SERVER_ERROR): void {
  res.status(status).json({ success: false, error: { message, code: 'PROJECT_FILE_ERROR' } });
}

async function ownedProject(req: Request, res: Response): Promise<boolean> {
  if (await projects.get(req.user!.id, req.params.id as string)) return true;
  fail(res, 'Research project not found', StatusCodes.NOT_FOUND);
  return false;
}

export async function listProjectFiles(req: Request, res: Response): Promise<void> {
  try {
    if (!(await ownedProject(req, res))) return;
    const fileList = await files.list(req.user!.id, req.params.id as string);
    res.json({ success: true, data: { files: fileList } });
  } catch (error) {
    logger.error({ err: error }, 'listProjectFiles failed');
    fail(res, 'Could not load project files');
  }
}

export async function uploadProjectFile(req: UploadedRequest, res: Response): Promise<void> {
  if (!(await ownedProject(req, res))) return;
  if (!req.file) return fail(res, 'Upload a file using the file field.', StatusCodes.BAD_REQUEST);
  const validation = fileAnalysisService.validateFile(
    req.file.buffer,
    req.file.originalname,
    req.file.mimetype,
  );
  if (!validation.valid) {
    return fail(
      res,
      validation.error?.message ?? 'The uploaded file is invalid.',
      StatusCodes.UNPROCESSABLE_ENTITY,
    );
  }
  try {
    const result = await fileAnalysisService.analyzeFile(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype,
    );
    const file = await files.upload(req.user!.id, req.params.id as string, {
      filename: result.document.filename,
      mimeType: result.document.mimeType,
      buffer: req.file.buffer,
      summary: result.summary,
      keyPoints: result.keyPoints,
      warnings: result.document.warnings,
      wordCount: result.wordCount,
      sections: result.document.sections,
    });
    res.status(StatusCodes.CREATED).json({ success: true, data: { file } });
  } catch (error) {
    logger.error({ err: error }, 'uploadProjectFile failed');
    const message = error instanceof Error ? error.message : '';
    if (message.includes('quota exceeded'))
      return fail(res, 'Project file limits exceeded.', StatusCodes.INSUFFICIENT_STORAGE);
    if (message.includes('limit') || message.includes('exceeds'))
      return fail(
        res,
        'The file exceeds a safe processing limit.',
        StatusCodes.UNPROCESSABLE_ENTITY,
      );
    fail(res, 'Could not save this project file');
  }
}

export async function downloadProjectFile(req: Request, res: Response): Promise<void> {
  try {
    if (!(await ownedProject(req, res))) return;
    const result = await files.download(
      req.user!.id,
      req.params.id as string,
      req.params.fileId as string,
    );
    if (!result) return fail(res, 'Project file not found', StatusCodes.NOT_FOUND);
    const fallbackName = result.file.filename.replace(/[^\x20-\x7e]|["\\]/g, '_');
    const encodedName = encodeURIComponent(result.file.filename).replace(
      /['()*]/g,
      (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    res.setHeader('Content-Type', result.file.mime_type);
    res.setHeader('Content-Length', result.bytes.length);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`,
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(StatusCodes.OK).send(result.bytes);
  } catch (error) {
    logger.error({ err: error }, 'downloadProjectFile failed');
    fail(res, 'Could not download project file');
  }
}

export async function deleteProjectFile(req: Request, res: Response): Promise<void> {
  try {
    if (!(await ownedProject(req, res))) return;
    const deleted = await files.delete(
      req.user!.id,
      req.params.id as string,
      req.params.fileId as string,
    );
    if (!deleted) return fail(res, 'Project file not found', StatusCodes.NOT_FOUND);
    res.status(StatusCodes.NO_CONTENT).end();
  } catch (error) {
    logger.error({ err: error }, 'deleteProjectFile failed');
    fail(res, 'Could not delete project file. Retry to finish cleanup.');
  }
}

export async function askProjectFiles(req: Request, res: Response): Promise<void> {
  try {
    if (!(await ownedProject(req, res))) return;
    const { fileIds, question } = req.body as { fileIds: string[]; question: string };
    const selected = await Promise.all(
      fileIds.map((id) => files.get(req.user!.id, req.params.id as string, id)),
    );
    if (selected.some((file) => !file || file.status !== 'ready')) {
      return fail(res, 'One or more project files were not found.', StatusCodes.NOT_FOUND);
    }
    const answer = fileAnalysisService.answerFromSections(
      selected.map((file) => ({ filename: file!.filename, sections: file!.sections })),
      question,
    );
    res.json({ success: true, data: answer });
  } catch (error) {
    logger.error({ err: error }, 'askProjectFiles failed');
    fail(res, 'Could not search project file evidence');
  }
}
