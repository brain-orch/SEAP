export type IntentCategory =
  | 'research'
  | 'implementation'
  | 'investigation'
  | 'fix'
  | 'refactor'
  | 'config'
  | 'clarify';

export interface IntentResult {
  category: IntentCategory;
  confidence: number;
  reasons: string[];
}

const patterns: { category: IntentCategory; patterns: RegExp[]; keywords: string[] }[] = [
  {
    category: 'fix',
    patterns: [
      /(?:error|bug|crash|fail|broken|wrong|incorrect|issue|problem|not\s+working|doesn'?t\s+work|unexpected|exception)/i,
    ],
    keywords: ['error', 'bug', 'crash', 'fail', 'broken', 'wrong', 'incorrect', 'not working', 'fix', 'repair', 'debug'],
  },
  {
    category: 'implementation',
    patterns: [
      /(?:implement|add|create|build|write\s+(?:a\s+)?(?:function|class|module|component|feature)|new\s+(?:feature|file|class|function))/i,
    ],
    keywords: ['implement', 'add', 'create', 'build', 'write', 'new feature', 'make a'],
  },
  {
    category: 'research',
    patterns: [
      /(?:explain|how\s+(?:does|do|can|to)|what\s+is|why\s+(?:does|is|are)|tell\s+me\s+about|describe|understand|learn\s+about)/i,
    ],
    keywords: ['explain', 'how does', 'how to', 'what is', 'why does', 'tell me about', 'describe'],
  },
  {
    category: 'investigation',
    patterns: [
      /(?:look\s+into|check|investigate|find\s+out|figure\s+out|dig\s+into|explore|examine|inspect|analyze)/i,
    ],
    keywords: ['look into', 'check', 'investigate', 'find out', 'figure out', 'explore', 'examine', 'inspect'],
  },
  {
    category: 'refactor',
    patterns: [
      /(?:refactor|improve|clean\s+(?:up|code)|optimize|modernize|restructure|rewrite|simplify|reorganize)/i,
    ],
    keywords: ['refactor', 'improve', 'clean up', 'clean code', 'optimize', 'modernize', 'restructure', 'rewrite'],
  },
  {
    category: 'config',
    patterns: [
      /(?:configure|setup|install|init|initialize|set\s+up|config|settings|setup)/i,
    ],
    keywords: ['configure', 'setup', 'install', 'init', 'config', 'set up'],
  },
];

export function classifyIntent(input: string): IntentResult {
  const lower = input.toLowerCase();
  const scored: { category: IntentCategory; score: number; reasons: string[] }[] = [];

  for (const entry of patterns) {
    let score = 0;
    const reasons: string[] = [];

    for (const kw of entry.keywords) {
      if (lower.includes(kw)) {
        score += 1;
        reasons.push(`keyword: "${kw}"`);
      }
    }

    for (const re of entry.patterns) {
      if (re.test(input)) {
        score += 2;
        reasons.push(`pattern: ${re.source}`);
      }
    }

    if (score > 0) {
      scored.push({ category: entry.category, score, reasons });
    }
  }

  if (scored.length === 0) {
    return { category: 'clarify', confidence: 0, reasons: ['No matching intent patterns found'] };
  }

  scored.sort((a, b) => b.score - a.score);
  const totalScore = scored.reduce((sum, s) => sum + s.score, 0);
  const best = scored[0];
  const confidence = totalScore > 0 ? best.score / totalScore : 0;

  return {
    category: best.category,
    confidence: Math.min(confidence, 1),
    reasons: best.reasons,
  };
}
