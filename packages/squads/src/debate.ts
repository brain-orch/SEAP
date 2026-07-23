import type { SquadAgent, SynthesisResult } from './types.js';

export interface DebateRound {
  agentId: string;
  argument: string;
  round: number;
}

export async function debate(
  proAgent: SquadAgent,
  conAgent: SquadAgent,
  topic: string,
  rounds = 2,
): Promise<{
  rounds: DebateRound[];
  synthesis: SynthesisResult;
}> {
  const allRounds: DebateRound[] = [];
  let context = topic;

  for (let r = 1; r <= rounds; r++) {
    const proResult = await proAgent.dispatchFn(`[Round ${r}] Supporting: ${context}`);
    allRounds.push({ agentId: proAgent.id, argument: proResult.output, round: r });

    const conResult = await conAgent.dispatchFn(`[Round ${r}] Opposing: ${context}`);
    allRounds.push({ agentId: conAgent.id, argument: conResult.output, round: r });

    context = `Pro said: ${proResult.output}\nCon said: ${conResult.output}`;
  }

  return {
    rounds: allRounds,
    synthesis: {
      conclusion: `Debate concluded after ${rounds} rounds`,
      agreements: [],
      disagreements: [],
      confidence: 0.5,
    },
  };
}
