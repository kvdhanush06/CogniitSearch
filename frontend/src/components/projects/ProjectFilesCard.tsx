import type { FormEvent } from 'react';
import type { ProjectFile, ProjectFileAnswer } from '@/api';
import { Download, FileText, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface ProjectFilesCardProps {
  files: ProjectFile[];
  selectedFileIds: string[];
  fileQuestion: string;
  fileQuestionAnswer: ProjectFileAnswer | null;
  busy: boolean;
  onUploadFile: (event: FormEvent<HTMLFormElement>) => void;
  onToggleFile: (fileId: string, selected: boolean) => void;
  onDownloadFile: (fileId: string) => void;
  onDeleteFile: (fileId: string) => void;
  onQuestionChange: (question: string) => void;
  onAskFiles: (event: FormEvent<HTMLFormElement>) => void;
}

export function ProjectFilesCard({
  files,
  selectedFileIds,
  fileQuestion,
  fileQuestionAnswer,
  busy,
  onUploadFile,
  onToggleFile,
  onDownloadFile,
  onDeleteFile,
  onQuestionChange,
  onAskFiles,
}: ProjectFilesCardProps) {
  return (
    <Card className="xl:col-span-2">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FileText className="h-4 w-4" />
          Project files
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Upload PDF, DOCX, TXT, Markdown, or CSV files. Up to 20 files and 250 MB per
          project; each file is limited to 50 MB.
        </p>
        <form
          onSubmit={(event) => void onUploadFile(event)}
          className="flex flex-wrap items-center gap-2"
        >
          <input
            name="project-file"
            type="file"
            accept=".pdf,.docx,.txt,.md,.csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,text/csv"
            aria-label="Choose a project file"
            className="min-w-0 flex-1 text-sm"
          />
          <Button type="submit" variant="outline" disabled={busy}>
            <Upload className="mr-2 h-4 w-4" /> Upload file
          </Button>
        </form>
        {files.length === 0 ? (
          <p className="text-sm text-muted-foreground">No project files yet.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {files.map((file) => (
              <li key={file.id} className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <label className="flex min-w-0 items-start gap-3 text-sm">
                    <input
                      type="checkbox"
                      checked={selectedFileIds.includes(file.id)}
                      disabled={
                        !selectedFileIds.includes(file.id) && selectedFileIds.length >= 10
                      }
                      onChange={(event) => onToggleFile(file.id, event.target.checked)}
                      aria-label={`Include ${file.filename} in document questions`}
                    />
                    <span className="min-w-0">
                      <span className="block break-all font-medium">{file.filename}</span>
                      <span className="text-muted-foreground">
                        {(file.size_bytes / (1024 * 1024)).toFixed(
                          file.size_bytes < 1024 * 1024 ? 3 : 1,
                        )}{' '}
                        MB · {file.word_count.toLocaleString()} words ·{' '}
                        {new Date(file.created_at).toLocaleDateString()}
                      </span>
                    </span>
                  </label>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => onDownloadFile(file.id)}
                    >
                      <Download className="mr-1 h-4 w-4" /> Download
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete ${file.filename}`}
                      disabled={busy}
                      onClick={() => onDeleteFile(file.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                {file.summary && (
                  <p className="text-sm text-muted-foreground">{file.summary}</p>
                )}
                {file.key_points.length > 0 && (
                  <ul className="list-disc space-y-1 pl-5 text-sm">
                    {file.key_points.slice(0, 5).map((point, index) => (
                      <li key={`${file.id}-point-${index}`}>{point}</li>
                    ))}
                  </ul>
                )}
                {file.warnings.length > 0 && (
                  <p className="text-xs text-amber-700">{file.warnings.join(' ')}</p>
                )}
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={(event) => void onAskFiles(event)} className="space-y-2">
          <label htmlFor="project-file-question" className="text-sm font-medium">
            Ask selected files
          </label>
          <div className="flex flex-wrap gap-2">
            <Input
              id="project-file-question"
              value={fileQuestion}
              onChange={(event) => onQuestionChange(event.target.value)}
              maxLength={500}
              placeholder="What evidence do these files contain?"
            />
            <Button
              type="submit"
              disabled={busy || selectedFileIds.length === 0 || !fileQuestion.trim()}
            >
              Ask files
            </Button>
          </div>
        </form>
        {fileQuestionAnswer && (
          <div className="space-y-3 rounded-md border bg-muted/30 p-4" aria-live="polite">
            <p className="whitespace-pre-wrap text-sm">{fileQuestionAnswer.answer}</p>
            <ul className="space-y-2">
              {fileQuestionAnswer.sources.map((source, index) => (
                <li
                  key={`${source.source}-${source.locator}-${index}`}
                  className="border-l-2 pl-3 text-sm"
                >
                  <p className="font-medium">
                    {source.source}
                    {source.locator ? ` · ${source.locator}` : ''}
                  </p>
                  <p className="text-muted-foreground">{source.context}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
