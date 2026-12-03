import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { conversationsApi, researchProjectApi, sourceCollectionApi } from '@/api';
import type {
  ConversationListItem,
  ProjectSource,
  ResearchProject,
  SourceCollection,
  SourceCollectionInput,
  SourceCollectionItem,
  SourceCollectionItemInput,
  SourceCollectionScope,
} from '@/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { buildRisReferences, sourceCollectionFilename } from '@/lib/source-reference-export';

export function CollectionsPage() {
  const [collections, setCollections] = useState<SourceCollection[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [items, setItems] = useState<SourceCollectionItem[]>([]);
  const [projects, setProjects] = useState<ResearchProject[]>([]);
  const [conversations, setConversations] = useState<ConversationListItem[]>([]);
  const [projectSources, setProjectSources] = useState<ProjectSource[]>([]);
  const [scope, setScope] = useState<SourceCollectionScope>('user');
  const [scopeResourceId, setScopeResourceId] = useState('');
  const [newName, setNewName] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [sourceType, setSourceType] = useState<SourceCollectionItemInput['sourceType']>('web');
  const [excerpt, setExcerpt] = useState('');
  const [note, setNote] = useState('');
  const [importProjectId, setImportProjectId] = useState('');
  const [importSourceId, setImportSourceId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const selected = collections.find((collection) => collection.id === selectedId);

  const refresh = useCallback(
    async (preferredId?: string) => {
      const { collections: latest } = await sourceCollectionApi.list();
      setCollections(latest);
      const nextId =
        preferredId ??
        (latest.some(({ id }) => id === selectedId) ? selectedId : (latest[0]?.id ?? ''));
      setSelectedId(nextId);
      if (nextId) {
        const [detail, collectionItems] = await Promise.all([
          sourceCollectionApi.get(nextId),
          sourceCollectionApi.listItems(nextId),
        ]);
        setName(detail.collection.name);
        setDescription(detail.collection.description ?? '');
        setItems(collectionItems.items);
      } else {
        setItems([]);
      }
    },
    [selectedId],
  );

  useEffect(() => {
    setLoading(true);
    void Promise.all([
      refresh(),
      researchProjectApi.list().then(({ projects: result }) => setProjects(result)),
      conversationsApi
        .list({ limit: 100 })
        .then(({ conversations: result }) => setConversations(result)),
    ])
      .catch((loadError: unknown) =>
        setError(loadError instanceof Error ? loadError.message : 'Could not load collections'),
      )
      .finally(() => setLoading(false));
  }, [refresh]);

  useEffect(() => {
    if (!importProjectId) {
      setProjectSources([]);
      return;
    }
    void researchProjectApi
      .get(importProjectId)
      .then((detail) => setProjectSources(detail.sources))
      .catch((loadError: unknown) =>
        setError(loadError instanceof Error ? loadError.message : 'Could not load project sources'),
      );
  }, [importProjectId]);

  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (actionError) {
      setError(
        actionError instanceof Error ? actionError.message : 'The request could not be completed',
      );
    } finally {
      setBusy(false);
    }
  }

  async function createCollection(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!newName.trim()) {
      setError('Enter a collection name.');
      return;
    }
    const input: SourceCollectionInput = {
      scope,
      ...(scope === 'project' ? { projectId: scopeResourceId } : {}),
      ...(scope === 'conversation' ? { conversationId: scopeResourceId } : {}),
      name: newName.trim(),
    };
    await run(async () => {
      const { collection } = await sourceCollectionApi.create(input);
      setNewName('');
      await refresh(collection.id);
      setMessage('Collection created.');
    });
  }

  async function saveDetails(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!selected) return;
    await run(async () => {
      await sourceCollectionApi.update(selected.id, { name: name.trim(), description });
      await refresh(selected.id);
      setMessage('Collection details saved.');
    });
  }

  async function addManualItem(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!selected) return;
    if (!title.trim() || !url.trim()) {
      setError('Enter a source title and URL.');
      return;
    }
    await run(async () => {
      await sourceCollectionApi.addItem(selected.id, {
        title: title.trim(),
        url: url.trim(),
        sourceType,
        excerpt,
        note,
      });
      setTitle('');
      setUrl('');
      setExcerpt('');
      setNote('');
      await refresh(selected.id);
      setMessage('Source snapshot added.');
    });
  }

  async function importSource(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!selected || !importProjectId || !importSourceId) return;
    await run(async () => {
      await sourceCollectionApi.importProjectSource(selected.id, importProjectId, importSourceId);
      await refresh(selected.id);
      setMessage('Saved project source copied to this collection.');
    });
  }

  function exportReferences(): void {
    if (!selected || items.length === 0) return;
    const file = new Blob([buildRisReferences(selected.name, items)], {
      type: 'application/x-research-info-systems;charset=utf-8',
    });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = sourceCollectionFilename(selected.name);
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <header>
        <p className="text-sm font-medium text-primary">Research workspace</p>
        <h1 className="mt-1 text-3xl font-bold">Source collections</h1>
        <p className="mt-2 text-muted-foreground">
          Save source metadata and excerpts for your research. Collection snapshots remain available
          when a project source is removed.
        </p>
      </header>
      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 p-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="rounded-md border p-3 text-sm">
          {message}
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(16rem,1fr)_2fr]">
        <Card>
          <CardHeader>
            <CardTitle>Your collections</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {loading ? (
              <p role="status">Loading collections…</p>
            ) : collections.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No collections yet. Create one to start saving sources.
              </p>
            ) : (
              <label className="block text-sm">
                Select collection
                <select
                  aria-label="Select collection"
                  className="mt-1 w-full rounded-md border bg-background px-3 py-2"
                  value={selectedId}
                  onChange={(event) => {
                    const id = event.target.value;
                    setSelectedId(id);
                    void run(async () => {
                      const detail = await sourceCollectionApi.get(id);
                      const result = await sourceCollectionApi.listItems(id);
                      setName(detail.collection.name);
                      setDescription(detail.collection.description ?? '');
                      setItems(result.items);
                    });
                  }}
                >
                  <option value="">Choose a collection</option>
                  {collections.map((collection) => (
                    <option key={collection.id} value={collection.id}>
                      {collection.name} · {collection.scope}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <form
              onSubmit={(event) => void createCollection(event)}
              className="space-y-3 border-t pt-4"
            >
              <h2 className="font-semibold">Create collection</h2>
              <label className="block text-sm">
                Scope
                <select
                  aria-label="Collection scope"
                  className="mt-1 w-full rounded-md border bg-background px-3 py-2"
                  value={scope}
                  onChange={(event) => {
                    setScope(event.target.value as SourceCollectionScope);
                    setScopeResourceId('');
                  }}
                >
                  <option value="user">My research</option>
                  <option value="project">Project</option>
                  <option value="conversation">Conversation</option>
                </select>
              </label>
              {scope !== 'user' && (
                <label className="block text-sm">
                  {scope === 'project' ? 'Project' : 'Conversation'}
                  <select
                    aria-label={scope === 'project' ? 'Project' : 'Conversation'}
                    required
                    className="mt-1 w-full rounded-md border bg-background px-3 py-2"
                    value={scopeResourceId}
                    onChange={(event) => setScopeResourceId(event.target.value)}
                  >
                    <option value="">Choose one</option>
                    {(scope === 'project'
                      ? projects.map((item) => ({ id: item.id, label: item.name }))
                      : conversations.map((item) => ({
                          id: item.id,
                          label: item.title || item.query,
                        }))
                    ).map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <Input
                aria-label="New collection name"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                maxLength={120}
                placeholder="Collection name"
                required
              />
              <Button type="submit" disabled={busy || (scope !== 'user' && !scopeResourceId)}>
                Create collection
              </Button>
            </form>
          </CardContent>
        </Card>
        <section className="space-y-6" aria-label="Collection details">
          {!loading && !selected && (
            <Card>
              <CardContent className="p-6">
                <p className="text-muted-foreground">
                  Choose or create a collection to manage its sources.
                </p>
              </CardContent>
            </Card>
          )}
          {selected && (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>Collection details</CardTitle>
                </CardHeader>
                <CardContent>
                  <form onSubmit={(event) => void saveDetails(event)} className="space-y-3">
                    <label className="block text-sm">
                      Name
                      <Input
                        className="mt-1"
                        aria-label="Collection name"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        maxLength={120}
                        required
                      />
                    </label>
                    <label className="block text-sm">
                      Description
                      <textarea
                        aria-label="Collection description"
                        className="mt-1 min-h-20 w-full rounded-md border bg-background p-3"
                        value={description}
                        onChange={(event) => setDescription(event.target.value)}
                        maxLength={2000}
                      />
                    </label>
                    <Button type="submit" disabled={busy || !name.trim()}>
                      Save details
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      className="ml-2"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await sourceCollectionApi.delete(selected.id);
                          await refresh();
                          setMessage('Collection deleted.');
                        })
                      }
                    >
                      Delete collection
                    </Button>
                  </form>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Add a source snapshot</CardTitle>
                </CardHeader>
                <CardContent className="space-y-5">
                  <form
                    onSubmit={(event) => void addManualItem(event)}
                    className="grid gap-3 sm:grid-cols-2"
                  >
                    <Input
                      aria-label="Source title"
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      maxLength={300}
                      placeholder="Source title"
                      required
                    />
                    <Input
                      aria-label="Source URL"
                      type="url"
                      value={url}
                      onChange={(event) => setUrl(event.target.value)}
                      maxLength={2048}
                      placeholder="https://example.org"
                      required
                    />
                    <label className="text-sm">
                      Source type
                      <select
                        aria-label="Source type"
                        className="mt-1 w-full rounded-md border bg-background px-3 py-2"
                        value={sourceType}
                        onChange={(event) =>
                          setSourceType(
                            event.target.value as SourceCollectionItemInput['sourceType'],
                          )
                        }
                      >
                        {['web', 'paper', 'news', 'docs', 'dataset', 'file', 'other'].map(
                          (type) => (
                            <option key={type} value={type}>
                              {type}
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                    <textarea
                      aria-label="Source excerpt"
                      className="min-h-20 rounded-md border bg-background p-3"
                      value={excerpt}
                      onChange={(event) => setExcerpt(event.target.value)}
                      maxLength={12000}
                      placeholder="Excerpt (optional)"
                    />
                    <textarea
                      aria-label="Source note"
                      className="min-h-20 rounded-md border bg-background p-3 sm:col-span-2"
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      maxLength={4000}
                      placeholder="Note (optional)"
                    />
                    <div className="sm:col-span-2">
                      <Button type="submit" disabled={busy}>
                        Add source
                      </Button>
                    </div>
                  </form>
                  <form
                    onSubmit={(event) => void importSource(event)}
                    className="grid gap-3 border-t pt-4 sm:grid-cols-2"
                  >
                    <h3 className="font-semibold sm:col-span-2">Copy from a research project</h3>
                    <label className="text-sm">
                      Project
                      <select
                        aria-label="Import project"
                        className="mt-1 w-full rounded-md border bg-background px-3 py-2"
                        value={importProjectId}
                        onChange={(event) => {
                          setImportProjectId(event.target.value);
                          setImportSourceId('');
                        }}
                      >
                        <option value="">Choose project</option>
                        {projects.map((project) => (
                          <option key={project.id} value={project.id}>
                            {project.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-sm">
                      Saved source
                      <select
                        aria-label="Saved project source"
                        className="mt-1 w-full rounded-md border bg-background px-3 py-2"
                        value={importSourceId}
                        onChange={(event) => setImportSourceId(event.target.value)}
                        disabled={!importProjectId}
                      >
                        <option value="">Choose saved source</option>
                        {projectSources.map((source) => (
                          <option key={source.id} value={source.id}>
                            {source.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="sm:col-span-2">
                      <Button type="submit" variant="outline" disabled={busy || !importSourceId}>
                        Import source snapshot
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-3">
                  <CardTitle>Saved sources ({items.length})</CardTitle>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={items.length === 0}
                    onClick={exportReferences}
                  >
                    Export RIS
                  </Button>
                </CardHeader>
                <CardContent>
                  {items.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      This collection has no sources yet.
                    </p>
                  ) : (
                    <ul className="space-y-3">
                      {items.map((item) => (
                        <li key={item.id} className="rounded-md border p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <a
                                className="font-medium text-primary hover:underline"
                                href={item.canonical_url || item.url}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {item.title}
                              </a>
                              <p className="mt-1 break-all text-xs text-muted-foreground">
                                {item.domain || item.url} · {item.source_type}
                              </p>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Delete source ${item.title}`}
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  await sourceCollectionApi.deleteItem(selected.id, item.id);
                                  await refresh(selected.id);
                                })
                              }
                            >
                              Remove
                            </Button>
                          </div>
                          {item.excerpt && (
                            <blockquote className="mt-3 border-l-2 pl-3 text-sm text-muted-foreground">
                              {item.excerpt}
                            </blockquote>
                          )}
                          {item.note && (
                            <p className="mt-2 whitespace-pre-wrap text-sm">{item.note}</p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
