import type { SquadAgent, SquadResult, SynthesisResult } from './types.js';

export async function gatherPerspectives(
  agents: SquadAgent[],
  topic: string,
): Promise<SquadResult[]> {
  return await Promise.all(
    agents.map(a => a.dispatchFn(topic).then(r => ({ ...r, agentId: a.id }))),
  );
}

export function synthesizePerspectives(results: SquadResult[]): SynthesisResult {
  const outputs = results.map(r => r.output);
  return {
    conclusion: outputs.length > 0 ? outputs.join('; ') : 'No perspectives gathered',
    agreements: [],
    disagreements: [],
    confidence: results.length > 0
      ? results.reduce((sum, r) => sum + r.confidence, 0) / results.length
      : 0,
  };
}
