/**
 * SELENE Observability Module — Test Suite
 *
 * Tests for system metrics collection, workspace health checks,
 * and task event retrieval. Each test uses a temporary workspace
 * to avoid file system pollution.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import { initRegistry, resetRegistry } from '../core/agent-registry.js';
import { createTask, saveTask, transitionTask } from '../core/task-lifecycle.js';
import type { PlanObject } from '../core/task-lifecycle.js';
import { logEvent } from '../core/message-bus.js';
import { collectMetrics, checkHealth, getTaskEvents } from '../core/selene.js';

// ── Test Helpers ──────────────────────────────────────────────────────────

let tmpDir: string;
let workspace: WorkspacePaths;

/** Create a minimal valid PlanObject for tests. */
function makePlan(overrides: Partial<PlanObject> = {}): PlanObject {
  return {
    session_id: 'test-session',
    status: 'DRAFT',
    objective: 'Test objective',
    target_files: [],
    required_agents: [],
    ...overrides,
  };
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-selene-'));
  workspace = initWorkspace(tmpDir);
  initRegistry(workspace);
});

afterEach(() => {
  resetRegistry();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// ── Tests ─────────────────────────────────────────────────────────────────

describe('collectMetrics', () => {
  // ── Happy: mixed tasks → correct counts ───────────────────────────────

  it('returns correct counts with mixed task statuses', () => {
    // Create 3 tasks: 1 CREATED, 1 ARCHIVED, 1 FAILED
    const task1 = createTask(makePlan());
    saveTask(workspace, task1);

    const task2 = createTask(makePlan({ session_id: 's2' }));
    const archived = transitionTask(task2, 'INDEXING', 'test');
    const archived2 = transitionTask(archived, 'PLANNING', 'test');
    const archived3 = transitionTask(archived2, 'WAITING_FOR_APPROVAL', 'test');
    const archived4 = transitionTask(archived3, 'EXECUTING', 'test');
    const archived5 = transitionTask(archived4, 'ARCHIVED', 'test');
    saveTask(workspace, archived5);

    const task3 = createTask(makePlan({ session_id: 's3' }));
    const failed1 = transitionTask(task3, 'INDEXING', 'test');
    const failed2 = transitionTask(failed1, 'FAILED', 'test');
    saveTask(workspace, failed2);

    // Add events for task1
    logEvent(workspace, task1.id, 'TASK_CREATED');
    logEvent(workspace, task1.id, 'INDEXING');

    const metrics = collectMetrics(workspace);

    expect(metrics.totalTasks).toBe(3);
    expect(metrics.tasksByStatus['CREATED']).toBe(1);
    expect(metrics.tasksByStatus['ARCHIVED']).toBe(1);
    expect(metrics.tasksByStatus['FAILED']).toBe(1);
    expect(metrics.tasksCreatedToday).toBe(3); // all created today
    expect(metrics.tasksArchivedToday).toBe(1);
    expect(metrics.tasksFailedToday).toBe(1);
    expect(metrics.totalEvents).toBe(2);
    expect(metrics.errorRate).toBe(50); // 1 FAILED / (1 FAILED + 1 ARCHIVED) * 100
    expect(metrics.collectedAt).toBeTruthy();
  });

  // ── Edge: empty workspace → metrics all zeros ─────────────────────────

  it('returns all zeros for empty workspace', () => {
    const metrics = collectMetrics(workspace);

    expect(metrics.totalTasks).toBe(0);
    expect(metrics.tasksByStatus).toEqual({});
    expect(metrics.tasksCreatedToday).toBe(0);
    expect(metrics.tasksArchivedToday).toBe(0);
    expect(metrics.tasksFailedToday).toBe(0);
    expect(metrics.totalMessagesSent).toBe(0);
    expect(metrics.totalEvents).toBe(0);
    expect(metrics.errorRate).toBe(0);
  });

  // ── Edge: error rate 0% when no terminal tasks ────────────────────────

  it('returns 0% error rate when only non-terminal tasks exist', () => {
    const task = createTask(makePlan());
    saveTask(workspace, task);

    const metrics = collectMetrics(workspace);

    expect(metrics.totalTasks).toBe(1);
    expect(metrics.errorRate).toBe(0);
  });
});

describe('checkHealth', () => {
  // ── Happy: healthy workspace → healthy=true ───────────────────────────

  it('returns healthy=true on a valid workspace with all cards', () => {
    const health = checkHealth(workspace);

    expect(health.healthy).toBe(true);
    expect(health.workspaceExists).toBe(true);
    expect(health.registryComplete).toBe(true);
    expect(health.taskFilesValid).toBe(0);
    expect(health.corruptedFiles).toHaveLength(0);
    expect(health.eventQueueFiles).toBe(0);
    expect(health.lockStale).toBe(false);
    expect(health.issues).toHaveLength(0);
  });

  // ── Failure: missing agent cards → healthy=false ──────────────────────

  it('returns healthy=false when agent cards are missing', () => {
    // Remove 2 agent card files
    const odinCard = path.join(workspace.agentCards, 'odin.card.json');
    const heimdallCard = path.join(workspace.agentCards, 'heimdall.card.json');
    fs.rmSync(odinCard);
    fs.rmSync(heimdallCard);

    const health = checkHealth(workspace);

    expect(health.healthy).toBe(false);
    expect(health.registryComplete).toBe(false);
    expect(health.issues.length).toBeGreaterThanOrEqual(2);

    const errorIssues = health.issues.filter((i) => i.severity === 'error');
    expect(errorIssues.some((i) => i.message.includes('odin.card.json'))).toBe(true);
    expect(errorIssues.some((i) => i.message.includes('heimdall.card.json'))).toBe(true);
  });

  // ── Failure: corrupted task file → corruptedFiles includes it ─────────

  it('detects corrupted task files', () => {
    // Write a corrupted task file
    const corruptedPath = path.join(workspace.tasks, 'SEAP-bad-task.json');
    fs.writeFileSync(corruptedPath, '{ not valid json !!!', 'utf-8');

    const health = checkHealth(workspace);

    expect(health.healthy).toBe(false);
    expect(health.corruptedFiles).toContain('SEAP-bad-task.json');
    expect(health.taskFilesValid).toBe(0);

    const corruptedIssue = health.issues.find(
      (i) => i.message.includes('Corrupted task file'),
    );
    expect(corruptedIssue).toBeDefined();
    expect(corruptedIssue!.severity).toBe('error');
  });

  // ── Failure: stale lock → lockStale=true ──────────────────────────────

  it('detects stale lock file', () => {
    // Create a lock file with old mtime
    const lockPath = path.join(workspace.root, '.lock');
    fs.writeFileSync(lockPath, 'lock', 'utf-8');

    // Backdate the lock file by 10 minutes
    const oldTime = new Date(Date.now() - 10 * 60 * 1000);
    fs.utimesSync(lockPath, oldTime, oldTime);

    const health = checkHealth(workspace);

    expect(health.lockStale).toBe(true);
    expect(health.healthy).toBe(false);

    const staleIssue = health.issues.find(
      (i) => i.message.includes('stale'),
    );
    expect(staleIssue).toBeDefined();
    expect(staleIssue!.severity).toBe('warning');
  });

  // ── Edge: fresh lock file → lockStale=false ───────────────────────────

  it('does not flag a fresh lock file as stale', () => {
    const lockPath = path.join(workspace.root, '.lock');
    fs.writeFileSync(lockPath, 'lock', 'utf-8');

    const health = checkHealth(workspace);

    expect(health.lockStale).toBe(false);
  });

  // ── Edge: no lock file → lockStale=false ──────────────────────────────

  it('reports lockStale=false when no lock file exists', () => {
    const health = checkHealth(workspace);

    expect(health.lockStale).toBe(false);
  });

  // ── Edge: valid + corrupted task files mixed ──────────────────────────

  it('counts valid tasks and lists corrupted ones', () => {
    // Create a valid task
    const task = createTask(makePlan());
    saveTask(workspace, task);

    // Write a corrupted task file
    const corruptedPath = path.join(workspace.tasks, 'SEAP-corrupted.json');
    fs.writeFileSync(corruptedPath, '}{invalid', 'utf-8');

    // Write a non-JSON file (should be ignored)
    const txtPath = path.join(workspace.tasks, 'readme.txt');
    fs.writeFileSync(txtPath, 'not a task', 'utf-8');

    const health = checkHealth(workspace);

    expect(health.taskFilesValid).toBe(1);
    expect(health.corruptedFiles).toContain('SEAP-corrupted.json');
    expect(health.corruptedFiles).not.toContain('readme.txt');
  });
});

describe('getTaskEvents', () => {
  // ── Happy: getTaskEvents → correct sequence ───────────────────────────

  it('returns events in correct order for a task', () => {
    const task = createTask(makePlan());
    saveTask(workspace, task);

    logEvent(workspace, task.id, 'TASK_CREATED');
    logEvent(workspace, task.id, 'INDEXING');
    logEvent(workspace, task.id, 'PLANNING');

    const events = getTaskEvents(workspace, task.id);

    expect(events).toEqual(['TASK_CREATED', 'INDEXING', 'PLANNING']);
  });

  // ── Edge: no events → empty array ─────────────────────────────────────

  it('returns empty array when no events exist', () => {
    const events = getTaskEvents(workspace, 'SEAP-nonexistent-000');
    expect(events).toEqual([]);
  });
});
