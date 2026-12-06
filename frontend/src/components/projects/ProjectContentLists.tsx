import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { ProjectFinding, ProjectNote, ProjectSource, ResearchProjectDetail } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { downloadProjectReportDocx } from '@/lib/report-docx';
import { safeHttpUrl } from '@/lib/utils';

export function ProjectNoteList({
  notes,
  onUpdate,
  onDelete,
}: {
  notes: ProjectNote[];
  onUpdate: (note: ProjectNote, title: string, content: string) => void;
  onDelete: (note: ProjectNote) => void;
}) {
  if (notes.length === 0)
    return <p className="text-sm text-muted-foreground">No notes saved yet.</p>;
  return (
    <ul className="space-y-2">
      {notes.map((note) => (
        <ProjectNoteItem key={note.id} note={note} onUpdate={onUpdate} onDelete={onDelete} />
      ))}
    </ul>
  );
}

function ProjectNoteItem({
  note,
  onUpdate,
  onDelete,
}: {
  note: ProjectNote;
  onUpdate: (note: ProjectNote, title: string, content: string) => void;
  onDelete: (note: ProjectNote) => void;
}) {
  const [title, setTitle] = useState(note.title);
  const [content, setContent] = useState(note.content);
  return (
    <li className="rounded-md border p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 space-y-2">
          <Input
            aria-label={`Note title ${note.title}`}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={200}
          />
          <textarea
            aria-label={`Note content ${note.title}`}
            value={content}
            onChange={(event) => setContent(event.target.value)}
            maxLength={20000}
            className="min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          />
          <Button
            variant="outline"
            size="sm"
            disabled={!title.trim() || (title === note.title && content === note.content)}
            onClick={() => onUpdate(note, title.trim(), content)}
          >
            Save note
          </Button>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Delete note ${note.title}`}
          onClick={() => onDelete(note)}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
    </li>
  );
}

export function ProjectFindingList({
  findings,
  onUpdate,
  onDelete,
}: {
  findings: ProjectFinding[];
  onUpdate: (
    finding: ProjectFinding,
    title: string,
    content: string,
    status: ProjectFinding['status'],
  ) => void;
  onDelete: (finding: ProjectFinding) => void;
}) {
  if (findings.length === 0) {
    return <p className="text-sm text-muted-foreground">No findings recorded yet.</p>;
  }
  return (
    <ul className="space-y-3">
      {findings.map((finding) => (
        <ProjectFindingItem
          key={finding.id}
          finding={finding}
          onUpdate={onUpdate}
          onDelete={onDelete}
        />
      ))}
    </ul>
  );
}

function ProjectFindingItem({
  finding,
  onUpdate,
  onDelete,
}: {
  finding: ProjectFinding;
  onUpdate: (
    finding: ProjectFinding,
    title: string,
    content: string,
    status: ProjectFinding['status'],
  ) => void;
  onDelete: (finding: ProjectFinding) => void;
}) {
  const [title, setTitle] = useState(finding.title);
  const [content, setContent] = useState(finding.content);
  const [status, setStatus] = useState(finding.status);
  return (
    <li className="rounded-md border p-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <Input
          aria-label={`Finding title ${finding.title}`}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={200}
        />
        <select
          aria-label={`Finding status ${finding.title}`}
          value={status}
          onChange={(event) => setStatus(event.target.value as ProjectFinding['status'])}
          className="rounded-md border border-input bg-background px-3 py-2 text-sm"
        >
          <option value="draft">Draft</option>
          <option value="supported">User marked supported</option>
          <option value="needs_review">Needs review</option>
        </select>
      </div>
      <textarea
        aria-label={`Finding content ${finding.title}`}
        value={content}
        onChange={(event) => setContent(event.target.value)}
        maxLength={20000}
        className="mt-2 min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
      />
      {finding.research_project_finding_sources.length > 0 && (
        <ul className="mt-3 space-y-2 border-t pt-3 text-sm">
          {finding.research_project_finding_sources.map((link) => (
            <li key={link.source_id}>
              {safeHttpUrl(
                link.research_project_sources.canonical_url || link.research_project_sources.url,
              ) ? (
                <a
                  className="text-primary hover:underline"
                  href={
                    safeHttpUrl(
                      link.research_project_sources.canonical_url ||
                        link.research_project_sources.url,
                    ) ?? undefined
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {link.research_project_sources.title}
                </a>
              ) : (
                <span>{link.research_project_sources.title}</span>
              )}
              {link.evidence_excerpt && (
                <blockquote className="mt-1 border-l-2 pl-3 text-xs text-muted-foreground">
                  {link.evidence_excerpt}
                </blockquote>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex justify-between gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={
            !title.trim() ||
            (title === finding.title && content === finding.content && status === finding.status)
          }
          onClick={() => onUpdate(finding, title.trim(), content, status)}
        >
          Save finding
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Delete finding ${finding.title}`}
          onClick={() => onDelete(finding)}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
    </li>
  );
}

export function ProjectReportList({
  reports,
  projectName,
}: {
  reports: ResearchProjectDetail['reports'];
  projectName: string;
}) {
  const [printReportId, setPrintReportId] = useState<string | null>(null);
  const [exportingReportId, setExportingReportId] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    if (!printReportId) return;
    document.body.dataset.printReport = 'true';
    const clearPrintTarget = () => setPrintReportId(null);
    window.addEventListener('afterprint', clearPrintTarget, { once: true });
    const timer = window.setTimeout(() => window.print(), 0);
    return () => {
      delete document.body.dataset.printReport;
      window.clearTimeout(timer);
      window.removeEventListener('afterprint', clearPrintTarget);
    };
  }, [printReportId]);

  if (reports.length === 0)
    return <p className="text-sm text-muted-foreground">No reports generated yet.</p>;

  function downloadReport(
    report: ResearchProjectDetail['reports'][number],
    format: 'md' | 'txt',
  ): void {
    const reportSources = [...report.research_project_report_sources].sort(
      (left, right) => left.citation_index - right.citation_index,
    );
    const references = reportSources
      .map(
        (item) =>
          `[${item.citation_index}] ${item.source_title} — ${item.source_canonical_url || item.source_url}`,
      )
      .join('\n');
    const heading =
      format === 'md'
        ? `# ${report.title}\n\n_Research project: ${projectName}_\n\n`
        : `${report.title}\nResearch project: ${projectName}\n\n`;
    const content = `${heading}${report.content}\n\n${format === 'md' ? '## References' : 'References'}\n\n${references}`;
    const blob = new Blob([content], {
      type: format === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${
      report.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'research-report'
    }.${format}`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      {exportError && (
        <p role="alert" className="mb-3 text-sm text-destructive">
          {exportError}
        </p>
      )}
      <ul className="space-y-4">
        {reports.map((report) => (
          <li
            key={report.id}
            data-report-print-target={printReportId === report.id ? 'true' : undefined}
            className="rounded-md border p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold">{report.title}</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Saved {new Date(report.created_at).toLocaleString()}
                </p>
              </div>
              <div className="report-export-controls flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setPrintReportId(report.id)}>
                  Print / PDF
                </Button>
                <Button variant="outline" size="sm" onClick={() => downloadReport(report, 'md')}>
                  Markdown
                </Button>
                <Button variant="outline" size="sm" onClick={() => downloadReport(report, 'txt')}>
                  Text
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={exportingReportId !== null}
                  onClick={() => {
                    setExportingReportId(report.id);
                    setExportError(null);
                    void downloadProjectReportDocx({
                      title: report.title,
                      projectName,
                      createdAt: new Date(report.created_at).toLocaleString(),
                      content: report.content,
                      sources: report.research_project_report_sources.map((source) => ({
                        citationIndex: source.citation_index,
                        title: source.source_title,
                        url: source.source_canonical_url || source.source_url,
                      })),
                    })
                      .catch((error: unknown) =>
                        setExportError(
                          error instanceof Error ? error.message : 'Could not export this report.',
                        ),
                      )
                      .finally(() => setExportingReportId(null));
                  }}
                >
                  {exportingReportId === report.id ? 'Preparing…' : 'Word (.docx)'}
                </Button>
              </div>
            </div>
            <pre className="mt-4 whitespace-pre-wrap font-sans text-sm leading-relaxed">
              {report.content}
            </pre>
            {report.research_project_report_sources.length > 0 && (
              <ol className="mt-4 list-decimal space-y-1 border-t pt-3 pl-5 text-sm">
                {[...report.research_project_report_sources]
                  .sort((left, right) => left.citation_index - right.citation_index)
                  .map((item) => (
                    <li key={item.citation_index}>
                      {safeHttpUrl(item.source_canonical_url || item.source_url) ? (
                        <a
                          className="text-primary hover:underline"
                          href={
                            safeHttpUrl(item.source_canonical_url || item.source_url) ?? undefined
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          [{item.citation_index}] {item.source_title}
                        </a>
                      ) : (
                        <span>
                          [{item.citation_index}] {item.source_title}
                        </span>
                      )}
                    </li>
                  ))}
              </ol>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

export function ProjectSourceList({
  sources,
  onDelete,
}: {
  sources: ProjectSource[];
  onDelete: (source: ProjectSource) => void;
}) {
  if (sources.length === 0)
    return <p className="text-sm text-muted-foreground">No sources saved yet.</p>;
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {sources.map((source) => (
        <li key={source.id} className="rounded-md border p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              {safeHttpUrl(source.canonical_url || source.url) ? (
                <a
                  href={safeHttpUrl(source.canonical_url || source.url) ?? undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-primary hover:underline"
                >
                  {source.title}
                </a>
              ) : (
                <span className="font-medium">{source.title}</span>
              )}
              <p className="mt-1 truncate text-xs text-muted-foreground">
                {source.domain || source.url}
              </p>
              {source.evidence_excerpt && (
                <p className="mt-3 line-clamp-4 text-sm">{source.evidence_excerpt}</p>
              )}
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove source ${source.title}`}
              onClick={() => onDelete(source)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}
