import { describe, it, expect } from 'vitest';
import { buildFallbackChain, executeWithFallback } from '../fallback.js';

describe('buildFallbackChain', () => {
  it('produces [primary, ...fallbacks]', () => {
    const chain = buildFallbackChain('opencode/deepseek-v4-flash-free', ['opencode/gpt-4o', 'opencode/claude-sonnet-4']);
    expect(chain).toEqual(['opencode/deepseek-v4-flash-free', 'opencode/gpt-4o', 'opencode/claude-sonnet-4']);
  });

  it('deduplicates models', () => {
    const chain = buildFallbackChain('opencode/deepseek-v4-flash-free', ['opencode/deepseek-v4-flash-free', 'opencode/gpt-4o']);
    expect(chain).toEqual(['opencode/deepseek-v4-flash-free', 'opencode/gpt-4o']);
  });

  it('handles empty fallbacks', () => {
    const chain = buildFallbackChain('opencode/deepseek-v4-flash-free');
    expect(chain).toEqual(['opencode/deepseek-v4-flash-free']);
  });

  it('filters out empty strings', () => {
    const chain = buildFallbackChain('opencode/deepseek-v4-flash-free', ['', 'opencode/gpt-4o', '']);
    expect(chain).toEqual(['opencode/deepseek-v4-flash-free', 'opencode/gpt-4o']);
  });
});

describe('executeWithFallback', () => {
  it('succeeds on first model', async () => {
    const result = await executeWithFallback(
      ['opencode/deepseek-v4-flash-free', 'opencode/gpt-4o'],
      async () => ({ content: 'ok', finishReason: 'stop' as const }),
    );
    expect(result.success).toBe(true);
    expect(result.modelUsed).toBe('opencode/deepseek-v4-flash-free');
    expect(result.attempts.length).toBe(1);
  });

  it('falls through on error finishReason', async () => {
    let callCount = 0;
    const result = await executeWithFallback(
      ['opencode/deepseek-v4-flash-free', 'opencode/gpt-4o'],
      async (m) => {
        callCount++;
        if (m === 'opencode/deepseek-v4-flash-free') return { content: 'error occurred', finishReason: 'error' as const };
        return { content: 'ok', finishReason: 'stop' as const };
      },
    );
    expect(result.success).toBe(true);
    expect(result.modelUsed).toBe('opencode/gpt-4o');
    expect(callCount).toBe(2);
  });

  it('fails when all models error', async () => {
    const result = await executeWithFallback(
      ['opencode/model-a', 'opencode/model-b'],
      async () => ({ content: 'fail', finishReason: 'error' as const }),
    );
    expect(result.success).toBe(false);
    expect(result.modelUsed).toBeNull();
    expect(result.attempts.length).toBe(2);
    result.attempts.forEach(a => expect(a.status).toBe('failed'));
  });

  it('fails when all models throw', async () => {
    const result = await executeWithFallback(
      ['opencode/model-a'],
      async () => { throw new Error('network error'); },
    );
    expect(result.success).toBe(false);
    expect(result.modelUsed).toBeNull();
    expect(result.attempts[0].status).toBe('failed');
    expect(result.attempts[0].error).toContain('network error');
  });

  it('handles empty model list', async () => {
    const result = await executeWithFallback([], async () => ({ content: '', finishReason: 'stop' as const }));
    expect(result.success).toBe(false);
    expect(result.modelUsed).toBeNull();
  });
});
