import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import { createMessage } from '../core/message-bus.js';
import type { SEAPMessage } from '../core/message-bus.js';
import { initRegistry, resetRegistry } from '../core/agent-registry.js';
import {
  registerHandler,
  getHandler,
  runAgentHandler,
  registerDefaultHandlers,
} from '../core/agent-runtime.js';
import type { AgentHandler } from '../core/agent-runtime.js';
import type { ProcessResult } from '../core/pipeline.js';

let tmpDir: string;
let workspace: WorkspacePaths;

function makeMessage(overrides: Partial<SEAPMessage> = {}): SEAPMessage {
  return createMessage({
    task_id: 'TASK-TEST-001',
    from: 'Odin',
    to: 'Cyclops',
    type: 'coding-task',
    priority: 'MEDIUM',
    payload: {
      session_id: 'test-session',
      objective: 'Test objective',
      target_files: ['src/index.ts'],
      required_agents: ['Cyclops'],
    },
    ...overrides,
  });
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-agents-'));
  workspace = initWorkspace(tmpDir);
  initRegistry(workspace);
});

afterEach(() => {
  resetRegistry();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('registerHandler / getHandler', () => {
  it('stores and retrieves a handler', () => {
    const handler: AgentHandler = async () => ({
      taskId: 'T1',
      messageType: 'coding-task',
      targetAgent: 'Cyclops',
      taskStatus: 'EXECUTING',
      success: true,
    });

    registerHandler('Cyclops', handler);
    expect(getHandler('Cyclops')).toBe(handler);
  });

  it('returns undefined for unregistered agent', () => {
    expect(getHandler('Talos')).toBeUndefined();
  });
});

describe('runAgentHandler', () => {
  it('calls the registered handler and returns its result', async () => {
    const expected: ProcessResult = {
      taskId: 'T-123',
      messageType: 'coding-task',
      targetAgent: 'Cyclops',
      taskStatus: 'EXECUTING',
      success: true,
    };

    registerHandler('Cyclops', async () => expected);

    const msg = makeMessage({ task_id: 'T-123' });
    const result = await runAgentHandler('Cyclops', msg, workspace);

    expect(result).toEqual(expected);
  });

  it('returns error result when no handler registered', async () => {
    const msg = makeMessage({ task_id: 'T-NO-HANDLER' });
    const result = await runAgentHandler('Talos', msg, workspace);

    expect(result.success).toBe(false);
    expect(result.error).toContain('No handler registered');
    expect(result.taskId).toBe('T-NO-HANDLER');
  });

  it('catches handler errors and returns error result', async () => {
    registerHandler('Cerberus', async () => {
      throw new Error('Handler crashed');
    });

    const msg = makeMessage({ task_id: 'T-CRASH', to: 'Cerberus' });
    const result = await runAgentHandler('Cerberus', msg, workspace);

    expect(result.success).toBe(false);
    expect(result.error).toBe('Handler crashed');
    expect(result.taskId).toBe('T-CRASH');
  });
});

describe('registerDefaultHandlers', () => {
  it('registers handlers for all 17 agents with cards', () => {
    registerDefaultHandlers();

    const agents = [
      'Odin', 'Heimdall', 'Cerberus', 'Daedalus', 'Cyclops', 'Talos', 'Griffin',
      'Hecate', 'Apollo', 'Morpheus', 'Nemesis', 'Vulcan', 'Phoenix',
      'Iris', 'Themis', 'Tyr', 'Merlin',
    ] as const;
    for (const agent of agents) {
      expect(getHandler(agent)).toBeDefined();
    }
  });

  it('Cyclops handler returns ProcessResult with success=true', async () => {
    registerDefaultHandlers();

    const msg = makeMessage({ task_id: 'T-CYCLOPS', to: 'Cyclops' });
    const result = await runAgentHandler('Cyclops', msg, workspace);

    expect(result.success).toBe(true);
    expect(result.targetAgent).toBe('Cyclops');
    expect(result.taskStatus).toBe('EXECUTING');
    expect(result.taskId).toBe('T-CYCLOPS');
  });
});

describe('pipeline fallback', () => {
  it('falls back to routing when no handler registered', async () => {
    const { processMessage } = await import('../core/pipeline.js');
    const msg = makeMessage({ type: 'coding-task' });
    const result = await processMessage({ message: msg, workspace });

    expect(result.success).toBe(true);
    expect(result.targetAgent).toBe('Cyclops');
    expect(result.taskStatus).toBe('WAITING_FOR_APPROVAL');
  });
});
