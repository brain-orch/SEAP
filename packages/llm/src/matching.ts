import { getModelRegistry, type ModelCapability } from './registry.js';

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

export interface MatchResult {
  modelId: string;
  score: number;
  exact: boolean;
}

export function findBestMatch(requested: string, candidates?: ModelCapability[]): MatchResult | null {
  const pool = candidates ?? getModelRegistry();
  if (pool.length === 0) return null;

  const normalized = normalize(requested);
  const exact = pool.find(m => normalize(m.modelId) === normalized);
  if (exact) {
    return { modelId: exact.modelId, score: 1, exact: true };
  }

  const withScores = pool
    .map(m => ({
      modelId: m.modelId,
      score: 1 - levenshtein(normalized, normalize(m.modelId)) / Math.max(normalized.length, normalize(m.modelId).length, 1),
    }))
    .filter(m => m.score > 0.3);

  if (withScores.length === 0) return null;

  return { ...withScores.reduce((best, curr) => curr.score > best.score ? curr : best), exact: false };
}

export function findBestMatchByCapability(capability: string): ModelCapability | null {
  const pool = getModelRegistry();
  const withCapability = pool.filter(m => m.capabilities.includes(capability));
  if (withCapability.length === 0) return null;
  return withCapability.reduce((best, curr) => curr.priorityTier < best.priorityTier ? curr : best);
}
