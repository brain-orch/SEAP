/**
 * ODIN CLI — Shared helper functions and constants.
 *
 * Extracted from odin.ts for reuse and testability.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { WorkspacePaths } from '../../packages/core/src/workspace.js';
import { type PlanObject, type TaskStatus } from '../../packages/core/src/task-lifecycle.js';
import type { AgentId, MessageType } from '../../packages/core/src/types/index.js';

// ── Constants ────────────────────────────────────────────────────────────

const VALID_AGENT_IDS: ReadonlySet<string> = new Set([
  'Odin', 'Heimdall', 'Cerberus', 'Daedalus', 'Cyclops', 'Talos', 'Griffin',
  'Janus', 'Mimir', 'Echo', 'Hermes',
  'Hecate', 'Apollo', 'Morpheus', 'Nemesis', 'Vulcan', 'Phoenix',
  'Iris', 'Themis', 'Tyr', 'Merlin',
  'Chronos', 'Selene',
]);

const VALID_MESSAGE_TYPES: ReadonlySet<string> = new Set([
  'coding-task', 'review-task', 'analysis-task', 'approval-request', 'notification',
]);

const VALID_TASK_STATUSES: ReadonlySet<string> = new Set([
  'CREATED', 'INDEXING', 'PLANNING', 'WAITING_FOR_APPROVAL',
  'EXECUTING', 'ARCHIVED', 'FAILED', 'CANCELLED',
]);

// ── Helpers ──────────────────────────────────────────────────────────────

/**
 * Generate a random 8-character alphanumeric ID.
 */
function randomId(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let id = '';
  for (let i = 0; i < 8; i++) {
    id += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return id;
}

/**
 * Resolve workspace root from args or default to cwd.
 * Looks for --workspace <path> in the args array.
 * Returns { root, filteredArgs } where root is the parent dir for .SEAP/.
 */
function resolveWorkspace(args: string[]): { root: string; filteredArgs: string[] } {
  const idx = args.indexOf('--workspace');
  if (idx !== -1 && idx + 1 < args.length) {
    const wsPath = args[idx + 1];
    const filtered = [...args];
    filtered.splice(idx, 2);
    return { root: wsPath, filteredArgs: filtered };
  }
  return { root: process.cwd(), filteredArgs: args };
}

/**
 * Resolve .SEAP paths from a root directory.
 */
function getWorkspace(root: string): WorkspacePaths {
  const seapRoot = path.resolve(root, '.SEAP');
  return {
    root: seapRoot,
    agentCards: path.join(seapRoot, 'agent-cards'),
    inbox: path.join(seapRoot, 'inbox'),
    inboxProcessed: path.join(seapRoot, 'inbox', 'processed'),
    outbox: path.join(seapRoot, 'outbox'),
    eventQueue: path.join(seapRoot, 'event-queue'),
    tasks: path.join(seapRoot, 'tasks'),
    plans: path.join(seapRoot, 'plans'),
    evidence: path.join(seapRoot, 'evidence'),
    codegraph: path.join(seapRoot, 'codegraph'),
    codegraphSymbols: path.join(seapRoot, 'codegraph', 'symbols'),
    codegraphDeps: path.join(seapRoot, 'codegraph', 'deps'),
    codegraphCallGraph: path.join(seapRoot, 'codegraph', 'callgraph'),
    codegraphRefs: path.join(seapRoot, 'codegraph', 'refs'),
  };
}

/**
 * Validate an AgentId (PascalCase) and return typed value.
 */
function asAgentId(value: string): AgentId {
  if (!VALID_AGENT_IDS.has(value)) {
    throw new Error(
      `Invalid agent "${value}". Expected one of: ${[...VALID_AGENT_IDS].join(', ')}`,
    );
  }
  return value as AgentId;
}

/**
 * Validate a MessageType and return typed value.
 */
function asMessageType(value: string): MessageType {
  if (!VALID_MESSAGE_TYPES.has(value)) {
    throw new Error(
      `Invalid message type "${value}". Expected one of: ${[...VALID_MESSAGE_TYPES].join(', ')}`,
    );
  }
  return value as MessageType;
}

/**
 * Validate a TaskStatus and return typed value.
 */
function asTaskStatus(value: string): TaskStatus {
  if (!VALID_TASK_STATUSES.has(value)) {
    throw new Error(
      `Invalid task status "${value}". Expected one of: ${[...VALID_TASK_STATUSES].join(', ')}`,
    );
  }
  return value as TaskStatus;
}

// ── Plan Persistence ─────────────────────────────────────────────────────

function savePlan(workspace: WorkspacePaths, plan: PlanObject): void {
  const filePath = path.join(workspace.plans, `${plan.session_id}.json`);
  const content = JSON.stringify(plan, null, 2) + '\n';
  fs.writeFileSync(filePath, content, 'utf-8');
}



function listPlanFiles(workspace: WorkspacePaths): PlanObject[] {
  if (!fs.existsSync(workspace.plans)) {
    return [];
  }
  const files = fs.readdirSync(workspace.plans).filter((f) => f.endsWith('.json'));
  const plans: PlanObject[] = [];
  for (const file of files) {
    try {
      const content = fs.readFileSync(path.join(workspace.plans, file), 'utf-8');
      plans.push(JSON.parse(content) as PlanObject);
    } catch {
      // skip corrupted files
    }
  }
  return plans;
}

export {
  VALID_AGENT_IDS,
  VALID_MESSAGE_TYPES,
  VALID_TASK_STATUSES,
  randomId,
  resolveWorkspace,
  getWorkspace,
  asAgentId,
  asMessageType,
  asTaskStatus,
  savePlan,
  listPlanFiles,
};
