export interface FilterRule {
  name: string;
  pattern: RegExp;
  message: string;
  severity: 'error' | 'warn' | 'info';
}

export interface FilterResult {
  passed: boolean;
  rule: string;
  message: string;
  severity: 'error' | 'warn' | 'info';
}

export interface GoalTodo {
  id: string;
  description: string;
  done: boolean;
}

const COMMENT_RULES: FilterRule[] = [
  { name: 'no-trailing-comment', pattern: /\/\/ .+/gm, message: 'Remove unnecessary comments', severity: 'warn' },
  { name: 'no-block-comment', pattern: /\/\*[\s\S]*?\*\//gm, message: 'Remove unnecessary block comments', severity: 'warn' },
];

export function checkComments(code: string): FilterResult[] {
  const results: FilterResult[] = [];
  for (const rule of COMMENT_RULES) {
    const matches = code.match(rule.pattern);
    if (matches && matches.length > 0) {
      results.push({ passed: false, rule: rule.name, message: `${rule.message} (${matches.length} found)`, severity: rule.severity });
    }
  }
  return results;
}

export function checkRules(code: string, rules: FilterRule[]): FilterResult[] {
  const results: FilterResult[] = [];
  for (const rule of rules) {
    if (rule.pattern.test(code)) {
      results.push({ passed: false, rule: rule.name, message: rule.message, severity: rule.severity });
    }
  }
  return results;
}

export function checkGoalAlignment(output: string, goals: GoalTodo[]): FilterResult[] {
  return goals
    .filter(g => !g.done)
    .map(g => ({
      passed: output.toLowerCase().includes(g.description.toLowerCase()),
      rule: `goal-${g.id}`,
      message: `Output ${output.toLowerCase().includes(g.description.toLowerCase()) ? 'addresses' : 'does not address'} goal: ${g.description}`,
      severity: 'info' as const,
    }));
}
