/**
 * SEAP HITL Safety Gate — Test Suite
 *
 * Tests for the Human-in-the-Loop approval gate.
 * Each test uses a temporary workspace to avoid file system pollution.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace, SEAPError } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import {
  createTask,
  transitionTask,
  saveTask,
} from '../core/task-lifecycle.js';
import type { PlanObject } from '../core/task-lifecycle.js';
import {
  getPendingApprovals,
  approveTask,
  rejectTask,
} from '../core/hitl-gate.js';
import { getEvents } from '../core/message-bus.js';

// ── Test Helpers ──────────────────────────────────────────────────────────

let tmpDir: string;
let workspace: WorkspacePaths;

function makePlan(overrides?: Partial<PlanObject>): PlanObject {
  return {
    session_id: 'test-session-001',
    status: 'DRAFT',
    objective: 'Test objective',
    target_files: ['src/index.ts'],
    required_agents: ['Cyclops', 'Talos'],
    ...overrides,
  };
}

/**
 * Create a task and advance it to WAITING_FOR_APPROVAL status.
 */
function createWaitingTask(): string {
  const plan = makePlan();
  let task = createTask(plan);

  // CREATED → INDEXING → PLANNING → WAITING_FOR_APPROVAL
  task = transitionTask(task, 'INDEXING', 'Indexing started');
  task = transitionTask(task, 'PLANNING', 'Planning started');
  task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'Awaiting approval');

  saveTask(workspace, task);
  return task.id;
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-test-'));
  workspace = initWorkspace(tmpDir);
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// ── Tests ─────────────────────────────────────────────────────────────────

describe('getPendingApprovals', () => {
  it('returns only WAITING_FOR_APPROVAL tasks', () => {
    // Create tasks in different statuses
    const plan1 = makePlan();
    let task1 = createTask(plan1);
    task1 = transitionTask(task1, 'INDEXING', 'Indexing');
    task1 = transitionTask(task1, 'PLANNING', 'Planning');
    task1 = transitionTask(task1, 'WAITING_FOR_APPROVAL', 'Awaiting');
    saveTask(workspace, task1);

    const plan2 = makePlan({ session_id: 'test-session-002' });
    let task2 = createTask(plan2);
    task2 = transitionTask(task2, 'INDEXING', 'Indexing');
    saveTask(workspace, task2); // Stays at INDEXING

    const plan3 = makePlan({ session_id: 'test-session-003' });
    const task3 = createTask(plan3); // Stays at CREATED
    saveTask(workspace, task3);

    const requests = getPendingApprovals(workspace);

    expect(requests).toHaveLength(1);
    expect(requests[0].taskId).toBe(task1.id);
  });

  it('returns empty array when no tasks are waiting', () => {
    const requests = getPendingApprovals(workspace);
    expect(requests).toEqual([]);
  });

  it('returns plan details and waiting duration', () => {
    const waitingId = createWaitingTask();

    const requests = getPendingApprovals(workspace);

    expect(requests).toHaveLength(1);
    expect(requests[0].taskId).toBe(waitingId);
    expect(requests[0].plan).toBeDefined();
    expect(requests[0].plan.objective).toBe('Test objective');
    expect(requests[0].state.phase).toBe('WAITING_FOR_APPROVAL');
    expect(requests[0].submittedAt).toBeTruthy();
    expect(requests[0].waitingDuration).toBeGreaterThanOrEqual(0);
  });

  it('returns all multiple pending approvals', () => {
    // Create 3 waiting tasks
    const waitingIds: string[] = [];
    for (let i = 0; i < 3; i++) {
      const plan = makePlan({ session_id: `session-${i}` });
      let task = createTask(plan);
      task = transitionTask(task, 'INDEXING', 'Indexing');
      task = transitionTask(task, 'PLANNING', 'Planning');
      task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'Awaiting');
      saveTask(workspace, task);
      waitingIds.push(task.id);
    }

    const requests = getPendingApprovals(workspace);

    expect(requests).toHaveLength(3);
    const returnedIds = requests.map((r) => r.taskId).sort();
    expect(returnedIds).toEqual(waitingIds.sort());
  });
});

describe('approveTask', () => {
  it('transitions WAITING_FOR_APPROVAL → EXECUTING with event logged', () => {
    const waitingId = createWaitingTask();

    const approvedTask = approveTask(workspace, waitingId);

    expect(approvedTask.status).toBe('EXECUTING');
    expect(approvedTask.plan.status).toBe('APPROVED');

    // Verify event logged
    const events = getEvents(workspace, waitingId);
    expect(events).toContain('EXECUTING');

    // Verify task persisted
    const loaded = JSON.parse(
      fs.readFileSync(
        path.join(workspace.tasks, `${waitingId}.json`),
        'utf-8',
      ),
    );
    expect(loaded.status).toBe('EXECUTING');
    expect(loaded.plan.status).toBe('APPROVED');
  });

  it('adds history entry with approval reason', () => {
    const waitingId = createWaitingTask();

    const approvedTask = approveTask(workspace, waitingId);

    const lastHistory = approvedTask.history[approvedTask.history.length - 1];
    expect(lastHistory.fromStatus).toBe('WAITING_FOR_APPROVAL');
    expect(lastHistory.toStatus).toBe('EXECUTING');
    expect(lastHistory.reason).toBe('Approved by HITL gate');
  });

  it('throws TASK_NOT_FOUND for nonexistent task', () => {
    expect(() =>
      approveTask(workspace, 'NONEXISTENT-TASK-123'),
    ).toThrow(SEAPError);
    try {
      approveTask(workspace, 'NONEXISTENT-TASK-123');
    } catch (e) {
      expect((e as SEAPError).code).toBe('TASK_NOT_FOUND');
    }
  });

  it('throws INVALID_TRANSITION for non-WAITING_FOR_APPROVAL task', () => {
    // Create a CREATED task (not waiting)
    const plan = makePlan();
    const task = createTask(plan);
    saveTask(workspace, task);

    expect(() => approveTask(workspace, task.id)).toThrow(SEAPError);
    try {
      approveTask(workspace, task.id);
    } catch (e) {
      expect((e as SEAPError).code).toBe('INVALID_TRANSITION');
    }
  });
});

describe('rejectTask', () => {
  it('transitions WAITING_FOR_APPROVAL → PLANNING with reason in history', () => {
    const waitingId = createWaitingTask();

    const rejectedTask = rejectTask(
      workspace,
      waitingId,
      'Needs more detail',
    );

    expect(rejectedTask.status).toBe('PLANNING');
    expect(rejectedTask.plan.status).toBe('REJECTED');

    // Verify rejection reason in history
    const rejectionEntry = rejectedTask.history.find(
      (h) => h.reason.includes('Rejected by HITL gate'),
    );
    expect(rejectionEntry).toBeDefined();
    expect(rejectionEntry!.reason).toBe('Rejected by HITL gate: Needs more detail');

    // Verify event logged
    const events = getEvents(workspace, waitingId);
    expect(events).toContain('PLANNING');
  });

  it('saves feedback in task history when provided', () => {
    const waitingId = createWaitingTask();

    const rejectedTask = rejectTask(
      workspace,
      waitingId,
      'Needs more detail',
      'Add error handling for edge cases',
    );

    const feedbackEntry = rejectedTask.history.find(
      (h) => h.reason.includes('Feedback:'),
    );
    expect(feedbackEntry).toBeDefined();
    expect(feedbackEntry!.reason).toBe('Feedback: Add error handling for edge cases');
  });

  it('throws TASK_NOT_FOUND for nonexistent task', () => {
    expect(() =>
      rejectTask(workspace, 'NONEXISTENT-TASK-123', 'reason'),
    ).toThrow(SEAPError);
    try {
      rejectTask(workspace, 'NONEXISTENT-TASK-123', 'reason');
    } catch (e) {
      expect((e as SEAPError).code).toBe('TASK_NOT_FOUND');
    }
  });

  it('throws INVALID_TRANSITION for non-WAITING_FOR_APPROVAL task', () => {
    const plan = makePlan();
    const task = createTask(plan);
    saveTask(workspace, task);

    expect(() => rejectTask(workspace, task.id, 'reason')).toThrow(SEAPError);
    try {
      rejectTask(workspace, task.id, 'reason');
    } catch (e) {
      expect((e as SEAPError).code).toBe('INVALID_TRANSITION');
    }
  });

  it('throws VALIDATION_ERROR for empty reason', () => {
    const waitingId = createWaitingTask();

    expect(() => rejectTask(workspace, waitingId, '')).toThrow(SEAPError);
    expect(() => rejectTask(workspace, waitingId, '   ')).toThrow(SEAPError);
    try {
      rejectTask(workspace, waitingId, '');
    } catch (e) {
      expect((e as SEAPError).code).toBe('VALIDATION_ERROR');
    }
  });
});

describe('approve + reject cycle', () => {
  it('reject throws when task is already past WAITING_FOR_APPROVAL', () => {
    const waitingId = createWaitingTask();

    // First approve
    approveTask(workspace, waitingId);

    // Then try to reject — should throw because task is now EXECUTING
    expect(() =>
      rejectTask(workspace, waitingId, 'Too late'),
    ).toThrow(SEAPError);
    try {
      rejectTask(workspace, waitingId, 'Too late');
    } catch (e) {
      expect((e as SEAPError).code).toBe('INVALID_TRANSITION');
    }
  });
});
