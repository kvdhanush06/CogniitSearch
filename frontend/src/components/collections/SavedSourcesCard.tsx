import type { SourceCollectionItem } from '@/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { safeHttpUrl } from '@/lib/utils';

interface SavedSourcesCardProps {
  items: SourceCollectionItem[];
  busy: boolean;
  onExport: () => void;
  onRemove: (itemId: string) => void;
}

export function SavedSourcesCard({ items, busy, onExport, onRemove }: SavedSourcesCardProps) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle>Saved sources ({items.length})</CardTitle>
        <Button type="button" variant="outline" disabled={items.length === 0} onClick={onExport}>
          Export RIS
        </Button>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">This collection has no sources yet.</p>
        ) : (
          <ul className="space-y-3">
            {items.map((item) => (
              <li key={item.id} className="rounded-md border p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    {safeHttpUrl(item.canonical_url || item.url) ? (
                      <a
                        className="font-medium text-primary hover:underline"
                        href={safeHttpUrl(item.canonical_url || item.url) ?? undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {item.title}
                      </a>
                    ) : (
                      <span className="font-medium">{item.title}</span>
                    )}
                    <p className="mt-1 break-all text-xs text-muted-foreground">
                      {item.domain || item.url} · {item.source_type}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Delete source ${item.title}`}
                    disabled={busy}
                    onClick={() => onRemove(item.id)}
                  >
                    Remove
                  </Button>
                </div>
                {item.excerpt && (
                  <blockquote className="mt-3 border-l-2 pl-3 text-sm text-muted-foreground">
                    {item.excerpt}
                  </blockquote>
                )}
                {item.note && <p className="mt-2 whitespace-pre-wrap text-sm">{item.note}</p>}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
