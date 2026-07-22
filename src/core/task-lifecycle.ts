/**
 * SEAP Task Lifecycle State Machine
 *
 * Manages the 8-state lifecycle of tasks through the SEAP system.
 * Enforces valid transitions via a directed graph and provides
 * immutable state updates for audit safety.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AgentId } from '../types/index.js';
import type { WorkspacePaths } from './workspace.js';
import { SEAPError } from './workspace.js';

// ── TaskStatus (re-exported for convenience) ──────────────────────────────

export type TaskStatus =
  | 'CREATED'
  | 'INDEXING'
  | 'PLANNING'
  | 'WAITING_FOR_APPROVAL'
  | 'DISPATCHING'
  | 'EXECUTING'
  | 'REVIEWING'
  | 'TESTING'
  | 'APPROVED'
  | 'PATCHING'
  | 'ARCHIVED'
  | 'FAILED'
  | 'CANCELLED';

// ── Plan Object ───────────────────────────────────────────────────────────

export interface PlanObject {
  session_id: string;
  status: 'DRAFT' | 'APPROVED' | 'REJECTED';
  objective: string;
  target_files: string[];
  required_agents: AgentId[];
}

// ── State Object ──────────────────────────────────────────────────────────

export interface StateObject {
  session_id: string;
  phase: TaskStatus;
  active_agents: AgentId[];
  pending_agents: AgentId[];
  completed_agents: AgentId[];
  iteration_count: number;
}

// ── History Entry ─────────────────────────────────────────────────────────

export interface TaskHistoryEntry {
  fromStatus: TaskStatus | null;
  toStatus: TaskStatus;
  reason: string;
  timestamp: string;
}

// ── Task ──────────────────────────────────────────────────────────────────

export interface Task {
  id: string; // SEAP-YYYYMMDD-<slug>-<random6>
  status: TaskStatus;
  plan: PlanObject;
  state: StateObject;
  history: TaskHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

// ── Transition Map ────────────────────────────────────────────────────────

const VALID_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  CREATED: ['INDEXING', 'CANCELLED'],
  INDEXING: ['PLANNING', 'FAILED'],
  PLANNING: ['WAITING_FOR_APPROVAL', 'FAILED'],
  WAITING_FOR_APPROVAL: ['EXECUTING', 'PLANNING', 'DISPATCHING'],
  DISPATCHING: ['EXECUTING', 'FAILED'],
  EXECUTING: ['ARCHIVED', 'FAILED', 'REVIEWING'],
  REVIEWING: ['TESTING', 'PLANNING', 'FAILED'],
  TESTING: ['APPROVED', 'PLANNING', 'FAILED'],
  APPROVED: ['PATCHING', 'FAILED'],
  PATCHING: ['ARCHIVED', 'PLANNING', 'FAILED'],
  ARCHIVED: [], // terminal
  FAILED: ['PLANNING', 'CANCELLED'],
  CANCELLED: [], // terminal
};

// ── Helpers ───────────────────────────────────────────────────────────────

/**
 * Generate a random 6-character alphanumeric string.
 */
function randomAlphanumeric6(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < 6; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

/**
 * Generate a task ID in the format: SEAP-YYYYMMDD-<slug>-<random6>
 *
 * @param slug — Short lowercase slug (e.g. 'fix-auth', 'add-logging')
 * @returns Task ID string
 */
export function generateTaskId(slug: string): string {
  const now = new Date();
  const yyyy = now.getFullYear().toString();
  const mm = (now.getMonth() + 1).toString().padStart(2, '0');
  const dd = now.getDate().toString().padStart(2, '0');
  const dateStr = `${yyyy}${mm}${dd}`;
  const random = randomAlphanumeric6();
  return `SEAP-${dateStr}-${slug}-${random}`;
}

// ── Core Functions ────────────────────────────────────────────────────────

/**
 * Create a new task in CREATED status.
 *
 * @param plan — The plan object for this task
 * @returns A new Task in CREATED state with empty history
 */
export function createTask(plan: PlanObject): Task {
  const now = new Date().toISOString();
  const taskId = generateTaskId(plan.session_id);

  const task: Task = {
    id: taskId,
    status: 'CREATED',
    plan: { ...plan },
    state: {
      session_id: plan.session_id,
      phase: 'CREATED',
      active_agents: [],
      pending_agents: [...plan.required_agents],
      completed_agents: [],
      iteration_count: 0,
    },
    history: [],
    createdAt: now,
    updatedAt: now,
  };

  return task;
}

/**
 * Check whether a transition from one status to another is valid.
 *
 * @param from — Current task status
 * @param to — Desired target status
 * @returns true if the transition is allowed
 */
export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  const allowed = VALID_TRANSITIONS[from];
  return allowed !== undefined && allowed.includes(to);
}

/**
 * Transition a task to a new status. Returns a NEW task object (immutable).
 *
 * @param task — Current task (not mutated)
 * @param toStatus — Target status
 * @param reason — Human-readable reason for the transition
 * @returns New Task object with updated status, history, and timestamp
 * @throws {SEAPError} with code 'INVALID_TRANSITION' if the transition is not allowed
 */
export function transitionTask(
  task: Task,
  toStatus: TaskStatus,
  reason: string,
): Task {
  if (!canTransition(task.status, toStatus)) {
    throw new SEAPError(
      'INVALID_TRANSITION',
      `Cannot transition from ${task.status} to ${toStatus}`,
    );
  }

  const now = new Date().toISOString();

  const historyEntry: TaskHistoryEntry = {
    fromStatus: task.status,
    toStatus,
    reason,
    timestamp: now,
  };

  // Build new state — update phase, adjust agent lists
  const newState: StateObject = {
    ...task.state,
    phase: toStatus,
  };

  // When moving to DISPATCHING, promote pending → active (like EXECUTING)
  if (toStatus === 'DISPATCHING') {
    newState.active_agents = [...task.state.pending_agents];
    newState.pending_agents = [];
  }

  // When moving to EXECUTING, promote pending → active
  if (toStatus === 'EXECUTING') {
    if (task.state.pending_agents.length > 0) {
      newState.active_agents = [...task.state.pending_agents];
      newState.pending_agents = [];
    } else {
      newState.active_agents = [...task.state.active_agents];
    }
    newState.iteration_count = task.state.iteration_count + 1;
  }

  // When moving to APPROVED, keep active agents, increment iteration
  if (toStatus === 'APPROVED') {
    newState.iteration_count = task.state.iteration_count + 1;
  }

  // When moving to ARCHIVED, clear active
  if (toStatus === 'ARCHIVED') {
    newState.active_agents = [];
  }

  // When moving to PATCHING, move active back to pending (clear active)
  if (toStatus === 'PATCHING') {
    newState.pending_agents = [...task.state.active_agents];
    newState.active_agents = [];
  }

  // When moving to FAILED, keep agents as-is (they'll be reassigned on retry)
  // When moving back to PLANNING (retry), move active back to pending
  if (toStatus === 'PLANNING' && task.state.active_agents.length > 0) {
    newState.pending_agents = [...task.state.active_agents];
    newState.active_agents = [];
  }

  const updatedTask: Task = {
    ...task,
    status: toStatus,
    state: newState,
    history: [...task.history, historyEntry],
    updatedAt: now,
  };

  return updatedTask;
}

// ── Persistence ───────────────────────────────────────────────────────────

/**
 * Save a task to the workspace tasks directory as a JSON file.
 *
 * @param workspace — Workspace paths (uses workspace.tasks)
 * @param task — Task to save
 * @throws {SEAPError} on write failure
 */
export function saveTask(workspace: WorkspacePaths, task: Task): void {
  const filePath = path.join(workspace.tasks, `${task.id}.json`);
  const content = JSON.stringify(task, null, 2);

  try {
    fs.writeFileSync(filePath, content, 'utf-8');
  } catch (err) {
    throw new SEAPError(
      'EIO',
      `Failed to save task ${task.id}: ${(err as Error).message}`,
    );
  }
}

/**
 * Load a task from the workspace tasks directory.
 *
 * @param workspace — Workspace paths (uses workspace.tasks)
 * @param taskId — Task ID to load
 * @returns Task object, or null if the file does not exist
 * @throws {SEAPError} on read failure (other than ENOENT)
 */
export function loadTask(
  workspace: WorkspacePaths,
  taskId: string,
): Task | null {
  const filePath = path.join(workspace.tasks, `${taskId}.json`);

  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    const task = JSON.parse(content) as Task;
    return task;
  } catch (err) {
    const nodeErr = err as NodeJS.ErrnoException;
    if (nodeErr.code === 'ENOENT') {
      return null;
    }
    throw new SEAPError(
      'EIO',
      `Failed to load task ${taskId}: ${(err as Error).message}`,
    );
  }
}

/**
 * List all task IDs in the workspace, optionally filtered by status.
 *
 * @param workspace — Workspace paths (uses workspace.tasks)
 * @param status — Optional status filter
 * @returns Array of task ID strings
 */
export function listTasks(
  workspace: WorkspacePaths,
  status?: TaskStatus,
): string[] {
  try {
    const files = fs.readdirSync(workspace.tasks);
    const jsonFiles = files.filter((f) => f.endsWith('.json'));

    if (!status) {
      // Return all task IDs (strip .json extension)
      return jsonFiles.map((f) => f.replace(/\.json$/, ''));
    }

    // Filter by status — must read each file
    const matchingIds: string[] = [];
    for (const file of jsonFiles) {
      const filePath = path.join(workspace.tasks, file);
      try {
        const content = fs.readFileSync(filePath, 'utf-8');
        const task = JSON.parse(content) as Task;
        if (task.status === status) {
          matchingIds.push(task.id);
        }
      } catch {
        // Skip files that can't be parsed
        continue;
      }
    }
    return matchingIds;
  } catch (err) {
    const nodeErr = err as NodeJS.ErrnoException;
    if (nodeErr.code === 'ENOENT') {
      return [];
    }
    throw new SEAPError(
      'EIO',
      `Failed to list tasks: ${(err as Error).message}`,
    );
  }
}
