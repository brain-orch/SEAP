/**
 * CHRONOS Scheduling & Queue Agent
 *
 * Provides file-based scheduling, queue management, and process
 * orchestration. CHRONOS manages task execution timing and ordering
 * using JSON files in .SEAP/schedules/ and .SEAP/queue/ directories.
 *
 * @module
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { WorkspacePaths } from './workspace.js';

// ── Types ───────────────────────────────────────────────────────────────────

export interface ScheduledTask {
  taskId: string;
  scheduledAt: string; // ISO timestamp
  executeAt: string;   // ISO timestamp
  objective: string;
  status: 'pending' | 'executed' | 'cancelled';
}

export interface QueueItem {
  taskId: string;
  enqueuedAt: string;
  priority: 'low' | 'normal' | 'high';
  objective: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
}

export interface ScheduleResult {
  taskId: string;
  scheduledAt: string;
  executeAt: string;
  success: boolean;
  error?: string;
}

export interface QueueStatus {
  totalQueued: number;
  processing: number;
  completed: number;
  failed: number;
  nextDue: string | null;
}

export interface CronEntry {
  id: string;
  expression: string; // simplified cron: "every N minutes|hours"
  taskObjective: string;
  enabled: boolean;
  lastFired: string | null;
}

// ── Directory Names ─────────────────────────────────────────────────────────

const SCHEDULES_DIR = 'schedules';
const QUEUE_DIR = 'queue';
const CRON_DIR = 'cron';

// ── Path Helpers ────────────────────────────────────────────────────────────

function schedulesDir(workspace: WorkspacePaths): string {
  return path.join(workspace.root, SCHEDULES_DIR);
}

function queueDir(workspace: WorkspacePaths): string {
  return path.join(workspace.root, QUEUE_DIR);
}

function cronDir(workspace: WorkspacePaths): string {
  return path.join(workspace.root, CRON_DIR);
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

// ── Scheduling Functions ────────────────────────────────────────────────────

/**
 * Schedule a task for future execution.
 * Creates a schedule file in .SEAP/schedules/.
 */
export function scheduleTask(
  workspace: WorkspacePaths,
  taskId: string,
  executeAt: string,
  objective: string,
): ScheduleResult {
  const dir = schedulesDir(workspace);
  ensureDir(dir);

  const scheduledAt = new Date().toISOString();
  const schedule: ScheduledTask = {
    taskId,
    scheduledAt,
    executeAt,
    objective,
    status: 'pending',
  };

  const filePath = path.join(dir, `${taskId}.json`);
  try {
    fs.writeFileSync(filePath, JSON.stringify(schedule, null, 2), 'utf-8');
    return { taskId, scheduledAt, executeAt, success: true };
  } catch (err) {
    return {
      taskId,
      scheduledAt,
      executeAt,
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Cancel a scheduled task.
 * Sets the schedule status to 'cancelled'.
 */
export function cancelSchedule(
  workspace: WorkspacePaths,
  taskId: string,
): boolean {
  const filePath = path.join(schedulesDir(workspace), `${taskId}.json`);
  if (!fs.existsSync(filePath)) return false;

  try {
    const schedule = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as ScheduledTask;
    schedule.status = 'cancelled';
    fs.writeFileSync(filePath, JSON.stringify(schedule, null, 2), 'utf-8');
    return true;
  } catch {
    return false;
  }
}

/**
 * Get all due schedules (executeAt <= now and status pending).
 * Marks returned tasks as 'executed' to prevent re-processing.
 */
export function getDueSchedules(workspace: WorkspacePaths): ScheduledTask[] {
  const dir = schedulesDir(workspace);
  if (!fs.existsSync(dir)) return [];

  const now = new Date();
  const due: ScheduledTask[] = [];

  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    try {
      const schedule = JSON.parse(
        fs.readFileSync(path.join(dir, file), 'utf-8'),
      ) as ScheduledTask;

      if (schedule.status === 'pending' && new Date(schedule.executeAt) <= now) {
        // Mark as executed
        schedule.status = 'executed';
        fs.writeFileSync(path.join(dir, file), JSON.stringify(schedule, null, 2), 'utf-8');
        due.push(schedule);
      }
    } catch {
      // Skip corrupted files
    }
  }

  return due;
}

/**
 * List all schedules, optionally filtered by status.
 */
export function listSchedules(
  workspace: WorkspacePaths,
  status?: ScheduledTask['status'],
): ScheduledTask[] {
  const dir = schedulesDir(workspace);
  if (!fs.existsSync(dir)) return [];

  const schedules: ScheduledTask[] = [];
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    try {
      const schedule = JSON.parse(
        fs.readFileSync(path.join(dir, file), 'utf-8'),
      ) as ScheduledTask;
      if (!status || schedule.status === status) {
        schedules.push(schedule);
      }
    } catch {
      // Skip corrupted files
    }
  }

  return schedules.sort(
    (a, b) => new Date(a.executeAt).getTime() - new Date(b.executeAt).getTime(),
  );
}

// ── Queue Management Functions ──────────────────────────────────────────────

/**
 * Enqueue a task for processing.
 * Creates a queue item file in .SEAP/queue/.
 */
export function enqueueTask(
  workspace: WorkspacePaths,
  taskId: string,
  objective: string,
  priority: QueueItem['priority'] = 'normal',
): boolean {
  const dir = queueDir(workspace);
  ensureDir(dir);

  const item: QueueItem = {
    taskId,
    enqueuedAt: new Date().toISOString(),
    priority,
    objective,
    status: 'queued',
  };

  try {
    fs.writeFileSync(
      path.join(dir, `${taskId}.json`),
      JSON.stringify(item, null, 2),
      'utf-8',
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Dequeue the next item for processing.
 * Returns the highest-priority queued item and marks it 'processing'.
 */
export function dequeueNext(workspace: WorkspacePaths): QueueItem | null {
  const dir = queueDir(workspace);
  if (!fs.existsSync(dir)) return null;

  const queued: QueueItem[] = [];
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    try {
      const item = JSON.parse(
        fs.readFileSync(path.join(dir, file), 'utf-8'),
      ) as QueueItem;
      if (item.status === 'queued') {
        queued.push(item);
      }
    } catch {
      // Skip corrupted files
    }
  }

  if (queued.length === 0) return null;

  // Sort by priority (high first), then by enqueue time
  const priorityOrder: Record<QueueItem['priority'], number> = {
    high: 0,
    normal: 1,
    low: 2,
  };

  queued.sort((a, b) => {
    const pa = priorityOrder[a.priority] - priorityOrder[b.priority];
    if (pa !== 0) return pa;
    return new Date(a.enqueuedAt).getTime() - new Date(b.enqueuedAt).getTime();
  });

  const next = queued[0];
  next.status = 'processing';

  try {
    fs.writeFileSync(
      path.join(dir, `${next.taskId}.json`),
      JSON.stringify(next, null, 2),
      'utf-8',
    );
    return next;
  } catch {
    return null;
  }
}

/**
 * Mark a queue item as completed or failed.
 */
export function updateQueueItem(
  workspace: WorkspacePaths,
  taskId: string,
  status: QueueItem['status'],
): boolean {
  const filePath = path.join(queueDir(workspace), `${taskId}.json`);
  if (!fs.existsSync(filePath)) return false;

  try {
    const item = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as QueueItem;
    item.status = status;
    fs.writeFileSync(filePath, JSON.stringify(item, null, 2), 'utf-8');
    return true;
  } catch {
    return false;
  }
}

/**
 * Get the current queue status with counts.
 */
export function getQueueStatus(workspace: WorkspacePaths): QueueStatus {
  const dir = queueDir(workspace);
  if (!fs.existsSync(dir)) {
    return { totalQueued: 0, processing: 0, completed: 0, failed: 0, nextDue: null };
  }

  let totalQueued = 0;
  let processing = 0;
  let completed = 0;
  let failed = 0;
  let earliestEnqueued: string | null = null;

  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    try {
      const item = JSON.parse(
        fs.readFileSync(path.join(dir, file), 'utf-8'),
      ) as QueueItem;
      switch (item.status) {
        case 'queued': totalQueued++; break;
        case 'processing': processing++; break;
        case 'completed': completed++; break;
        case 'failed': failed++; break;
      }
      if (item.status === 'queued') {
        if (!earliestEnqueued || item.enqueuedAt < earliestEnqueued) {
          earliestEnqueued = item.enqueuedAt;
        }
      }
    } catch {
      // Skip corrupted files
    }
  }

  return { totalQueued, processing, completed, failed, nextDue: earliestEnqueued };
}

/**
 * Process the queue: dequeue and return the next item to process.
 * Does NOT execute the task — returns the item for the caller to process.
 */
export function processQueue(workspace: WorkspacePaths): QueueItem | null {
  return dequeueNext(workspace);
}

// ── Cron/Timer Functions ────────────────────────────────────────────────────

/**
 * Register a recurring cron entry.
 * Simplified cron: "every N minutes" or "every N hours".
 */
export function registerCron(
  workspace: WorkspacePaths,
  id: string,
  expression: string,
  taskObjective: string,
): boolean {
  const dir = cronDir(workspace);
  ensureDir(dir);

  const entry: CronEntry = {
    id,
    expression,
    taskObjective,
    enabled: true,
    lastFired: null,
  };

  try {
    fs.writeFileSync(
      path.join(dir, `${id}.json`),
      JSON.stringify(entry, null, 2),
      'utf-8',
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Get all due cron entries based on their expression.
 * Returns entries that are enabled and whose interval has elapsed.
 */
export function getDueCronEntries(
  workspace: WorkspacePaths,
): CronEntry[] {
  const dir = cronDir(workspace);
  if (!fs.existsSync(dir)) return [];

  const now = Date.now();
  const due: CronEntry[] = [];

  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    try {
      const entry = JSON.parse(
        fs.readFileSync(path.join(dir, file), 'utf-8'),
      ) as CronEntry;

      if (!entry.enabled) continue;

      const lastFired = entry.lastFired ? new Date(entry.lastFired).getTime() : 0;
      const intervalMs = parseCronExpression(entry.expression);
      if (intervalMs === null) continue;

      if (now - lastFired >= intervalMs) {
        due.push(entry);
      }
    } catch {
      // Skip corrupted files
    }
  }

  return due;
}

/**
 * Mark a cron entry as fired (update lastFired to now).
 */
export function markCronFired(
  workspace: WorkspacePaths,
  id: string,
): boolean {
  const filePath = path.join(cronDir(workspace), `${id}.json`);
  if (!fs.existsSync(filePath)) return false;

  try {
    const entry = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as CronEntry;
    entry.lastFired = new Date().toISOString();
    fs.writeFileSync(filePath, JSON.stringify(entry, null, 2), 'utf-8');
    return true;
  } catch {
    return false;
  }
}

/**
 * Parse a simplified cron expression into milliseconds.
 * Supports: "every N minutes", "every N hours", "every N seconds".
 * Returns null for unparseable expressions.
 */
export function parseCronExpression(expression: string): number | null {
  const lower = expression.toLowerCase().trim();
  const minuteMatch = lower.match(/^every\s+(\d+)\s+minutes?$/);
  if (minuteMatch) return parseInt(minuteMatch[1], 10) * 60 * 1000;

  const hourMatch = lower.match(/^every\s+(\d+)\s+hours?$/);
  if (hourMatch) return parseInt(hourMatch[1], 10) * 60 * 60 * 1000;

  const secondMatch = lower.match(/^every\s+(\d+)\s+seconds?$/);
  if (secondMatch) return parseInt(secondMatch[1], 10) * 1000;

  return null;
}
