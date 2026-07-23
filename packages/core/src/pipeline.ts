/**
 * SEAP Processing Pipeline
 *
 * Routes incoming messages to the correct agent by:
 * 1. Looking up the pipeline config for the message type.
 * 2. Creating a task from the message payload (PlanObject).
 * 3. Transitioning the task to the appropriate status.
 * 4. Sending routing messages to the target agent(s).
 * 5. Logging events to the event queue.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AgentId, MessageType } from './types/index.js';
import type { WorkspacePaths } from './workspace.js';
import type { SEAPMessage, TaskEvent } from './message-bus.js';
import { createMessage, sendMessage, logEvent } from './message-bus.js';
import {
  createTask,
  transitionTask,
  saveTask,
} from './task-lifecycle.js';
import type { PlanObject, TaskStatus } from './task-lifecycle.js';
import { listAgents } from './agent-registry.js';
import { getHandler } from './agent-runtime.js';
import { hookManager } from './hooks.js';

// ── Types ─────────────────────────────────────────────────────────────────

/** Pipeline routing strategy. */
export type PipelineStrategy =
  | 'direct-route'
  | 'hold-for-approval'
  | 'broadcast';

/** Per-message-type pipeline configuration. */
export interface PipelineConfig {
  strategy: PipelineStrategy;
  targetAgent: AgentId;
  requiresApproval: boolean;
  timeoutMinutes: number;
}

/** Canonical routing map: MessageType → target AgentId. */
export const MESSAGE_ROUTING: Record<MessageType, AgentId> = {
  'coding-task': 'Cyclops',
  'review-task': 'Griffin',
  'analysis-task': 'Daedalus',
  'approval-request': 'Odin',
  'notification': 'Odin',
};

/** Context passed to processMessage. */
export interface PipelineContext {
  message: SEAPMessage;
  workspace: WorkspacePaths;
}

/** Result of processing a single message. */
export interface ProcessResult {
  taskId: string;
  messageType: MessageType;
  targetAgent: AgentId;
  taskStatus: TaskStatus;
  success: boolean;
  error?: string;
}

/** Summary returned by runPipeline. */
export interface PipelineSummary {
  total: number;
  processed: number;
  errors: number;
  results: ProcessResult[];
}

// ── Pipeline Configuration ────────────────────────────────────────────────

/** Default pipeline configuration for all 5 message types. */
export const DEFAULT_PIPELINE: Record<MessageType, PipelineConfig> = {
  'coding-task': {
    strategy: 'direct-route',
    targetAgent: 'Cyclops',
    requiresApproval: true,
    timeoutMinutes: 30,
  },
  'review-task': {
    strategy: 'direct-route',
    targetAgent: 'Griffin',
    requiresApproval: false,
    timeoutMinutes: 15,
  },
  'analysis-task': {
    strategy: 'direct-route',
    targetAgent: 'Daedalus',
    requiresApproval: false,
    timeoutMinutes: 10,
  },
  'approval-request': {
    strategy: 'hold-for-approval',
    targetAgent: 'Odin',
    requiresApproval: false,
    timeoutMinutes: 0,
  },
  'notification': {
    strategy: 'broadcast',
    targetAgent: 'Odin',
    requiresApproval: false,
    timeoutMinutes: 0,
  },
};

// ── Helpers ───────────────────────────────────────────────────────────────

/**
 * Extract a PlanObject from a message payload, falling back to defaults.
 *
 * @param payload — Raw message payload (may be empty or incomplete).
 * @returns A complete PlanObject ready for createTask.
 */
function extractPlanObject(payload: Record<string, unknown>): PlanObject {
  return {
    session_id:
      typeof payload['session_id'] === 'string'
        ? (payload['session_id'] as string)
        : 'default-session',
    status: 'DRAFT',
    objective:
      typeof payload['objective'] === 'string'
        ? (payload['objective'] as string)
        : 'No objective specified',
    target_files: Array.isArray(payload['target_files'])
      ? (payload['target_files'] as string[])
      : [],
    required_agents: Array.isArray(payload['required_agents'])
      ? (payload['required_agents'] as AgentId[])
      : [],
  };
}

/**
 * Send a routing message to a specific agent via the outbox.
 */
function sendRoutingMessage(
  workspace: WorkspacePaths,
  targetAgent: AgentId,
  taskId: string,
  messageType: MessageType,
): void {
  const msg = createMessage({
    task_id: taskId,
    from: 'Odin',
    to: targetAgent,
    type: messageType,
    priority: 'MEDIUM',
    payload: { routed: true, originalType: messageType },
  });
  sendMessage(workspace, msg);
}

// ── Core Functions ────────────────────────────────────────────────────────

/**
 * Look up the pipeline configuration for a given message type.
 *
 * @param messageType — The type of message to process.
 * @returns The PipelineConfig for this message type.
 * @throws {Error} if messageType is not in DEFAULT_PIPELINE.
 */
export function getPipelineConfig(messageType: MessageType): PipelineConfig {
  const config = DEFAULT_PIPELINE[messageType];
  if (!config) {
    throw new Error(`Unknown message type: "${messageType}"`);
  }
  return config;
}

/**
 * Process a single SEAPMessage through the pipeline.
 *
 * Steps:
 * 1. Create task from message payload.
 * 2. Transition task through lifecycle states.
 * 3. Send routing message(s) to target agent(s).
 * 4. Log event.
 *
 * @param ctx — Pipeline context with message and workspace.
 * @returns ProcessResult describing the outcome.
 */
export async function processMessage(ctx: PipelineContext): Promise<ProcessResult> {
  const { message, workspace } = ctx;

  try {
    const config = getPipelineConfig(message.type);

    // Step 1: Create task from payload
    const plan = extractPlanObject(message.payload);
    let task = createTask(plan);

    // Step 2: Transition through lifecycle to target status
    // Valid transitions: CREATED → INDEXING → PLANNING → WAITING_FOR_APPROVAL → DISPATCHING → EXECUTING

    const shouldDispatch =
      config.strategy !== 'hold-for-approval' && !config.requiresApproval;

    const targetStatus: TaskStatus = shouldDispatch
      ? 'EXECUTING'
      : 'WAITING_FOR_APPROVAL';

    await hookManager.emit('beforeTaskTransition', {
      taskId: task.id,
      from: 'CREATED',
      to: targetStatus,
      reason: 'Pipeline: starting lifecycle transitions',
    });

    task = transitionTask(task, 'INDEXING', 'Pipeline: starting indexing');
    task = transitionTask(task, 'PLANNING', 'Pipeline: planning complete');

    // All messages pass through WAITING_FOR_APPROVAL (HITL gate).
    // hold-for-approval strategy stays there; others proceed to DISPATCHING.
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'Pipeline: approval gate');

    if (shouldDispatch) {
      // New flow: go through DISPATCHING before EXECUTING
      task = transitionTask(task, 'DISPATCHING', 'Pipeline: dispatching to agent');
      task = transitionTask(task, 'EXECUTING', 'Pipeline: starting execution');
    }

    await hookManager.emit('afterTaskTransition', {
      taskId: task.id,
      from: 'CREATED',
      to: targetStatus,
      reason: 'Pipeline: lifecycle transitions complete',
    });

    // Step 3: Persist task
    saveTask(workspace, task);

    // Step 4: Run handler or send routing message(s)
    const handler = getHandler(config.targetAgent);
    if (handler && shouldDispatch) {
      const handlerResult = await handler(message, workspace);
      logEvent(workspace, task.id, 'EXECUTING');
      return handlerResult;
    }

    // No handler or not dispatching — fall back to routing messages
    if (config.strategy === 'broadcast') {
      const allAgents = listAgents();
      for (const agent of allAgents) {
        sendRoutingMessage(workspace, agent.id, task.id, message.type);
      }
    } else {
      sendRoutingMessage(workspace, config.targetAgent, task.id, message.type);
    }

    // Step 5: Log event
    const taskEvent: TaskEvent = shouldDispatch
      ? 'EXECUTING'
      : 'WAITING_FOR_APPROVAL';
    logEvent(workspace, task.id, taskEvent);

    return {
      taskId: task.id,
      messageType: message.type,
      targetAgent: config.targetAgent,
      taskStatus: targetStatus,
      success: true,
    };
  } catch (err) {
    return {
      taskId: '',
      messageType: message.type,
      targetAgent: 'Odin',
      taskStatus: 'CREATED',
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Run the pipeline: scan outbox for unprocessed messages and process each.
 *
 * @param workspace — Workspace paths (must have outbox/ directory).
 * @returns PipelineSummary with counts and per-message results.
 */
export async function runPipeline(workspace: WorkspacePaths): Promise<PipelineSummary> {
  const results: ProcessResult[] = [];

  // Scan outbox for .json files
  if (!fs.existsSync(workspace.outbox)) {
    return { total: 0, processed: 0, errors: 0, results };
  }

  const files = fs.readdirSync(workspace.outbox).filter((f) => f.endsWith('.json'));

  // Sort by filename for deterministic order (message IDs are timestamped)
  files.sort();

  for (const file of files) {
    const filePath = path.join(workspace.outbox, file);

    let raw: string;
    try {
      raw = fs.readFileSync(filePath, 'utf-8');
    } catch {
      results.push({
        taskId: '',
        messageType: 'notification' as MessageType,
        targetAgent: 'Odin',
        taskStatus: 'CREATED',
        success: false,
        error: `Failed to read file: ${file}`,
      });
      continue;
    }

    let message: SEAPMessage;
    try {
      message = JSON.parse(raw) as SEAPMessage;
    } catch {
      results.push({
        taskId: '',
        messageType: 'notification' as MessageType,
        targetAgent: 'Odin',
        taskStatus: 'CREATED',
        success: false,
        error: `Corrupted JSON in file: ${file}`,
      });
      continue;
    }

    const result = await processMessage({ message, workspace });
    results.push(result);
  }

  const processed = results.filter((r) => r.success).length;
  const errors = results.filter((r) => !r.success).length;

  return {
    total: results.length,
    processed,
    errors,
    results,
  };
}
