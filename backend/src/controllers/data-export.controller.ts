import type { Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase.js';
import { exportUserData } from '../services/user-data-export.service.js';

function waitForDrainOrClose(res: Response, signal: AbortSignal): Promise<void> {
  if (res.destroyed || signal.aborted) {
    return Promise.reject(new Error('Export client disconnected'));
  }
  return new Promise((resolve, reject) => {
    const cleanup = (): void => {
      res.off('drain', onDrain);
      res.off('close', onClose);
      signal.removeEventListener('abort', onAbort);
    };
    const onDrain = (): void => {
      cleanup();
      resolve();
    };
    const onClose = (): void => {
      cleanup();
      reject(new Error('Export client disconnected'));
    };
    const onAbort = (): void => {
      cleanup();
      reject(new Error('Export cancelled'));
    };
    if (res.destroyed || signal.aborted) {
      reject(new Error('Export client disconnected'));
      return;
    }
    res.once('drain', onDrain);
    res.once('close', onClose);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export async function exportAccountData(req: Request, res: Response): Promise<void> {
  const user = req.user;
  if (!user) {
    res.status(401).json({
      success: false,
      error: { code: 'UNAUTHENTICATED', message: 'Authentication required' },
    });
    return;
  }

  const abort = new AbortController();
  res.once('close', () => abort.abort());
  res.set({
    'Cache-Control': 'private, no-store, max-age=0',
    Pragma: 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Content-Disposition': 'attachment; filename="cogniitsearch-data-export.ndjson"',
  });
  res.status(200);

  try {
    const records = exportUserData(
      supabaseAdmin,
      user.id,
      {
        email: user.email,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
        provider: user.provider,
      },
      abort.signal,
    );
    for await (const record of records) {
      if (abort.signal.aborted || res.destroyed) return;
      if (!res.write(`${JSON.stringify(record)}\n`)) await waitForDrainOrClose(res, abort.signal);
    }
    if (!res.destroyed) res.end();
  } catch (error) {
    if (abort.signal.aborted || res.destroyed) return;
    // A partial NDJSON document has no completion sentinel and is therefore not a valid export.
    res.destroy(error instanceof Error ? error : new Error('Export failed'));
  }
}
