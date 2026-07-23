/**
 * SEAP Core Type Definitions
 *
 * These types are the canonical vocabulary for the entire SEAP system.
 * All modules import from here to ensure a single source of truth.
 */

/**
 * All 23 agents in the SEAP Pantheon.
 * PascalCase matches the blueprint naming convention.
 *
 * 7 primary agents: Odin, Heimdall, Cerberus, Daedalus, Cyclops, Talos, Griffin
 * 16 secondary agents: Janus, Mimir, Echo, Hermes, Hecate, Apollo, Morpheus,
 *   Nemesis, Vulcan, Phoenix, Iris, Themis, Tyr, Merlin, Chronos, Selene
 */
export type AgentId =
  | 'Odin'
  | 'Heimdall'
  | 'Cerberus'
  | 'Daedalus'
  | 'Cyclops'
  | 'Talos'
  | 'Griffin'
  | 'Janus'
  | 'Mimir'
  | 'Echo'
  | 'Hermes'
  | 'Hecate'
  | 'Apollo'
  | 'Morpheus'
  | 'Nemesis'
  | 'Vulcan'
  | 'Phoenix'
  | 'Iris'
  | 'Themis'
  | 'Tyr'
  | 'Merlin'
  | 'Chronos'
  | 'Selene';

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
 * Task lifecycle states — 13 total (11 core + 2 terminal).
 * Transitions are governed by the task-lifecycle state machine.
 *
 * Full lifecycle path:
 *   CREATED → INDEXING → PLANNING → WAITING_FOR_APPROVAL →
 *   DISPATCHING → EXECUTING → REVIEWING → TESTING →
 *   APPROVED → PATCHING → ARCHIVED
 */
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
