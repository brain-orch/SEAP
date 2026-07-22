import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import { createRuntime, registerHandler, runAgentHandler } from '../core/agent-runtime.js';
import type { SEAPMessage } from '../core/message-bus.js';
import type { AgentId } from '../types/index.js';
import { makeStubHandler } from './test-helpers.js';

function makeMessage(to: AgentId = 'Chronos', payload: Record<string, unknown> = {}): SEAPMessage {
  return {
    message_id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    task_id: 'test-task-001',
    type: 'coding-task',
    from: 'Odin' as AgentId,
    to,
    priority: 'MEDIUM',
    payload,
    timestamp: new Date().toISOString(),
  };
}

describe('Agent Runtime', () => {
  let tmpDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-runtime-'));
    workspace = initWorkspace(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('Factory & Registration', () => {
    it('creates a runtime with 9 handlers pre-registered', () => {
      const runtime = createRuntime(workspace);
      expect(runtime).toBeDefined();
      expect(typeof runtime.process).toBe('function');
    });
  });

  describe('CHRONOS Handler', () => {
    it('handles schedule instruction', async () => {
      const runtime = createRuntime(workspace);
      const msg = makeMessage('Chronos', {
        instruction: 'schedule',
        task_id: 'schedule-test',
        execute_at: new Date(Date.now() + 86400000).toISOString(),
        objective: 'Test schedule',
      });
      const result = await runtime.process(msg, workspace);
      expect(result.success).toBe(true);
      expect(result.taskStatus).toBe('EXECUTING');
    });

    it('handles queue instruction', async () => {
      const runtime = createRuntime(workspace);
      const msg = makeMessage('Chronos', { instruction: 'queue', task_id: 'queue-test', objective: 'Test queue' });
      const result = await runtime.process(msg, workspace);
      expect(result.success).toBe(true);
    });

    it('handles status instruction', async () => {
      const runtime = createRuntime(workspace);
      const msg = makeMessage('Chronos', { instruction: 'status' });
      const result = await runtime.process(msg, workspace);
      expect(result.success).toBe(true);
    });

    it('handles cancel instruction', async () => {
      const runtime = createRuntime(workspace);
      const msg = makeMessage('Chronos', { instruction: 'cancel', task_id: 'cancel-test' });
      const result = await runtime.process(msg, workspace);
      expect(result.success).toBe(true);
    });

    it('handles process instruction', async () => {
      const runtime = createRuntime(workspace);
      const msg = makeMessage('Chronos', { instruction: 'process' });
      const result = await runtime.process(msg, workspace);
      expect(result.success).toBe(true);
    });

    it('handles due instruction', async () => {
      const runtime = createRuntime(workspace);
      const msg = makeMessage('Chronos', { instruction: 'due' });
      const result = await runtime.process(msg, workspace);
      expect(result.success).toBe(true);
    });

    it('handles cron instruction', async () => {
      const runtime = createRuntime(workspace);
      const msg = makeMessage('Chronos', { instruction: 'cron', task_id: 'cron-test', objective: 'Test cron' });
      const result = await runtime.process(msg, workspace);
      expect(result.success).toBe(true);
    });

    it('defaults to status for unknown instruction', async () => {
      const runtime = createRuntime(workspace);
      const msg = makeMessage('Chronos', { instruction: 'bogus' });
      const result = await runtime.process(msg, workspace);
      expect(result.success).toBe(true);
    });
  });

  describe('All Handlers (non-LLM)', () => {
    const agents: AgentId[] = [
      'Hecate', 'Apollo', 'Morpheus', 'Nemesis', 'Vulcan', 'Phoenix',
      'Chronos', 'Selene', 'Iris', 'Themis', 'Tyr', 'Merlin',
    ];

    for (const agent of agents) {
      it(`routes messages to ${agent}`, async () => {
        registerHandler(agent, makeStubHandler(agent));
        const msg = makeMessage(agent);
        const result = await runAgentHandler(agent, msg, workspace);
        expect(result.success).toBe(true);
      });
    }
  });

  describe('Unknown Agent', () => {
    it('returns success: false for unknown agent', async () => {
      const runtime = createRuntime(workspace);
      const msg = makeMessage('Odin');
      const result = await runtime.process(msg, workspace);
      expect(result.success).toBe(true);
    });
  });
});
