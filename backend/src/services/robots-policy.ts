export interface RobotsRule {
  allow: boolean;
  pattern: string;
}

interface RobotsGroup {
  agents: string[];
  rules: RobotsRule[];
  hasRules: boolean;
}

export function parseRobotsRules(text: string, productToken = 'CogniitSearchBot'): RobotsRule[] {
  const groups: RobotsGroup[] = [];
  let group: RobotsGroup = { agents: [], rules: [], hasRules: false };
  const finish = (): void => {
    if (group.agents.length > 0) groups.push(group);
    group = { agents: [], rules: [], hasRules: false };
  };

  for (const rawLine of text.split(/\r\n|\r|\n/)) {
    const line = rawLine.split('#', 1)[0]?.trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === 'user-agent' && value) {
      if (group.hasRules) finish();
      group.agents.push(value.toLowerCase());
      continue;
    }
    if ((key === 'allow' || key === 'disallow') && group.agents.length > 0) {
      group.hasRules = true;
      if (value) group.rules.push({ allow: key === 'allow', pattern: value });
    }
  }
  finish();

  const token = productToken.toLowerCase();
  const matchingProductGroups = groups.filter((candidate) =>
    candidate.agents.some((agent) => agent !== '*' && token.includes(agent)),
  );
  const matchingGroups = matchingProductGroups.length
    ? matchingProductGroups
    : groups.filter((candidate) => candidate.agents.includes('*'));
  return matchingGroups.flatMap((candidate) => candidate.rules);
}

export function isAllowedByRobots(pathAndQuery: string, rules: RobotsRule[]): boolean {
  const matching = rules
    .filter((rule) => robotsPatternMatches(rule.pattern, pathAndQuery))
    .sort((left, right) => specificity(right.pattern) - specificity(left.pattern));
  if (matching.length === 0) return true;
  const strongest = matching[0];
  if (!strongest) return true;
  const tied = matching.filter(
    (rule) => specificity(rule.pattern) === specificity(strongest.pattern),
  );
  return tied.some((rule) => rule.allow);
}

function specificity(pattern: string): number {
  return normalizeRobotsOctets(pattern)
    .replace(/[*$]/g, '')
    .replace(/%[0-9A-F]{2}/g, 'x').length;
}

function robotsPatternMatches(pattern: string, value: string): boolean {
  pattern = normalizeRobotsOctets(pattern);
  value = normalizeRobotsOctets(value);
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const escaped = body.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}${anchored ? '$' : ''}`).test(value);
}

function normalizeRobotsOctets(value: string): string {
  let normalized = '';
  const characters = Array.from(value);
  for (let index = 0; index < characters.length; index += 1) {
    const character = characters[index] ?? '';
    const encodedOctet = `${characters[index + 1] ?? ''}${characters[index + 2] ?? ''}`;
    if (character === '%' && /^[\da-f]{2}$/i.test(encodedOctet)) {
      const encoded = encodedOctet.toUpperCase();
      const octet = Number.parseInt(encoded, 16);
      const decoded = String.fromCharCode(octet);
      normalized += /^[A-Z\da-z._~-]$/.test(decoded) ? decoded : `%${encoded}`;
      index += 2;
      continue;
    }
    if (character === '%') {
      normalized += '%25';
      continue;
    }

    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint > 0x7e || codePoint <= 0x20) {
      normalized += encodeURIComponent(character).replace(/%[\da-f]{2}/gi, (escape) =>
        escape.toUpperCase(),
      );
      continue;
    }

    normalized += character;
  }
  return normalized;
}
