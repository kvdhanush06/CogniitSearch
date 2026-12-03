import { useState, useEffect, useRef, type FormEvent } from 'react';
import type { SearchMode, SearchOptions } from '@/api';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface ChatInputProps {
  onSend: (message: string) => void | Promise<void>;
  onCancel?: () => void;
  mode?: SearchMode;
  onModeChange?: (mode: SearchMode) => void;
  filters?: Pick<
    SearchOptions,
    | 'dateFrom'
    | 'dateTo'
    | 'domain'
    | 'sourceType'
    | 'contentType'
    | 'language'
    | 'region'
    | 'freshness'
  >;
  onFiltersChange?: (filters: ChatInputProps['filters']) => void;
  disabled?: boolean;
  placeholder?: string;
  /**
   * Optional initial value. When it changes (after a value was previously
   * consumed), the input clears — used by ChatPage to pre-fill from `?q=`
   * and then auto-submit.
   */
  initialValue?: string;
}

export function ChatInput({
  onSend,
  onCancel,
  mode = 'quick',
  onModeChange,
  filters = {},
  onFiltersChange,
  disabled = false,
  placeholder = 'Ask anything...',
  initialValue = '',
}: ChatInputProps) {
  const [input, setInput] = useState(initialValue);
  const searchInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      const target = event.target;
      const isTyping =
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
      const commandKey = event.ctrlKey || event.metaKey;
      if ((commandKey && event.key.toLowerCase() === 'k') || (event.key === '/' && !isTyping)) {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);

  useEffect(() => {
    if (initialValue) {
      setInput(initialValue);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialValue]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || disabled) return;
    void Promise.resolve(onSend(trimmed)).catch((error: unknown) => {
      console.error('Failed to send chat message:', error);
    });
    setInput('');
  };

  const updateFilter = (key: keyof NonNullable<ChatInputProps['filters']>, value: string) => {
    if (!onFiltersChange) return;
    onFiltersChange({ ...filters, [key]: value || undefined });
  };

  return (
    <form onSubmit={handleSubmit} className="relative w-full">
      {/* shadcn Input with autosizing via min/max height. We use a textarea
          for multi-line UX (Shift+Enter = new line); shadcn's Input is
          single-line so we keep that primitive available elsewhere and
          style a textarea here to match. */}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="search-mode">
          Search mode
        </label>
        <select
          id="search-mode"
          value={mode}
          onChange={(event) => onModeChange?.(event.target.value as SearchMode)}
          disabled={disabled}
          className="rounded-md border border-input bg-background px-2 py-1.5 text-xs text-foreground"
        >
          <option value="quick">Quick Search</option>
          <option value="deep">Deep Research</option>
          <option value="technical">Technical Search</option>
          <option value="academic">Academic Search</option>
          <option value="news">News Search</option>
          <option value="developer">Developer Search</option>
          <option value="compare">Compare</option>
        </select>
        <details className="group relative">
          <summary className="cursor-pointer rounded-md border border-input px-2 py-1.5 text-xs text-muted-foreground hover:text-foreground">
            Search filters
          </summary>
          <div className="absolute z-20 mt-2 grid w-[min(92vw,34rem)] grid-cols-1 gap-3 rounded-lg border border-border bg-background p-4 shadow-xl sm:grid-cols-2">
            <label className="grid gap-1 text-xs text-muted-foreground">
              Domain
              <input
                value={filters.domain ?? ''}
                onChange={(e) => updateFilter('domain', e.target.value)}
                placeholder="arxiv.org"
                className="rounded border border-input bg-background px-2 py-1.5 text-foreground"
              />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Freshness
              <select
                value={filters.freshness ?? 'none'}
                onChange={(e) => updateFilter('freshness', e.target.value)}
                className="rounded border border-input bg-background px-2 py-1.5 text-foreground"
              >
                <option value="none">Any date</option>
                <option value="day">Past day</option>
                <option value="week">Past week</option>
                <option value="month">Past month</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Source type
              <select
                value={filters.sourceType ?? ''}
                onChange={(e) => updateFilter('sourceType', e.target.value)}
                className="rounded border border-input bg-background px-2 py-1.5 text-foreground"
              >
                <option value="">Any source</option>
                <option value="paper">Research papers</option>
                <option value="news">News</option>
                <option value="docs">Developer docs</option>
                <option value="web">General web</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Content type
              <select
                value={filters.contentType ?? ''}
                onChange={(e) => updateFilter('contentType', e.target.value)}
                className="rounded border border-input bg-background px-2 py-1.5 text-foreground"
              >
                <option value="">Any content</option>
                <option value="web">Web pages</option>
                <option value="pdf">PDF files</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Language
              <input
                value={filters.language ?? ''}
                onChange={(e) => updateFilter('language', e.target.value)}
                placeholder="en"
                className="rounded border border-input bg-background px-2 py-1.5 text-foreground"
              />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Region
              <input
                value={filters.region ?? ''}
                onChange={(e) => updateFilter('region', e.target.value)}
                placeholder="United States"
                className="rounded border border-input bg-background px-2 py-1.5 text-foreground"
              />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Published after
              <input
                type="date"
                value={filters.dateFrom ?? ''}
                onChange={(e) => updateFilter('dateFrom', e.target.value)}
                className="rounded border border-input bg-background px-2 py-1.5 text-foreground"
              />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Published before
              <input
                type="date"
                value={filters.dateTo ?? ''}
                onChange={(e) => updateFilter('dateTo', e.target.value)}
                className="rounded border border-input bg-background px-2 py-1.5 text-foreground"
              />
            </label>
          </div>
        </details>
      </div>

      <div
        className={cn(
          'flex items-end gap-2 rounded-lg border border-input bg-background px-3 py-3',
          'transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2',
          disabled && 'opacity-60',
        )}
      >
        <textarea
          ref={searchInputRef}
          id="chat-search-input"
          aria-label="Research question"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          rows={1}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setInput('');
              e.currentTarget.blur();
              return;
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSubmit(e);
            }
          }}
          className="flex-1 resize-none bg-transparent text-sm leading-relaxed text-foreground placeholder:text-muted-foreground outline-none disabled:opacity-50"
          style={{ minHeight: '24px', maxHeight: '200px' }}
        />
        <Button type="submit" disabled={disabled || !input.trim()} size="sm">
          {disabled ? (
            <span className="flex items-center gap-2">
              <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" aria-hidden>
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                  fill="none"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                />
              </svg>
              <span>Thinking</span>
            </span>
          ) : (
            'Send'
          )}
        </Button>
        {disabled && onCancel && (
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            Cancel research
          </Button>
        )}
      </div>
      <p className="mt-2 text-center text-xs text-muted-foreground">
        Enter to send · Shift+Enter for a new line · / or Ctrl/Cmd+K to focus · Esc to clear
      </p>
    </form>
  );
}
