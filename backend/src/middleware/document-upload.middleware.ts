import multer from 'multer';
import type { Request, Response, NextFunction } from 'express';

const parser = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024,
    files: 2,
    fields: 4,
    fieldSize: 8 * 1024,
    parts: 6,
  },
});

function wrapUpload(
  parse: ReturnType<typeof parser.single>,
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    parse(req, res, (error: unknown) => {
      if (!error) return next();
      if (error instanceof multer.MulterError) {
        const tooLarge = error.code === 'LIMIT_FILE_SIZE';
        res.status(tooLarge ? 413 : 400).json({
          success: false,
          error: {
            message: tooLarge
              ? 'The uploaded file exceeds the 50 MB limit.'
              : 'The upload contains unsupported fields or too many files.',
            code: tooLarge ? 'FILE_TOO_LARGE' : 'INVALID_UPLOAD',
          },
        });
        return;
      }
      next(error);
    });
  };
}

export const uploadSingleDocument = wrapUpload(parser.single('file'));
export const uploadTwoDocuments = wrapUpload(
  parser.fields([
    { name: 'doc1', maxCount: 1 },
    { name: 'doc2', maxCount: 1 },
  ]),
);
