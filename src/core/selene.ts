/**
 * SELENE Observability Module (SEAP Phase 2)
 *
 * Provides file-based observability for the SEAP workspace:
 * - collectMetrics: aggregates task/event/message counts and error rates
 * - checkHealth: verifies workspace integrity (cards, tasks, lock)
 * - getTaskEvents: retrieves event history for a specific task
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { WorkspacePaths } from './workspace.js';
import { listTasks, loadTask } from './task-lifecycle.js';
import { getEvents } from './message-bus.js';
import type { TaskEvent } from './message-bus.js';
import { PRIMARY_AGENTS } from './agent-cards.js';

// ── Types ──────────────────────────────────────────────────────────────────

/** Aggregated system metrics for the workspace. */
export interface SystemMetrics {
  collectedAt: string;
  totalTasks: number;
  tasksByStatus: Record<string, number>;
  tasksCreatedToday: number;
  tasksArchivedToday: number;
  tasksFailedToday: number;
  totalMessagesSent: number;
  totalEvents: number;
  errorRate: number;
}

/** Severity level for a health issue. */
export type HealthSeverity = 'warning' | 'error';

/** A single health issue detected in the workspace. */
export interface HealthIssue {
  severity: HealthSeverity;
  message: string;
  file?: string;
}

/** Overall workspace health status. */
export interface HealthStatus {
  healthy: boolean;
  workspaceExists: boolean;
  registryComplete: boolean;
  taskFilesValid: number;
  corruptedFiles: string[];
  eventQueueFiles: number;
  lockStale: boolean;
  issues: HealthIssue[];
}

// ── Constants ──────────────────────────────────────────────────────────────

/** Lock file staleness threshold in milliseconds (5 minutes). */
const LOCK_STALE_MS = 5 * 60 * 1000;

// ── collectMetrics ─────────────────────────────────────────────────────────

/**
 * Collect aggregated metrics from the workspace.
 *
 * Reads task files for status distribution, event-queue for event counts,
 * and outbox for message counts. Computes error rate as
 * FAILED / (ARCHIVED + FAILED) * 100.
 *
 * @param workspace — Workspace paths
 * @returns SystemMetrics snapshot
 */
export function collectMetrics(workspace: WorkspacePaths): SystemMetrics {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);

  // Task metrics
  const taskIds = listTasks(workspace);
  const tasksByStatus: Record<string, number> = {};
  let tasksCreatedToday = 0;
  let tasksArchivedToday = 0;
  let tasksFailedToday = 0;

  for (const taskId of taskIds) {
    const task = loadTask(workspace, taskId);
    if (!task) continue;

    // Aggregate status counts
    const status = task.status as string;
    tasksByStatus[status] = (tasksByStatus[status] ?? 0) + 1;

    // Check today's date against createdAt
    if (task.createdAt.startsWith(todayStr)) {
      tasksCreatedToday++;
    }
    if (task.status === 'ARCHIVED' && task.updatedAt.startsWith(todayStr)) {
      tasksArchivedToday++;
    }
    if (task.status === 'FAILED' && task.updatedAt.startsWith(todayStr)) {
      tasksFailedToday++;
    }
  }

  // Message count: count .json files in outbox
  let totalMessagesSent = 0;
  if (fs.existsSync(workspace.outbox)) {
    const outboxFiles = fs.readdirSync(workspace.outbox);
    totalMessagesSent = outboxFiles.filter((f) => f.endsWith('.json')).length;
  }

  // Event count: count total lines across all .jsonl files in event-queue
  let totalEvents = 0;
  if (fs.existsSync(workspace.eventQueue)) {
    const eventFiles = fs.readdirSync(workspace.eventQueue);
    for (const file of eventFiles) {
      if (!file.endsWith('.jsonl')) continue;
      const filePath = path.join(workspace.eventQueue, file);
      try {
        const content = fs.readFileSync(filePath, 'utf-8');
        const lines = content.split('\n').filter((l) => l.trim().length > 0);
        totalEvents += lines.length;
      } catch {
        // Skip unreadable files
      }
    }
  }

  // Error rate: FAILED / (ARCHIVED + FAILED) * 100
  const failedCount = tasksByStatus['FAILED'] ?? 0;
  const archivedCount = tasksByStatus['ARCHIVED'] ?? 0;
  const errorDenominator = archivedCount + failedCount;
  const errorRate =
    errorDenominator > 0 ? (failedCount / errorDenominator) * 100 : 0;

  return {
    collectedAt: now.toISOString(),
    totalTasks: taskIds.length,
    tasksByStatus,
    tasksCreatedToday,
    tasksArchivedToday,
    tasksFailedToday,
    totalMessagesSent,
    totalEvents,
    errorRate,
  };
}

// ── checkHealth ────────────────────────────────────────────────────────────

/**
 * Check workspace health: integrity of cards, tasks, events, and lock.
 *
 * Verifies:
 * - Workspace root exists
 * - All 7 agent card files exist in agent-cards/
 * - All task files are valid JSON
 * - Event queue file count
 * - Lock file staleness (.SEAP/.lock, >5min = stale)
 *
 * @param workspace — Workspace paths
 * @returns HealthStatus with issues array
 */
export function checkHealth(workspace: WorkspacePaths): HealthStatus {
  const issues: HealthIssue[] = [];
  const corruptedFiles: string[] = [];

  // 1. Workspace root exists
  const workspaceExists = fs.existsSync(workspace.root);

  // 2. Registry completeness: all 7 agent card files
  let registryComplete = true;
  if (workspaceExists && fs.existsSync(workspace.agentCards)) {
    for (const agent of PRIMARY_AGENTS) {
      const cardFile = `${agent.id.toLowerCase()}.card.json`;
      const cardPath = path.join(workspace.agentCards, cardFile);
      if (!fs.existsSync(cardPath)) {
        registryComplete = false;
        issues.push({
          severity: 'error',
          message: `Missing agent card: ${cardFile}`,
          file: cardPath,
        });
      }
    }
  } else if (workspaceExists) {
    registryComplete = false;
    issues.push({
      severity: 'error',
      message: 'agent-cards/ directory missing',
      file: workspace.agentCards,
    });
  }

  // 3. Task files validation
  let taskFilesValid = 0;
  if (workspaceExists && fs.existsSync(workspace.tasks)) {
    const taskFiles = fs.readdirSync(workspace.tasks);
    for (const file of taskFiles) {
      if (!file.endsWith('.json')) continue;
      const filePath = path.join(workspace.tasks, file);
      try {
        const content = fs.readFileSync(filePath, 'utf-8');
        JSON.parse(content);
        taskFilesValid++;
      } catch {
        corruptedFiles.push(file);
        issues.push({
          severity: 'error',
          message: `Corrupted task file: ${file}`,
          file: filePath,
        });
      }
    }
  }

  // 4. Event queue files count
  let eventQueueFiles = 0;
  if (workspaceExists && fs.existsSync(workspace.eventQueue)) {
    const eventFiles = fs.readdirSync(workspace.eventQueue);
    eventQueueFiles = eventFiles.filter((f) => f.endsWith('.jsonl')).length;
  }

  // 5. Lock file staleness
  let lockStale = false;
  if (workspaceExists) {
    const lockPath = path.join(workspace.root, '.lock');
    if (fs.existsSync(lockPath)) {
      try {
        const stat = fs.statSync(lockPath);
        const ageMs = Date.now() - stat.mtimeMs;
        if (ageMs > LOCK_STALE_MS) {
          lockStale = true;
          issues.push({
            severity: 'warning',
            message: `Lock file is stale (age: ${Math.floor(ageMs / 1000)}s)`,
            file: lockPath,
          });
        }
      } catch {
        // Cannot stat lock file — not critical
      }
    }
  }

  const healthy = issues.length === 0;

  return {
    healthy,
    workspaceExists,
    registryComplete,
    taskFilesValid,
    corruptedFiles,
    eventQueueFiles,
    lockStale,
    issues,
  };
}

// ── getTaskEvents ──────────────────────────────────────────────────────────

/**
 * Retrieve the event history for a specific task.
 *
 * Delegates to the message-bus `getEvents` function.
 *
 * @param workspace — Workspace paths
 * @param taskId — Task ID to look up
 * @returns Ordered array of TaskEvent values (may be empty)
 */
export function getTaskEvents(
  workspace: WorkspacePaths,
  taskId: string,
): TaskEvent[] {
  return getEvents(workspace, taskId);
}
