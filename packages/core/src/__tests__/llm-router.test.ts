import { describe, it, expect } from 'vitest';
import { getModelForAgent, getSystemPrompt, dispatch, resetOverrideMap } from '../../../llm/src/router.js';

describe('getModelForAgent', () => {
  it('resolves known agents correctly', () => {
    expect(getModelForAgent('CYCLOPS')).toBe('opencode/deepseek-v4-flash-free');
    expect(getModelForAgent('ODIN')).toBe('opencode/nemotron-3-ultra-free');
    expect(getModelForAgent('JANUS')).toBe('opencode/north-mini-code-free');
    expect(getModelForAgent('MIMIR')).toBe('opencode/hy3-free');
    expect(getModelForAgent('HECATE')).toBe('opencode/mimo-v2.5-free');
    expect(getModelForAgent('DAEDALUS')).toBe('opencode/big-pickle');
  });

  it('unknown agent falls back to deepseek', () => {
    expect(getModelForAgent('UNKNOWN_AGENT')).toBe('opencode/deepseek-v4-flash-free');
    expect(getModelForAgent('')).toBe('opencode/deepseek-v4-flash-free');
  });
});

describe('getSystemPrompt', () => {
  it('returns distinct prompts per role', () => {
    expect(getSystemPrompt('CYCLOPS')).toContain('expert TypeScript');
    expect(getSystemPrompt('ODIN')).toContain('structured JSON');
    expect(getSystemPrompt('JANUS')).toContain('single micro-task');
    expect(getSystemPrompt('MIMIR')).toContain('analyze large documents');
    expect(getSystemPrompt('HECATE')).toContain('natural conversational');
    expect(getSystemPrompt('DAEDALUS')).toContain('reason deeply about architecture');
  });
});

describe('dispatch', () => {
  it('with valid prompt returns LLMResponse with content, model, role, finishReason', async () => {
    const result = await dispatch({
      agentType: 'CYCLOPS',
      prompt: 'Say exactly: HELLO_FROM_TEST',
    });
    // Either real response from opencode CLI or mock fallback
    expect(result.content.length).toBeGreaterThan(0);
    expect(result.model).toBe('opencode/deepseek-v4-flash-free');
    expect(result.role).toBe('worker');
    expect(['stop', 'error']).toContain(result.finishReason);
  }, 30_000);

  it('with empty prompt returns finishReason=error', async () => {
    const result = await dispatch({
      agentType: 'CYCLOPS',
      prompt: '',
    });
    expect(result.content).toContain('[error]');
    expect(result.finishReason).toBe('error');
  });
});

describe('SEAP_MODEL_MAP env var override', () => {
  it('overrides mapping when env var is set', async () => {
    const originalEnv = process.env.SEAP_MODEL_MAP;
    process.env.SEAP_MODEL_MAP = JSON.stringify({
      worker: 'opencode/nemotron-3-ultra-free',
    });

    try {
      const { resetOverrideMap } = await import('../../../llm/src/router.js');
      resetOverrideMap();
      const result = await dispatch({
        agentType: 'CYCLOPS',
        prompt: 'Test override',
      });
      expect(result.model).toBe('opencode/nemotron-3-ultra-free');
    } finally {
      if (originalEnv === undefined) {
        delete process.env.SEAP_MODEL_MAP;
      } else {
        process.env.SEAP_MODEL_MAP = originalEnv;
      }
    }
  });
});
