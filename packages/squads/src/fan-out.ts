import type { SquadAgent, SquadResult } from './types.js';

export async function fanOut(agents: SquadAgent[], task: string): Promise<SquadResult[]> {
  const results = await Promise.allSettled(
    agents.map(a => a.dispatchFn(task).then(r => ({ ...r, agentId: a.id }))),
  );
  return results.map((r, i) => {
    if (r.status === 'fulfilled') return r.value;
    return { agentId: agents[i].id, output: `[error] ${r.reason}`, confidence: 0 };
  });
}

export function aggregateFanOut(results: SquadResult[]): { combined: string; avgConfidence: number } {
  const combined = results.map(r => `[${r.agentId}]: ${r.output}`).join('\n\n');
  const avgConfidence = results.length > 0
    ? results.reduce((sum, r) => sum + r.confidence, 0) / results.length
    : 0;
  return { combined, avgConfidence };
}
