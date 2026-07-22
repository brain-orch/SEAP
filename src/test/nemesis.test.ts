import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { assessRisk, complianceCheck, securityAudit } from '../core/nemesis.js';

// Mock LLM router
vi.mock('../core/llm-router.js', () => ({
  getModelForAgent: vi.fn().mockReturnValue('mock-model'),
  getSystemPrompt: vi.fn().mockReturnValue('mock prompt'),
  dispatch: vi.fn().mockResolvedValue({
    content: JSON.stringify({
      overallRisk: 'medium',
      score: 65,
      findings: [
        { category: 'Security', description: 'No input validation', severity: 'warning' },
      ],
      summary: 'Moderate risk detected',
    }),
    model: 'mock-model',
    role: 'assistant',
    finishReason: 'stop',
  }),
}));

describe('NEMESIS Risk & Compliance Agent', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-nemesis-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('assessRisk', () => {
    it('returns structured risk assessment', async () => {
      const result = await assessRisk('auth-module');
      expect(result).toHaveProperty('target', 'auth-module');
      expect(result).toHaveProperty('overallRisk');
      expect(result).toHaveProperty('score');
      expect(result).toHaveProperty('findings');
      expect(result).toHaveProperty('summary');
      expect(result).toHaveProperty('assessedAt');
      expect(['low', 'medium', 'high', 'critical']).toContain(result.overallRisk);
    });

    it('accepts optional context', async () => {
      const result = await assessRisk('api-gateway', 'Handles 10K req/s');
      expect(result.target).toBe('api-gateway');
    });

    it('clamps score to 0-100', async () => {
      const result = await assessRisk('test');
      expect(result.score).toBeGreaterThanOrEqual(0);
      expect(result.score).toBeLessThanOrEqual(100);
    });
  });

  describe('complianceCheck', () => {
    it('checks against typescript-strict by default', async () => {
      const result = await complianceCheck('src/core');
      expect(result).toHaveProperty('standard');
      expect(result).toHaveProperty('target', 'src/core');
      expect(result).toHaveProperty('compliant');
      expect(result).toHaveProperty('score');
      expect(result).toHaveProperty('violations');
      expect(result).toHaveProperty('summary');
    });

    it('accepts custom standard name', async () => {
      const result = await complianceCheck('src/core', 'owasp-top-10');
      expect(result.standard).toContain('owasp-top-10');
    });

    it('clamps score to 0-100', async () => {
      const result = await complianceCheck('target', 'custom');
      expect(result.score).toBeGreaterThanOrEqual(0);
      expect(result.score).toBeLessThanOrEqual(100);
    });
  });

  describe('securityAudit', () => {
    it('handles non-existent file target gracefully', async () => {
      const result = await securityAudit('/nonexistent/path.ts');
      expect(result).toHaveProperty('target');
      expect(result).toHaveProperty('vulnerabilities');
      expect(result).toHaveProperty('overallSeverity');
      expect(result).toHaveProperty('summary');
      expect(result).toHaveProperty('recommendations');
      expect(result).toHaveProperty('auditedAt');
    });

    it('reads and audits an existing file', async () => {
      const filePath = path.join(tmpDir, 'test.ts');
      fs.writeFileSync(filePath, 'const x: any = 1;\nconsole.log(x);');
      const result = await securityAudit(filePath);
      expect(result.target).toBe(filePath);
    });
  });
});
