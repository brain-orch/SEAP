/**
 * SEAP Watchdog (CHRONOS) — Test Suite
 *
 * Tests for the watchdog monitoring and auto-recovery system.
 * Each test uses a temporary workspace to avoid file system pollution.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import {
  createTask,
  saveTask,
  loadTask,
  transitionTask,
} from '../core/task-lifecycle.js';
import type { Task, PlanObject } from '../core/task-lifecycle.js';
import {
  isStuck,
  autoRetry,
  runWatchdog,
} from '../core/watchdog.js';
import type { WatchdogConfig } from '../core/watchdog.js';

// ── Test Helpers ──────────────────────────────────────────────────────────

let tmpDir: string;
let workspace: WorkspacePaths;

/** Minimal valid plan for test tasks. */
const TEST_PLAN: PlanObject = {
  session_id: 'test-session',
  status: 'DRAFT',
  objective: 'Test objective',
  target_files: [],
  required_agents: ['Cyclops'],
};

/** Create a task and save it to the workspace. */
function createSavedTask(overrides?: Partial<Task>): Task {
  let task = createTask(TEST_PLAN);
  if (overrides) {
    task = { ...task, ...overrides };
    // Also merge state if provided
    if (overrides.state) {
      task.state = { ...task.state, ...overrides.state };
    }
  }
  saveTask(workspace, task);
  return task;
}

/** Set a task's updatedAt to a specific time and re-save. */
function setUpdatedAt(task: Task, date: Date): Task {
  task.updatedAt = date.toISOString();
  task.state.phase = task.status;
  saveTask(workspace, task);
  return task;
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-watchdog-'));
  workspace = initWorkspace(tmpDir);
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// ── isStuck Tests ─────────────────────────────────────────────────────────

describe('isStuck', () => {
  it('returns true for CREATED task older than maxMinutes', () => {
    const task = createSavedTask({ status: 'CREATED' });
    const now = new Date('2026-07-17T12:00:00Z');
    // Set updatedAt to 90 minutes ago
    const oldDate = new Date(now.getTime() - 90 * 60 * 1000);
    task.updatedAt = oldDate.toISOString();

    expect(isStuck(task, now, 60)).toBe(true);
  });

  it('returns false for CREATED task younger than maxMinutes', () => {
    const task = createSavedTask({ status: 'CREATED' });
    const now = new Date('2026-07-17T12:00:00Z');
    // Set updatedAt to 5 minutes ago
    const recentDate = new Date(now.getTime() - 5 * 60 * 1000);
    task.updatedAt = recentDate.toISOString();

    expect(isStuck(task, now, 60)).toBe(false);
  });

  it('returns false for ARCHIVED tasks (terminal state)', () => {
    const task = createSavedTask({ status: 'CREATED' });
    // Transition to ARCHIVED
    let archived = transitionTask(task, 'INDEXING', 'test');
    archived = transitionTask(archived, 'PLANNING', 'test');
    archived = transitionTask(archived, 'WAITING_FOR_APPROVAL', 'test');
    archived = transitionTask(archived, 'EXECUTING', 'test');
    archived = transitionTask(archived, 'ARCHIVED', 'test');
    saveTask(workspace, archived);

    // Set updatedAt far in the past
    const oldDate = new Date('2020-01-01T00:00:00Z');
    archived.updatedAt = oldDate.toISOString();

    const now = new Date('2026-07-17T12:00:00Z');
    expect(isStuck(archived, now, 60)).toBe(false);
  });

  it('returns false for FAILED tasks (terminal state)', () => {
    const task = createSavedTask({ status: 'CREATED' });
    let failed = transitionTask(task, 'INDEXING', 'test');
    failed = transitionTask(failed, 'PLANNING', 'test');
    failed = transitionTask(failed, 'WAITING_FOR_APPROVAL', 'test');
    failed = transitionTask(failed, 'EXECUTING', 'test');
    failed = transitionTask(failed, 'FAILED', 'test');
    saveTask(workspace, failed);

    // Set updatedAt far in the past
    failed.updatedAt = new Date('2020-01-01T00:00:00Z').toISOString();

    const now = new Date('2026-07-17T12:00:00Z');
    expect(isStuck(failed, now, 60)).toBe(false);
  });

  it('returns false for CANCELLED tasks (terminal state)', () => {
    const task = createSavedTask({ status: 'CREATED' });
    let cancelled = transitionTask(task, 'INDEXING', 'test');
    cancelled = transitionTask(cancelled, 'PLANNING', 'test');
    cancelled = transitionTask(cancelled, 'FAILED', 'test');
    cancelled = transitionTask(cancelled, 'CANCELLED', 'test');
    saveTask(workspace, cancelled);

    cancelled.updatedAt = new Date('2020-01-01T00:00:00Z').toISOString();

    const now = new Date('2026-07-17T12:00:00Z');
    expect(isStuck(cancelled, now, 60)).toBe(false);
  });

  it('returns true for WAITING_FOR_APPROVAL for 2 hours (needs human)', () => {
    const task = createSavedTask({ status: 'CREATED' });
    let wfa = transitionTask(task, 'INDEXING', 'test');
    wfa = transitionTask(wfa, 'PLANNING', 'test');
    wfa = transitionTask(wfa, 'WAITING_FOR_APPROVAL', 'test');
    saveTask(workspace, wfa);

    // Set updatedAt to 120 minutes ago
    const now = new Date('2026-07-17T12:00:00Z');
    wfa.updatedAt = new Date(now.getTime() - 120 * 60 * 1000).toISOString();

    expect(isStuck(wfa, now, 60)).toBe(true);
  });

  it('returns true for EXECUTING task older than maxMinutes', () => {
    const task = createSavedTask({ status: 'CREATED' });
    let exec = transitionTask(task, 'INDEXING', 'test');
    exec = transitionTask(exec, 'PLANNING', 'test');
    exec = transitionTask(exec, 'WAITING_FOR_APPROVAL', 'test');
    exec = transitionTask(exec, 'EXECUTING', 'test');
    saveTask(workspace, exec);

    const now = new Date('2026-07-17T12:00:00Z');
    exec.updatedAt = new Date(now.getTime() - 90 * 60 * 1000).toISOString();

    expect(isStuck(exec, now, 60)).toBe(true);
  });
});

// ── autoRetry Tests ───────────────────────────────────────────────────────

describe('autoRetry', () => {
  it('retries FAILED task with 0 iterations → transitions to PLANNING', () => {
    // Create a task and transition to FAILED with iteration_count=0
    const task = createSavedTask({ status: 'CREATED' });
    let failed = transitionTask(task, 'INDEXING', 'test');
    failed = transitionTask(failed, 'PLANNING', 'test');
    failed = transitionTask(failed, 'WAITING_FOR_APPROVAL', 'test');
    failed = transitionTask(failed, 'EXECUTING', 'test');
    failed = transitionTask(failed, 'FAILED', 'test');
    // Reset iteration_count to 0 for test clarity
    failed.state.iteration_count = 0;
    saveTask(workspace, failed);

    const result = autoRetry(workspace, failed);

    expect(result).not.toBeNull();
    expect(result!.status).toBe('PLANNING');
    expect(result!.state.iteration_count).toBe(0); // iteration_count not incremented on PLANNING transition
  });

  it('does not retry FAILED task when maxRetries exceeded', () => {
    const task = createSavedTask({ status: 'CREATED' });
    let failed = transitionTask(task, 'INDEXING', 'test');
    failed = transitionTask(failed, 'PLANNING', 'test');
    failed = transitionTask(failed, 'WAITING_FOR_APPROVAL', 'test');
    failed = transitionTask(failed, 'EXECUTING', 'test');
    failed = transitionTask(failed, 'FAILED', 'test');
    // Set iteration_count to maxRetries
    failed.state.iteration_count = 3;
    saveTask(workspace, failed);

    const config: WatchdogConfig = { maxStuckMinutes: 60, maxRetries: 3 };
    const result = autoRetry(workspace, failed, config);

    expect(result).toBeNull();
  });

  it('does not retry non-FAILED tasks', () => {
    const task = createSavedTask({ status: 'CREATED' });

    const result = autoRetry(workspace, task);

    expect(result).toBeNull();
  });

  it('retries at exact max boundary (iteration_count = maxRetries - 1)', () => {
    const task = createSavedTask({ status: 'CREATED' });
    let failed = transitionTask(task, 'INDEXING', 'test');
    failed = transitionTask(failed, 'PLANNING', 'test');
    failed = transitionTask(failed, 'WAITING_FOR_APPROVAL', 'test');
    failed = transitionTask(failed, 'EXECUTING', 'test');
    failed = transitionTask(failed, 'FAILED', 'test');
    failed.state.iteration_count = 2; // maxRetries=3, so 2 < 3 → should retry
    saveTask(workspace, failed);

    const config: WatchdogConfig = { maxStuckMinutes: 60, maxRetries: 3 };
    const result = autoRetry(workspace, failed, config);

    expect(result).not.toBeNull();
    expect(result!.status).toBe('PLANNING');
  });

  it('does NOT retry at exact max boundary (iteration_count = maxRetries)', () => {
    const task = createSavedTask({ status: 'CREATED' });
    let failed = transitionTask(task, 'INDEXING', 'test');
    failed = transitionTask(failed, 'PLANNING', 'test');
    failed = transitionTask(failed, 'WAITING_FOR_APPROVAL', 'test');
    failed = transitionTask(failed, 'EXECUTING', 'test');
    failed = transitionTask(failed, 'FAILED', 'test');
    failed.state.iteration_count = 3; // exactly maxRetries → should NOT retry
    saveTask(workspace, failed);

    const config: WatchdogConfig = { maxStuckMinutes: 60, maxRetries: 3 };
    const result = autoRetry(workspace, failed, config);

    expect(result).toBeNull();
  });
});

// ── runWatchdog Tests ─────────────────────────────────────────────────────

describe('runWatchdog', () => {
  it('returns empty report on healthy workspace (no tasks)', () => {
    const report = runWatchdog(workspace);

    expect(report.tasksStuck).toHaveLength(0);
    expect(report.tasksAutoRetried).toHaveLength(0);
    expect(report.tasksTimedOut).toHaveLength(0);
    expect(report.errors).toHaveLength(0);
    expect(report.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('returns empty report when all tasks are healthy', () => {
    // Create a recent CREATED task (not stuck)
    createSavedTask({ status: 'CREATED' });

    const report = runWatchdog(workspace);

    expect(report.tasksStuck).toHaveLength(0);
    expect(report.tasksAutoRetried).toHaveLength(0);
    expect(report.tasksTimedOut).toHaveLength(0);
    expect(report.errors).toHaveLength(0);
  });

  it('detects stuck CREATED task and auto-retries FAILED task', () => {
    // Create a stuck CREATED task (updated 90 min ago)
    const stuckTask = createSavedTask({ status: 'CREATED' });
    setUpdatedAt(stuckTask, new Date(Date.now() - 90 * 60 * 1000));

    // Create a FAILED task with 0 iterations
    const failedTask = createSavedTask({ status: 'CREATED' });
    let failed = transitionTask(failedTask, 'INDEXING', 'test');
    failed = transitionTask(failed, 'PLANNING', 'test');
    failed = transitionTask(failed, 'WAITING_FOR_APPROVAL', 'test');
    failed = transitionTask(failed, 'EXECUTING', 'test');
    failed = transitionTask(failed, 'FAILED', 'test');
    failed.state.iteration_count = 0;
    saveTask(workspace, failed);

    const report = runWatchdog(workspace);

    expect(report.tasksStuck).toContain(stuckTask.id);
    expect(report.tasksAutoRetried).toContain(failed.id);
    expect(report.actionsTaken.length).toBeGreaterThanOrEqual(2);
  });

  it('times out EXECUTING task that exceeded maxStuckMinutes', () => {
    // Create an EXECUTING task updated 90 min ago
    const task = createSavedTask({ status: 'CREATED' });
    let exec = transitionTask(task, 'INDEXING', 'test');
    exec = transitionTask(exec, 'PLANNING', 'test');
    exec = transitionTask(exec, 'WAITING_FOR_APPROVAL', 'test');
    exec = transitionTask(exec, 'EXECUTING', 'test');
    saveTask(workspace, exec);
    setUpdatedAt(exec, new Date(Date.now() - 90 * 60 * 1000));

    const report = runWatchdog(workspace);

    expect(report.tasksTimedOut).toContain(exec.id);
    expect(report.actionsTaken.some((a) => a.includes('Timed out'))).toBe(true);

    // Verify task is now FAILED (loadTask imported at top of file)
    const updated = loadTask(workspace, exec.id);
    expect(updated).not.toBeNull();
    expect(updated!.status).toBe('FAILED');
  });

  it('does not timeout EXECUTING task within maxStuckMinutes', () => {
    // Create an EXECUTING task updated 30 min ago (within 60 min limit)
    const task = createSavedTask({ status: 'CREATED' });
    let exec = transitionTask(task, 'INDEXING', 'test');
    exec = transitionTask(exec, 'PLANNING', 'test');
    exec = transitionTask(exec, 'WAITING_FOR_APPROVAL', 'test');
    exec = transitionTask(exec, 'EXECUTING', 'test');
    saveTask(workspace, exec);
    setUpdatedAt(exec, new Date(Date.now() - 30 * 60 * 1000));

    const report = runWatchdog(workspace);

    expect(report.tasksTimedOut).toHaveLength(0);
    expect(report.tasksStuck).toHaveLength(0);
  });

  it('uses custom config when provided', () => {
    // Create a CREATED task updated 15 min ago
    const task = createSavedTask({ status: 'CREATED' });
    setUpdatedAt(task, new Date(Date.now() - 15 * 60 * 1000));

    // With default config (60 min), not stuck
    const report1 = runWatchdog(workspace);
    expect(report1.tasksStuck).toHaveLength(0);

    // With custom config (10 min), should be stuck
    const report2 = runWatchdog(workspace, { maxStuckMinutes: 10, maxRetries: 3 });
    expect(report2.tasksStuck).toContain(task.id);
  });

  it('does not retry FAILED task when maxRetries exceeded in full run', () => {
    const task = createSavedTask({ status: 'CREATED' });
    let failed = transitionTask(task, 'INDEXING', 'test');
    failed = transitionTask(failed, 'PLANNING', 'test');
    failed = transitionTask(failed, 'WAITING_FOR_APPROVAL', 'test');
    failed = transitionTask(failed, 'EXECUTING', 'test');
    failed = transitionTask(failed, 'FAILED', 'test');
    failed.state.iteration_count = 5; // well over maxRetries=3
    saveTask(workspace, failed);

    const report = runWatchdog(workspace);

    expect(report.tasksAutoRetried).toHaveLength(0);
  });
});

// ── Edge Cases ────────────────────────────────────────────────────────────

describe('Edge Cases', () => {
  it('WAITING_FOR_APPROVAL for 2 hours is detected as stuck', () => {
    const task = createSavedTask({ status: 'CREATED' });
    let wfa = transitionTask(task, 'INDEXING', 'test');
    wfa = transitionTask(wfa, 'PLANNING', 'test');
    wfa = transitionTask(wfa, 'WAITING_FOR_APPROVAL', 'test');
    saveTask(workspace, wfa);
    setUpdatedAt(wfa, new Date(Date.now() - 120 * 60 * 1000));

    const report = runWatchdog(workspace);

    expect(report.tasksStuck).toContain(wfa.id);
  });

  it('CREATED for 5 minutes is NOT stuck', () => {
    const task = createSavedTask({ status: 'CREATED' });
    setUpdatedAt(task, new Date(Date.now() - 5 * 60 * 1000));

    const report = runWatchdog(workspace);

    expect(report.tasksStuck).toHaveLength(0);
  });

  it('retry at exact max boundary (iteration_count = maxRetries - 1) works', () => {
    const task = createSavedTask({ status: 'CREATED' });
    let failed = transitionTask(task, 'INDEXING', 'test');
    failed = transitionTask(failed, 'PLANNING', 'test');
    failed = transitionTask(failed, 'WAITING_FOR_APPROVAL', 'test');
    failed = transitionTask(failed, 'EXECUTING', 'test');
    failed = transitionTask(failed, 'FAILED', 'test');
    failed.state.iteration_count = 2; // maxRetries=3, so 2 < 3 → should retry
    saveTask(workspace, failed);

    const report = runWatchdog(workspace, { maxStuckMinutes: 60, maxRetries: 3 });

    expect(report.tasksAutoRetried).toContain(failed.id);
  });

  it('retry at exact max boundary (iteration_count = maxRetries) does NOT work', () => {
    const task = createSavedTask({ status: 'CREATED' });
    let failed = transitionTask(task, 'INDEXING', 'test');
    failed = transitionTask(failed, 'PLANNING', 'test');
    failed = transitionTask(failed, 'WAITING_FOR_APPROVAL', 'test');
    failed = transitionTask(failed, 'EXECUTING', 'test');
    failed = transitionTask(failed, 'FAILED', 'test');
    failed.state.iteration_count = 3; // exactly maxRetries → should NOT retry
    saveTask(workspace, failed);

    const report = runWatchdog(workspace, { maxStuckMinutes: 60, maxRetries: 3 });

    expect(report.tasksAutoRetried).toHaveLength(0);
  });

  it('empty workspace returns empty report with no errors', () => {
    const report = runWatchdog(workspace);

    expect(report.tasksStuck).toHaveLength(0);
    expect(report.tasksAutoRetried).toHaveLength(0);
    expect(report.tasksTimedOut).toHaveLength(0);
    expect(report.errors).toHaveLength(0);
  });
});
