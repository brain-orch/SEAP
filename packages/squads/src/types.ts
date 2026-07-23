export interface SquadAgent {
  id: string;
  role: string;
  dispatchFn: (task: string) => Promise<SquadResult>;
}

export interface SquadResult {
  agentId: string;
  output: string;
  confidence: number;
  metadata?: Record<string, unknown>;
}

export interface SynthesisResult {
  conclusion: string;
  agreements: string[];
  disagreements: string[];
  confidence: number;
}

export type SquadPattern = 'fan-out' | 'stakeholder' | 'debate';

export interface DebateRound {
  agentId: string;
  argument: string;
  round: number;
}
