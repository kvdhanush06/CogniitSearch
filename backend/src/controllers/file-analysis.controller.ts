import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';

import { fileAnalysisService } from '../services/file-analysis.service.js';

type UploadedRequest = Request & { file?: Express.Multer.File };
type ComparedRequest = Request & {
  files?: { doc1?: Express.Multer.File[]; doc2?: Express.Multer.File[] };
};

function missingFile(res: Response): void {
  res.status(StatusCodes.BAD_REQUEST).json({
    success: false,
    error: { message: 'Upload a file using the file field.', code: 'NO_FILE_UPLOADED' },
  });
}

function processingError(res: Response, code: string): void {
  res.status(StatusCodes.UNPROCESSABLE_ENTITY).json({
    success: false,
    error: {
      message: 'The file could not be safely processed. Check the format and try again.',
      code,
    },
  });
}

export async function uploadDocument(req: UploadedRequest, res: Response): Promise<void> {
  if (!req.file) return missingFile(res);
  try {
    const result = await fileAnalysisService.analyzeFile(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype,
    );
    res.status(StatusCodes.OK).json({ success: true, data: result });
  } catch {
    processingError(res, 'FILE_ANALYSIS_ERROR');
  }
}

export async function getSummary(req: UploadedRequest, res: Response): Promise<void> {
  if (!req.file) return missingFile(res);
  try {
    const result = await fileAnalysisService.analyzeFile(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype,
    );
    res.status(StatusCodes.OK).json({
      success: true,
      data: {
        summary: result.summary,
        keyPoints: result.keyPoints,
        wordCount: result.wordCount,
        citations: result.citations,
        warnings: result.document.warnings,
      },
    });
  } catch {
    processingError(res, 'SUMMARY_ERROR');
  }
}

export async function getKeyPoints(req: UploadedRequest, res: Response): Promise<void> {
  if (!req.file) return missingFile(res);
  try {
    const result = await fileAnalysisService.analyzeFile(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype,
    );
    res.status(StatusCodes.OK).json({
      success: true,
      data: {
        keyPoints: result.keyPoints,
        wordCount: result.wordCount,
        warnings: result.document.warnings,
      },
    });
  } catch {
    processingError(res, 'KEY_POINTS_ERROR');
  }
}

export async function compareDocuments(req: ComparedRequest, res: Response): Promise<void> {
  const first = req.files?.doc1?.[0];
  const second = req.files?.doc2?.[0];
  if (!first || !second) {
    res.status(StatusCodes.BAD_REQUEST).json({
      success: false,
      error: {
        message: 'Upload two files using the doc1 and doc2 fields.',
        code: 'MISSING_REQUIRED_FILES',
      },
    });
    return;
  }
  try {
    const comparison = await fileAnalysisService.compareDocuments(
      first.buffer,
      first.originalname,
      first.mimetype,
      second.buffer,
      second.originalname,
      second.mimetype,
    );
    res.status(StatusCodes.OK).json({ success: true, data: comparison });
  } catch {
    processingError(res, 'COMPARISON_ERROR');
  }
}

export async function answerFromDocument(req: UploadedRequest, res: Response): Promise<void> {
  if (!req.file) return missingFile(res);
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  if (!question || question.length > 500) {
    res.status(StatusCodes.BAD_REQUEST).json({
      success: false,
      error: {
        message: 'Provide a question between 1 and 500 characters.',
        code: 'INVALID_QUESTION',
      },
    });
    return;
  }
  try {
    const result = await fileAnalysisService.answerFromDocument(
      req.file.buffer,
      req.file.mimetype,
      question,
      req.file.originalname,
    );
    res.status(StatusCodes.OK).json({ success: true, data: result });
  } catch {
    processingError(res, 'ANSWER_ERROR');
  }
}
