import * as mammoth from 'mammoth';
import { fileURLToPath } from 'node:url';

import { parseCsvText, normalizeExtractedText } from './document-text.js';
import {
  validateDocumentUpload,
  type DocumentValidationErrorCode,
  type SupportedDocumentMime,
} from './document-validation.js';

const MAX_EXTRACTED_CHARACTERS = 1_000_000;
const MAX_PDF_PAGES = 500;
const QUERY_STOP_WORDS = new Set([
  'about',
  'after',
  'all',
  'and',
  'are',
  'can',
  'did',
  'for',
  'from',
  'how',
  'in',
  'is',
  'it',
  'of',
  'on',
  'the',
  'to',
  'was',
  'what',
  'when',
  'where',
  'who',
  'why',
  'with',
]);

export interface ParsedSection {
  locator: string;
  text: string;
}

export interface ParsedDocument {
  filename: string;
  mimeType: SupportedDocumentMime;
  size: number;
  text: string;
  wordCount: number;
  citationCount: number;
  extractedAt: Date;
  warnings: string[];
  sections: ParsedSection[];
}

export interface FileValidationError {
  code: DocumentValidationErrorCode;
  message: string;
}

export interface FileAnalysisResult {
  document: ParsedDocument;
  summary: string;
  keyPoints: string[];
  citations: Array<{ source: string; context: string }>;
  wordCount: number;
  processingTime: number;
}

interface ParseResult {
  text: string;
  warnings: string[];
  sections: ParsedSection[];
}

function splitIntoSections(text: string, label: string): ParsedSection[] {
  return text
    .split(/\n+/)
    .map((section) => section.trim())
    .filter(Boolean)
    .map((section, index) => ({ locator: `${label} ${index + 1}`, text: section }));
}

function safeWordCount(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

function splitIntoSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function extractCitationMarkers(text: string): Array<{ source: string; context: string }> {
  return [...text.matchAll(/\[(\d+)\]/g)].map((match) => {
    const start = match.index ?? 0;
    const snippetStart = Math.max(0, start - 120);
    const snippetEnd = Math.min(text.length, start + (match[0]?.length ?? 0) + 120);
    return { source: match[0] ?? '', context: text.slice(snippetStart, snippetEnd).trim() };
  });
}

function selectSummary(text: string, maxSentences: number): string {
  const sentences = splitIntoSentences(text).filter(
    (sentence) => sentence.length > 25 && !/^(?:figure|table)\s+\d+/i.test(sentence),
  );
  return sentences.slice(0, maxSentences).join(' ');
}

function selectKeyPoints(text: string): string[] {
  const sentences = splitIntoSentences(text).filter((sentence) => sentence.length > 25);
  const points: string[] = [];
  const seen = new Set<string>();
  for (const sentence of sentences) {
    const normalized = sentence
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    points.push(sentence);
    if (points.length === 8) break;
  }
  return points;
}

function normalizeOrWarn(text: string, warnings: string[]): string {
  if (text.length > MAX_EXTRACTED_CHARACTERS)
    throw new Error('Extracted text exceeds the 1 MB processing limit.');
  if (!text.trim()) {
    warnings.push(
      'No readable text was extracted. Scanned pages may require OCR, which is not configured.',
    );
    return '';
  }
  return normalizeExtractedText(text, { maxCharacters: MAX_EXTRACTED_CHARACTERS });
}

export class FileAnalysisService {
  validateFile(
    buffer: Buffer,
    originalName: string,
    mimeType: string,
  ): {
    valid: boolean;
    error?: FileValidationError;
    ext?: string;
    safeFilename?: string;
    actualMimeType?: SupportedDocumentMime;
  } {
    const result = validateDocumentUpload(buffer, originalName, mimeType);
    return result.valid
      ? {
          valid: true,
          ext: result.extension,
          safeFilename: result.safeFilename,
          actualMimeType: result.mimeType,
        }
      : { valid: false, error: result.error };
  }

  async parseDocument(
    buffer: Buffer,
    mimeType: SupportedDocumentMime,
    extension: string,
  ): Promise<ParseResult> {
    const warnings: string[] = [];
    let text = '';
    let sections: ParsedSection[] = [];

    if (mimeType === 'text/plain' || mimeType === 'text/markdown') {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');
      sections = splitIntoSections(text, extension === '.md' ? 'Section' : 'Paragraph');
    } else if (mimeType === 'text/csv') {
      const decoded = new TextDecoder('utf-8', { fatal: true })
        .decode(buffer)
        .replace(/^\uFEFF/, '');
      const rows = parseCsvText(decoded);
      sections = rows.map((cells, index) => ({
        locator: `Row ${index + 1}`,
        text: cells.map((cell, cellIndex) => `[Column ${cellIndex + 1}] ${cell}`).join(' | '),
      }));
      text = sections.map(({ locator, text: row }) => `[${locator}] ${row}`).join('\n');
    } else if (
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      const extracted = await mammoth.extractRawText({ buffer });
      warnings.push(...extracted.messages.map((message) => message.message));
      text = extracted.value;
      sections = splitIntoSections(text, 'Paragraph');
    } else if (mimeType === 'application/pdf') {
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(buffer),
        useSystemFonts: false,
        disableFontFace: true,
        maxImageSize: 0,
        standardFontDataUrl: `${fileURLToPath(
          new URL('../../node_modules/pdfjs-dist/standard_fonts/', import.meta.url),
        )
          .replace(/\\/g, '/')
          .replace(/\/+$/, '')}/`,
      });
      const pdf = await loadingTask.promise;
      try {
        if (pdf.numPages > MAX_PDF_PAGES)
          throw new Error(`PDF exceeds the ${MAX_PDF_PAGES}-page limit.`);
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
          const page = await pdf.getPage(pageNumber);
          const pageText = await page.getTextContent();
          const pageContent = pageText.items
            .flatMap((item) => ('str' in item && item.str ? [item.str] : []))
            .join(' ')
            .trim();
          if (pageContent) sections.push({ locator: `Page ${pageNumber}`, text: pageContent });
          if (
            sections.reduce((length, section) => length + section.text.length, 0) >
            MAX_EXTRACTED_CHARACTERS
          ) {
            throw new Error('PDF extracted text exceeds the 1 MB processing limit.');
          }
        }
        text = sections
          .map(({ locator, text: pageText }) => `[${locator}] ${pageText}`)
          .join('\n\n');
        if (sections.length < pdf.numPages)
          warnings.push(
            'One or more PDF pages contained no selectable text; page-level extraction may be incomplete.',
          );
      } finally {
        await loadingTask.destroy();
      }
    } else {
      throw new Error('Unsupported file format.');
    }

    text = normalizeOrWarn(text, warnings);
    return { text, warnings, sections };
  }

  async analyzeFile(
    buffer: Buffer,
    originalName: string,
    mimeType: string,
  ): Promise<FileAnalysisResult> {
    const startedAt = Date.now();
    const validation = this.validateFile(buffer, originalName, mimeType);
    if (
      !validation.valid ||
      !validation.actualMimeType ||
      !validation.ext ||
      !validation.safeFilename
    ) {
      throw new Error(validation.error?.message ?? 'File validation failed.');
    }

    const parsed = await this.parseDocument(buffer, validation.actualMimeType, validation.ext);
    const wordCount = safeWordCount(parsed.text);
    const citations = extractCitationMarkers(parsed.text);
    const document: ParsedDocument = {
      filename: validation.safeFilename,
      mimeType: validation.actualMimeType,
      size: buffer.length,
      text: parsed.text,
      wordCount,
      citationCount: citations.length,
      extractedAt: new Date(),
      warnings: parsed.warnings,
      sections: parsed.sections,
    };
    return {
      document,
      summary: selectSummary(parsed.text, 3),
      keyPoints: selectKeyPoints(parsed.text),
      citations,
      wordCount,
      processingTime: Date.now() - startedAt,
    };
  }

  async compareDocuments(
    doc1Buffer: Buffer,
    doc1Name: string,
    doc1Mime: string,
    doc2Buffer: Buffer,
    doc2Name: string,
    doc2Mime: string,
  ): Promise<{
    doc1Summary: string;
    doc2Summary: string;
    differences: string[];
    commonPoints: string[];
  }> {
    const [first, second] = await Promise.all([
      this.analyzeFile(doc1Buffer, doc1Name, doc1Mime),
      this.analyzeFile(doc2Buffer, doc2Name, doc2Mime),
    ]);
    const secondSentences = new Set(
      selectKeyPoints(second.document.text).map((item) => item.toLowerCase()),
    );
    const firstSentences = selectKeyPoints(first.document.text);
    const secondOnly = selectKeyPoints(second.document.text).filter(
      (item) =>
        !new Set(firstSentences.map((value) => value.toLowerCase())).has(item.toLowerCase()),
    );
    return {
      doc1Summary: first.summary,
      doc2Summary: second.summary,
      commonPoints: firstSentences.filter((item) => secondSentences.has(item.toLowerCase())),
      differences: [
        ...firstSentences
          .filter((item) => !secondSentences.has(item.toLowerCase()))
          .map((item) => `Document 1: ${item}`),
        ...secondOnly.map((item) => `Document 2: ${item}`),
      ],
    };
  }

  async answerFromDocument(
    buffer: Buffer,
    mimeType: string,
    question: string,
    originalName = 'document.txt',
  ): Promise<{
    answer: string;
    sources: Array<{ source: string; context: string; locator?: string }>;
    confidence: number;
  }> {
    const analysis = await this.analyzeFile(buffer, originalName, mimeType);
    return this.answerFromSections(
      [{ filename: analysis.document.filename, sections: analysis.document.sections }],
      question,
    );
  }

  answerFromSections(
    documents: Array<{ filename: string; sections: ParsedSection[] }>,
    question: string,
  ): {
    answer: string;
    sources: Array<{ source: string; context: string; locator?: string }>;
    confidence: number;
  } {
    const questionTerms = [...new Set(question.toLowerCase().match(/[a-z0-9]+/g) ?? [])].filter(
      (term) => term.length > 2 && !QUERY_STOP_WORDS.has(term),
    );
    const candidates = documents
      .flatMap((document) =>
        document.sections.flatMap((section) => {
          const lowerSentence = section.text.toLowerCase();
          const matched = questionTerms.filter((term) => lowerSentence.includes(term));
          if (matched.length === 0) return [];
          const matchOffset = lowerSentence.indexOf(matched[0] ?? '');
          const snippetStart = Math.max(0, matchOffset - 500);
          const snippetEnd = Math.min(section.text.length, snippetStart + 1200);
          const context = `${snippetStart > 0 ? '…' : ''}${section.text.slice(snippetStart, snippetEnd).trim()}${snippetEnd < section.text.length ? '…' : ''}`;
          return [
            {
              section,
              context,
              source: document.filename,
              score: matched.length / Math.max(1, questionTerms.length),
            },
          ];
        }),
      )
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    const sources = candidates.map(({ section, context, source }) => ({
      source,
      context,
      locator: section.locator,
    }));
    return {
      answer: sources.length
        ? sources.map((source) => source.context).join('\n\n')
        : 'No directly matching evidence was found in the selected files.',
      sources,
      confidence: sources.length ? Math.min(0.9, candidates[0]?.score ?? 0) : 0,
    };
  }
}

export type FileAnalysisServiceMethods = Pick<
  FileAnalysisService,
  | 'validateFile'
  | 'parseDocument'
  | 'analyzeFile'
  | 'compareDocuments'
  | 'answerFromDocument'
  | 'answerFromSections'
>;

export const fileAnalysisService = new FileAnalysisService();
