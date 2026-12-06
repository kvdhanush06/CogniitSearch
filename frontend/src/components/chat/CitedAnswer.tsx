import { Fragment, type ReactNode } from 'react';
import { safeHttpUrl } from '@/lib/utils';

interface Source {
  url: string;
  title: string;
}

interface CitedAnswerProps {
  /** The assistant's answer body (may include [1], [2], [1][2] markers). */
  content: string;
  /** The sources the markers should link to. sources[0] is [1], sources[1] is [2], etc. */
  sources?: Source[];
  className?: string;
}

// Matches one citation token like [1] or [12]. We process the run [1][2][3]
// by re-matching from the lastIndex each iteration.
const CITATION_RE = /\[(\d+)\]/g;

/**
 * Renders the assistant's plain-text answer with `[N]` citation markers
 * converted into clickable superscript links to the matching source URL.
 *
 * The model's "References" section (if any leaks through despite the
 * prompt) is stripped — the SourceList component below the answer is
 * the canonical source list.
 */
export function CitedAnswer({ content, sources = [], className }: CitedAnswerProps) {
  const cleaned = stripReferencesSection(content);
  const lines = cleaned.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push(
      <p key={`paragraph-${blocks.length}`} className="whitespace-pre-wrap">
        {renderWithCitations(paragraph.join('\n'), sources)}
      </p>,
    );
    paragraph = [];
  };

  for (let index = 0; index < lines.length; ) {
    if (isTableHeader(lines, index)) {
      flushParagraph();
      const headers = tableCells(lines[index] ?? '');
      const rows: string[][] = [];
      index += 2;
      while (index < lines.length && lines[index]?.includes('|')) {
        rows.push(tableCells(lines[index] ?? ''));
        index += 1;
      }
      blocks.push(
        <div key={`table-${blocks.length}`} className="my-3 max-w-full overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">Comparison table from the answer</caption>
            <thead>
              <tr>
                {headers.map((header, cellIndex) => (
                  <th key={cellIndex} scope="col" className="border px-3 py-2 font-semibold">
                    {renderWithCitations(header, sources)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {headers.map((_, cellIndex) => (
                    <td key={cellIndex} className="border px-3 py-2 align-top">
                      {renderWithCitations(row[cellIndex] ?? '', sources)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else {
      paragraph.push(lines[index] ?? '');
      index += 1;
    }
  }
  flushParagraph();

  return <div className={className}>{blocks}</div>;
}

function isTableHeader(lines: string[], index: number): boolean {
  const header = lines[index];
  const separator = lines[index + 1];
  if (!header?.includes('|') || !separator?.includes('|')) return false;
  const cells = tableCells(separator);
  return cells.length > 1 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function tableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replace(/\\\|/g, '|').trim());
}

function renderWithCitations(text: string, sources: Source[]): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;

  CITATION_RE.lastIndex = 0;
  for (let match = CITATION_RE.exec(text); match !== null; match = CITATION_RE.exec(text)) {
    const [token, numStr] = match;
    const start = match.index;
    if (start > lastIndex) {
      nodes.push(<Fragment key={`t-${key++}`}>{text.slice(lastIndex, start)}</Fragment>);
    }
    const num = Number(numStr);
    const source = sources[num - 1];
    const sourceUrl = source ? safeHttpUrl(source.url) : null;
    if (source && sourceUrl) {
      nodes.push(
        <a
          key={`c-${key++}`}
          href={sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Source ${num}: ${(source.title || source.url).slice(0, 160)} (opens in a new tab)`}
          title={source.title || source.url}
          className="mx-0.5 inline-flex h-4 min-w-[1rem] items-center justify-center rounded bg-secondary px-1 text-[10px] font-semibold text-secondary-foreground transition-colors hover:bg-primary hover:text-primary-foreground"
        >
          {num}
        </a>,
      );
    } else {
      // Marker references a source we don't have — leave the raw token.
      nodes.push(<Fragment key={`c-${key++}`}>{token}</Fragment>);
    }
    lastIndex = start + token.length;
  }
  if (lastIndex < text.length) {
    nodes.push(<Fragment key={`t-${key++}`}>{text.slice(lastIndex)}</Fragment>);
  }
  return nodes;
}

/**
 * If the model still emits a "References:" / "Sources:" footer despite
 * the prompt telling it not to, cut it off. We keep everything before
 * the marker so the prose itself is preserved.
 */
function stripReferencesSection(text: string): string {
  // Common variants the model uses: "References:", "**References**",
  // "## References", "Sources:", etc. Match on its own line.
  const cutMatch = text.match(
    /(\n+(?:#{0,6}\s*\**\s*)(References|Sources|Citations|Bibliography)\b[:\s*]*[\s\S]*$)/i,
  );
  if (cutMatch && cutMatch.index !== undefined) {
    return text.slice(0, cutMatch.index).trimEnd();
  }
  return text;
}
