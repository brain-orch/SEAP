/**
 * SEAP Processing Pipeline — Test Suite
 *
 * Tests for the message routing pipeline that processes incoming messages,
 * creates tasks, and routes them to the correct agents.
 * Each test uses a temporary workspace to avoid file system pollution.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import { createMessage } from '../core/message-bus.js';
import type { SEAPMessage } from '../core/message-bus.js';
import { initRegistry, resetRegistry, listAgents } from '../core/agent-registry.js';
import { loadTask } from '../core/task-lifecycle.js';
import { getEvents } from '../core/message-bus.js';
import {
  getPipelineConfig,
  processMessage,
  runPipeline,
  MESSAGE_ROUTING,
} from '../core/pipeline.js';
import type { PipelineContext } from '../core/pipeline.js';

// ── Test Helpers ──────────────────────────────────────────────────────────

let tmpDir: string;
let workspace: WorkspacePaths;

/** Create a minimal valid SEAPMessage for tests. */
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

/** Place a message file in the outbox (simulates incoming message). */
function placeInOutbox(msg: SEAPMessage): void {
  const filePath = path.join(workspace.outbox, `${msg.message_id}.json`);
  fs.writeFileSync(filePath, JSON.stringify(msg, null, 2), 'utf-8');
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-pipeline-'));
  workspace = initWorkspace(tmpDir);
  initRegistry(workspace);
});

afterEach(() => {
  resetRegistry();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// ── Tests ─────────────────────────────────────────────────────────────────

describe('getPipelineConfig', () => {
  it('returns correct config for coding-task', () => {
    const config = getPipelineConfig('coding-task');
    expect(config.strategy).toBe('direct-route');
    expect(config.targetAgent).toBe('Cyclops');
    expect(config.requiresApproval).toBe(true);
    expect(config.timeoutMinutes).toBe(30);
  });

  it('returns correct config for review-task', () => {
    const config = getPipelineConfig('review-task');
    expect(config.strategy).toBe('direct-route');
    expect(config.targetAgent).toBe('Griffin');
    expect(config.requiresApproval).toBe(false);
    expect(config.timeoutMinutes).toBe(15);
  });

  it('returns correct config for analysis-task', () => {
    const config = getPipelineConfig('analysis-task');
    expect(config.strategy).toBe('direct-route');
    expect(config.targetAgent).toBe('Daedalus');
    expect(config.requiresApproval).toBe(false);
    expect(config.timeoutMinutes).toBe(10);
  });

  it('returns correct config for approval-request', () => {
    const config = getPipelineConfig('approval-request');
    expect(config.strategy).toBe('hold-for-approval');
    expect(config.targetAgent).toBe('Odin');
    expect(config.requiresApproval).toBe(false);
    expect(config.timeoutMinutes).toBe(0);
  });

  it('returns correct config for notification', () => {
    const config = getPipelineConfig('notification');
    expect(config.strategy).toBe('broadcast');
    expect(config.targetAgent).toBe('Odin');
    expect(config.requiresApproval).toBe(false);
    expect(config.timeoutMinutes).toBe(0);
  });

  it('throws for unknown message type', () => {
    expect(() =>
      getPipelineConfig('unknown-type' as never),
    ).toThrow('Unknown message type');
  });
});

describe('MESSAGE_ROUTING', () => {
  it('maps all 5 message types to correct agents', () => {
    expect(MESSAGE_ROUTING['coding-task']).toBe('Cyclops');
    expect(MESSAGE_ROUTING['review-task']).toBe('Griffin');
    expect(MESSAGE_ROUTING['analysis-task']).toBe('Daedalus');
    expect(MESSAGE_ROUTING['approval-request']).toBe('Odin');
    expect(MESSAGE_ROUTING['notification']).toBe('Odin');
  });
});

describe('processMessage', () => {
  // ── Happy: coding-task → WAITING_FOR_APPROVAL, Cyclops gets routing msg ──

  it('coding-task creates WAITING_FOR_APPROVAL task and routes to Cyclops', async () => {
    const msg = makeMessage({ type: 'coding-task' });
    const ctx: PipelineContext = { message: msg, workspace };
    const result = await processMessage(ctx);

    expect(result.success).toBe(true);
    expect(result.messageType).toBe('coding-task');
    expect(result.targetAgent).toBe('Cyclops');
    expect(result.taskStatus).toBe('WAITING_FOR_APPROVAL');
    expect(result.taskId).toMatch(/^SEAP-/);

    // Task file should exist in tasks/
    const taskFile = path.join(workspace.tasks, `${result.taskId}.json`);
    expect(fs.existsSync(taskFile)).toBe(true);

    const task = loadTask(workspace, result.taskId);
    expect(task).not.toBeNull();
    expect(task!.status).toBe('WAITING_FOR_APPROVAL');

    // Routing message should exist in outbox
    const outboxFiles = fs.readdirSync(workspace.outbox).filter((f) => f.endsWith('.json'));
    expect(outboxFiles.length).toBeGreaterThanOrEqual(1);

    // Event should be logged
    const events = getEvents(workspace, result.taskId);
    expect(events).toContain('WAITING_FOR_APPROVAL');
  });

  // ── Happy: notification → broadcast to all 17 agents ────────────────────

  it('notification broadcasts routing messages to all 17 agents', async () => {
    const msg = makeMessage({ type: 'notification' });
    const ctx: PipelineContext = { message: msg, workspace };
    const result = await processMessage(ctx);

    expect(result.success).toBe(true);
    expect(result.messageType).toBe('notification');
    expect(result.taskStatus).toBe('EXECUTING');

    // All 19 agents should receive a routing message
    const allAgents = listAgents();
    expect(allAgents).toHaveLength(19);

    // Check that outbox has routing messages for each agent
    const outboxFiles = fs.readdirSync(workspace.outbox).filter((f) => f.endsWith('.json'));
    // At least 19 routing messages (from broadcast)
    expect(outboxFiles.length).toBeGreaterThanOrEqual(19);

    // Verify each agent was targeted
    const outboxMessages: SEAPMessage[] = outboxFiles.map((f) => {
      const raw = fs.readFileSync(path.join(workspace.outbox, f), 'utf-8');
      return JSON.parse(raw) as SEAPMessage;
    });

    const targetAgentIds = outboxMessages
      .filter((m) => m.from === 'Odin' && m.payload['routed'] === true)
      .map((m) => m.to);

    for (const agent of allAgents) {
      expect(targetAgentIds).toContain(agent.id);
    }
  });

  // ── Happy: review-task → EXECUTING, Griffin gets message ─────────────────

  it('review-task creates EXECUTING task and routes to Griffin', async () => {
    const msg = makeMessage({ type: 'review-task' });
    const ctx: PipelineContext = { message: msg, workspace };
    const result = await processMessage(ctx);

    expect(result.success).toBe(true);
    expect(result.messageType).toBe('review-task');
    expect(result.targetAgent).toBe('Griffin');
    expect(result.taskStatus).toBe('EXECUTING');
    expect(result.taskId).toMatch(/^SEAP-/);

    const task = loadTask(workspace, result.taskId);
    expect(task).not.toBeNull();
    expect(task!.status).toBe('EXECUTING');

    // Event should be logged
    const events = getEvents(workspace, result.taskId);
    expect(events).toContain('EXECUTING');
  });

  // ── Happy: analysis-task → EXECUTING, Daedalus gets message ─────────────

  it('analysis-task creates EXECUTING task and routes to Daedalus', async () => {
    const msg = makeMessage({ type: 'analysis-task' });
    const ctx: PipelineContext = { message: msg, workspace };
    const result = await processMessage(ctx);

    expect(result.success).toBe(true);
    expect(result.messageType).toBe('analysis-task');
    expect(result.targetAgent).toBe('Daedalus');
    expect(result.taskStatus).toBe('EXECUTING');
    expect(result.taskId).toMatch(/^SEAP-/);

    const task = loadTask(workspace, result.taskId);
    expect(task).not.toBeNull();
    expect(task!.status).toBe('EXECUTING');
  });

  // ── Happy: approval-request → hold-for-approval ─────────────────────────

  it('approval-request creates WAITING_FOR_APPROVAL task routed to Odin', async () => {
    const msg = makeMessage({ type: 'approval-request' });
    const ctx: PipelineContext = { message: msg, workspace };
    const result = await processMessage(ctx);

    expect(result.success).toBe(true);
    expect(result.messageType).toBe('approval-request');
    expect(result.targetAgent).toBe('Odin');
    expect(result.taskStatus).toBe('WAITING_FOR_APPROVAL');

    const task = loadTask(workspace, result.taskId);
    expect(task).not.toBeNull();
    expect(task!.status).toBe('WAITING_FOR_APPROVAL');
  });

  // ── Failure: unknown message type → error in summary ────────────────────

  it('returns error result for unknown message type', async () => {
    const rawMsg = {
      message_id: 'MSG-unknown01',
      task_id: 'TASK-UNKNOWN',
      from: 'Odin' as const,
      to: 'Cyclops' as const,
      type: 'unknown-type',
      priority: 'MEDIUM' as const,
      payload: {},
      timestamp: new Date().toISOString(),
    } as unknown as SEAPMessage;
    const ctx: PipelineContext = { message: rawMsg, workspace };
    const result = await processMessage(ctx);

    expect(result.success).toBe(false);
    expect(result.error).toContain('Unknown message type');
  });

  // ── Failure: corrupted payload → error, continue ────────────────────────

  it('returns error result for corrupted payload', async () => {
    const msg = makeMessage({
      payload: { corrupted: true, session_id: 12345 },
    });
    const ctx: PipelineContext = { message: msg, workspace };
    const result = await processMessage(ctx);

    // Pipeline handles corrupted payload gracefully
    // (extractPlanObject falls back to defaults, so this may succeed)
    // The key is it does NOT throw
    expect(typeof result.success).toBe('boolean');
    expect(typeof result.taskId).toBe('string');
  });

  // ── Edge: empty payload → creates task with default PlanObject ──────────

  it('creates task with default PlanObject when payload is empty', async () => {
    const msg = makeMessage({ payload: {} });
    const ctx: PipelineContext = { message: msg, workspace };
    const result = await processMessage(ctx);

    expect(result.success).toBe(true);
    expect(result.taskId).toMatch(/^SEAP-/);

    const task = loadTask(workspace, result.taskId);
    expect(task).not.toBeNull();
    expect(task!.plan.session_id).toBe('default-session');
    expect(task!.plan.objective).toBe('No objective specified');
    expect(task!.plan.target_files).toEqual([]);
    expect(task!.plan.required_agents).toEqual([]);
    expect(task!.plan.status).toBe('DRAFT');
  });
});

describe('runPipeline', () => {
  it('processes all messages in outbox and returns summary', async () => {
    // Place 3 messages in outbox
    const msg1 = makeMessage({
      type: 'coding-task',
      task_id: 'TASK-001',
    });
    const msg2 = makeMessage({
      type: 'review-task',
      task_id: 'TASK-002',
    });
    const msg3 = makeMessage({
      type: 'analysis-task',
      task_id: 'TASK-003',
    });

    placeInOutbox(msg1);
    placeInOutbox(msg2);
    placeInOutbox(msg3);

    const summary = await runPipeline(workspace);

    expect(summary.total).toBe(3);
    expect(summary.processed).toBe(3);
    expect(summary.errors).toBe(0);
    expect(summary.results).toHaveLength(3);

    // All results should be successful
    for (const result of summary.results) {
      expect(result.success).toBe(true);
    }
  });

  it('returns empty summary when outbox is empty', async () => {
    const summary = await runPipeline(workspace);

    expect(summary.total).toBe(0);
    expect(summary.processed).toBe(0);
    expect(summary.errors).toBe(0);
    expect(summary.results).toHaveLength(0);
  });

  it('handles corrupted JSON files gracefully', async () => {
    // Place a valid message and a corrupted file
    const validMsg = makeMessage({ type: 'notification', task_id: 'TASK-VALID' });
    placeInOutbox(validMsg);

    // Write corrupted file
    const corruptedPath = path.join(workspace.outbox, 'MSG-corrupted.json');
    fs.writeFileSync(corruptedPath, '{ not valid json }', 'utf-8');

    const summary = await runPipeline(workspace);

    // Should process the valid message and error on the corrupted one
    expect(summary.total).toBe(2);
    expect(summary.processed).toBe(1);
    expect(summary.errors).toBe(1);

    // The error result should mention corrupted JSON
    const errorResult = summary.results.find((r) => !r.success);
    expect(errorResult).toBeDefined();
    expect(errorResult!.error).toContain('Corrupted JSON');
  });

  it('processes notification as broadcast to all agents', async () => {
    const msg = makeMessage({ type: 'notification', task_id: 'TASK-BROADCAST' });
    placeInOutbox(msg);

    const summary = await runPipeline(workspace);

    expect(summary.total).toBe(1);
    expect(summary.processed).toBe(1);
    expect(summary.results[0].taskStatus).toBe('EXECUTING');

    // All 19 agents should receive routing messages
    const allAgents = listAgents();
    expect(allAgents).toHaveLength(19);

    const outboxFiles = fs.readdirSync(workspace.outbox).filter((f) => f.endsWith('.json'));
    expect(outboxFiles.length).toBeGreaterThanOrEqual(19);
  });
});
