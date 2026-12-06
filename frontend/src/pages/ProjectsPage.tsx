import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Archive,
  BookOpen,
  FileText,
  FolderPlus,
  Link2,
  Plus,
  Trash2,
} from 'lucide-react';
import { conversationsApi, researchProjectApi } from '@/api';
import type {
  ConversationListItem,
  ConversationListResponse,
  ProjectFinding,
  ProjectFileAnswer,
  ResearchProject,
  ResearchProjectDetail,
} from '@/api';
import {
  ProjectFindingList,
  ProjectNoteList,
  ProjectReportList,
  ProjectSourceList,
} from '@/components/projects/ProjectContentLists';
import { ProjectFilesCard } from '@/components/projects/ProjectFilesCard';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export function ProjectsPage() {
  const [projects, setProjects] = useState<ResearchProject[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ResearchProjectDetail | null>(null);
  const [projectName, setProjectName] = useState('');
  const [projectDescription, setProjectDescription] = useState('');
  const [conversations, setConversations] = useState<ConversationListItem[]>([]);
  const [query, setQuery] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [newName, setNewName] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [findingTitle, setFindingTitle] = useState('');
  const [findingContent, setFindingContent] = useState('');
  const [findingStatus, setFindingStatus] = useState<ProjectFinding['status']>('draft');
  const [findingSourceIds, setFindingSourceIds] = useState<string[]>([]);
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceTitle, setSourceTitle] = useState('');
  const [sourceExcerpt, setSourceExcerpt] = useState('');
  const [reportTitle, setReportTitle] = useState('');
  const [reportQuery, setReportQuery] = useState('');
  const [conversationId, setConversationId] = useState('');
  const [projectQuestion, setProjectQuestion] = useState('');
  const [fileQuestion, setFileQuestion] = useState('');
  const [fileQuestionAnswer, setFileQuestionAnswer] = useState<ProjectFileAnswer | null>(null);
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const currentProjectId = detail?.project.id;
  const currentProjectName = detail?.project.name;
  const currentProjectDescription = detail?.project.description;
  const navigate = useNavigate();

  const loadProjects = useCallback(async (search = '', showArchived = false) => {
    const result = search.trim()
      ? await researchProjectApi.search(search.trim(), showArchived)
      : await researchProjectApi.list(showArchived);
    setProjects(result.projects);
    setSelectedId((current) =>
      result.projects.some((project) => project.id === current)
        ? current
        : (result.projects[0]?.id ?? null),
    );
  }, []);

  const refreshDetail = useCallback(async (id: string) => {
    setDetail(await researchProjectApi.get(id));
  }, []);

  useEffect(() => {
    void Promise.all([
      loadProjects(),
      conversationsApi
        .list({ limit: 100, offset: 0 })
        .then((result: ConversationListResponse) => setConversations(result.conversations)),
    ]).catch((loadError: unknown) =>
      setError(
        loadError instanceof Error ? loadError.message : 'Could not load research workspace',
      ),
    );
  }, [loadProjects]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    void refreshDetail(selectedId).catch((loadError: unknown) => {
      setError(loadError instanceof Error ? loadError.message : 'Could not load project');
    });
  }, [selectedId, refreshDetail]);

  useEffect(() => {
    if (!currentProjectId) return;
    setProjectName(currentProjectName ?? '');
    setProjectDescription(currentProjectDescription ?? '');
    setFileQuestionAnswer(null);
    setSelectedFileIds([]);
  }, [currentProjectId, currentProjectName, currentProjectDescription]);

  async function runProjectAction(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (actionError) {
      setError(
        actionError instanceof Error ? actionError.message : 'The change could not be saved',
      );
    } finally {
      setBusy(false);
    }
  }

  async function createProject(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!newName.trim()) return;
    await runProjectAction(async () => {
      const { project } = await researchProjectApi.create({
        name: newName.trim(),
        description: '',
      });
      setNewName('');
      await loadProjects();
      setSelectedId(project.id);
    });
  }

  async function addNote(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!detail || !noteTitle.trim()) return;
    await runProjectAction(async () => {
      await researchProjectApi.createNote(detail.project.id, {
        title: noteTitle.trim(),
        content: noteContent,
      });
      setNoteTitle('');
      setNoteContent('');
      await refreshDetail(detail.project.id);
    });
  }

  async function addFinding(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!detail || !findingTitle.trim()) return;
    await runProjectAction(async () => {
      await researchProjectApi.createFinding(detail.project.id, {
        title: findingTitle.trim(),
        content: findingContent,
        status: findingStatus,
        sources: findingSourceIds.map((sourceId) => ({
          sourceId,
          evidenceExcerpt:
            detail.sources.find((source) => source.id === sourceId)?.evidence_excerpt ?? undefined,
        })),
      });
      setFindingTitle('');
      setFindingContent('');
      setFindingStatus('draft');
      setFindingSourceIds([]);
      await refreshDetail(detail.project.id);
    });
  }

  async function addSource(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!detail || !sourceUrl.trim() || !sourceTitle.trim()) return;
    await runProjectAction(async () => {
      await researchProjectApi.saveSource(detail.project.id, {
        url: sourceUrl.trim(),
        title: sourceTitle.trim(),
        evidenceExcerpt: sourceExcerpt.trim(),
        note: '',
      });
      setSourceUrl('');
      setSourceTitle('');
      setSourceExcerpt('');
      await refreshDetail(detail.project.id);
    });
  }

  async function generateReport(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!detail || !reportTitle.trim() || !reportQuery.trim()) return;
    await runProjectAction(async () => {
      await researchProjectApi.generateReport(detail.project.id, {
        title: reportTitle.trim(),
        query: reportQuery.trim(),
      });
      setReportTitle('');
      setReportQuery('');
      await refreshDetail(detail.project.id);
    });
  }

  async function attachConversation(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!detail || !conversationId) return;
    await runProjectAction(async () => {
      await researchProjectApi.addConversation(detail.project.id, conversationId);
      setConversationId('');
      await refreshDetail(detail.project.id);
    });
  }

  function startProjectQuestion(event: FormEvent): void {
    event.preventDefault();
    if (!detail || !projectQuestion.trim()) return;
    const params = new URLSearchParams({ projectId: detail.project.id, q: projectQuestion.trim() });
    void navigate(`/chat?${params.toString()}`);
  }

  async function saveProjectDetails(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!detail || !projectName.trim()) return;
    await runProjectAction(async () => {
      const { project } = await researchProjectApi.update(detail.project.id, {
        name: projectName.trim(),
        description: projectDescription,
      });
      setDetail((current) => (current ? { ...current, project } : current));
      await loadProjects(query, includeArchived);
    });
  }

  async function uploadProjectFile(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!detail) return;
    const input = event.currentTarget.elements.namedItem('project-file') as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    await runProjectAction(async () => {
      await researchProjectApi.uploadFile(detail.project.id, file);
      input.value = '';
      await refreshDetail(detail.project.id);
    });
  }

  async function askProjectFiles(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!detail || !fileQuestion.trim() || selectedFileIds.length === 0) return;
    await runProjectAction(async () => {
      setFileQuestionAnswer(
        await researchProjectApi.askFiles(detail.project.id, selectedFileIds, fileQuestion.trim()),
      );
    });
  }

  function downloadFile(projectId: string, fileId: string): void {
    void runProjectAction(async () => {
      const { blob, filename } = await researchProjectApi.downloadFile(projectId, fileId);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      URL.revokeObjectURL(url);
    });
  }

  return (
    <main className="mx-auto min-h-screen max-w-7xl px-4 py-8 sm:px-6">
      <header className="mb-8">
        <p className="text-sm font-medium uppercase tracking-wide text-primary">
          Research workspace
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Projects</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          Keep questions, conversations, sources, and notes together. Project content is private to
          your account.
        </p>
      </header>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-base">Your projects</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void runProjectAction(() => loadProjects(query, includeArchived));
              }}
              className="space-y-2"
            >
              <div className="flex gap-2">
                <Input
                  aria-label="Search projects"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search projects"
                />
                <Button type="submit" variant="outline">
                  Search
                </Button>
              </div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={includeArchived}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setIncludeArchived(checked);
                    void runProjectAction(() => loadProjects(query, checked));
                  }}
                />
                Include archived
              </label>
            </form>
            <ul className="space-y-1">
              {projects.map((project) => (
                <li key={project.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(project.id)}
                    aria-current={selectedId === project.id ? 'page' : undefined}
                    className={`w-full rounded-md p-3 text-left text-sm transition-colors ${selectedId === project.id ? 'bg-accent text-accent-foreground' : 'hover:bg-muted'}`}
                  >
                    <span className="block font-medium">{project.name}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      Updated {new Date(project.updated_at).toLocaleDateString()}
                    </span>
                  </button>
                </li>
              ))}
              {projects.length === 0 && (
                <li className="p-3 text-sm text-muted-foreground">No projects yet.</li>
              )}
            </ul>
            <form
              onSubmit={(event) => void createProject(event)}
              className="flex gap-2 border-t pt-3"
            >
              <Input
                aria-label="New project name"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                maxLength={160}
                placeholder="New project name"
              />
              <Button type="submit" aria-label="Create project" disabled={busy || !newName.trim()}>
                <FolderPlus className="h-4 w-4" />
              </Button>
            </form>
          </CardContent>
        </Card>

        {!detail ? (
          <Card className="flex min-h-80 items-center justify-center">
            <CardContent className="text-center text-muted-foreground">
              <BookOpen className="mx-auto mb-3 h-8 w-8" />
              <p>Select a project or create one to begin.</p>
            </CardContent>
          </Card>
        ) : (
          <section className="space-y-6" aria-label={`${detail.project.name} project`}>
            <Card>
              <CardContent className="flex flex-wrap items-start justify-between gap-4 p-6">
                <div>
                  <form onSubmit={(event) => void saveProjectDetails(event)} className="space-y-2">
                    <Input
                      aria-label="Project name"
                      value={projectName}
                      onChange={(event) => setProjectName(event.target.value)}
                      maxLength={160}
                    />
                    <textarea
                      aria-label="Project description"
                      value={projectDescription}
                      onChange={(event) => setProjectDescription(event.target.value)}
                      maxLength={4000}
                      placeholder="Describe the research scope"
                      className="min-h-16 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      size="sm"
                      disabled={busy || !projectName.trim()}
                    >
                      Save project details
                    </Button>
                  </form>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Created {new Date(detail.project.created_at).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void runProjectAction(async () => {
                        const { project } = await researchProjectApi.update(detail.project.id, {
                          archived: !detail.project.archived,
                        });
                        setDetail((current) => (current ? { ...current, project } : current));
                        if (project.archived) setIncludeArchived(true);
                        await loadProjects(query, true);
                      })
                    }
                  >
                    <Archive className="mr-2 h-4 w-4" />
                    {detail.project.archived ? 'Restore' : 'Archive'}
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          'Delete this project and its project notes, saved sources, and uploaded files? Linked conversations will remain in your history.',
                        )
                      ) {
                        void runProjectAction(async () => {
                          await researchProjectApi.delete(detail.project.id);
                          setDetail(null);
                          setSelectedId(null);
                          await loadProjects();
                        });
                      }
                    }}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete
                  </Button>
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-6 xl:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Link2 className="h-4 w-4" />
                    Conversations
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Button asChild size="sm" variant="outline">
                    <Link to={`/templates?projectId=${encodeURIComponent(detail.project.id)}`}>
                      Saved query templates
                    </Link>
                  </Button>
                  <form onSubmit={startProjectQuestion} className="space-y-2 border-b pb-3">
                    <label htmlFor="project-question" className="text-sm font-medium">
                      Ask a question in this project
                    </label>
                    <div className="flex gap-2">
                      <Input
                        id="project-question"
                        aria-label="Project question"
                        value={projectQuestion}
                        onChange={(event) => setProjectQuestion(event.target.value)}
                        maxLength={500}
                        placeholder="What should the research answer?"
                      />
                      <Button type="submit" disabled={!projectQuestion.trim()}>
                        Ask
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      The new conversation will be added to this project automatically.
                    </p>
                  </form>
                  <form onSubmit={(event) => void attachConversation(event)} className="flex gap-2">
                    <select
                      aria-label="Conversation to add"
                      value={conversationId}
                      onChange={(event) => setConversationId(event.target.value)}
                      className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2 text-sm"
                    >
                      <option value="">Choose a conversation</option>
                      {conversations
                        .filter(
                          (conversation) =>
                            !detail.conversations.some(
                              (entry) => entry.conversation_id === conversation.id,
                            ),
                        )
                        .map((conversation) => (
                          <option key={conversation.id} value={conversation.id}>
                            {conversation.title}
                          </option>
                        ))}
                    </select>
                    <Button type="submit" variant="outline" disabled={busy || !conversationId}>
                      <Plus className="h-4 w-4" />
                    </Button>
                  </form>
                  {detail.conversations.map((entry) => (
                    <div
                      key={entry.conversation_id}
                      className="flex items-start gap-2 rounded-md border p-3"
                    >
                      <a
                        href={`/chat/${entry.conversation_id}`}
                        className="min-w-0 flex-1 hover:underline"
                      >
                        <span className="font-medium">{entry.conversations.title}</span>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {entry.conversations.query}
                        </span>
                      </a>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Unlink conversation ${entry.conversations.title}`}
                        onClick={() =>
                          void runProjectAction(async () => {
                            await researchProjectApi.removeConversation(
                              detail.project.id,
                              entry.conversation_id,
                            );
                            await refreshDetail(detail.project.id);
                          })
                        }
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                  {detail.conversations.length === 0 && (
                    <p className="text-sm text-muted-foreground">No conversations linked yet.</p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <FileText className="h-4 w-4" />
                    Notes
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <form onSubmit={(event) => void addNote(event)} className="space-y-2">
                    <Input
                      aria-label="Note title"
                      value={noteTitle}
                      onChange={(event) => setNoteTitle(event.target.value)}
                      maxLength={200}
                      placeholder="Note title"
                    />
                    <textarea
                      aria-label="Note content"
                      value={noteContent}
                      onChange={(event) => setNoteContent(event.target.value)}
                      maxLength={20000}
                      placeholder="Capture an idea or research finding"
                      className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    />
                    <Button type="submit" variant="outline" disabled={busy || !noteTitle.trim()}>
                      <Plus className="mr-2 h-4 w-4" />
                      Add note
                    </Button>
                  </form>
                  <ProjectNoteList
                    notes={detail.notes}
                    onUpdate={(note, title, content) =>
                      void runProjectAction(async () => {
                        await researchProjectApi.updateNote(detail.project.id, note.id, {
                          title,
                          content,
                        });
                        await refreshDetail(detail.project.id);
                      })
                    }
                    onDelete={(note) =>
                      void runProjectAction(async () => {
                        await researchProjectApi.deleteNote(detail.project.id, note.id);
                        await refreshDetail(detail.project.id);
                      })
                    }
                  />
                </CardContent>
              </Card>

              <Card className="xl:col-span-2">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <BookOpen className="h-4 w-4" />
                    Findings
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <form onSubmit={(event) => void addFinding(event)} className="grid gap-2">
                    <Input
                      aria-label="Finding title"
                      value={findingTitle}
                      onChange={(event) => setFindingTitle(event.target.value)}
                      maxLength={200}
                      placeholder="Finding title"
                    />
                    <textarea
                      aria-label="Finding content"
                      value={findingContent}
                      onChange={(event) => setFindingContent(event.target.value)}
                      maxLength={20000}
                      placeholder="Record the finding and its limitations"
                      className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    />
                    <label className="grid max-w-xs gap-1 text-sm">
                      Evidence status
                      <select
                        value={findingStatus}
                        onChange={(event) =>
                          setFindingStatus(event.target.value as ProjectFinding['status'])
                        }
                        className="rounded-md border border-input bg-background px-3 py-2"
                      >
                        <option value="draft">Draft</option>
                        <option value="supported">User marked supported</option>
                        <option value="needs_review">Needs review</option>
                      </select>
                    </label>
                    <fieldset className="grid gap-2 rounded-md border p-3">
                      <legend className="px-1 text-sm">Link saved evidence</legend>
                      {detail.sources.filter((source) => source.evidence_excerpt?.trim()).length ===
                      0 ? (
                        <p className="text-xs text-muted-foreground">
                          Save a source with an evidence excerpt before linking it to a finding.
                        </p>
                      ) : (
                        detail.sources
                          .filter((source) => source.evidence_excerpt?.trim())
                          .map((source) => (
                            <label key={source.id} className="flex items-start gap-2 text-sm">
                              <input
                                type="checkbox"
                                checked={findingSourceIds.includes(source.id)}
                                onChange={(event) =>
                                  setFindingSourceIds((current) =>
                                    event.target.checked
                                      ? [...current, source.id]
                                      : current.filter((id) => id !== source.id),
                                  )
                                }
                              />
                              <span>{source.title}</span>
                            </label>
                          ))
                      )}
                    </fieldset>
                    <Button type="submit" variant="outline" disabled={busy || !findingTitle.trim()}>
                      <Plus className="mr-2 h-4 w-4" />
                      Save finding
                    </Button>
                  </form>
                  <ProjectFindingList
                    findings={detail.findings}
                    onUpdate={(finding, title, content, status) =>
                      void runProjectAction(async () => {
                        await researchProjectApi.updateFinding(detail.project.id, finding.id, {
                          title,
                          content,
                          status,
                        });
                        await refreshDetail(detail.project.id);
                      })
                    }
                    onDelete={(finding) =>
                      void runProjectAction(async () => {
                        await researchProjectApi.deleteFinding(detail.project.id, finding.id);
                        await refreshDetail(detail.project.id);
                      })
                    }
                  />
                </CardContent>
              </Card>

              <ProjectFilesCard
                files={detail.files}
                selectedFileIds={selectedFileIds}
                fileQuestion={fileQuestion}
                fileQuestionAnswer={fileQuestionAnswer}
                busy={busy}
                onUploadFile={uploadProjectFile}
                onToggleFile={(fileId, selected) =>
                  setSelectedFileIds((current) =>
                    selected
                      ? [...current, fileId]
                      : current.filter((id) => id !== fileId),
                  )
                }
                onDownloadFile={(fileId) => downloadFile(detail.project.id, fileId)}
                onDeleteFile={(fileId) =>
                  void runProjectAction(async () => {
                    await researchProjectApi.deleteFile(detail.project.id, fileId);
                    setSelectedFileIds((current) => current.filter((id) => id !== fileId));
                    setFileQuestionAnswer(null);
                    await refreshDetail(detail.project.id);
                  })
                }
                onQuestionChange={setFileQuestion}
                onAskFiles={askProjectFiles}
              />

              <Card className="xl:col-span-2">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <BookOpen className="h-4 w-4" />
                    Saved sources
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <form
                    onSubmit={(event) => void addSource(event)}
                    className="grid gap-2 md:grid-cols-[1fr_1fr_auto]"
                  >
                    <Input
                      aria-label="Source URL"
                      type="url"
                      value={sourceUrl}
                      onChange={(event) => setSourceUrl(event.target.value)}
                      maxLength={4096}
                      placeholder="https://example.org/source"
                    />
                    <Input
                      aria-label="Source title"
                      value={sourceTitle}
                      onChange={(event) => setSourceTitle(event.target.value)}
                      maxLength={1000}
                      placeholder="Source title"
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      disabled={busy || !sourceUrl.trim() || !sourceTitle.trim()}
                    >
                      <Plus className="mr-2 h-4 w-4" />
                      Save source
                    </Button>
                  </form>
                  <textarea
                    aria-label="Evidence excerpt"
                    value={sourceExcerpt}
                    onChange={(event) => setSourceExcerpt(event.target.value)}
                    maxLength={12000}
                    placeholder="Paste a short passage to support a project report"
                    className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                  <ProjectSourceList
                    sources={detail.sources}
                    onDelete={(source) =>
                      void runProjectAction(async () => {
                        await researchProjectApi.deleteSource(detail.project.id, source.id);
                        await refreshDetail(detail.project.id);
                      })
                    }
                  />
                </CardContent>
              </Card>

              <Card className="xl:col-span-2">
                <CardHeader>
                  <CardTitle className="text-base">Final report</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Reports use saved project evidence excerpts. Claims without lexical support are
                    omitted by the current citation checks.
                  </p>
                  <form
                    onSubmit={(event) => void generateReport(event)}
                    className="grid gap-2 md:grid-cols-[1fr_2fr_auto]"
                  >
                    <Input
                      aria-label="Report title"
                      value={reportTitle}
                      onChange={(event) => setReportTitle(event.target.value)}
                      maxLength={200}
                      placeholder="Report title"
                    />
                    <Input
                      aria-label="Report question"
                      value={reportQuery}
                      onChange={(event) => setReportQuery(event.target.value)}
                      maxLength={1000}
                      placeholder="What should the report answer?"
                    />
                    <Button
                      type="submit"
                      disabled={busy || !reportTitle.trim() || !reportQuery.trim()}
                    >
                      Generate
                    </Button>
                  </form>
                  <ProjectReportList reports={detail.reports} projectName={detail.project.name} />
                </CardContent>
              </Card>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
