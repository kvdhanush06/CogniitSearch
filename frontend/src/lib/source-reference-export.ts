import type { SourceCollectionItem } from '../api/source-collection.api.js';

function cleanRisValue(value: string): string {
  return (
    value
      .replace(/[\r\n\t]+/g, ' ')
      // RIS is a plain-text interchange format; strip other control bytes from user-supplied data.
      // eslint-disable-next-line no-control-regex -- untrusted notes/titles may contain control bytes
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .trim()
  );
}

function risType(sourceType: SourceCollectionItem['source_type']): string {
  if (sourceType === 'paper') return 'JOUR';
  if (sourceType === 'news') return 'NEWS';
  if (sourceType === 'dataset') return 'DATA';
  if (sourceType === 'file' || sourceType === 'other') return 'GEN';
  return 'ELEC';
}

export function buildRisReferences(collectionName: string, items: SourceCollectionItem[]): string {
  return items
    .map((item) => {
      const fields = [
        `TY  - ${risType(item.source_type)}`,
        `TI  - ${cleanRisValue(item.title)}`,
        `UR  - ${cleanRisValue(item.canonical_url || item.url)}`,
        `DB  - CogniitSearch: ${cleanRisValue(collectionName)}`,
      ];
      if (item.domain) fields.push(`N1  - Domain: ${cleanRisValue(item.domain)}`);
      if (item.excerpt) fields.push(`N1  - ${cleanRisValue(item.excerpt)}`);
      if (item.note) fields.push(`N1  - ${cleanRisValue(item.note)}`);
      fields.push('ER  -');
      return fields.join('\r\n');
    })
    .join('\r\n\r\n');
}

export function sourceCollectionFilename(collectionName: string): string {
  const safeName = cleanRisValue(collectionName)
    // eslint-disable-next-line no-control-regex -- filenames must not contain control bytes
    .replace(/[^\p{L}\p{N}._ -]/gu, '_')
    .trim()
    .replace(/^[_ .]+|[_ .]+$/g, '')
    .replace(/[ .]+$/g, '');
  return `${safeName || 'research-references'}.ris`;
}
