/**
 * SEAP Core Type Definitions
 *
 * These types are the canonical vocabulary for the entire SEAP system.
 * All modules import from here to ensure a single source of truth.
 */

/**
 * The 7 primary agents in the SEAP Pantheon.
 * PascalCase matches the blueprint naming convention.
 */
export type AgentId =
  | 'Odin'
  | 'Heimdall'
  | 'Cerberus'
  | 'Daedalus'
  | 'Cyclops'
  | 'Talos'
  | 'Griffin';

/**
 * Message types flowing through the file-based bus.
 * Each type implies a different processing pipeline.
 */
export type MessageType =
  | 'coding-task'
  | 'review-task'
  | 'analysis-task'
  | 'approval-request'
  | 'notification';

/**
 * Task lifecycle states — 8 total (6 core + 2 terminal).
 * Transitions are governed by the task-lifecycle state machine.
 */
export type TaskStatus =
  | 'CREATED'
  | 'INDEXING'
  | 'PLANNING'
  | 'WAITING_FOR_APPROVAL'
  | 'EXECUTING'
  | 'ARCHIVED'
  | 'FAILED'
  | 'CANCELLED';
