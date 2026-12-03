import type { QueryTemplate } from '@/api/query-template.api';
import type { SearchMode, SearchOptions } from '@/api/types';

const modes = new Set<SearchMode>([
  'quick',
  'deep',
  'technical',
  'academic',
  'news',
  'developer',
  'compare',
]);
const sourceTypes = new Set(['paper', 'news', 'docs', 'web']);
const freshnessValues = new Set(['day', 'week', 'month', 'none']);
const optionKeys: Array<Exclude<keyof SearchOptions, 'mode'>> = [
  'maxResults',
  'dateFrom',
  'dateTo',
  'domain',
  'sourceType',
  'language',
  'contentType',
  'country',
  'region',
  'freshness',
  'enableCrawl',
  'enableRanking',
];
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value: string): boolean {
  if (!isoDate.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function buildTemplateChatUrl(template: QueryTemplate, projectId?: string): string {
  if (template.project_id && projectId && template.project_id !== projectId) {
    throw new Error('A project template cannot be launched in a different project.');
  }
  const launchProjectId = template.project_id ?? projectId;
  const params = new URLSearchParams({ q: template.query });
  if (launchProjectId) params.set('projectId', launchProjectId);
  const options = template.search_options ?? {};
  if (options.mode) params.set('mode', options.mode);
  for (const key of optionKeys) {
    const value = options[key];
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  return `/chat?${params.toString()}`;
}

export function readTemplateLaunchOptions(searchParams: URLSearchParams): {
  mode: SearchMode;
  options: Omit<SearchOptions, 'mode'>;
} {
  const modeValue = searchParams.get('mode') ?? 'quick';
  if (!modes.has(modeValue as SearchMode)) return { mode: 'quick', options: {} };
  const options: Omit<SearchOptions, 'mode'> = {};
  for (const key of optionKeys) {
    const value = searchParams.get(key);
    if (value === null) continue;
    if (key === 'maxResults') {
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50)
        return { mode: 'quick', options: {} };
      options.maxResults = parsed;
    } else if (key === 'dateFrom' || key === 'dateTo') {
      if (!validDate(value)) return { mode: 'quick', options: {} };
      options[key] = value;
    } else if (key === 'domain') {
      if (
        value.length > 253 ||
        !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(value)
      ) {
        return { mode: 'quick', options: {} };
      }
      options.domain = value;
    } else if (key === 'sourceType') {
      if (!sourceTypes.has(value)) return { mode: 'quick', options: {} };
      options.sourceType = value as SearchOptions['sourceType'];
    } else if (key === 'contentType') {
      if (value !== 'web' && value !== 'pdf') return { mode: 'quick', options: {} };
      options.contentType = value;
    } else if (key === 'freshness') {
      if (!freshnessValues.has(value)) return { mode: 'quick', options: {} };
      options.freshness = value as SearchOptions['freshness'];
    } else if (key === 'enableCrawl' || key === 'enableRanking') {
      if (value !== 'true' && value !== 'false') return { mode: 'quick', options: {} };
      options[key] = value === 'true';
    } else {
      if (!value.trim() || value.length > 80) return { mode: 'quick', options: {} };
      if (key === 'country' && !/^[A-Z]{2}$/.test(value)) return { mode: 'quick', options: {} };
      if (key === 'language' && !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(value)) {
        return { mode: 'quick', options: {} };
      }
      options[key] = value;
    }
  }
  if (options.dateFrom && options.dateTo && options.dateFrom > options.dateTo) {
    return { mode: 'quick', options: {} };
  }
  return { mode: modeValue as SearchMode, options };
}
