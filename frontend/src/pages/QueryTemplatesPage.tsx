import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { queryTemplateApi, researchProjectApi } from '@/api';
import type { QueryTemplate, QueryTemplateInput, ResearchProject, SearchOptions } from '@/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SearchOptionsFields } from '@/components/query-templates/SearchOptionsFields';
import { buildTemplateChatUrl } from '@/lib/query-template-navigation';
import { buildQueryTemplatePayload, visibleQueryTemplates } from '@/lib/query-template-workspace';

const emptyOptions: SearchOptions = { mode: 'quick' };

export function QueryTemplatesPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const initialProjectId = searchParams.get('projectId') ?? '';
  const [projects, setProjects] = useState<ResearchProject[]>([]);
  const [templates, setTemplates] = useState<QueryTemplate[]>([]);
  const [scopeProjectId, setScopeProjectId] = useState(initialProjectId);
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<SearchOptions>(emptyOptions);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(
    async (projectId = scopeProjectId) => {
      const { templates: latest } = await queryTemplateApi.list(projectId || undefined);
      setTemplates(latest);
    },
    [scopeProjectId],
  );

  useEffect(() => {
    setLoading(true);
    void Promise.all([
      researchProjectApi.list().then(({ projects: result }) => setProjects(result)),
      refresh(),
    ])
      .catch((loadError: unknown) => {
        setError(
          loadError instanceof Error ? loadError.message : 'Could not load saved templates.',
        );
      })
      .finally(() => setLoading(false));
  }, [refresh]);

  const visible = useMemo(
    () => visibleQueryTemplates(templates, scopeProjectId || undefined),
    [templates, scopeProjectId],
  );

  function updateOption<K extends keyof SearchOptions>(key: K, value: SearchOptions[K]): void {
    setOptions((current) => ({ ...current, [key]: value }));
  }

  function startEditing(template: QueryTemplate): void {
    setEditingId(template.id);
    setName(template.name);
    setQuery(template.query);
    setOptions(template.search_options ?? {});
    setScopeProjectId(template.project_id ?? '');
    setError('');
    setNotice('');
  }

  function resetForm(): void {
    setEditingId(null);
    setName('');
    setQuery('');
    setOptions(emptyOptions);
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!name.trim() || !query.trim()) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const formInput: QueryTemplateInput & { id?: string; user_id?: string } = {
        name,
        query,
        searchOptions: options,
        ...(scopeProjectId ? { projectId: scopeProjectId } : {}),
      };
      if (editingId) {
        await queryTemplateApi.update(editingId, buildQueryTemplatePayload(formInput));
      } else {
        await queryTemplateApi.create(buildQueryTemplatePayload(formInput, true));
      }
      resetForm();
      setNotice(editingId ? 'Template updated.' : 'Template saved.');
      await refresh();
    } catch (saveError) {
      const code =
        saveError && typeof saveError === 'object' && 'code' in saveError
          ? String(saveError.code)
          : '';
      const status =
        saveError && typeof saveError === 'object' && 'status' in saveError
          ? Number(saveError.status)
          : 0;
      setError(
        code === 'QUERY_TEMPLATE_NAME_CONFLICT' || status === 409
          ? 'A template with this name already exists in the selected scope.'
          : status === 404
            ? 'The selected project could not be found or is no longer available to this account.'
            : saveError instanceof Error
              ? saveError.message
              : 'Could not save this template.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove(template: QueryTemplate): Promise<void> {
    if (!window.confirm(`Delete the saved template “${template.name}”?`)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await queryTemplateApi.delete(template.id);
      if (editingId === template.id) resetForm();
      setNotice('Template deleted.');
      await refresh();
    } catch (deleteError) {
      setError(
        deleteError instanceof Error ? deleteError.message : 'Could not delete this template.',
      );
    } finally {
      setBusy(false);
    }
  }

  function runTemplate(template: QueryTemplate): void {
    try {
      const contextId = template.project_id ?? (scopeProjectId || undefined);
      void navigate(buildTemplateChatUrl(template, contextId));
    } catch (launchError) {
      setError(
        launchError instanceof Error ? launchError.message : 'Could not launch this template.',
      );
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <header>
        <p className="text-sm font-medium uppercase tracking-wide text-primary">
          Research workspace
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Saved query templates</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          Save a question and its search settings, then launch it as a normal research conversation.
        </p>
      </header>

      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
          {notice}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Card>
          <CardHeader>
            <CardTitle>{editingId ? 'Edit template' : 'Create a template'}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={(event) => void submit(event)} className="space-y-4">
              <label className="block space-y-1 text-sm font-medium">
                <span>Template name</span>
                <Input
                  aria-label="Template name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={120}
                  required
                />
              </label>
              <label className="block space-y-1 text-sm font-medium">
                <span>Research query</span>
                <textarea
                  aria-label="Research query"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  maxLength={500}
                  required
                  className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </label>
              <label className="block space-y-1 text-sm font-medium">
                <span>Scope</span>
                <select
                  aria-label="Template scope"
                  value={scopeProjectId}
                  disabled={Boolean(editingId)}
                  onChange={(event) => setScopeProjectId(event.target.value)}
                  className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                >
                  <option value="">Personal</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      Project: {project.name}
                    </option>
                  ))}
                </select>
                {editingId && (
                  <span className="block text-xs text-muted-foreground">
                    Scope is fixed after creation.
                  </span>
                )}
              </label>
              <SearchOptionsFields options={options} onChange={updateOption} />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={busy || !name.trim() || !query.trim()}>
                  {busy ? 'Saving…' : editingId ? 'Save changes' : 'Save template'}
                </Button>
                {editingId && (
                  <Button type="button" variant="outline" onClick={resetForm}>
                    Cancel edit
                  </Button>
                )}
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Available templates</CardTitle>
            <label className="mt-3 block space-y-1 text-sm font-medium">
              <span>Project context</span>
              <select
                aria-label="Project context"
                value={scopeProjectId}
                disabled={Boolean(editingId)}
                onChange={(event) => setScopeProjectId(event.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                <option value="">Personal templates</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p role="status" className="text-sm text-muted-foreground">
                Loading saved templates…
              </p>
            ) : visible.length === 0 ? (
              <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                No templates in this scope yet. Save a query to reuse it later.
              </p>
            ) : (
              <ul className="space-y-3">
                {visible.map((template) => (
                  <li key={template.id} className="rounded-md border p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="font-semibold">{template.name}</h2>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">
                          {template.query}
                        </p>
                        <p className="mt-2 text-xs text-muted-foreground">
                          {template.project_id
                            ? `Project: ${projects.find(({ id }) => id === template.project_id)?.name ?? 'selected project'}`
                            : 'Personal'}{' '}
                          · {template.search_options.mode ?? 'quick'} mode
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => runTemplate(template)}>
                          Run
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => startEditing(template)}>
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          onClick={() => void remove(template)}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
