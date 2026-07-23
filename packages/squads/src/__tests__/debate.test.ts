import { describe, it, expect } from 'vitest';
import { debate } from '../debate.js';
import type { SquadAgent } from '../types.js';

describe('debate', () => {
  it('runs debate rounds and produces synthesis', async () => {
    const pro: SquadAgent = {
      id: 'pro', role: 'proponent',
      dispatchFn: async (t) => ({ agentId: 'pro', output: `In favor: ${t}`, confidence: 0.8 }),
    };
    const con: SquadAgent = {
      id: 'con', role: 'opponent',
      dispatchFn: async (t) => ({ agentId: 'con', output: `Against: ${t}`, confidence: 0.7 }),
    };
    const result = await debate(pro, con, 'Should we migrate to Postgres?', 1);
    expect(result.rounds).toHaveLength(2);
    expect(result.rounds[0].agentId).toBe('pro');
    expect(result.rounds[1].agentId).toBe('con');
    expect(result.synthesis.conclusion).toContain('1 rounds');
  });

  it('handles multiple rounds', async () => {
    const pro: SquadAgent = {
      id: 'pro', role: 'proponent',
      dispatchFn: async (t) => ({ agentId: 'pro', output: 'arg', confidence: 0.5 }),
    };
    const con: SquadAgent = {
      id: 'con', role: 'opponent',
      dispatchFn: async (t) => ({ agentId: 'con', output: 'counter', confidence: 0.5 }),
    };
    const result = await debate(pro, con, 'topic', 3);
    expect(result.rounds).toHaveLength(6);
  });
});
