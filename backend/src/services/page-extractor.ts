import type { CrawledPage } from './search.types.js';

const BLOCKED_HTML =
  /<(script|style|noscript|iframe|object|embed|svg|math|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

function decodeEntities(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (entity, code: string) => {
    const named: Record<string, string> = {
      amp: '&',
      lt: '<',
      gt: '>',
      quot: '"',
      apos: "'",
      nbsp: ' ',
    };
    if (code[0] === '#') {
      const hex = code[1]?.toLowerCase() === 'x';
      const point = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : '';
    }
    return named[code.toLowerCase()] ?? entity;
  });
}

/** Convert a response body to inert, readable text; active markup is discarded. */
export function extractPageContent(
  html: string,
  pageUrl: string,
): Pick<CrawledPage, 'title' | 'content' | 'markdown' | 'metadata' | 'links'> {
  const title = decodeEntities(html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
  const description = decodeEntities(
    html.match(
      /<meta\b[^>]*\bname=["']description["'][^>]*\bcontent=["']([^"']*)["'][^>]*>/i,
    )?.[1] ?? '',
  ).slice(0, 2_000);
  const publishedDate = html.match(
    /<meta\b[^>]*\b(?:property|name)=["'](?:article:published_time|datePublished)["'][^>]*\bcontent=["']([^"']*)["'][^>]*>/i,
  )?.[1];

  const links: CrawledPage['links'] = [];
  for (const match of html.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a\s*>/gi)) {
    try {
      const target = new URL(decodeEntities(match[1] ?? ''), pageUrl);
      if (target.protocol !== 'http:' && target.protocol !== 'https:') continue;
      links.push({
        url: target.href,
        text: decodeEntities((match[2] ?? '').replace(/<[^>]*>/g, ' '))
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 300),
        type: target.hostname === new URL(pageUrl).hostname ? 'internal' : 'external',
      });
    } catch {
      // Malformed links are omitted from the extracted page.
    }
    if (links.length >= 100) break;
  }

  const inertText = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(BLOCKED_HTML, ' ')
    .replace(
      /<(?:head|header|nav|footer|form)\b[^>]*>[\s\S]*?<\/(?:head|header|nav|footer|form)\s*>/gi,
      ' ',
    )
    .replace(/<br\b[^>]*>|<\/(?:p|div|article|section|li|h[1-6]|tr)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ');
  const content = decodeEntities(inertText)
    .replace(/[\t\f\v ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 100_000);

  return {
    title,
    content,
    markdown: content,
    metadata: {
      description: description || undefined,
      publishedDate:
        publishedDate && Number.isFinite(Date.parse(publishedDate)) ? publishedDate : undefined,
      wordCount: content ? content.split(/\s+/).length : 0,
    },
    links,
  };
}
