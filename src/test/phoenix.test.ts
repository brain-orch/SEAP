import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { recoverState, calculateBackoff, autoRetry, healthRestore } from '../core/phoenix.js';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';

// Mock LLM router
vi.mock('../core/llm-router.js', () => ({
  getModelForAgent: vi.fn().mockReturnValue('mock-model'),
  getSystemPrompt: vi.fn().mockReturnValue('mock prompt'),
  dispatch: vi.fn().mockResolvedValue({
    content: JSON.stringify({
      recoverable: true,
      strategy: 'retry',
      steps: [
        { order: 1, action: 'Restart service', description: 'Kill and restart process', automated: true },
        { order: 2, action: 'Verify health', description: 'Check /health endpoint', automated: true },
      ],
      estimatedDuration: '30 seconds',
      recommendations: ['Monitor after restart'],
    }),
    model: 'mock-model',
    role: 'assistant',
    finishReason: 'stop',
  }),
}));

describe('PHOENIX Failure Recovery Agent', () => {
  let tmpDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-phoenix-'));
    workspace = initWorkspace(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('recoverState', () => {
    it('returns recovery plan for a task', async () => {
      const result = await recoverState('task-001', workspace);
      expect(result).toHaveProperty('taskId', 'task-001');
      expect(result).toHaveProperty('recoverable');
      expect(result).toHaveProperty('strategy');
      expect(result).toHaveProperty('steps');
      expect(result).toHaveProperty('estimatedDuration');
      expect(result).toHaveProperty('recommendations');
      expect(['retry', 'rollback', 'skip', 'manual']).toContain(result.strategy);
    });

    it('attempts to load task from filesystem', async () => {
      // Write a task file
      const taskDir = workspace.tasks;
      fs.mkdirSync(taskDir, { recursive: true });
      fs.writeFileSync(
        path.join(taskDir, 'failed-001.json'),
        JSON.stringify({ id: 'failed-001', error: 'Timeout', retryCount: 2 }),
      );
      const result = await recoverState('failed-001', workspace);
      expect(result.taskId).toBe('failed-001');
    });
  });

  describe('calculateBackoff', () => {
    it('returns increasing backoff with attempt number', () => {
      const b0 = calculateBackoff(0);
      const b1 = calculateBackoff(1);
      const b2 = calculateBackoff(2);
      expect(b0).toBeGreaterThanOrEqual(1000);
      expect(b1).toBeGreaterThan(b0);
      expect(b2).toBeGreaterThan(b1);
    });

    it('caps at MAX_BACKOFF_MS', () => {
      const result = calculateBackoff(10);
      expect(result).toBeLessThanOrEqual(60000);
    });

    it('adds jitter to pure exponential', () => {
      const results = Array.from({ length: 5 }, () => calculateBackoff(0));
      // With jitter, values should vary (extremely unlikely all are identical)
      const unique = new Set(results);
      expect(unique.size).toBeGreaterThan(1);
    });
  });

  describe('autoRetry', () => {
    it('returns retry result with backoff', async () => {
      const result = await autoRetry('task-001', 'Connection timeout', 0, workspace);
      expect(result).toHaveProperty('taskId', 'task-001');
      expect(result).toHaveProperty('attempt');
      expect(result).toHaveProperty('success', false);
      expect(result).toHaveProperty('backoffMs');
      expect(result.attempt).toBe(1);
    });

    it('exceeds max retries after limit', async () => {
      const result = await autoRetry('task-001', 'Persistent error', 3, workspace);
      expect(result.backoffMs).toBe(0);
      expect(result.error).toContain('Max retries');
    });
  });

  describe('healthRestore', () => {
    it('returns health restore result', async () => {
      const result = await healthRestore('message-bus', 'Queue stalled');
      expect(result).toHaveProperty('component', 'message-bus');
      expect(result).toHaveProperty('restored');
      expect(result).toHaveProperty('actions');
      expect(result).toHaveProperty('timestamp');
    });
  });
});
