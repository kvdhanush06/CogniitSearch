export interface ProjectReportDocxInput {
  title: string;
  projectName: string;
  createdAt: string;
  content: string;
  sources: Array<{
    citationIndex: number;
    title: string;
    url: string;
  }>;
}

function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

export async function createProjectReportDocx(input: ProjectReportDocxInput): Promise<Blob> {
  const { Document, ExternalHyperlink, HeadingLevel, Packer, Paragraph, TextRun } =
    await import('docx');
  const reportParagraphs = input.content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const heading = /^(#{1,6})\s+(.+)$/.exec(line);
      if (heading) {
        const level = heading[1]?.length ?? 1;
        const style =
          level === 1
            ? HeadingLevel.HEADING_1
            : level === 2
              ? HeadingLevel.HEADING_2
              : level === 3
                ? HeadingLevel.HEADING_3
                : level === 4
                  ? HeadingLevel.HEADING_4
                  : level === 5
                    ? HeadingLevel.HEADING_5
                    : HeadingLevel.HEADING_6;
        return new Paragraph({ text: heading[2], heading: style });
      }

      const bullet = /^[-*+]\s+(.+)$/.exec(line);
      if (bullet) {
        return new Paragraph({ text: bullet[1], bullet: { level: 0 } });
      }
      return new Paragraph({ children: [new TextRun(line)] });
    });
  const references = [...input.sources]
    .sort((left, right) => left.citationIndex - right.citationIndex)
    .map(({ citationIndex, title, url }) => {
      const link = safeHttpUrl(url);
      const children = [new TextRun(`[${citationIndex}] ${title}`)];
      return new Paragraph({
        children: link ? [new ExternalHyperlink({ link, children })] : children,
      });
    });

  const doc = new Document({
    title: input.title,
    subject: `Research report for ${input.projectName}`,
    sections: [
      {
        children: [
          new Paragraph({ text: input.title, heading: HeadingLevel.TITLE }),
          new Paragraph({
            children: [
              new TextRun({ text: `Research project: ${input.projectName}`, italics: true }),
            ],
          }),
          new Paragraph({ text: `Saved ${input.createdAt}` }),
          ...reportParagraphs,
          ...(references.length > 0
            ? [
                new Paragraph({ text: 'References', heading: HeadingLevel.HEADING_1 }),
                ...references,
              ]
            : []),
        ],
      },
    ],
  });

  return Packer.toBlob(doc);
}

export async function downloadProjectReportDocx(input: ProjectReportDocxInput): Promise<void> {
  const blob = await createProjectReportDocx(input);
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const safeName =
    input.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'research-report';
  anchor.href = objectUrl;
  anchor.download = `${safeName}.docx`;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}
