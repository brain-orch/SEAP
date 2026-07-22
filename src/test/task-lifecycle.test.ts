/**
 * SEAP Task Lifecycle — Test Suite
 *
 * Tests for the 8-state task lifecycle state machine.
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
  canTransition,
  transitionTask,
  saveTask,
  loadTask,
  listTasks,
  generateTaskId,
} from '../core/task-lifecycle.js';
import type {
  PlanObject,
} from '../core/task-lifecycle.js';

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

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-test-'));
  workspace = initWorkspace(tmpDir);
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// ── Tests ─────────────────────────────────────────────────────────────────

describe('generateTaskId', () => {
  it('returns ID matching SEAP-YYYYMMDD-<slug>-<6chars> format', () => {
    const id = generateTaskId('fix-auth');
    const match = id.match(/^SEAP-\d{8}-fix-auth-[A-Za-z0-9]{6}$/);
    expect(match).not.toBeNull();
  });

  it('generates unique IDs on rapid calls', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 100; i++) {
      ids.add(generateTaskId('test'));
    }
    // With 62^6 possible suffixes, 100 unique is practically guaranteed
    expect(ids.size).toBe(100);
  });
});

describe('createTask', () => {
  it('returns task with CREATED status and valid ID format', () => {
    const task = createTask(makePlan());

    expect(task.status).toBe('CREATED');
    expect(task.id).toMatch(/^SEAP-\d{8}-.+-[A-Za-z0-9]{6}$/);
    expect(task.history).toEqual([]);
    expect(task.plan).toEqual(makePlan());
    expect(task.state.phase).toBe('CREATED');
    expect(task.state.pending_agents).toEqual(['Cyclops', 'Talos']);
    expect(task.state.active_agents).toEqual([]);
    expect(task.state.completed_agents).toEqual([]);
    expect(task.state.iteration_count).toBe(0);
    expect(task.createdAt).toBeTruthy();
    expect(task.updatedAt).toBe(task.createdAt);
  });
});

describe('canTransition', () => {
  it('allows CREATED → INDEXING', () => {
    expect(canTransition('CREATED', 'INDEXING')).toBe(true);
  });

  it('allows CREATED → CANCELLED', () => {
    expect(canTransition('CREATED', 'CANCELLED')).toBe(true);
  });

  it('rejects CREATED → ARCHIVED', () => {
    expect(canTransition('CREATED', 'ARCHIVED')).toBe(false);
  });

  it('rejects ARCHIVED → anything', () => {
    expect(canTransition('ARCHIVED', 'CREATED')).toBe(false);
    expect(canTransition('ARCHIVED', 'INDEXING')).toBe(false);
    expect(canTransition('ARCHIVED', 'PLANNING')).toBe(false);
  });

  it('rejects CANCELLED → anything', () => {
    expect(canTransition('CANCELLED', 'CREATED')).toBe(false);
    expect(canTransition('CANCELLED', 'EXECUTING')).toBe(false);
  });
});

describe('transitionTask', () => {
  it('FULL PATH: CREATED → INDEXING → PLANNING → WAITING_FOR_APPROVAL → EXECUTING → ARCHIVED', () => {
    let task = createTask(makePlan());

    // Step 1: CREATED → INDEXING
    task = transitionTask(task, 'INDEXING', 'Starting indexing phase');
    expect(task.status).toBe('INDEXING');
    expect(task.history).toHaveLength(1);
    expect(task.history[0].fromStatus).toBe('CREATED');
    expect(task.history[0].toStatus).toBe('INDEXING');
    expect(task.history[0].reason).toBe('Starting indexing phase');

    // Step 2: INDEXING → PLANNING
    task = transitionTask(task, 'PLANNING', 'Indexing complete, moving to planning');
    expect(task.status).toBe('PLANNING');
    expect(task.history).toHaveLength(2);

    // Step 3: PLANNING → WAITING_FOR_APPROVAL
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'Plan ready for review');
    expect(task.status).toBe('WAITING_FOR_APPROVAL');
    expect(task.history).toHaveLength(3);

    // Step 4: WAITING_FOR_APPROVAL → EXECUTING
    task = transitionTask(task, 'EXECUTING', 'Plan approved by human');
    expect(task.status).toBe('EXECUTING');
    expect(task.history).toHaveLength(4);
    // Agents should be promoted: pending → active
    expect(task.state.active_agents).toEqual(['Cyclops', 'Talos']);
    expect(task.state.pending_agents).toEqual([]);
    expect(task.state.iteration_count).toBe(1);

    // Step 5: EXECUTING → ARCHIVED
    task = transitionTask(task, 'ARCHIVED', 'Task completed successfully');
    expect(task.status).toBe('ARCHIVED');
    expect(task.history).toHaveLength(5);
    expect(task.state.active_agents).toEqual([]);
  });

  it('EARLY CANCEL: CREATED → CANCELLED', () => {
    let task = createTask(makePlan());
    task = transitionTask(task, 'CANCELLED', 'User cancelled before starting');

    expect(task.status).toBe('CANCELLED');
    expect(task.history).toHaveLength(1);
    expect(task.history[0].fromStatus).toBe('CREATED');
    expect(task.history[0].toStatus).toBe('CANCELLED');
  });

  it('RETRY PATH: EXECUTING → FAILED → PLANNING → WAITING_FOR_APPROVAL → EXECUTING → ARCHIVED', () => {
    let task = createTask(makePlan());

    // Setup: fast-forward to EXECUTING
    task = transitionTask(task, 'INDEXING', 'index');
    task = transitionTask(task, 'PLANNING', 'plan');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'approve');
    task = transitionTask(task, 'EXECUTING', 'execute');
    expect(task.status).toBe('EXECUTING');
    expect(task.state.iteration_count).toBe(1);

    // Step 1: EXECUTING → FAILED
    task = transitionTask(task, 'FAILED', 'Build failed');
    expect(task.status).toBe('FAILED');
    expect(task.history).toHaveLength(5);

    // Step 2: FAILED → PLANNING (retry)
    task = transitionTask(task, 'PLANNING', 'Retrying with new plan');
    expect(task.status).toBe('PLANNING');
    // Agents should move back to pending
    expect(task.state.pending_agents).toEqual(['Cyclops', 'Talos']);
    expect(task.state.active_agents).toEqual([]);

    // Step 3: PLANNING → WAITING_FOR_APPROVAL
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'Revised plan ready');
    expect(task.status).toBe('WAITING_FOR_APPROVAL');

    // Step 4: WAITING_FOR_APPROVAL → EXECUTING (iteration 2)
    task = transitionTask(task, 'EXECUTING', 'Re-approved');
    expect(task.status).toBe('EXECUTING');
    expect(task.state.iteration_count).toBe(2);

    // Step 5: EXECUTING → ARCHIVED
    task = transitionTask(task, 'ARCHIVED', 'Success on retry');
    expect(task.status).toBe('ARCHIVED');
    expect(task.history).toHaveLength(9);
  });

  it('INVALID: CREATED → ARCHIVED throws SEAPError', () => {
    const task = createTask(makePlan());
    expect(() => transitionTask(task, 'ARCHIVED', 'skip')).toThrow(SEAPError);

    try {
      transitionTask(task, 'ARCHIVED', 'skip');
    } catch (err) {
      expect(err).toBeInstanceOf(SEAPError);
      expect((err as SEAPError).code).toBe('INVALID_TRANSITION');
    }
  });

  it('INVALID: ARCHIVED → CREATED throws (terminal state)', () => {
    let task = createTask(makePlan());
    // Fast-forward to ARCHIVED
    task = transitionTask(task, 'INDEXING', 'go');
    task = transitionTask(task, 'PLANNING', 'go');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'go');
    task = transitionTask(task, 'EXECUTING', 'go');
    task = transitionTask(task, 'ARCHIVED', 'done');

    expect(() => transitionTask(task, 'CREATED', 'restart')).toThrow(SEAPError);
  });

  it('returns new object — input is not mutated', () => {
    const task = createTask(makePlan());
    const originalStatus = task.status;
    const originalHistoryLength = task.history.length;

    const updated = transitionTask(task, 'INDEXING', 'mutate test');

    expect(task.status).toBe(originalStatus);
    expect(task.history.length).toBe(originalHistoryLength);
    expect(updated.status).toBe('INDEXING');
    expect(updated).not.toBe(task);
  });
});

describe('saveTask + loadTask roundtrip', () => {
  it('write then read returns identical task', () => {
    const task = createTask(makePlan());
    saveTask(workspace, task);

    const loaded = loadTask(workspace, task.id);
    expect(loaded).not.toBeNull();
    expect(loaded).toEqual(task);
  });

  it('loadTask returns null for non-existent task', () => {
    const result = loadTask(workspace, 'SEAP-99991231-fake-ABCDEF');
    expect(result).toBeNull();
  });

  it('listTasks returns all task IDs when no filter', () => {
    const task1 = createTask(makePlan({ session_id: 's1' }));
    const task2 = createTask(makePlan({ session_id: 's2' }));
    saveTask(workspace, task1);
    saveTask(workspace, task2);

    const ids = listTasks(workspace);
    expect(ids).toHaveLength(2);
    expect(ids).toContain(task1.id);
    expect(ids).toContain(task2.id);
  });

  it('listTasks filters by status', () => {
    let task1 = createTask(makePlan({ session_id: 's1' }));
    const task2 = createTask(makePlan({ session_id: 's2' }));
    task1 = transitionTask(task1, 'INDEXING', 'go');
    saveTask(workspace, task1);
    saveTask(workspace, task2);

    const createdIds = listTasks(workspace, 'CREATED');
    expect(createdIds).toHaveLength(1);
    expect(createdIds[0]).toBe(task2.id);

    const indexingIds = listTasks(workspace, 'INDEXING');
    expect(indexingIds).toHaveLength(1);
    expect(indexingIds[0]).toBe(task1.id);
  });

  it('listTasks returns empty array for empty workspace', () => {
    const ids = listTasks(workspace);
    expect(ids).toEqual([]);
  });
});

describe('PlanObject and StateObject storage', () => {
  it('plan and state are stored correctly in task', () => {
    const plan = makePlan({
      session_id: 'complex-session',
      status: 'APPROVED',
      objective: 'Implement feature X with full test coverage',
      target_files: ['src/foo.ts', 'src/bar.ts', 'src/baz.test.ts'],
      required_agents: ['Odin', 'Heimdall', 'Cyclops'],
    });

    const task = createTask(plan);

    // Plan stored correctly
    expect(task.plan.session_id).toBe('complex-session');
    expect(task.plan.status).toBe('APPROVED');
    expect(task.plan.objective).toBe('Implement feature X with full test coverage');
    expect(task.plan.target_files).toEqual(['src/foo.ts', 'src/bar.ts', 'src/baz.test.ts']);
    expect(task.plan.required_agents).toEqual(['Odin', 'Heimdall', 'Cyclops']);

    // State stored correctly
    expect(task.state.session_id).toBe('complex-session');
    expect(task.state.phase).toBe('CREATED');
    expect(task.state.pending_agents).toEqual(['Odin', 'Heimdall', 'Cyclops']);
    expect(task.state.active_agents).toEqual([]);
    expect(task.state.completed_agents).toEqual([]);
    expect(task.state.iteration_count).toBe(0);
  });

  it('state persists through save/load roundtrip', () => {
    let task = createTask(makePlan());
    task = transitionTask(task, 'INDEXING', 'start');
    task = transitionTask(task, 'PLANNING', 'plan');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'review');
    task = transitionTask(task, 'EXECUTING', 'run');

    saveTask(workspace, task);
    const loaded = loadTask(workspace, task.id)!;

    expect(loaded.state.phase).toBe('EXECUTING');
    expect(loaded.state.active_agents).toEqual(['Cyclops', 'Talos']);
    expect(loaded.state.iteration_count).toBe(1);
    expect(loaded.history).toHaveLength(4);
    expect(loaded.history[0].fromStatus).toBe('CREATED');
    expect(loaded.history[3].toStatus).toBe('EXECUTING');
  });
});

// ── New States Tests (11-state lifecycle) ──────────────────────────────────

describe('New States: canTransition', () => {
  it('allows WAITING_FOR_APPROVAL → DISPATCHING', () => {
    expect(canTransition('WAITING_FOR_APPROVAL', 'DISPATCHING')).toBe(true);
  });

  it('allows DISPATCHING → EXECUTING', () => {
    expect(canTransition('DISPATCHING', 'EXECUTING')).toBe(true);
  });

  it('allows DISPATCHING → FAILED', () => {
    expect(canTransition('DISPATCHING', 'FAILED')).toBe(true);
  });

  it('allows EXECUTING → REVIEWING', () => {
    expect(canTransition('EXECUTING', 'REVIEWING')).toBe(true);
  });

  it('allows REVIEWING → TESTING', () => {
    expect(canTransition('REVIEWING', 'TESTING')).toBe(true);
  });

  it('allows REVIEWING → PLANNING (review fail → replan)', () => {
    expect(canTransition('REVIEWING', 'PLANNING')).toBe(true);
  });

  it('allows REVIEWING → FAILED', () => {
    expect(canTransition('REVIEWING', 'FAILED')).toBe(true);
  });

  it('allows TESTING → APPROVED', () => {
    expect(canTransition('TESTING', 'APPROVED')).toBe(true);
  });

  it('allows TESTING → PLANNING (test fail → replan)', () => {
    expect(canTransition('TESTING', 'PLANNING')).toBe(true);
  });

  it('allows TESTING → FAILED', () => {
    expect(canTransition('TESTING', 'FAILED')).toBe(true);
  });

  it('allows APPROVED → PATCHING', () => {
    expect(canTransition('APPROVED', 'PATCHING')).toBe(true);
  });

  it('allows APPROVED → FAILED', () => {
    expect(canTransition('APPROVED', 'FAILED')).toBe(true);
  });

  it('allows PATCHING → ARCHIVED', () => {
    expect(canTransition('PATCHING', 'ARCHIVED')).toBe(true);
  });

  it('allows PATCHING → PLANNING (patch fail → replan)', () => {
    expect(canTransition('PATCHING', 'PLANNING')).toBe(true);
  });

  it('allows PATCHING → FAILED', () => {
    expect(canTransition('PATCHING', 'FAILED')).toBe(true);
  });

  it('rejects DISPATCHING → ARCHIVED', () => {
    expect(canTransition('DISPATCHING', 'ARCHIVED')).toBe(false);
  });

  it('rejects REVIEWING → ARCHIVED', () => {
    expect(canTransition('REVIEWING', 'ARCHIVED')).toBe(false);
  });

  it('rejectS TESTING → ARCHIVED', () => {
    expect(canTransition('TESTING', 'ARCHIVED')).toBe(false);
  });

  it('rejects APPROVED → ARCHIVED', () => {
    expect(canTransition('APPROVED', 'ARCHIVED')).toBe(false);
  });

  it('rejects PATCHING → EXECUTING', () => {
    expect(canTransition('PATCHING', 'EXECUTING')).toBe(false);
  });

  it('rejects CREATED → DISPATCHING', () => {
    expect(canTransition('CREATED', 'DISPATCHING')).toBe(false);
  });

  it('rejectS CREATED → REVIEWING', () => {
    expect(canTransition('CREATED', 'REVIEWING')).toBe(false);
  });

  it('rejectS CREATED → TESTING', () => {
    expect(canTransition('CREATED', 'TESTING')).toBe(false);
  });

  it('rejects CREATED → APPROVED', () => {
    expect(canTransition('CREATED', 'APPROVED')).toBe(false);
  });

  it('rejects CREATED → PATCHING', () => {
    expect(canTransition('CREATED', 'PATCHING')).toBe(false);
  });
});

describe('New States: transitionTask', () => {
  it('FULL 11-STATE PATH: CREATED→INDEXING→PLANNING→WAITING_FOR_APPROVAL→DISPATCHING→EXECUTING→REVIEWING→TESTING→APPROVED→PATCHING→ARCHIVED', () => {
    let task = createTask(makePlan());

    // Step 1: CREATED → INDEXING
    task = transitionTask(task, 'INDEXING', 'Start indexing');
    expect(task.status).toBe('INDEXING');
    expect(task.history).toHaveLength(1);

    // Step 2: INDEXING → PLANNING
    task = transitionTask(task, 'PLANNING', 'Indexing done');
    expect(task.status).toBe('PLANNING');
    expect(task.history).toHaveLength(2);

    // Step 3: PLANNING → WAITING_FOR_APPROVAL
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'Plan ready');
    expect(task.status).toBe('WAITING_FOR_APPROVAL');
    expect(task.history).toHaveLength(3);

    // Step 4: WAITING_FOR_APPROVAL → DISPATCHING
    task = transitionTask(task, 'DISPATCHING', 'Approved, dispatching');
    expect(task.status).toBe('DISPATCHING');
    expect(task.history).toHaveLength(4);
    // Agents promoted: pending → active
    expect(task.state.active_agents).toEqual(['Cyclops', 'Talos']);
    expect(task.state.pending_agents).toEqual([]);

    // Step 5: DISPATCHING → EXECUTING
    task = transitionTask(task, 'EXECUTING', 'Dispatch complete, executing');
    expect(task.status).toBe('EXECUTING');
    expect(task.history).toHaveLength(5);
    expect(task.state.iteration_count).toBe(1);

    // Step 6: EXECUTING → REVIEWING
    task = transitionTask(task, 'REVIEWING', 'Execution done, reviewing');
    expect(task.status).toBe('REVIEWING');
    expect(task.history).toHaveLength(6);

    // Step 7: REVIEWING → TESTING
    task = transitionTask(task, 'TESTING', 'Review passed, testing');
    expect(task.status).toBe('TESTING');
    expect(task.history).toHaveLength(7);

    // Step 8: TESTING → APPROVED
    task = transitionTask(task, 'APPROVED', 'Tests passed');
    expect(task.status).toBe('APPROVED');
    expect(task.history).toHaveLength(8);
    expect(task.state.iteration_count).toBe(2);

    // Step 9: APPROVED → PATCHING
    task = transitionTask(task, 'PATCHING', 'Approved, applying patch');
    expect(task.status).toBe('PATCHING');
    expect(task.history).toHaveLength(9);
    // Agents moved back to pending (active → pending)
    expect(task.state.pending_agents).toEqual(['Cyclops', 'Talos']);
    expect(task.state.active_agents).toEqual([]);

    // Step 10: PATCHING → ARCHIVED
    task = transitionTask(task, 'ARCHIVED', 'Patch applied, task archived');
    expect(task.status).toBe('ARCHIVED');
    expect(task.history).toHaveLength(10);
    expect(task.state.active_agents).toEqual([]);
  });

  it('DISPATCHING state: pending→active promotion', () => {
    let task = createTask(makePlan());
    task = transitionTask(task, 'INDEXING', 'go');
    task = transitionTask(task, 'PLANNING', 'go');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'go');
    task = transitionTask(task, 'DISPATCHING', 'dispatch');

    expect(task.state.active_agents).toEqual(['Cyclops', 'Talos']);
    expect(task.state.pending_agents).toEqual([]);
  });

  it('REVIEWING state: keeps active agents', () => {
    let task = createTask(makePlan());
    task = transitionTask(task, 'INDEXING', 'go');
    task = transitionTask(task, 'PLANNING', 'go');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'go');
    task = transitionTask(task, 'EXECUTING', 'go');
    task = transitionTask(task, 'REVIEWING', 'review');

    expect(task.state.active_agents).toEqual(['Cyclops', 'Talos']);
    expect(task.state.pending_agents).toEqual([]);
  });

  it('TESTING state: keeps active agents', () => {
    let task = createTask(makePlan());
    task = transitionTask(task, 'INDEXING', 'go');
    task = transitionTask(task, 'PLANNING', 'go');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'go');
    task = transitionTask(task, 'EXECUTING', 'go');
    task = transitionTask(task, 'REVIEWING', 'go');
    task = transitionTask(task, 'TESTING', 'test');

    expect(task.state.active_agents).toEqual(['Cyclops', 'Talos']);
    expect(task.state.pending_agents).toEqual([]);
  });

  it('APPROVED state: keeps active agents and increments iteration', () => {
    let task = createTask(makePlan());
    task = transitionTask(task, 'INDEXING', 'go');
    task = transitionTask(task, 'PLANNING', 'go');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'go');
    task = transitionTask(task, 'EXECUTING', 'go');
    task = transitionTask(task, 'REVIEWING', 'go');
    task = transitionTask(task, 'TESTING', 'go');
    task = transitionTask(task, 'APPROVED', 'approved');

    expect(task.state.active_agents).toEqual(['Cyclops', 'Talos']);
    expect(task.state.iteration_count).toBe(2);
  });

  it('PATCHING state: active→pending, clears active', () => {
    let task = createTask(makePlan());
    task = transitionTask(task, 'INDEXING', 'go');
    task = transitionTask(task, 'PLANNING', 'go');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'go');
    task = transitionTask(task, 'EXECUTING', 'go');
    task = transitionTask(task, 'REVIEWING', 'go');
    task = transitionTask(task, 'TESTING', 'go');
    task = transitionTask(task, 'APPROVED', 'go');
    task = transitionTask(task, 'PATCHING', 'patch');

    expect(task.state.pending_agents).toEqual(['Cyclops', 'Talos']);
    expect(task.state.active_agents).toEqual([]);
  });

  it('REVIEWING → PLANNING (review fail → replan)', () => {
    let task = createTask(makePlan());
    task = transitionTask(task, 'INDEXING', 'go');
    task = transitionTask(task, 'PLANNING', 'go');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'go');
    task = transitionTask(task, 'EXECUTING', 'go');
    task = transitionTask(task, 'REVIEWING', 'review');
    task = transitionTask(task, 'PLANNING', 'Review failed, replanning');

    expect(task.status).toBe('PLANNING');
    expect(task.state.pending_agents).toEqual(['Cyclops', 'Talos']);
    expect(task.state.active_agents).toEqual([]);
  });

  it('TESTING → PLANNING (test fail → replan)', () => {
    let task = createTask(makePlan());
    task = transitionTask(task, 'INDEXING', 'go');
    task = transitionTask(task, 'PLANNING', 'go');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'go');
    task = transitionTask(task, 'EXECUTING', 'go');
    task = transitionTask(task, 'REVIEWING', 'go');
    task = transitionTask(task, 'TESTING', 'test');
    task = transitionTask(task, 'PLANNING', 'Tests failed, replanning');

    expect(task.status).toBe('PLANNING');
    expect(task.state.pending_agents).toEqual(['Cyclops', 'Talos']);
    expect(task.state.active_agents).toEqual([]);
  });

  it('PATCHING → PLANNING (patch fail → replan)', () => {
    let task = createTask(makePlan());
    task = transitionTask(task, 'INDEXING', 'go');
    task = transitionTask(task, 'PLANNING', 'go');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'go');
    task = transitionTask(task, 'EXECUTING', 'go');
    task = transitionTask(task, 'REVIEWING', 'go');
    task = transitionTask(task, 'TESTING', 'go');
    task = transitionTask(task, 'APPROVED', 'go');
    task = transitionTask(task, 'PATCHING', 'go');
    task = transitionTask(task, 'PLANNING', 'Patch failed, replanning');

    expect(task.status).toBe('PLANNING');
    expect(task.state.pending_agents).toEqual(['Cyclops', 'Talos']);
    expect(task.state.active_agents).toEqual([]);
  });

  it('invalid: CREATED → DISPATCHING throws', () => {
    const task = createTask(makePlan());
    expect(() => transitionTask(task, 'DISPATCHING', 'skip')).toThrow(SEAPError);
  });

  it('invalid: CREATED → REVIEWING throws', () => {
    const task = createTask(makePlan());
    expect(() => transitionTask(task, 'REVIEWING', 'skip')).toThrow(SEAPError);
  });

  it('invalid: CREATED → TESTING throws', () => {
    const task = createTask(makePlan());
    expect(() => transitionTask(task, 'TESTING', 'skip')).toThrow(SEAPError);
  });

  it('invalid: CREATED → APPROVED throws', () => {
    const task = createTask(makePlan());
    expect(() => transitionTask(task, 'APPROVED', 'skip')).toThrow(SEAPError);
  });

  it('invalid: CREATED → PATCHING throws', () => {
    const task = createTask(makePlan());
    expect(() => transitionTask(task, 'PATCHING', 'skip')).toThrow(SEAPError);
  });

  it('invalid: DISPATCHING → ARCHIVED throws', () => {
    let task = createTask(makePlan());
    task = transitionTask(task, 'INDEXING', 'go');
    task = transitionTask(task, 'PLANNING', 'go');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'go');
    task = transitionTask(task, 'DISPATCHING', 'go');

    expect(() => transitionTask(task, 'ARCHIVED', 'skip')).toThrow(SEAPError);
  });

  it('invalid: REVIEWING → ARCHIVED throws', () => {
    let task = createTask(makePlan());
    task = transitionTask(task, 'INDEXING', 'go');
    task = transitionTask(task, 'PLANNING', 'go');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'go');
    task = transitionTask(task, 'EXECUTING', 'go');
    task = transitionTask(task, 'REVIEWING', 'go');

    expect(() => transitionTask(task, 'ARCHIVED', 'skip')).toThrow(SEAPError);
  });

  it('invalid: TESTING → ARCHIVED throws', () => {
    let task = createTask(makePlan());
    task = transitionTask(task, 'INDEXING', 'go');
    task = transitionTask(task, 'PLANNING', 'go');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'go');
    task = transitionTask(task, 'EXECUTING', 'go');
    task = transitionTask(task, 'REVIEWING', 'go');
    task = transitionTask(task, 'TESTING', 'go');

    expect(() => transitionTask(task, 'ARCHIVED', 'skip')).toThrow(SEAPError);
  });

  it('invalid: APPROVED → ARCHIVED throws', () => {
    let task = createTask(makePlan());
    task = transitionTask(task, 'INDEXING', 'go');
    task = transitionTask(task, 'PLANNING', 'go');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'go');
    task = transitionTask(task, 'EXECUTING', 'go');
    task = transitionTask(task, 'REVIEWING', 'go');
    task = transitionTask(task, 'TESTING', 'go');
    task = transitionTask(task, 'APPROVED', 'go');

    expect(() => transitionTask(task, 'ARCHIVED', 'skip')).toThrow(SEAPError);
  });

  it('invalid: PATCHING → EXECUTING throws', () => {
    let task = createTask(makePlan());
    task = transitionTask(task, 'INDEXING', 'go');
    task = transitionTask(task, 'PLANNING', 'go');
    task = transitionTask(task, 'WAITING_FOR_APPROVAL', 'go');
    task = transitionTask(task, 'EXECUTING', 'go');
    task = transitionTask(task, 'REVIEWING', 'go');
    task = transitionTask(task, 'TESTING', 'go');
    task = transitionTask(task, 'APPROVED', 'go');
    task = transitionTask(task, 'PATCHING', 'go');

    expect(() => transitionTask(task, 'EXECUTING', 'skip')).toThrow(SEAPError);
  });
});
