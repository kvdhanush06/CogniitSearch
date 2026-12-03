import { readFileSync } from 'node:fs';
import type {
  RetrievalEvaluationCandidate,
  RetrievalEvaluationCase,
  RetrievalEvaluationCorpus,
} from './retrieval-evaluation.types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${path} must be a non-empty string`);
  }
  return value;
}

function validateCandidate(value: unknown, path: string): RetrievalEvaluationCandidate {
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  if (!Object.hasOwn(value, 'relevance')) throw new Error(`${path}.relevance is required`);
  if (
    !Number.isInteger(value.relevance) ||
    (value.relevance as number) < 0 ||
    (value.relevance as number) > 3
  ) {
    throw new Error(`${path}.relevance must be an integer from 0 through 3`);
  }
  if (!isRecord(value.result)) throw new Error(`${path}.result must be an object`);

  const result = value.result;
  const url = requireString(result.url, `${path}.result.url`);
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error(`${path}.result.url must be a valid HTTP(S) URL`);
  }
  if (
    (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') ||
    parsedUrl.username ||
    parsedUrl.password
  ) {
    throw new Error(`${path}.result.url must be a valid HTTP(S) URL`);
  }

  const title = requireString(result.title, `${path}.result.title`);
  const snippet = requireString(result.snippet, `${path}.result.snippet`);
  const domain = requireString(result.domain, `${path}.result.domain`);
  const normalizedDomain = domain.trim().toLowerCase().replace(/\.$/, '');
  const urlHostname = parsedUrl.hostname.toLowerCase().replace(/\.$/, '');
  if (normalizedDomain !== urlHostname) {
    throw new Error(`${path}.result.domain must match the URL hostname`);
  }
  if (typeof result.score !== 'number' || !Number.isFinite(result.score)) {
    throw new Error(`${path}.result.score must be a finite number`);
  }
  if (result.publishedDate !== undefined && typeof result.publishedDate !== 'string') {
    throw new Error(`${path}.result.publishedDate must be a string when provided`);
  }
  if (result.favicon !== undefined && typeof result.favicon !== 'string') {
    throw new Error(`${path}.result.favicon must be a string when provided`);
  }
  if (
    value.duplicateGroupId !== undefined &&
    (typeof value.duplicateGroupId !== 'string' || value.duplicateGroupId.trim().length === 0)
  ) {
    throw new Error(`${path}.duplicateGroupId must be a non-empty string when provided`);
  }

  return {
    relevance: value.relevance as number,
    ...(value.duplicateGroupId ? { duplicateGroupId: value.duplicateGroupId as string } : {}),
    result: {
      title,
      url,
      snippet,
      domain: normalizedDomain,
      score: result.score,
      ...(typeof result.publishedDate === 'string' ? { publishedDate: result.publishedDate } : {}),
      ...(typeof result.favicon === 'string' ? { favicon: result.favicon } : {}),
    },
  };
}

function validateCase(value: unknown, index: number): RetrievalEvaluationCase {
  const path = `cases[${index}]`;
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  const id = requireString(value.id, `${path}.id`);
  const queryClass = requireString(value.queryClass, `${path}.queryClass`);
  const query = requireString(value.query, `${path}.query`);
  if (typeof value.answerable !== 'boolean')
    throw new Error(`${path}.answerable must be a boolean`);
  if (!Array.isArray(value.candidates)) throw new Error(`${path}.candidates must be an array`);
  const candidates = value.candidates.map((candidate, candidateIndex) =>
    validateCandidate(candidate, `${path}.candidates[${candidateIndex}]`),
  );
  const relevantCount = candidates.filter((candidate) => candidate.relevance > 0).length;
  if (value.answerable && relevantCount === 0) {
    throw new Error(`${path} is answerable but has no relevant candidates`);
  }
  if (!value.answerable && relevantCount > 0) {
    throw new Error(`${path} is unanswerable but contains relevant candidates`);
  }
  return { id, queryClass, query, answerable: value.answerable, candidates };
}

export function loadRetrievalEvaluationCorpus(raw: unknown): RetrievalEvaluationCorpus {
  if (!isRecord(raw)) throw new Error('Corpus must be an object');
  const version = requireString(raw.version, 'version');
  if (version !== '1.0.0')
    throw new Error(`Unsupported retrieval evaluation corpus version: ${version}`);
  const origin = requireString(raw.origin, 'origin');
  if (!/synthetic/i.test(origin)) throw new Error('origin must identify the corpus as synthetic');
  if (!Array.isArray(raw.kValues) || raw.kValues.length === 0) {
    throw new Error('kValues must be a non-empty array of unique positive integers');
  }
  const kValues = raw.kValues.map((k) => {
    if (!Number.isInteger(k) || (k as number) <= 0) {
      throw new Error('kValues must contain only positive integers');
    }
    return k as number;
  });
  if (new Set(kValues).size !== kValues.length)
    throw new Error('kValues must not contain duplicates');
  if (!Array.isArray(raw.cases) || raw.cases.length === 0) {
    throw new Error('cases must be a non-empty array');
  }
  const cases = raw.cases.map(validateCase);
  const caseIds = cases.map((item) => item.id);
  if (new Set(caseIds).size !== caseIds.length)
    throw new Error('Corpus contains a duplicate case ID');
  return { version, origin, kValues, cases };
}

export function loadDefaultRetrievalEvaluationCorpus(): RetrievalEvaluationCorpus {
  const json: unknown = JSON.parse(
    readFileSync(new URL('./retrieval-corpus-v1.json', import.meta.url), 'utf8'),
  );
  return loadRetrievalEvaluationCorpus(json);
}
