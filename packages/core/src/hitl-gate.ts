/**
 * SEAP HITL Safety Gate
 *
 * Human-in-the-Loop approval gate for SEAP Phase 2.
 * All tasks reach WAITING_FOR_APPROVAL before executing.
 * Humans review plans and approve/reject tasks via CLI.
 */

import type { WorkspacePaths } from './workspace.js';
import { SEAPError } from './workspace.js';
import {
  transitionTask,
  saveTask,
  loadTask,
  listTasks,
} from './task-lifecycle.js';
import type { Task, PlanObject, StateObject } from './task-lifecycle.js';
import { logEvent } from './message-bus.js';

// ── Types ─────────────────────────────────────────────────────────────────

/**
 * ApprovalRequest — describes a task waiting for human approval.
 */
export interface ApprovalRequest {
  taskId: string;
  plan: PlanObject;
  state: StateObject;
  submittedAt: string;
  waitingDuration: number; // in minutes
}

/**
 * ApprovalResult — outcome of an approval decision.
 */
export interface ApprovalResult {
  taskId: string;
  approved: boolean;
  reason: string;
  feedback?: string;
  timestamp: string;
}

// ── Core Functions ────────────────────────────────────────────────────────

/**
 * Get all pending approval requests from the workspace.
 *
 * Scans .SEAP/tasks/ for tasks with status WAITING_FOR_APPROVAL and
 * returns them with plan details, state, and waiting duration.
 *
 * @param workspace — Workspace paths
 * @returns Array of ApprovalRequest objects
 */
export function getPendingApprovals(workspace: WorkspacePaths): ApprovalRequest[] {
  const waitingTaskIds = listTasks(workspace, 'WAITING_FOR_APPROVAL');
  const requests: ApprovalRequest[] = [];

  for (const taskId of waitingTaskIds) {
    const task = loadTask(workspace, taskId);
    if (!task || task.status !== 'WAITING_FOR_APPROVAL') {
      continue;
    }

    // Calculate waiting duration from the timestamp when task entered WAITING_FOR_APPROVAL
    const waitingEntry = task.history.find(
      (h) => h.toStatus === 'WAITING_FOR_APPROVAL',
    );
    const submittedAt = waitingEntry?.timestamp ?? task.updatedAt;
    const submittedDate = new Date(submittedAt);
    const now = new Date();
    const waitingDuration = Math.round(
      (now.getTime() - submittedDate.getTime()) / (1000 * 60),
    );

    requests.push({
      taskId: task.id,
      plan: task.plan,
      state: task.state,
      submittedAt,
      waitingDuration,
    });
  }

  return requests;
}

/**
 * Approve a task at the WAITING_FOR_APPROVAL gate.
 *
 * Validates the task is in WAITING_FOR_APPROVAL, transitions to EXECUTING,
 * updates plan status to APPROVED, saves the task, and logs the event.
 *
 * @param workspace — Workspace paths
 * @param taskId — Task ID to approve
 * @returns Updated task in EXECUTING status
 * @throws {SEAPError} TASK_NOT_FOUND if task doesn't exist
 * @throws {SEAPError} INVALID_TRANSITION if task is not WAITING_FOR_APPROVAL
 */
export function approveTask(
  workspace: WorkspacePaths,
  taskId: string,
): Task {
  // Load task
  const task = loadTask(workspace, taskId);
  if (!task) {
    throw new SEAPError('TASK_NOT_FOUND', `Task not found: ${taskId}`);
  }

  // Validate status
  if (task.status !== 'WAITING_FOR_APPROVAL') {
    throw new SEAPError(
      'INVALID_TRANSITION',
      `Cannot approve task in status ${task.status}. Expected WAITING_FOR_APPROVAL`,
    );
  }

  // Transition: WAITING_FOR_APPROVAL → EXECUTING
  const transitionedTask = transitionTask(
    task,
    'EXECUTING',
    'Approved by HITL gate',
  );

  // Update plan status to APPROVED
  const approvedTask: Task = {
    ...transitionedTask,
    plan: {
      ...transitionedTask.plan,
      status: 'APPROVED',
    },
  };

  // Save task
  saveTask(workspace, approvedTask);

  // Log event
  logEvent(workspace, approvedTask.id, 'EXECUTING');

  return approvedTask;
}

/**
 * Reject a task at the WAITING_FOR_APPROVAL gate.
 *
 * Validates the task is in WAITING_FOR_APPROVAL and reason is non-empty,
 * transitions to PLANNING, updates plan status to REJECTED, saves feedback
 * in task history, saves the task, and logs the event.
 *
 * @param workspace — Workspace paths
 * @param taskId — Task ID to reject
 * @param reason — Non-empty rejection reason
 * @param feedback — Optional feedback for the planner
 * @returns Updated task in PLANNING status
 * @throws {SEAPError} TASK_NOT_FOUND if task doesn't exist
 * @throws {SEAPError} INVALID_TRANSITION if task is not WAITING_FOR_APPROVAL
 * @throws {SEAPError} VALIDATION_ERROR if reason is empty
 */
export function rejectTask(
  workspace: WorkspacePaths,
  taskId: string,
  reason: string,
  feedback?: string,
): Task {
  // Validate reason
  if (!reason || reason.trim().length === 0) {
    throw new SEAPError('VALIDATION_ERROR', 'Rejection reason must be non-empty');
  }

  // Load task
  const task = loadTask(workspace, taskId);
  if (!task) {
    throw new SEAPError('TASK_NOT_FOUND', `Task not found: ${taskId}`);
  }

  // Validate status
  if (task.status !== 'WAITING_FOR_APPROVAL') {
    throw new SEAPError(
      'INVALID_TRANSITION',
      `Cannot reject task in status ${task.status}. Expected WAITING_FOR_APPROVAL`,
    );
  }

  // Transition: WAITING_FOR_APPROVAL → PLANNING
  const rejectionReason = `Rejected by HITL gate: ${reason}`;
  const transitionedTask = transitionTask(
    task,
    'PLANNING',
    rejectionReason,
  );

  // Update plan status to REJECTED
  const rejectedTask: Task = {
    ...transitionedTask,
    plan: {
      ...transitionedTask.plan,
      status: 'REJECTED',
    },
  };

  // Add feedback to history if provided
  if (feedback && feedback.trim().length > 0) {
    const feedbackEntry = {
      fromStatus: 'WAITING_FOR_APPROVAL' as const,
      toStatus: 'PLANNING' as const,
      reason: `Feedback: ${feedback}`,
      timestamp: new Date().toISOString(),
    };
    rejectedTask.history = [...rejectedTask.history, feedbackEntry];
  }

  // Save task
  saveTask(workspace, rejectedTask);

  // Log event
  logEvent(workspace, rejectedTask.id, 'PLANNING');

  return rejectedTask;
}
