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

  for (const rawLine of text.split(/\r?\n/)) {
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
  const matching = groups
    .map((candidate) => ({
      candidate,
      specificity: Math.max(
        -1,
        ...candidate.agents.map((agent) =>
          agent === '*' ? 0 : token.includes(agent) ? agent.length : -1,
        ),
      ),
    }))
    .filter(({ specificity }) => specificity >= 0);
  if (matching.length === 0) return [];
  const best = Math.max(...matching.map(({ specificity }) => specificity));
  return matching
    .filter(({ specificity }) => specificity === best)
    .flatMap(({ candidate }) => candidate.rules);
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
  return pattern.replace(/[*$]/g, '').length;
}

function robotsPatternMatches(pattern: string, value: string): boolean {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const escaped = body.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}${anchored ? '$' : ''}`).test(value);
}
