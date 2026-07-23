import { describe, it, expect } from 'vitest';
import { getModelRegistry, getModelById, getModelsByCapability, getModelsByTier, registerModel, resetRegistry } from '../registry.js';

describe('getModelRegistry', () => {
  it('returns all models', () => {
    const all = getModelRegistry();
    expect(all.length).toBe(6);
  });

  it('returns a copy (not the internal array)', () => {
    const a = getModelRegistry();
    const b = getModelRegistry();
    expect(a).not.toBe(b);
  });
});

describe('getModelById', () => {
  it('finds a known model', () => {
    const m = getModelById('opencode/deepseek-v4-flash-free');
    expect(m).toBeDefined();
    expect(m!.provider).toBe('opencode');
  });

  it('returns undefined for unknown model', () => {
    expect(getModelById('foobar')).toBeUndefined();
  });
});

describe('getModelsByCapability', () => {
  it('filters by capability', () => {
    const codeModels = getModelsByCapability('code');
    expect(codeModels.length).toBeGreaterThanOrEqual(2);
    codeModels.forEach(m => expect(m.capabilities).toContain('code'));
  });

  it('returns empty array for unknown capability', () => {
    expect(getModelsByCapability('nonexistent')).toEqual([]);
  });
});

describe('getModelsByTier', () => {
  it('filters by priority tier', () => {
    const tier1 = getModelsByTier(1);
    expect(tier1.length).toBeGreaterThanOrEqual(1);
    tier1.forEach(m => expect(m.priorityTier).toBe(1));
  });

  it('returns empty for unassigned tier', () => {
    expect(getModelsByTier(99)).toEqual([]);
  });
});

describe('registerModel', () => {
  it('adds a new model', () => {
    const m = { modelId: 'opencode/test-model', provider: 'opencode', capabilities: ['test'], priorityTier: 10, contextWindow: 1000, cost: 'free' as const };
    registerModel(m);
    expect(getModelById('opencode/test-model')).toBeDefined();
    registerModel({ modelId: 'opencode/test-model', provider: 'opencode', capabilities: ['test', 'updated'], priorityTier: 10, contextWindow: 2000, cost: 'free' as const });
    expect(getModelById('opencode/test-model')!.contextWindow).toBe(2000);
    resetRegistry();
  });
});

describe('resetRegistry', () => {
  it('restores default models', () => {
    registerModel({ modelId: 'opencode/temp', provider: 'opencode', capabilities: ['temp'], priorityTier: 99, contextWindow: 100, cost: 'free' as const });
    resetRegistry();
    expect(getModelById('opencode/temp')).toBeUndefined();
    expect(getModelRegistry().length).toBe(6);
  });
});
