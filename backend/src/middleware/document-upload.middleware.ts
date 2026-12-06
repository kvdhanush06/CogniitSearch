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

let activeUploadRequests = 0;
const MAX_CONCURRENT_UPLOAD_REQUESTS = 1;

function wrapUpload(
  parse: ReturnType<typeof parser.single>,
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next): void => {
    if (activeUploadRequests >= MAX_CONCURRENT_UPLOAD_REQUESTS) {
      res.setHeader('Retry-After', '1');
      res.status(503).json({
        success: false,
        error: { message: 'Upload capacity is busy. Try again shortly.', code: 'UPLOAD_BUSY' },
      });
      return;
    }

    activeUploadRequests += 1;
    let released = false;
    const releaseUploadSlot = (): void => {
      if (released) return;
      released = true;
      activeUploadRequests -= 1;
    };
    res.once('finish', releaseUploadSlot);
    res.once('close', releaseUploadSlot);

    parse(req, res, (error: unknown): void => {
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
