import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  MessageSquare,
  Plus,
  Trash2,
  Loader2,
  AlertTriangle,
  Archive,
  Copy,
  Pin,
  Search,
} from 'lucide-react';
import { conversationsApi } from '@/api';
import { useConversations } from '@/hooks';
import { useChatStore, useChatSessionStore } from '@/store';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';

interface ConversationSidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ConversationSidebar({ isOpen, onClose: _onClose }: ConversationSidebarProps) {
  const { conversations, isLoading, error, refresh, search, remove } = useConversations();
  const navigate = useNavigate();
  const { id: activeId } = useParams<{ id?: string }>();
  const clearChat = useChatStore((s) => s.clearChat);
  const sessions = useChatSessionStore((s) => s.sessions);
  const evictSession = useChatSessionStore((s) => s.evictSession);

  // Custom delete-confirmation modal. We track the conversation the
  // user wants to delete; null means the modal is closed. The native
  // window.confirm() was jarring and inconsistent with the rest of
  // the UI's design language.
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string } | null>(null);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [branchTarget, setBranchTarget] = useState<{
    id: string;
    title: string;
    query: string;
  } | null>(null);

  async function runAction(action: () => Promise<void>): Promise<void> {
    setActionError(null);
    try {
      await action();
    } catch {
      setActionError('Could not update this conversation. Please try again.');
    }
  }

  useEffect(() => {
    if (isOpen) void refresh(includeArchived);
  }, [isOpen, includeArchived, refresh]);

  // Refresh when ChatPage signals a chat just completed. We don't gate
  // on `isOpen` here so the list is fresh whenever the user opens it next.
  useEffect(() => {
    const onRefresh = () => {
      void refresh(includeArchived);
    };
    window.addEventListener('cogniit:conversations:refresh', onRefresh);
    return () => window.removeEventListener('cogniit:conversations:refresh', onRefresh);
  }, [refresh, includeArchived]);

  if (!isOpen) return null;

  return (
    <>
      <aside className="flex h-full w-72 flex-col border-r border-border bg-card">
        <div className="flex items-center justify-between p-3">
          <h2 className="text-sm font-semibold">Conversations</h2>
          {/* No close button here — the hamburger in the chat page toolbar
            toggles open/close. Having two close affordances was confusing. */}
        </div>
        <div className="px-3 pb-2">
          <Button
            variant="outline"
            className="w-full justify-start gap-2"
            onClick={() => {
              // Clear the visible chat list and evict any in-flight
              // session so the next message starts fresh. The sidebar
              // itself stays open (its state lives in useUIStore and is
              // persisted — see the user's report: clicking this
              // button used to silently close the menu).
              clearChat();
              for (const sid of sessions.keys()) evictSession(sid);
              void navigate('/chat');
            }}
          >
            <Plus className="h-4 w-4" />
            New conversation
          </Button>
        </div>
        <form
          className="space-y-2 px-3 pb-3"
          onSubmit={(event) => {
            event.preventDefault();
            void search(searchText, includeArchived);
          }}
        >
          <div className="flex gap-2">
            <input
              aria-label="Search conversations"
              type="search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Search history"
              className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1.5 text-xs"
            />
            <Button
              type="submit"
              variant="outline"
              size="icon"
              aria-label="Search conversation history"
            >
              <Search className="h-4 w-4" />
            </Button>
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(event) => setIncludeArchived(event.target.checked)}
            />
            Include archived conversations
          </label>
        </form>
        {(error || actionError) && (
          <p className="px-3 pb-2 text-xs text-destructive" role="alert">
            {actionError || error}
          </p>
        )}
        <Separator />
        <ScrollArea className="flex-1">
          {isLoading && conversations.length === 0 ? (
            <div className="flex items-center justify-center p-6 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading…
            </div>
          ) : conversations.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              No conversations yet.
              <br />
              Ask a question to get started.
            </div>
          ) : (
            <ul className="p-2">
              {conversations.map((conv) => {
                const isActive = conv.id === activeId;
                return (
                  <li key={conv.id} className="group">
                    <div
                      className={cn(
                        'relative flex w-full items-start gap-2 rounded-md pl-3 pr-10 py-2 text-left text-sm transition-colors',
                        'hover:bg-accent',
                        isActive && 'bg-accent',
                      )}
                    >
                      <MessageSquare className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground" />
                      {renamingId === conv.id ? (
                        <form
                          className="min-w-0 flex-1 space-y-1"
                          onSubmit={(event) => {
                            event.preventDefault();
                            if (!renameTitle.trim()) return;
                            void runAction(async () => {
                              await conversationsApi.rename(conv.id, renameTitle.trim());
                              setRenamingId(null);
                              await refresh(includeArchived);
                            });
                          }}
                        >
                          <input
                            aria-label="Conversation title"
                            value={renameTitle}
                            onChange={(event) => setRenameTitle(event.target.value)}
                            maxLength={120}
                            autoFocus
                            className="w-full rounded border bg-background px-2 py-1 text-xs"
                          />
                          <div className="flex gap-2">
                            <button type="submit" className="text-xs text-primary">
                              Save
                            </button>
                            <button
                              type="button"
                              className="text-xs text-muted-foreground"
                              onClick={() => setRenamingId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void navigate(`/chat/${conv.id}`)}
                          className="min-w-0 flex-1 cursor-pointer bg-transparent text-left"
                        >
                          <p
                            className="line-clamp-2 break-words font-medium leading-snug"
                            title={conv.title || conv.query}
                          >
                            {conv.pinned && (
                              <Pin className="mr-1 inline h-3 w-3" aria-label="Pinned" />
                            )}
                            {conv.title || conv.query}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {new Date(conv.updated_at).toLocaleString()}
                          </p>
                        </button>
                      )}
                      <details className="absolute right-10 top-2">
                        <summary
                          aria-label={`Manage conversation ${conv.title || conv.query}`}
                          className="flex h-7 w-7 cursor-pointer list-none items-center justify-center rounded-md text-muted-foreground hover:bg-accent focus-visible:outline focus-visible:outline-2"
                        >
                          •••
                        </summary>
                        <div className="absolute right-0 z-20 mt-1 grid min-w-36 gap-1 rounded-md border bg-popover p-1 text-popover-foreground shadow-lg">
                          <button
                            type="button"
                            className="rounded px-2 py-1.5 text-left text-xs hover:bg-accent"
                            onClick={(event) => {
                              setRenameTitle(conv.title || conv.query);
                              setRenamingId(conv.id);
                              event.currentTarget.closest('details')?.removeAttribute('open');
                            }}
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            className="rounded px-2 py-1.5 text-left text-xs hover:bg-accent"
                            onClick={(event) => {
                              setBranchTarget({
                                id: conv.id,
                                title: `Branch of ${conv.title || conv.query}`.slice(0, 120),
                                query: '',
                              });
                              event.currentTarget.closest('details')?.removeAttribute('open');
                            }}
                          >
                            Branch with a new question…
                          </button>
                          <button
                            type="button"
                            className="rounded px-2 py-1.5 text-left text-xs hover:bg-accent"
                            onClick={() =>
                              void runAction(async () => {
                                await conversationsApi.pin(conv.id, !conv.pinned);
                                await refresh(includeArchived);
                              })
                            }
                          >
                            <Pin className="mr-1 inline h-3 w-3" /> {conv.pinned ? 'Unpin' : 'Pin'}
                          </button>
                          <button
                            type="button"
                            className="rounded px-2 py-1.5 text-left text-xs hover:bg-accent"
                            onClick={() =>
                              void runAction(async () => {
                                await conversationsApi.archive(conv.id, !conv.archived);
                                await refresh(includeArchived);
                              })
                            }
                          >
                            <Archive className="mr-1 inline h-3 w-3" />{' '}
                            {conv.archived ? 'Restore' : 'Archive'}
                          </button>
                          <button
                            type="button"
                            className="rounded px-2 py-1.5 text-left text-xs hover:bg-accent"
                            onClick={() =>
                              void runAction(async () => {
                                const { conversation } = await conversationsApi.duplicate(conv.id);
                                await refresh(includeArchived);
                                await navigate(`/chat/${conversation.id}`);
                              })
                            }
                          >
                            <Copy className="mr-1 inline h-3 w-3" /> Duplicate
                          </button>
                        </div>
                      </details>
                      <button
                        type="button"
                        aria-label="Delete conversation"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPendingDelete({ id: conv.id, title: conv.title || conv.query });
                        }}
                        className="absolute right-2 top-2 flex h-7 w-7 flex-shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </ScrollArea>
      </aside>

      {/* Custom delete-confirmation modal. The native dialog element
        opens in the browser's top layer (escaping any
        overflow:hidden / transform ancestors) and gives us focus
        trapping, an inert backdrop, and Esc-to-close for free. */}
      <DeleteConfirmModal
        target={pendingDelete}
        onCancel={() => setPendingDelete(null)}
        onConfirm={async (id) => {
          setPendingDelete(null);
          await remove(id);
          // If the user just deleted the conversation they were
          // currently viewing, drop them back to a fresh chat and
          // clear local state. Same as the "new conversation" path.
          if (id === activeId) {
            clearChat();
            for (const sid of sessions.keys()) evictSession(sid);
            void navigate('/chat');
          }
        }}
      />
      <BranchConversationModal
        target={branchTarget}
        onCancel={() => setBranchTarget(null)}
        onCreated={async (id) => {
          setBranchTarget(null);
          await refresh(includeArchived);
          await navigate(`/chat/${id}`);
        }}
      />
    </>
  );
}

function BranchConversationModal({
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

function DeleteConfirmModal({ target, onCancel, onConfirm }: DeleteConfirmModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDialogElement | null>(null);
  // Sync the imperative showModal()/close() with the React state.
  // When `target` flips from null→{…} we open; when it flips to null
  // we close. The dialog's own onClose handler does the state flip
  // the other direction, so cancelling via the Cancel button or the
  // Esc key both end up clearing `target`.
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
        // Click on the backdrop (outside the inner card) closes.
        // The dialog itself fills the viewport; clicks on the card
        // don't have e.target === dialog.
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
