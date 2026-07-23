/**
 * SEAP Watchdog (CHRONOS)
 *
 * Monitors task health and performs automatic recovery actions:
 * - Detects stuck tasks (non-terminal state for too long)
 * - Auto-retries failed tasks that haven't exceeded max retries
 * - Times out executing tasks that have been running too long
 *
 * Named after CHRONOS — the SEAP Platform agent for scheduling and recovery.
 * Runs on-demand (no background thread); invoke via runWatchdog or process-cycle.
 */

import type { WorkspacePaths } from './workspace.js';
import {
  listTasks,
  loadTask,
  saveTask,
  transitionTask,
} from './task-lifecycle.js';
import type { Task, TaskStatus } from './task-lifecycle.js';
import { logEvent } from './message-bus.js';

// ── Types ─────────────────────────────────────────────────────────────────

/** Configuration for the watchdog. */
export interface WatchdogConfig {
  /** Maximum minutes a task can remain in a non-terminal state before being flagged. */
  maxStuckMinutes: number;
  /** Maximum number of retries for a FAILED task before giving up. */
  maxRetries: number;
}

/** Report produced by a single watchdog run. */
export interface WatchdogReport {
  /** ISO timestamp when the watchdog ran. */
  checkedAt: string;
  /** Task IDs that are stuck in non-terminal state beyond maxStuckMinutes. */
  tasksStuck: string[];
  /** FAILED task IDs that were auto-retried (transitioned to PLANNING). */
  tasksAutoRetried: string[];
  /** EXECUTING task IDs that exceeded maxStuckMinutes and were auto-FAILED. */
  tasksTimedOut: string[];
  /** Human-readable descriptions of all actions taken. */
  actionsTaken: string[];
  /** Errors encountered during the watchdog run. */
  errors: string[];
}

// ── Constants ─────────────────────────────────────────────────────────────

/** Default watchdog configuration. */
export const DEFAULT_WATCHDOG_CONFIG: WatchdogConfig = {
  maxStuckMinutes: 60,
  maxRetries: 3,
};

// ── Helpers ───────────────────────────────────────────────────────────────

/** Terminal states — tasks in these states are NOT considered stuck. */
const TERMINAL_STATUSES: ReadonlySet<TaskStatus> = new Set([
  'ARCHIVED',
  'FAILED',
  'CANCELLED',
]);

// ── Core Functions ────────────────────────────────────────────────────────

/**
 * Check if a task has been in its current state too long.
 *
 * A task is "stuck" if:
 * 1. It is NOT in a terminal state (ARCHIVED, FAILED, CANCELLED), AND
 * 2. Its updatedAt timestamp is older than maxMinutes from `now`.
 *
 * @param task — The task to check.
 * @param now — Current time reference (allows testing with fixed times).
 * @param maxMinutes — Maximum allowed minutes in current state.
 * @returns true if the task is stuck.
 */
export function isStuck(task: Task, now: Date, maxMinutes: number): boolean {
  if (TERMINAL_STATUSES.has(task.status)) {
    return false;
  }

  const updatedAt = new Date(task.updatedAt);
  const diffMs = now.getTime() - updatedAt.getTime();
  const diffMinutes = diffMs / (1000 * 60);

  return diffMinutes > maxMinutes;
}

/**
 * Auto-retry a FAILED task by transitioning it back to PLANNING.
 *
 * Only retries if the task's iteration_count is less than maxRetries.
 * Returns the updated task on success, or null if max retries exceeded.
 *
 * @param workspace — Workspace paths for saving the updated task.
 * @param task — The FAILED task to retry.
 * @param config — Watchdog configuration (uses maxRetries).
 * @returns Updated task (PLANNING) or null if max retries exceeded.
 * @throws {SEAPError} if the transition fails (e.g. task is not FAILED).
 */
export function autoRetry(
  workspace: WorkspacePaths,
  task: Task,
  config: WatchdogConfig = DEFAULT_WATCHDOG_CONFIG,
): Task | null {
  if (task.status !== 'FAILED') {
    return null;
  }

  if (task.state.iteration_count >= config.maxRetries) {
    return null;
  }

  const updated = transitionTask(
    task,
    'PLANNING',
    `Watchdog auto-retry: attempt ${task.state.iteration_count + 1}/${config.maxRetries}`,
  );

  saveTask(workspace, updated);
  logEvent(workspace, updated.id, 'PLANNING');

  return updated;
}

/**
 * Run the watchdog against the workspace.
 *
 * Scans all tasks and performs these actions:
 * 1. Detect stuck tasks (non-terminal + updatedAt > maxStuckMinutes).
 * 2. Auto-retry FAILED tasks with iteration_count < maxRetries.
 * 3. Timeout EXECUTING tasks with updatedAt > maxStuckMinutes → transition to FAILED.
 *
 * @param workspace — Workspace paths to scan.
 * @param config — Watchdog configuration (defaults applied).
 * @returns WatchdogReport describing all findings and actions.
 */
export function runWatchdog(
  workspace: WorkspacePaths,
  config?: WatchdogConfig,
): WatchdogReport {
  const cfg: WatchdogConfig = { ...DEFAULT_WATCHDOG_CONFIG, ...config };
  const now = new Date();

  const report: WatchdogReport = {
    checkedAt: now.toISOString(),
    tasksStuck: [],
    tasksAutoRetried: [],
    tasksTimedOut: [],
    actionsTaken: [],
    errors: [],
  };

  // 1. Scan all tasks
  let taskIds: string[];
  try {
    taskIds = listTasks(workspace);
  } catch (err) {
    report.errors.push(
      `Failed to list tasks: ${err instanceof Error ? err.message : String(err)}`,
    );
    return report;
  }

  // 2. Process each task
  for (const taskId of taskIds) {
    let task: Task | null;
    try {
      task = loadTask(workspace, taskId);
    } catch (err) {
      report.errors.push(
        `Failed to load task ${taskId}: ${err instanceof Error ? err.message : String(err)}`,
      );
      continue;
    }

    if (!task) {
      report.errors.push(`Task file missing: ${taskId}`);
      continue;
    }

    // Check if stuck
    if (isStuck(task, now, cfg.maxStuckMinutes)) {
      report.tasksStuck.push(task.id);
      report.actionsTaken.push(
        `Detected stuck task: ${task.id} in status ${task.status} since ${task.updatedAt}`,
      );
    }

    // Auto-retry: FAILED with iteration_count < maxRetries
    if (task.status === 'FAILED') {
      if (task.state.iteration_count < cfg.maxRetries) {
        try {
          const retried = autoRetry(workspace, task, cfg);
          if (retried) {
            report.tasksAutoRetried.push(retried.id);
            report.actionsTaken.push(
              `Auto-retried task ${retried.id}: FAILED → PLANNING (attempt ${retried.state.iteration_count}/${cfg.maxRetries})`,
            );
          }
        } catch (err) {
          report.errors.push(
            `Failed to auto-retry task ${task.id}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
      // else: max retries exceeded — no action, but already in tasksStuck if stuck
    }

    // Timeout: EXECUTING with updatedAt > maxStuckMinutes → transition to FAILED
    if (task.status === 'EXECUTING' && isStuck(task, now, cfg.maxStuckMinutes)) {
      try {
        const failed = transitionTask(
          task,
          'FAILED',
          `Watchdog timeout: EXECUTING for >${cfg.maxStuckMinutes} minutes`,
        );
        saveTask(workspace, failed);
        logEvent(workspace, failed.id, 'FAILED');
        report.tasksTimedOut.push(failed.id);
        report.actionsTaken.push(
          `Timed out task ${failed.id}: EXECUTING → FAILED (exceeded ${cfg.maxStuckMinutes} minutes)`,
        );
      } catch (err) {
        report.errors.push(
          `Failed to timeout task ${task.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  return report;
}
