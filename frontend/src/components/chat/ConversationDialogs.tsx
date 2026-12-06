import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { conversationsApi } from '@/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export function BranchConversationModal({
  target,
  onCancel,
  onCreated,
}: {
  target: { id: string; title: string; query: string } | null;
  onCancel: () => void;
  onCreated: (id: string) => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const [title, setTitle] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (target && !dialog.open) dialog.showModal();
    if (!target && dialog.open) dialog.close();
    if (target) {
      setTitle(target.title);
      setQuery(target.query);
      setError(null);
    }
  }, [target]);

  return (
    <dialog ref={ref} onClose={onCancel} className="p-0 backdrop:bg-black/50">
      <Card className="w-[min(92vw,36rem)] border-0 shadow-xl">
        <CardContent className="p-6">
          <h2 className="text-lg font-semibold">Branch conversation</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            The new conversation keeps the existing messages and sources, then continues with your
            new question.
          </p>
          <form
            className="mt-4 grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!target || !title.trim() || !query.trim()) return;
              setBusy(true);
              setError(null);
              void conversationsApi
                .branch(target.id, title.trim(), query.trim())
                .then(({ conversation }) => onCreated(conversation.id))
                .catch(() => setError('Could not branch this conversation. Please try again.'))
                .finally(() => setBusy(false));
            }}
          >
            <label className="grid gap-1 text-sm">
              Title
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={120}
                required
                className="rounded-md border bg-background px-3 py-2"
              />
            </label>
            <label className="grid gap-1 text-sm">
              New question
              <textarea
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                maxLength={500}
                required
                rows={3}
                className="rounded-md border bg-background px-3 py-2"
              />
            </label>
            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !title.trim() || !query.trim()}>
                {busy ? 'Creating…' : 'Create branch'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </dialog>
  );
}

interface DeleteConfirmModalProps {
  target: { id: string; title: string } | null;
  onCancel: () => void;
  onConfirm: (id: string) => void | Promise<void>;
}

export function DeleteConfirmModal({ target, onCancel, onConfirm }: DeleteConfirmModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDialogElement | null>(null);
  // Keep the native dialog synchronized with the selected target.
  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (target && !dlg.open) {
      dlg.showModal();
    } else if (!target && dlg.open) {
      dlg.close();
    }
  }, [target]);

  return (
    <dialog
      ref={ref}
      onClose={onCancel}
      onClick={(e) => {
        // A click on the dialog surface is a backdrop click.
        if (e.target === ref.current) onCancel();
      }}
      className={cn('p-0 backdrop:bg-black/50')}
    >
      <Card className="w-full max-w-md border-0 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <CardContent className="flex flex-col gap-4 p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold">Delete conversation?</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                This will permanently delete{' '}
                <span className="font-medium text-foreground">
                  &ldquo;{target?.title || 'this conversation'}&rdquo;
                </span>{' '}
                and all of its messages. This action can&rsquo;t be undone.
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onCancel} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => {
                if (!target) return;
                setBusy(true);
                setError(null);
                void Promise.resolve(onConfirm(target.id))
                  .catch(() => setError('Could not delete this conversation. Please try again.'))
                  .finally(() => setBusy(false));
              }}
            >
              {busy ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Deleting…
                </>
              ) : (
                'Delete'
              )}
            </Button>
          </div>
          {error && (
            <p className="mt-2 text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
        </CardContent>
      </Card>
    </dialog>
  );
}
