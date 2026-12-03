export interface CsvParseLimits {
  maxRows?: number;
  maxColumns?: number;
  maxCellCharacters?: number;
}

export interface TextNormalizationLimits {
  maxCharacters?: number;
}

export function normalizeExtractedText(text: string, limits: TextNormalizationLimits = {}): string {
  const maxCharacters = limits.maxCharacters ?? 1_000_000;
  if (text.length > maxCharacters) throw new Error('Document extraction limit exceeded.');
  const normalized = text
    // eslint-disable-next-line no-control-regex -- remove binary control bytes from extracted text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[\t\f\v ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!normalized) throw new Error('No readable text was extracted from this document.');
  return normalized;
}

/** Parse a bounded RFC 4180-style CSV into rows and cells. */
export function parseCsvText(text: string, limits: CsvParseLimits = {}): string[][] {
  const maxRows = limits.maxRows ?? 100_000;
  const maxColumns = limits.maxColumns ?? 200;
  const maxCellCharacters = limits.maxCellCharacters ?? 200_000;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let closedQuote = false;

  const appendCharacter = (character: string): void => {
    field += character;
    if (field.length > maxCellCharacters) throw new Error('CSV cell limit exceeded.');
  };
  const finishField = (): void => {
    row.push(field);
    if (row.length > maxColumns) throw new Error('CSV column limit exceeded.');
    field = '';
    closedQuote = false;
  };
  const finishRow = (): void => {
    finishField();
    rows.push(row);
    if (rows.length > maxRows) throw new Error('CSV row limit exceeded.');
    row = [];
  };

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] ?? '';
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          appendCharacter('"');
          index += 1;
        } else {
          quoted = false;
          closedQuote = true;
        }
      } else {
        appendCharacter(character);
      }
      continue;
    }

    if (
      closedQuote &&
      character !== ',' &&
      character !== '\n' &&
      character !== '\r' &&
      character !== ' ' &&
      character !== '\t'
    ) {
      throw new Error('Invalid CSV: unexpected content after a quoted cell.');
    }
    if (character === '"') {
      if (field.length > 0 || closedQuote)
        throw new Error('Invalid CSV: quote inside an unquoted cell.');
      quoted = true;
    } else if (character === ',') {
      finishField();
    } else if (character === '\n') {
      finishRow();
    } else if (character === '\r') {
      if (text[index + 1] === '\n') index += 1;
      finishRow();
    } else if (!closedQuote || (character !== ' ' && character !== '\t')) {
      appendCharacter(character);
    }
  }

  if (quoted) throw new Error('Invalid CSV: unclosed quoted cell.');
  if (
    field.length > 0 ||
    row.length > 0 ||
    closedQuote ||
    (text.length > 0 && !/[\r\n]$/.test(text))
  )
    finishRow();
  return rows;
}
