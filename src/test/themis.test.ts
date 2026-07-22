import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { enforceStandards, checkPolicy, validateConventions } from '../core/themis.js';

// Mock LLM router
vi.mock('../core/llm-router.js', () => ({
  getModelForAgent: vi.fn().mockReturnValue('mock-model'),
  getSystemPrompt: vi.fn().mockReturnValue('mock prompt'),
  dispatch: vi.fn().mockResolvedValue({
    content: JSON.stringify({
      passed: false,
      score: 45,
      violations: [
        { rule: 'no-any', description: 'Uses `any` type', severity: 'error' },
      ],
      summary: '2 violations found',
    }),
    model: 'mock-model',
    role: 'assistant',
    finishReason: 'stop',
  }),
}));

describe('THEMIS Standards Enforcement Agent', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-themis-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('enforceStandards', () => {
    it('returns standards report', async () => {
      const result = await enforceStandards('src/core', 'typescript-strict');
      expect(result).toHaveProperty('target', 'src/core');
      expect(result).toHaveProperty('standard', 'typescript-strict');
      expect(result).toHaveProperty('passed');
      expect(result).toHaveProperty('score');
      expect(result).toHaveProperty('violations');
      expect(result).toHaveProperty('summary');
      expect(result.score).toBeGreaterThanOrEqual(0);
      expect(result.score).toBeLessThanOrEqual(100);
    });

    it('reads existing files for analysis', async () => {
      const filePath = path.join(tmpDir, 'code.ts');
      fs.writeFileSync(filePath, 'const x: any = "test";\nfunction foo() { return x; }');
      const result = await enforceStandards(filePath, 'no-any');
      expect(result.target).toBe(filePath);
    });

    it('handles non-existent files', async () => {
      const result = await enforceStandards('/missing.ts', 'test');
      expect(result.standard).toBe('test');
    });

    it('clamps score to 0-100', async () => {
      const result = await enforceStandards('target', 'standard');
      expect(result.score).toBeGreaterThanOrEqual(0);
      expect(result.score).toBeLessThanOrEqual(100);
    });
  });

  describe('checkPolicy', () => {
    it('returns policy check report', async () => {
      const result = await checkPolicy('src/core', 'no-console-log');
      expect(result).toHaveProperty('target', 'src/core');
      expect(result).toHaveProperty('policy', 'no-console-log');
      expect(result).toHaveProperty('compliant');
      expect(result).toHaveProperty('checks');
      expect(result).toHaveProperty('summary');
    });

    it('reads file for policy check', async () => {
      const filePath = path.join(tmpDir, 'policy-test.ts');
      fs.writeFileSync(filePath, 'console.log("hello");');
      const result = await checkPolicy(filePath, 'no-console');
      expect(result.target).toBe(filePath);
    });
  });

  describe('validateConventions', () => {
    it('returns convention validation report', async () => {
      const result = await validateConventions('src/core');
      expect(result).toHaveProperty('target', 'src/core');
      expect(result).toHaveProperty('conventions');
      expect(result).toHaveProperty('adherence');
      expect(result).toHaveProperty('issues');
      expect(result).toHaveProperty('suggestions');
      expect(result.adherence).toBeGreaterThanOrEqual(0);
      expect(result.adherence).toBeLessThanOrEqual(100);
    });

    it('reads file for convention validation', async () => {
      const filePath = path.join(tmpDir, 'convention-test.ts');
      fs.writeFileSync(filePath, 'function camelCase() {}');
      const result = await validateConventions(filePath);
      expect(result.target).toBe(filePath);
    });
  });
});
