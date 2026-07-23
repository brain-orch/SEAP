/**
 * SEAP JANUS Session Memory Agent
 *
 * Manages session memory, decisions, and pattern tracking.
 * File-based storage using JSONL (append-only) and JSON arrays.
 *
 * Named after JANUS — the Intelligence layer agent responsible for memory.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { WorkspacePaths } from './workspace.js';
import { SEAPError } from './workspace.js';
import type { AgentHandler } from './agent-runtime.js';
import type { SEAPMessage } from './message-bus.js';
import type { ProcessResult } from './pipeline.js';

// ── Types ─────────────────────────────────────────────────────────────────

export interface SessionRecord {
  sessionId: string;
  project: string;
  startedAt: string;
  lastActivity: string;
  tasks: string[];
  decisions: string[];
  events: string[];
}

export interface DecisionRecord {
  id: string;
  sessionId: string;
  decision: string;
  reason: string;
  timestamp: string;
}

export interface PatternRecord {
  id: string;
  error: string;
  solution: string;
  file: string;
  count: number;
}

export interface MemoryStore {
  sessions: SessionRecord[];
  decisions: DecisionRecord[];
  patterns: PatternRecord[];
}

// ── Storage Paths ─────────────────────────────────────────────────────────

interface MemoryPaths {
  sessionsJsonl: string;
  decisionsJson: string;
  patternsJson: string;
}

/**
 * Get storage paths for the memory subsystem.
 */
function getMemoryPaths(workspaceRoot: string): MemoryPaths {
  const memoryDir = path.join(workspaceRoot, 'memory');
  return {
    sessionsJsonl: path.join(memoryDir, 'sessions.jsonl'),
    decisionsJson: path.join(memoryDir, 'decisions.json'),
    patternsJson: path.join(memoryDir, 'patterns.json'),
  };
}

/**
 * Ensure the memory directory exists.
 */
function ensureMemoryDir(workspaceRoot: string): void {
  const memoryDir = path.join(workspaceRoot, 'memory');
  try {
    fs.mkdirSync(memoryDir, { recursive: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
      throw new SEAPError('EACCES', `Failed to create memory directory: ${(err as Error).message}`);
    }
  }
}

// ── JSON Array Helpers ────────────────────────────────────────────────────

/**
 * Read a JSON array file, returns empty array if file doesn't exist.
 */
function readJsonArray<T>(filePath: string): T[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const content = fs.readFileSync(filePath, 'utf-8').trim();
    if (!content) return [];
    return JSON.parse(content) as T[];
  } catch (err) {
    if (err instanceof SyntaxError) {
      throw new SEAPError('EINVAL', `Corrupted JSON in ${filePath}: ${(err as Error).message}`);
    }
    throw new SEAPError('UNKNOWN', `Failed to read ${filePath}: ${(err as Error).message}`);
  }
}

/**
 * Write a JSON array to file (atomic via tmp+rename).
 */
function writeJsonArray<T>(filePath: string, data: T[]): void {
  try {
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    throw new SEAPError('UNKNOWN', `Failed to write ${filePath}: ${(err as Error).message}`);
  }
}

/**
 * Append a JSON line to a JSONL file.
 */
function appendJsonLine(filePath: string, record: unknown): void {
  try {
    fs.appendFileSync(filePath, JSON.stringify(record) + '\n', 'utf-8');
  } catch (err) {
    throw new SEAPError('UNKNOWN', `Failed to append to ${filePath}: ${(err as Error).message}`);
  }
}

/**
 * Read all lines from a JSONL file, returns empty array if file doesn't exist.
 */
function readJsonLines<T>(filePath: string): T[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const content = fs.readFileSync(filePath, 'utf-8').trim();
    if (!content) return [];
    return content.split('\n').map((line) => JSON.parse(line) as T);
  } catch (err) {
    if (err instanceof SyntaxError) {
      throw new SEAPError('EINVAL', `Corrupted JSONL in ${filePath}: ${(err as Error).message}`);
    }
    throw new SEAPError('UNKNOWN', `Failed to read ${filePath}: ${(err as Error).message}`);
  }
}

// ── ID Generation ─────────────────────────────────────────────────────────

/**
 * Generate a unique session ID.
 */
function generateSessionId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `ses_${timestamp}_${random}`;
}

/**
 * Generate a unique record ID.
 */
function generateRecordId(prefix: string): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `${prefix}_${timestamp}_${random}`;
}

// ── Public API ────────────────────────────────────────────────────────────

/**
 * Start a new session. Creates session file in .SEAP/memory/sessions.jsonl.
 *
 * @param workspace - Workspace paths.
 * @param project - Project name.
 * @returns The generated sessionId.
 */
export function startSession(workspace: WorkspacePaths, project: string): string {
  ensureMemoryDir(workspace.root);
  const paths = getMemoryPaths(workspace.root);

  const sessionId = generateSessionId();
  const now = new Date().toISOString();

  const record: SessionRecord = {
    sessionId,
    project,
    startedAt: now,
    lastActivity: now,
    tasks: [],
    decisions: [],
    events: [],
  };

  appendJsonLine(paths.sessionsJsonl, record);
  return sessionId;
}

/**
 * End a session. Updates lastActivity timestamp.
 *
 * @param workspace - Workspace paths.
 * @param sessionId - The session to end.
 * @throws {SEAPError} if session not found.
 */
export function endSession(workspace: WorkspacePaths, sessionId: string): void {
  const paths = getMemoryPaths(workspace.root);
  const sessions = readJsonLines<SessionRecord>(paths.sessionsJsonl);

  const index = sessions.findIndex((s) => s.sessionId === sessionId);
  if (index === -1) {
    throw new SEAPError('EINVAL', `Session not found: ${sessionId}`);
  }

  sessions[index].lastActivity = new Date().toISOString();

  // Write back as JSONL (one JSON object per line)
  const tmpPath = `${paths.sessionsJsonl}.tmp`;
  const content = sessions.map((s) => JSON.stringify(s)).join('\n') + '\n';
  fs.writeFileSync(tmpPath, content, 'utf-8');
  fs.renameSync(tmpPath, paths.sessionsJsonl);
}

/**
 * Record a decision for a session.
 *
 * @param workspace - Workspace paths.
 * @param sessionId - The session this decision belongs to.
 * @param decision - The decision text.
 * @param reason - The reason for the decision.
 */
export function recordDecision(
  workspace: WorkspacePaths,
  sessionId: string,
  decision: string,
  reason: string,
): DecisionRecord {
  ensureMemoryDir(workspace.root);
  const paths = getMemoryPaths(workspace.root);

  const record: DecisionRecord = {
    id: generateRecordId('dec'),
    sessionId,
    decision,
    reason,
    timestamp: new Date().toISOString(),
  };

  const decisions = readJsonArray<DecisionRecord>(paths.decisionsJson);
  decisions.push(record);
  writeJsonArray(paths.decisionsJson, decisions);

  return record;
}

/**
 * Record an event for a session.
 *
 * @param workspace - Workspace paths.
 * @param sessionId - The session this event belongs to.
 * @param event - The event text.
 */
export function recordEvent(workspace: WorkspacePaths, sessionId: string, event: string): void {
  ensureMemoryDir(workspace.root);
  const paths = getMemoryPaths(workspace.root);

  const sessions = readJsonLines<SessionRecord>(paths.sessionsJsonl);
  const sessionIndex = sessions.findIndex((s) => s.sessionId === sessionId);

  if (sessionIndex === -1) {
    throw new SEAPError('EINVAL', `Session not found: ${sessionId}`);
  }

  sessions[sessionIndex].events.push(event);
  sessions[sessionIndex].lastActivity = new Date().toISOString();

  const tmpPath = `${paths.sessionsJsonl}.tmp`;
  const content = sessions.map((s) => JSON.stringify(s)).join('\n') + '\n';
  fs.writeFileSync(tmpPath, content, 'utf-8');
  fs.renameSync(tmpPath, paths.sessionsJsonl);
}

/**
 * Get recent context for a project. Returns formatted summary.
 *
 * @param workspace - Workspace paths.
 * @param project - Project name to filter by.
 * @param limit - Max number of sessions to include (default: 5).
 * @returns Formatted context string.
 */
export function getRecentContext(
  workspace: WorkspacePaths,
  project: string,
  limit: number = 5,
): string {
  const paths = getMemoryPaths(workspace.root);
  const sessions = readJsonLines<SessionRecord>(paths.sessionsJsonl);
  const decisions = readJsonArray<DecisionRecord>(paths.decisionsJson);

  // Filter sessions by project
  const projectSessions = sessions
    .filter((s) => s.project === project)
    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
    .slice(0, limit);

  if (projectSessions.length === 0) return '';

  const lines: string[] = [];

  for (const session of projectSessions) {
    lines.push(`Session: ${session.sessionId}`);
    lines.push(`  Started: ${session.startedAt}`);
    lines.push(`  Last Activity: ${session.lastActivity}`);

    // Get decisions for this session
    const sessionDecisions = decisions.filter((d) => d.sessionId === session.sessionId);
    if (sessionDecisions.length > 0) {
      lines.push('  Decisions:');
      for (const dec of sessionDecisions) {
        lines.push(`    - ${dec.decision}`);
      }
    }

    // Get events for this session
    if (session.events.length > 0) {
      lines.push('  Events:');
      for (const evt of session.events.slice(-3)) {
        lines.push(`    - ${evt}`);
      }
    }

    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Find similar failures by error substring matching.
 *
 * @param workspace - Workspace paths.
 * @param error - Error string to search for.
 * @returns Array of matching patterns sorted by count (descending).
 */
export function findSimilarFailures(workspace: WorkspacePaths, error: string): PatternRecord[] {
  const paths = getMemoryPaths(workspace.root);
  const patterns = readJsonArray<PatternRecord>(paths.patternsJson);

  // Name-based matching: check if error is a substring of pattern.error or vice versa
  const matching = patterns.filter(
    (p) => p.error.includes(error) || error.includes(p.error),
  );

  return matching.sort((a, b) => b.count - a.count);
}

/**
 * Record a failure pattern.
 *
 * @param workspace - Workspace paths.
 * @param error - The error message/pattern.
 * @param solution - The solution that worked.
 * @param file - The file where the fix was applied.
 * @returns The created PatternRecord.
 */
export function recordPattern(
  workspace: WorkspacePaths,
  error: string,
  solution: string,
  file: string,
): PatternRecord {
  ensureMemoryDir(workspace.root);
  const paths = getMemoryPaths(workspace.root);

  const patterns = readJsonArray<PatternRecord>(paths.patternsJson);

  // Check if this exact error pattern already exists
  const existing = patterns.find((p) => p.error === error && p.file === file);
  if (existing) {
    existing.count += 1;
    existing.solution = solution; // Update with latest solution
    writeJsonArray(paths.patternsJson, patterns);
    return existing;
  }

  const record: PatternRecord = {
    id: generateRecordId('pat'),
    error,
    solution,
    file,
    count: 1,
  };

  patterns.push(record);
  writeJsonArray(paths.patternsJson, patterns);
  return record;
}

// ── Agent Handler ─────────────────────────────────────────────────────────

/**
 * Create an AgentHandler-compatible handler for JANUS memory agent.
 *
 * @param workspace - Workspace paths.
 * @returns AgentHandler function.
 */
export function createJanusHandler(workspace: WorkspacePaths): AgentHandler {
  return async (message: SEAPMessage, _workspace: WorkspacePaths): Promise<ProcessResult> => {
    const objective = typeof message.payload['objective'] === 'string'
      ? (message.payload['objective'] as string)
      : 'No objective specified';

    // Extract action from objective
    const action = objective.toLowerCase();

    if (action.includes('session') && action.includes('start')) {
      startSession(workspace, 'seap');
    } else if (action.includes('context')) {
      getRecentContext(workspace, 'seap');
    } else if (action.includes('pattern')) {
      findSimilarFailures(workspace, objective);
    } else {
      // acknowledge objective
      void objective;
    }

    return {
      taskId: message.task_id,
      messageType: message.type,
      targetAgent: message.to,
      taskStatus: 'EXECUTING',
      success: true,
    };
  };
}
