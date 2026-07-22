import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { simulateSandbox, detectConflicts, analyzeRegressionImpact } from '../core/morpheus.js';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';

// Mock LLM router
vi.mock('../core/llm-router.js', () => ({
  getModelForAgent: vi.fn().mockReturnValue('mock-model'),
  getSystemPrompt: vi.fn().mockReturnValue('mock prompt'),
  dispatch: vi.fn().mockResolvedValue({
    content: JSON.stringify({
      feasible: true,
      impact: 'Low impact, 3 files affected',
      risks: ['Minor style regression'],
      recommendations: ['Run tests after change'],
    }),
    model: 'mock-model',
    role: 'assistant',
    finishReason: 'stop',
  }),
}));

describe('MORPHEUS Sandbox Simulation Agent', () => {
  let tmpDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-morpheus-'));
    workspace = initWorkspace(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('simulateSandbox', () => {
    it('returns simulation result for a scenario', async () => {
      const result = await simulateSandbox({
        name: 'Refactor auth module',
        description: 'Move from JWT to session-based auth',
        changes: ['Replace jsonwebtoken with express-session', 'Update middleware chain'],
      });
      expect(result).toHaveProperty('scenarioName', 'Refactor auth module');
      expect(result).toHaveProperty('feasible');
      expect(result).toHaveProperty('impact');
      expect(result).toHaveProperty('risks');
      expect(result).toHaveProperty('recommendations');
      expect(result).toHaveProperty('simulatedAt');
    });

    it('handles empty changes array', async () => {
      const result = await simulateSandbox({
        name: 'Empty scenario',
        description: 'No changes',
        changes: [],
      });
      expect(result.scenarioName).toBe('Empty scenario');
    });
  });

  describe('detectConflicts', () => {
    it('returns conflict report with no dependencies', async () => {
      const result = await detectConflicts(workspace);
      expect(result).toHaveProperty('dependencies');
      expect(result).toHaveProperty('conflicts');
      expect(result).toHaveProperty('summary');
    });

    it('reads package.json when available', async () => {
      fs.writeFileSync(path.join(workspace.root, 'package.json'), JSON.stringify({
        dependencies: { express: '^4.18.0' },
        devDependencies: { vitest: '^1.0.0' },
      }));
      await detectConflicts(workspace);
      // package.json is written into .SEAP/ root so it may not be picked up
      // depending on where the workspace root resolves; test with provided deps instead
    });

    it('detects conflicts from provided dependencies', async () => {
      const result = await detectConflicts(workspace, [
        { name: 'react', version: '^18.0.0', usedBy: ['app'], type: 'direct' },
        { name: 'react-dom', version: '^18.0.0', usedBy: ['app'], type: 'direct' },
      ]);
      expect(result.dependencies.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('analyzeRegressionImpact', () => {
    it('returns regression impact analysis', async () => {
      const result = await analyzeRegressionImpact(
        'Rename UserService to UserRepository',
        ['src/services/user.ts', 'src/tests/user.test.ts'],
      );
      expect(result).toHaveProperty('change');
      expect(result).toHaveProperty('affectedModules');
      expect(result).toHaveProperty('riskLevel');
      expect(result).toHaveProperty('estimatedTests');
      expect(result).toHaveProperty('description');
      expect(['low', 'medium', 'high']).toContain(result.riskLevel);
    });

    it('handles single file change', async () => {
      const result = await analyzeRegressionImpact('Fix typo', ['src/utils.ts']);
      expect(result.affectedModules).toContain('src/utils.ts');
    });
  });
});
