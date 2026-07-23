/**
 * PHOENIX Failure Recovery Agent
 *
 * Provides failure recovery planning, auto-retry with backoff, state
 * restoration, and health restoration. PHOENIX integrates with the
 * task lifecycle to recover from failures and restore system health.
 *
 * @module
 */

import { dispatch, getSystemPrompt } from '../../llm/src/router.js';
import type { WorkspacePaths } from './workspace.js';
import { loadTask } from './task-lifecycle.js';

// ── Types ───────────────────────────────────────────────────────────────────

export interface FailedTaskContext {
  taskId: string;
  taskType: string;
  targetAgent: string;
  error: string;
  retryCount: number;
  state: Record<string, unknown>;
}

export interface RecoveryPlan {
  taskId: string;
  recoverable: boolean;
  strategy: 'retry' | 'rollback' | 'skip' | 'manual';
  steps: RecoveryStep[];
  estimatedDuration: string;
  recommendations: string[];
}

export interface RecoveryStep {
  order: number;
  action: string;
  description: string;
  automated: boolean;
}

export interface RetryResult {
  taskId: string;
  attempt: number;
  success: boolean;
  nextRetryAt?: string;
  error?: string;
  backoffMs: number;
}

export interface HealthRestoreResult {
  component: string;
  restored: boolean;
  actions: string[];
  timestamp: string;
  details?: string;
}

// ── Constants ───────────────────────────────────────────────────────────────

const MAX_RETRIES = 3;
const BASE_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 60_000;

// ── Core Functions ──────────────────────────────────────────────────────────

/**
 * Generate a recovery plan for a failed task.
 * Analyzes the error context and task state to determine recovery strategy.
 */
export async function recoverState(
  taskId: string,
  workspace: WorkspacePaths,
): Promise<RecoveryPlan> {
  // Attempt to load task state from filesystem
  let taskState: Record<string, unknown> = {};
  let errorMsg = 'Unknown error';
  let retryCount = 0;

  try {
    const task = loadTask(workspace, taskId);
    if (task) {
      taskState = task as unknown as Record<string, unknown>;
      retryCount = (taskState['retryCount'] as number) ?? 0;
      errorMsg = (taskState['error'] as string) ?? errorMsg;
    }
  } catch {
    // Task may not exist on disk — proceed with LLM analysis
  }

  const systemPrompt = getSystemPrompt('PHOENIX');
  const prompt = [
    `[${systemPrompt}]`,
    `Generate a recovery plan for failed task:`,
    `Task ID: ${taskId}`,
    `Error: ${errorMsg}`,
    `Retry count: ${retryCount}`,
    `MAX_RETRIES: ${MAX_RETRIES}`,
    '',
    'Respond with a JSON object containing:',
    'recoverable (boolean), strategy ("retry"|"rollback"|"skip"|"manual"),',
    'steps (array of {order: number, action, description, automated: boolean}),',
    'estimatedDuration (string), recommendations (string array).',
  ].join('\n');

  const response = await dispatch({ agentType: 'PHOENIX', prompt });

  if (response.finishReason === 'error') {
    return {
      taskId,
      recoverable: false,
      strategy: 'manual',
      steps: [{ order: 1, action: 'Manual review', description: response.content, automated: false }],
      estimatedDuration: 'unknown',
      recommendations: ['Review the failure manually'],
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      recoverable?: boolean;
      strategy?: string;
      steps?: Array<{ order: number; action: string; description: string; automated: boolean }>;
      estimatedDuration?: string;
      recommendations?: string[];
    };
    const strat = parsed.strategy as RecoveryPlan['strategy'];
    return {
      taskId,
      recoverable: parsed.recoverable ?? false,
      strategy: ['retry', 'rollback', 'skip', 'manual'].includes(strat) ? strat : 'manual',
      steps: Array.isArray(parsed.steps) ? parsed.steps.sort((a, b) => a.order - b.order) : [],
      estimatedDuration: parsed.estimatedDuration ?? 'unknown',
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
    };
  } catch {
    return {
      taskId,
      recoverable: false,
      strategy: 'manual',
      steps: [],
      estimatedDuration: 'unknown',
      recommendations: [response.content],
    };
  }
}

/**
 * Calculate backoff delay using exponential backoff with jitter.
 *
 * @param attempt — Zero-based attempt number.
 * @returns Backoff delay in milliseconds.
 */
export function calculateBackoff(attempt: number): number {
  const exponential = BASE_BACKOFF_MS * Math.pow(2, attempt);
  const jitter = Math.random() * 0.5 * exponential;
  return Math.min(exponential + jitter, MAX_BACKOFF_MS);
}

/**
 * Perform an auto-retry with exponential backoff.
 * Returns the retry result indicating whether to proceed or wait.
 */
export async function autoRetry(
  taskId: string,
  error: string,
  attempt: number,
  _workspace: WorkspacePaths,
): Promise<RetryResult> {
  if (attempt >= MAX_RETRIES) {
    return {
      taskId,
      attempt,
      success: false,
      error: `Max retries (${MAX_RETRIES}) exceeded: ${error}`,
      backoffMs: 0,
    };
  }

  const backoffMs = calculateBackoff(attempt);
  const nextRetryAt = new Date(Date.now() + backoffMs).toISOString();

  // Log the retry attempt
  const systemPrompt = getSystemPrompt('PHOENIX');
  const prompt = [
    `[${systemPrompt}]`,
    `Auto-retry analysis for task ${taskId}:`,
    `Attempt: ${attempt + 1}/${MAX_RETRIES}`,
    `Error: ${error}`,
    `Backoff: ${backoffMs}ms`,
    `Next retry at: ${nextRetryAt}`,
    '',
    `Determine if retry ${attempt + 1}/${MAX_RETRIES} is likely to succeed.`,
    'Respond with JSON: { shouldRetry: boolean, reason: string }',
  ].join('\n');

  const response = await dispatch({ agentType: 'PHOENIX', prompt });

  let shouldRetry = attempt < MAX_RETRIES;
  if (response.finishReason !== 'error') {
    try {
      const parsed = JSON.parse(response.content) as { shouldRetry?: boolean };
      if (typeof parsed.shouldRetry === 'boolean') {
        shouldRetry = parsed.shouldRetry;
      }
    } catch {
      // Default to retry if parse fails and under limit
    }
  }

  return {
    taskId,
    attempt: attempt + 1,
    success: false,
    nextRetryAt: shouldRetry ? nextRetryAt : undefined,
    error: shouldRetry ? `Retrying in ${backoffMs}ms` : `Retry not recommended: ${error}`,
    backoffMs: shouldRetry ? backoffMs : 0,
  };
}

/**
 * Restore health for a system component.
 * Determines necessary healing actions based on component state.
 */
export async function healthRestore(
  component: string,
  issue: string,
): Promise<HealthRestoreResult> {
  const systemPrompt = getSystemPrompt('PHOENIX');
  const prompt = [
    `[${systemPrompt}]`,
    `Restore health for component: ${component}`,
    `Issue: ${issue}`,
    '',
    'Respond with a JSON object containing:',
    'restored (boolean), actions (string array), details (string).',
  ].join('\n');

  const response = await dispatch({ agentType: 'PHOENIX', prompt });

  if (response.finishReason === 'error') {
    return {
      component,
      restored: false,
      actions: [],
      timestamp: new Date().toISOString(),
      details: `Health restoration failed: ${response.content}`,
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      restored?: boolean;
      actions?: string[];
      details?: string;
    };
    return {
      component,
      restored: parsed.restored ?? false,
      actions: Array.isArray(parsed.actions) ? parsed.actions : [],
      timestamp: new Date().toISOString(),
      details: parsed.details,
    };
  } catch {
    return {
      component,
      restored: false,
      actions: [],
      timestamp: new Date().toISOString(),
      details: response.content,
    };
  }
}
