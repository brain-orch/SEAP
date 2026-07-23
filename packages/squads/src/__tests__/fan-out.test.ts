import { describe, it, expect } from 'vitest';
import { fanOut, aggregateFanOut } from '../fan-out.js';
import type { SquadAgent } from '../types.js';

describe('fanOut', () => {
  it('dispatches to all agents and returns results', async () => {
    const agents: SquadAgent[] = [
      { id: 'a1', role: 'code', dispatchFn: async () => ({ agentId: 'a1', output: 'code result', confidence: 0.9 }) },
      { id: 'a2', role: 'review', dispatchFn: async () => ({ agentId: 'a2', output: 'review result', confidence: 0.8 }) },
    ];
    const results = await fanOut(agents, 'build feature');
    expect(results).toHaveLength(2);
    expect(results[0].output).toBe('code result');
    expect(results[1].output).toBe('review result');
  });

  it('handles agent failure gracefully', async () => {
    const agents: SquadAgent[] = [
      { id: 'a1', role: 'code', dispatchFn: async () => { throw new Error('fail'); } },
      { id: 'a2', role: 'review', dispatchFn: async () => ({ agentId: 'a2', output: 'ok', confidence: 1 }) },
    ];
    const results = await fanOut(agents, 'task');
    expect(results[0].output).toContain('[error]');
    expect(results[0].confidence).toBe(0);
    expect(results[1].output).toBe('ok');
  });

  it('returns empty array for empty agents', async () => {
    const results = await fanOut([], 'task');
    expect(results).toEqual([]);
  });
});

describe('aggregateFanOut', () => {
  it('combines outputs and averages confidence', () => {
    const result = aggregateFanOut([
      { agentId: 'a1', output: 'first', confidence: 1 },
      { agentId: 'a2', output: 'second', confidence: 0.5 },
    ]);
    expect(result.combined).toContain('first');
    expect(result.combined).toContain('second');
    expect(result.avgConfidence).toBe(0.75);
  });

  it('handles empty results', () => {
    const result = aggregateFanOut([]);
    expect(result.combined).toBe('');
    expect(result.avgConfidence).toBe(0);
  });
});
