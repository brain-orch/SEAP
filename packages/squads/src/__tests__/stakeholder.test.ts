import { describe, it, expect } from 'vitest';
import { gatherPerspectives, synthesizePerspectives } from '../stakeholder.js';
import type { SquadAgent } from '../types.js';

describe('gatherPerspectives', () => {
  it('gathers all perspectives', async () => {
    const agents: SquadAgent[] = [
      { id: 's1', role: 'ux', dispatchFn: async () => ({ agentId: 's1', output: 'ux view', confidence: 0.7 }) },
      { id: 's2', role: 'security', dispatchFn: async () => ({ agentId: 's2', output: 'security view', confidence: 0.9 }) },
    ];
    const results = await gatherPerspectives(agents, 'new feature');
    expect(results).toHaveLength(2);
    expect(results[0].agentId).toBe('s1');
    expect(results[1].agentId).toBe('s2');
  });
});

describe('synthesizePerspectives', () => {
  it('synthesizes into a conclusion', () => {
    const result = synthesizePerspectives([
      { agentId: 's1', output: 'UX says accessible', confidence: 0.7 },
      { agentId: 's2', output: 'Security says safe', confidence: 0.9 },
    ]);
    expect(result.conclusion).toContain('accessible');
    expect(result.conclusion).toContain('safe');
    expect(result.confidence).toBe(0.8);
  });

  it('handles empty results', () => {
    const result = synthesizePerspectives([]);
    expect(result.conclusion).toBe('No perspectives gathered');
    expect(result.confidence).toBe(0);
  });
});
