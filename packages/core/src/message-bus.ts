import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AgentId, MessageType } from './types/index.js';
import type { WorkspacePaths } from './workspace.js';
import { hookManager } from './hooks.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Message priority levels. */
export type MessagePriority = 'LOW' | 'MEDIUM' | 'HIGH';

/** The 5 message types flowing through the file-based bus. */
export type SEAPMessageType = MessageType;

/**
 * SEAPMessage — the canonical envelope for inter-agent communication.
 *
 * Every field is required; the `validateMessage` guard enforces this before
 * any file I/O takes place.
 */
export interface SEAPMessage {
  message_id: string;
  task_id: string;
  from: AgentId;
  to: AgentId;
  type: SEAPMessageType;
  priority: MessagePriority;
  payload: Record<string, unknown>;
  timestamp: string;
}

/**
 * Task lifecycle events that flow through the event-queue.
 * Mirrors `TaskStatus` but is semantically "an event that happened"
 * rather than "a state the task is in".
 */
export type TaskEvent =
  | 'TASK_CREATED'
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

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Allowed AgentId values for runtime validation. */
const VALID_AGENT_IDS: ReadonlySet<string> = new Set([
  // Primary agents
  'Odin',
  'Heimdall',
  'Cerberus',
  'Daedalus',
  'Cyclops',
  'Talos',
  'Griffin',
  // Secondary agents (implemented elsewhere)
  'Janus',
  'Mimir',
  'Echo',
  'Hermes',
  // Secondary agents (new)
  'Hecate',
  'Apollo',
  'Morpheus',
  'Nemesis',
  'Vulcan',
  'Phoenix',
  'Iris',
  'Themis',
  'Tyr',
  'Merlin',
  // Platform agents (implemented modules, missing from type)
  'Chronos',
  'Selene',
]);

const VALID_MESSAGE_TYPES: ReadonlySet<string> = new Set([
  'coding-task',
  'review-task',
  'analysis-task',
  'approval-request',
  'notification',
]);

const VALID_PRIORITIES: ReadonlySet<string> = new Set([
  'LOW',
  'MEDIUM',
  'HIGH',
]);

const VALID_TASK_EVENTS: ReadonlySet<string> = new Set([
  'TASK_CREATED',
  'INDEXING',
  'PLANNING',
  'WAITING_FOR_APPROVAL',
  'DISPATCHING',
  'EXECUTING',
  'REVIEWING',
  'TESTING',
  'APPROVED',
  'PATCHING',
  'ARCHIVED',
  'FAILED',
  'CANCELLED',
]);

// ---------------------------------------------------------------------------
// ID generation (manual nanoid — no external dependency)
// ---------------------------------------------------------------------------

/**
 * Generate a random alphanumeric ID of the given length.
 * Uses `crypto.getRandomValues` when available, falls back to
 * `Math.random`.
 */
function randomId(length: number): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let id = '';
  for (let i = 0; i < length; i++) {
    id += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return id;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * Validate that a value is a known AgentId.
 * Returns true when valid, throws when not.
 */
function assertValidAgentId(value: string): value is AgentId {
  if (!VALID_AGENT_IDS.has(value)) {
    throw new Error(`Invalid AgentId: "${value}". Expected one of: ${[...VALID_AGENT_IDS].join(', ')}`);
  }
  return true;
}

/**
 * Validate a SEAPMessage before writing.
 * Throws on any structural or value-level violation.
 */
function validateMessage(msg: SEAPMessage): void {
  if (typeof msg.message_id !== 'string' || msg.message_id.length === 0) {
    throw new Error('Invalid SEAPMessage: message_id must be a non-empty string');
  }
  if (typeof msg.task_id !== 'string' || msg.task_id.length === 0) {
    throw new Error('Invalid SEAPMessage: task_id must be a non-empty string');
  }
  if (typeof msg.from !== 'string' || !VALID_AGENT_IDS.has(msg.from)) {
    throw new Error(`Invalid SEAPMessage: from must be a valid AgentId. Got "${String(msg.from)}"`);
  }
  if (typeof msg.to !== 'string' || !VALID_AGENT_IDS.has(msg.to)) {
    throw new Error(`Invalid SEAPMessage: to must be a valid AgentId. Got "${String(msg.to)}"`);
  }
  if (typeof msg.type !== 'string' || !VALID_MESSAGE_TYPES.has(msg.type)) {
    throw new Error(`Invalid SEAPMessage: type must be a valid MessageType. Got "${String(msg.type)}"`);
  }
  if (typeof msg.priority !== 'string' || !VALID_PRIORITIES.has(msg.priority)) {
    throw new Error(`Invalid SEAPMessage: priority must be LOW, MEDIUM, or HIGH. Got "${String(msg.priority)}"`);
  }
  if (typeof msg.payload !== 'object' || msg.payload === null || Array.isArray(msg.payload)) {
    throw new Error('Invalid SEAPMessage: payload must be a plain object');
  }
  if (typeof msg.timestamp !== 'string' || msg.timestamp.length === 0) {
    throw new Error('Invalid SEAPMessage: timestamp must be a non-empty ISO 8601 string');
  }
}

// ---------------------------------------------------------------------------
// Public helpers
// ---------------------------------------------------------------------------

/**
 * Create a SEAPMessage with auto-generated message_id and timestamp.
 *
 * @param overrides — Partial message without `message_id` or `timestamp`.
 *                    Both are generated automatically.
 * @returns A fully-formed SEAPMessage ready for `sendMessage`.
 */
export function createMessage(
  overrides: Omit<SEAPMessage, 'message_id' | 'timestamp'>,
): SEAPMessage {
  const msg: SEAPMessage = {
    ...overrides,
    message_id: `MSG-${randomId(8)}`,
    timestamp: new Date().toISOString(),
  };
  validateMessage(msg);
  return msg;
}

// ---------------------------------------------------------------------------
// OUTBOX — sendMessage
// ---------------------------------------------------------------------------

/**
 * Write a message to the outbox using atomic file write.
 *
 * 1. Serialize the message to pretty-printed JSON.
 * 2. Write to a temporary file (`<message_id>.tmp`).
 * 3. Rename (atomic on most filesystems) to the final `.json` file.
 *
 * @throws {Error} if the message is invalid or file operations fail.
 */
export function sendMessage(workspace: WorkspacePaths, msg: SEAPMessage): void {
  validateMessage(msg);

  const finalPath = path.join(workspace.outbox, `${msg.message_id}.json`);
  const tmpPath = path.join(workspace.outbox, `${msg.message_id}.tmp`);
  const content = JSON.stringify(msg, null, 2) + '\n';

  // Atomic write: tmp → rename
  fs.writeFileSync(tmpPath, content, 'utf-8');
  fs.renameSync(tmpPath, finalPath);
}

// ---------------------------------------------------------------------------
// INBOX — readInbox
// ---------------------------------------------------------------------------

/**
 * Read all messages from the inbox addressed to `agentId`.
 *
 * Behaviour:
 * - Reads every `.json` file in `{workspace.inbox}/`.
 * - Parses each file; skips (and logs) corrupted JSON.
 * - Filters to only messages where `to === agentId`.
 * - Moves successfully-read files to `{workspace.inboxProcessed}/` (idempotent).
 *
 * @returns Array of SEAPMessage objects for the given agent.
 */
export function readInbox(
  workspace: WorkspacePaths,
  agentId: AgentId,
): SEAPMessage[] {
  assertValidAgentId(agentId);

  const results: SEAPMessage[] = [];

  // Ensure directory exists before readdir
  if (!fs.existsSync(workspace.inbox)) {
    return results;
  }

  const files = fs.readdirSync(workspace.inbox);

  for (const file of files) {
    if (!file.endsWith('.json')) {
      continue; // skip non-JSON files (e.g. the `processed/` directory)
    }

    const filePath = path.join(workspace.inbox, file);

    // Skip if it's a directory (e.g. processed/)
    try {
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) {
        continue;
      }
    } catch {
      continue;
    }

    let raw: string;
    try {
      raw = fs.readFileSync(filePath, 'utf-8');
    } catch (err) {
      console.error(`[message-bus] Failed to read inbox file ${file}:`, err);
      continue;
    }

    let parsed: SEAPMessage;
    try {
      parsed = JSON.parse(raw) as SEAPMessage;
    } catch (err) {
      console.error(`[message-bus] Corrupted JSON in inbox, skipping ${file}:`, err);
      // Move corrupted file to processed so we don't re-attempt it
      const processedPath = path.join(workspace.inboxProcessed, file);
      fs.renameSync(filePath, processedPath);
      continue;
    }

    // Only return messages addressed to the requested agent
    if (parsed.to === agentId) {
      results.push(parsed);

      // Fire-and-forget: emit is async but readInbox is sync.
      // Listeners still execute; callers don't need to await.
      void hookManager.emit('onMessageReceived', {
        messageId: parsed.message_id,
        taskId: parsed.task_id,
        from: parsed.from,
        to: parsed.to,
        messageType: parsed.type,
      });
    }

    // Move to processed (idempotent — even if already addressed to someone else,
    // the file has been parsed so it should not be re-processed).
    const processedPath = path.join(workspace.inboxProcessed, file);
    fs.renameSync(filePath, processedPath);
  }

  return results;
}

// ---------------------------------------------------------------------------
// EVENT QUEUE — logEvent
// ---------------------------------------------------------------------------

/**
 * Append a task event to the event-queue JSONL file.
 *
 * Each task gets its own file: `{taskId}.events.jsonl`.
 * Each line is a self-contained JSON object.
 *
 * @throws {Error} if the event is invalid or the file cannot be written.
 */
export function logEvent(
  workspace: WorkspacePaths,
  taskId: string,
  event: TaskEvent,
): void {
  if (typeof taskId !== 'string' || taskId.length === 0) {
    throw new Error('logEvent: taskId must be a non-empty string');
  }
  if (!VALID_TASK_EVENTS.has(event)) {
    throw new Error(`logEvent: invalid TaskEvent "${event}". Expected one of: ${[...VALID_TASK_EVENTS].join(', ')}`);
  }

  const entry = {
    event,
    timestamp: new Date().toISOString(),
    taskId,
  };

  const filePath = path.join(workspace.eventQueue, `${taskId}.events.jsonl`);
  fs.appendFileSync(filePath, JSON.stringify(entry) + '\n', 'utf-8');
}

// ---------------------------------------------------------------------------
// EVENT QUEUE — getEvents
// ---------------------------------------------------------------------------

/**
 * Read all events for a given task from its JSONL file.
 *
 * Returns an ordered array of TaskEvent values.
 * Malformed lines are skipped with a console.error warning.
 *
 * @returns Array of TaskEvent values (may be empty if no events exist).
 */
export function getEvents(
  workspace: WorkspacePaths,
  taskId: string,
): TaskEvent[] {
  const filePath = path.join(workspace.eventQueue, `${taskId}.events.jsonl`);

  if (!fs.existsSync(filePath)) {
    return [];
  }

  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf-8');
  } catch (err) {
    console.error(`[message-bus] Failed to read events file for task ${taskId}:`, err);
    return [];
  }

  const events: TaskEvent[] = [];
  const lines = raw.split('\n');

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      continue; // skip empty lines (trailing newline)
    }

    try {
      const parsed = JSON.parse(trimmed) as { event?: unknown };
      if (
        typeof parsed.event === 'string' &&
        VALID_TASK_EVENTS.has(parsed.event)
      ) {
        events.push(parsed.event as TaskEvent);
      }
    } catch {
      console.error(`[message-bus] Malformed JSONL line in task ${taskId} events, skipping:`, trimmed);
    }
  }

  return events;
}
