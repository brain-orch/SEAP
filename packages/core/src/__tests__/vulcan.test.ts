import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { profilePerformance, analyzeBundle, suggestOptimizations } from '../vulcan.js';

// Mock LLM router
vi.mock('../../../llm/src/router.js', () => ({
  getModelForAgent: vi.fn().mockReturnValue('mock-model'),
  getSystemPrompt: vi.fn().mockReturnValue('mock prompt'),
  dispatch: vi.fn().mockResolvedValue({
    content: JSON.stringify({
      bottlenecks: [
        { type: 'computation', description: 'Heavy loop in process()', severity: 'warning', suggestion: 'Use worker threads' },
      ],
      score: 72,
      summary: 'One bottleneck found',
    }),
    model: 'mock-model',
    role: 'assistant',
    finishReason: 'stop',
  }),
}));

describe('VULCAN Performance Optimization Agent', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-vulcan-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('profilePerformance', () => {
    it('returns performance profile for a target', async () => {
      const result = await profilePerformance('src/core/pipeline.ts');
      expect(result).toHaveProperty('target', 'src/core/pipeline.ts');
      expect(result).toHaveProperty('bottlenecks');
      expect(result).toHaveProperty('score');
      expect(result).toHaveProperty('summary');
      expect(result).toHaveProperty('profiledAt');
      expect(result.score).toBeGreaterThanOrEqual(0);
      expect(result.score).toBeLessThanOrEqual(100);
    });

    it('reads file content for existing files', async () => {
      const filePath = path.join(tmpDir, 'slow.ts');
      fs.writeFileSync(filePath, 'for(let i=0;i<10000;i++){console.log(i);}');
      const result = await profilePerformance(filePath);
      expect(result.target).toBe(filePath);
    });

    it('handles non-existent file gracefully', async () => {
      const result = await profilePerformance('/missing/file.ts');
      expect(result.target).toBe('/missing/file.ts');
    });
  });

  describe('analyzeBundle', () => {
    it('returns bundle analysis', async () => {
      const result = await analyzeBundle('src/core');
      expect(result).toHaveProperty('target', 'src/core');
      expect(result).toHaveProperty('totalSize');
      expect(result).toHaveProperty('modules');
      expect(result).toHaveProperty('duplicates');
      expect(result).toHaveProperty('optimizationOpportunities');
      expect(result).toHaveProperty('summary');
    });

    it('reads package.json when available', async () => {
      const pkgPath = path.join(tmpDir, 'package.json');
      fs.writeFileSync(pkgPath, JSON.stringify({
        dependencies: { react: '^18.0.0', lodash: '^4.17.0' },
      }));
      const result = await analyzeBundle(pkgPath);
      expect(result.modules.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('suggestOptimizations', () => {
    it('returns optimization suggestions', async () => {
      const result = await suggestOptimizations('src/core/pipeline.ts');
      expect(Array.isArray(result)).toBe(true);
    });

    it('reads file content for existing files', async () => {
      const filePath = path.join(tmpDir, 'optimize.ts');
      fs.writeFileSync(filePath, 'const a = [1,2,3]; a.forEach(x => console.log(x));');
      const result = await suggestOptimizations(filePath);
      expect(Array.isArray(result)).toBe(true);
    });

    it('returns empty array for LLM failures', async () => {
      // Override mock for this test
      vi.mocked(await import('../../../llm/src/router.js')).dispatch
        .mockResolvedValueOnce({
          content: '',
          model: '',
          role: 'worker',
          finishReason: 'error',
        });
      const result = await suggestOptimizations('test');
      expect(Array.isArray(result)).toBe(true);
      expect(result.length).toBe(0);
    });
  });
});

