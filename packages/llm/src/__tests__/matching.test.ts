import { describe, it, expect } from 'vitest';
import { findBestMatch, findBestMatchByCapability } from '../matching.js';

describe('findBestMatch', () => {
  it('exact match returns score 1', () => {
    const result = findBestMatch('opencode/deepseek-v4-flash-free');
    expect(result).not.toBeNull();
    expect(result!.modelId).toBe('opencode/deepseek-v4-flash-free');
    expect(result!.exact).toBe(true);
    expect(result!.score).toBe(1);
  });

  it('fuzzy match finds close model name', () => {
    const result = findBestMatch('deepseek flash');
    expect(result).not.toBeNull();
    expect(result!.exact).toBe(false);
    expect(result!.score).toBeGreaterThan(0.3);
    expect(result!.modelId).toContain('deepseek');
  });

  it('returns null for completely unrelated', () => {
    const result = findBestMatch('zzzzzzzzzzzzzz');
    expect(result).toBeNull();
  });

  it('works with custom candidate list', () => {
    const candidates = [
      { modelId: 'opencode/custom-a', provider: 'opencode', capabilities: ['code'], priorityTier: 1, contextWindow: 1000, cost: 'free' as const },
      { modelId: 'opencode/custom-b', provider: 'opencode', capabilities: ['code'], priorityTier: 2, contextWindow: 2000, cost: 'free' as const },
    ];
    const result = findBestMatch('custom-a', candidates);
    expect(result).not.toBeNull();
    expect(result!.modelId).toBe('opencode/custom-a');
  });

  it('returns null for empty candidate list', () => {
    expect(findBestMatch('anything', [])).toBeNull();
  });
});

describe('findBestMatchByCapability', () => {
  it('finds lowest-tier model with given capability', () => {
    const result = findBestMatchByCapability('code');
    expect(result).not.toBeNull();
    expect(result!.priorityTier).toBe(1);
  });

  it('returns null for unknown capability', () => {
    expect(findBestMatchByCapability('nonexistent')).toBeNull();
  });
});
