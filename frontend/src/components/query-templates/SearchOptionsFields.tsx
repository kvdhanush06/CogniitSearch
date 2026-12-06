import type { SearchOptions } from '@/api';
import { Input } from '@/components/ui/input';

interface SearchOptionsFieldsProps {
  options: SearchOptions;
  onChange: <Key extends keyof SearchOptions>(key: Key, value: SearchOptions[Key]) => void;
}

export function SearchOptionsFields({ options, onChange }: SearchOptionsFieldsProps) {
  return (
    <fieldset className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
      <legend className="px-1 text-sm font-medium">Search settings</legend>
      <label className="space-y-1 text-sm">
        <span className="block">Mode</span>
        <select
          aria-label="Search mode"
          value={options.mode ?? 'quick'}
          onChange={(event) =>
            onChange('mode', event.target.value as SearchOptions['mode'])
          }
          className="w-full rounded-md border bg-background px-3 py-2"
        >
          {['quick', 'deep', 'technical', 'academic', 'news', 'developer', 'compare'].map(
            (mode) => (
              <option key={mode} value={mode}>
                {mode}
              </option>
            ),
          )}
        </select>
      </label>
      <label className="space-y-1 text-sm">
        <span className="block">Freshness</span>
        <select
          aria-label="Freshness"
          value={options.freshness ?? ''}
          onChange={(event) =>
            onChange(
              'freshness',
              event.target.value
                ? (event.target.value as SearchOptions['freshness'])
                : undefined,
            )
          }
          className="w-full rounded-md border bg-background px-3 py-2"
        >
          <option value="">Any time</option>
          <option value="day">Past day</option>
          <option value="week">Past week</option>
          <option value="month">Past month</option>
        </select>
      </label>
      <label className="space-y-1 text-sm">
        <span className="block">Domain</span>
        <Input
          aria-label="Domain filter"
          value={options.domain ?? ''}
          onChange={(event) => onChange('domain', event.target.value || undefined)}
          maxLength={253}
          placeholder="example.org"
        />
      </label>
      <label className="space-y-1 text-sm">
        <span className="block">Source type</span>
        <select
          aria-label="Source type"
          value={options.sourceType ?? ''}
          onChange={(event) =>
            onChange(
              'sourceType',
              event.target.value
                ? (event.target.value as SearchOptions['sourceType'])
                : undefined,
            )
          }
          className="w-full rounded-md border bg-background px-3 py-2"
        >
          <option value="">Any source</option>
          <option value="web">Web</option>
          <option value="paper">Academic paper</option>
          <option value="news">News</option>
          <option value="docs">Documentation</option>
        </select>
      </label>
      <label className="space-y-1 text-sm">
        <span className="block">Content type</span>
        <select
          aria-label="Content type"
          value={options.contentType ?? ''}
          onChange={(event) =>
            onChange(
              'contentType',
              event.target.value
                ? (event.target.value as SearchOptions['contentType'])
                : undefined,
            )
          }
          className="w-full rounded-md border bg-background px-3 py-2"
        >
          <option value="">Any content</option>
          <option value="web">Web page</option>
          <option value="pdf">PDF</option>
        </select>
      </label>
      <label className="space-y-1 text-sm">
        <span className="block">Language</span>
        <Input
          aria-label="Language"
          value={options.language ?? ''}
          onChange={(event) => onChange('language', event.target.value || undefined)}
          maxLength={80}
          placeholder="en"
        />
      </label>
      <label className="space-y-1 text-sm">
        <span className="block">Country</span>
        <Input
          aria-label="Country"
          value={options.country ?? ''}
          onChange={(event) =>
            onChange('country', event.target.value.toUpperCase() || undefined)
          }
          maxLength={2}
          placeholder="US"
        />
      </label>
      <label className="space-y-1 text-sm">
        <span className="block">Region</span>
        <Input
          aria-label="Region"
          value={options.region ?? ''}
          onChange={(event) => onChange('region', event.target.value || undefined)}
          maxLength={80}
        />
      </label>
      <label className="space-y-1 text-sm">
        <span className="block">From date</span>
        <Input
          aria-label="Date from"
          type="date"
          value={options.dateFrom ?? ''}
          onChange={(event) => onChange('dateFrom', event.target.value || undefined)}
        />
      </label>
      <label className="space-y-1 text-sm">
        <span className="block">To date</span>
        <Input
          aria-label="Date to"
          type="date"
          value={options.dateTo ?? ''}
          onChange={(event) => onChange('dateTo', event.target.value || undefined)}
        />
      </label>
      <label className="space-y-1 text-sm">
        <span className="block">Maximum results</span>
        <Input
          aria-label="Maximum results"
          type="number"
          min={1}
          max={50}
          value={options.maxResults ?? ''}
          onChange={(event) =>
            onChange(
              'maxResults',
              event.target.value ? Number(event.target.value) : undefined,
            )
          }
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={options.enableCrawl ?? false}
          onChange={(event) => onChange('enableCrawl', event.target.checked)}
        />
        Enable page analysis
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={options.enableRanking ?? false}
          onChange={(event) => onChange('enableRanking', event.target.checked)}
        />
        Enable relevance ranking
      </label>
    </fieldset>
  );
}
