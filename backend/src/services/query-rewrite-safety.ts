const NON_ENTITY_CAPITALIZED_WORDS = new Set([
  'A',
  'An',
  'And',
  'Are',
  'Can',
  'Compare',
  'Could',
  'Does',
  'Explain',
  'Find',
  'Give',
  'How',
  'Is',
  'Latest',
  'Please',
  'Show',
  'Tell',
  'The',
  'What',
  'When',
  'Where',
  'Which',
  'Who',
  'Why',
]);
const CONSTRAINT_TERMS =
  /\b(?:no|not|never|without|excluding|exclude|only|under|over|above|below|before|after|since|until|through|between|within|at least|at most|less than|more than|from|to)\b/gi;

function anchorPresent(anchor: string, candidate: string): boolean {
  const escaped = anchor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, 'iu').test(candidate);
}

export function preservesQueryAnchors(original: string, rewritten: string): boolean {
  const anchors = new Set<string>();
  for (const match of original.matchAll(/["']([^"']{2,})["']/g)) anchors.add(match[1]!.trim());
  for (const match of original.matchAll(
    /\b(?:v\d+(?:\.\d+)+|\d{4}|\$\s?\d[\d,]*(?:\.\d+)?%?)\b/gi,
  )) {
    anchors.add(match[0].replace(/\s+/g, ''));
  }
  for (const match of original.matchAll(/\b[A-Z][A-Za-z0-9.-]*\b/g)) {
    if (!NON_ENTITY_CAPITALIZED_WORDS.has(match[0])) anchors.add(match[0]);
  }
  for (const match of original.matchAll(CONSTRAINT_TERMS)) anchors.add(match[0]);

  const normalizedCandidate = rewritten.replace(/\s+/g, ' ').trim();
  return [...anchors].every((anchor) =>
    anchorPresent(anchor.replace(/\s+/g, ' '), normalizedCandidate),
  );
}
