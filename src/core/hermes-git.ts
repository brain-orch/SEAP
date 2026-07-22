/**
 * SEAP HERMES Git Integration
 *
 * Provides git operations for the SEAP workspace: status, add, commit, push,
 * log, diff, and task-aware commits. All functions delegate to the git CLI
 * via child_process.execSync — no pure-JS git implementation.
 *
 * HERMES is the Platform layer agent responsible for infrastructure and
 * deployment operations including version control.
 */

import { execSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AgentHandler } from './agent-runtime.js';
import type { WorkspacePaths } from './workspace.js';
import { SEAPError } from './workspace.js';
import type { SEAPMessage } from './message-bus.js';

// ── Types ─────────────────────────────────────────────────────────────────

/** Result of a git status check. */
export interface GitStatus {
  /** Current branch name. */
  branch: string;
  /** Whether the working tree is clean (no modified/staged/untracked files). */
  clean: boolean;
  /** List of changed files (porcelain output lines). */
  files: string[];
}

/** A parsed git commit. */
export interface GitCommit {
  /** Full commit hash (40 chars). */
  hash: string;
  /** Author name. */
  author: string;
  /** Commit date (ISO-ish). */
  date: string;
  /** Commit message (first line). */
  message: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────

const GIT_TIMEOUT = 30_000;

/**
 * Execute a git command synchronously, returning the trimmed stdout.
 *
 * Uses stdio:'pipe' to prevent output from leaking to the console.
 * Returns the error message string on failure (never throws).
 *
 * @param args — Arguments to pass to git (e.g., ['status', '--porcelain']).
 * @returns Trimmed stdout on success, or error message string on failure.
 */
function gitExec(args: string[]): string {
  try {
    const result = execSync(`git ${args.join(' ')}`, {
      stdio: 'pipe',
      timeout: GIT_TIMEOUT,
      encoding: 'utf-8',
      windowsHide: true,
    });
    return result.trim();
  } catch (err) {
    if (err instanceof Error) {
      // execSync throws on non-zero exit code; the message includes stderr
      return `Error: ${err.message}`;
    }
    return `Error: ${String(err)}`;
  }
}

// ── Core Functions ────────────────────────────────────────────────────────

/**
 * Get the current git status of the repository.
 *
 * Parses `git status --porcelain --branch` to extract the branch name,
 * clean flag, and list of changed files.
 *
 * @returns GitStatus with branch, clean flag, and file list.
 */
export function gitStatus(): GitStatus {
  const output = gitExec(['status', '--porcelain', '--branch']);

  if (output.startsWith('Error:')) {
    return { branch: 'unknown', clean: true, files: [] };
  }

  const lines = output.split('\n').filter((line) => line.length > 0);

  // First line is the branch info: ## branch...remote [ahead N] [behind M]
  const branchLine = lines[0] ?? '';
  const branchMatch = branchLine.match(/^## (.+?)(?:\.\.\.|$)/);
  const branch = branchMatch?.[1] ?? 'unknown';

  // Remaining lines are file changes (porcelain format)
  const files = lines.slice(1).map((line) => line.substring(3)); // Remove XY prefix

  return {
    branch,
    clean: files.length === 0,
    files,
  };
}

/**
 * Stage files for the next commit.
 *
 * @param files — Array of file paths relative to the repository root.
 * @returns void on success, error message string on failure.
 */
export function gitAdd(files: string[]): string | void {
  if (files.length === 0) {
    return;
  }

  const output = gitExec(['add', ...files]);

  if (output.startsWith('Error:')) {
    return output;
  }
}

/**
 * Create a commit with the given message.
 *
 * Uses non-interactive `git commit -m "message"` per shell_strategy.md.
 *
 * @param message — Commit message.
 * @returns Commit hash on success, error message string on failure.
 */
export function gitCommit(message: string): string {
  const output = gitExec(['commit', '-m', `"${message}"`]);

  if (output.startsWith('Error:')) {
    return output;
  }

  // Parse the commit hash from output like "[main abc1234] Message"
  // or use git rev-parse HEAD to get the full hash
  const hashOutput = gitExec(['rev-parse', 'HEAD']);

  if (hashOutput.startsWith('Error:')) {
    // Fallback: try to extract from commit output
    const hashMatch = output.match(/\[.+? ([a-f0-9]+)\]/);
    return hashMatch?.[1] ?? 'unknown';
  }

  return hashOutput;
}

/**
 * Push commits to a remote repository.
 *
 * Uses non-interactive `git push remote branch` per shell_strategy.md.
 *
 * @param remote — Remote name (default: 'origin').
 * @param branch — Branch name (default: 'main').
 * @returns void on success, error message string on failure.
 */
export function gitPush(remote = 'origin', branch = 'main'): string | void {
  const output = gitExec(['push', remote, branch]);

  if (output.startsWith('Error:')) {
    return output;
  }

  return 'Push successful';
}

/**
 * Get the git log as an array of parsed commits.
 *
 * @param maxCount — Maximum number of commits to return (default: 10).
 * @returns Array of GitCommit objects.
 */
export function gitLog(maxCount = 10): GitCommit[] {
  const output = gitExec([
    'log',
    `--max-count=${maxCount}`,
    '--pretty=format:%H|%an|%ai|%s',
  ]);

  if (output.startsWith('Error:') || output === '') {
    return [];
  }

  const lines = output.split('\n').filter((line) => line.length > 0);

  return lines.map((line) => {
    const [hash, author, date, ...messageParts] = line.split('|');
    return {
      hash: hash ?? '',
      author: author ?? '',
      date: date ?? '',
      message: messageParts.join('|'),
    };
  });
}

/**
 * Get the diff of the working tree against a target.
 *
 * @param target — Branch or commit to diff against (default: HEAD).
 * @returns Diff text as a string.
 */
export function gitDiff(target = 'HEAD'): string {
  const output = gitExec(['diff', target]);

  if (output.startsWith('Error:')) {
    return output;
  }

  return output;
}

// ── Task-Aware Commit ─────────────────────────────────────────────────────

/** Task states that allow committing. */
const COMMITTABLE_STATES = ['REVIEWING', 'TESTING', 'APPROVED'] as const;

/**
 * Stage all changes and create a commit with a task reference.
 *
 * Verifies the task is in a committable state (REVIEWING, TESTING, or APPROVED)
 * before proceeding. Creates a commit message in the format:
 *   [taskId] message
 *
 * @param taskId — The SEAP task ID (e.g., "SEAP-20260721-abc-123456").
 * @param message — The commit message (will be prefixed with taskId).
 * @param workspace — Workspace paths (used to locate the tasks directory).
 * @returns Commit hash on success, throws SEAPError on invalid state.
 */
export function seapCommit(
  taskId: string,
  message: string,
  workspace: WorkspacePaths,
): string {
  // Read task state file
  const taskPath = path.join(workspace.tasks, `${taskId}.json`);

  if (!fs.existsSync(taskPath)) {
    throw new SEAPError('ENOTASK', `Task file not found: ${taskId}`);
  }

  let taskData: Record<string, unknown>;

  try {
    const raw = fs.readFileSync(taskPath, 'utf-8');
    taskData = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new SEAPError('EINVALID', `Failed to read task file: ${taskId}`);
  }

  // Verify task is in a committable state
  const status = taskData['status'] as string | undefined;

  if (!status || !COMMITTABLE_STATES.includes(status as typeof COMMITTABLE_STATES[number])) {
    throw new SEAPError(
      'EBADSTATE',
      `Task ${taskId} is in state "${status ?? 'unknown'}". ` +
        `Can only commit in states: ${COMMITTABLE_STATES.join(', ')}`,
    );
  }

  // Stage all changes
  const addResult = gitAdd(['-A']);
  if (typeof addResult === 'string') {
    throw new SEAPError('EGIT', `git add failed: ${addResult}`);
  }

  // Create commit with task reference
  const commitMessage = `[${taskId}] ${message}`;
  const hash = gitCommit(commitMessage);

  if (hash.startsWith('Error:')) {
    throw new SEAPError('EGIT', `git commit failed: ${hash}`);
  }

  return hash;
}

// ── Handler ───────────────────────────────────────────────────────────────

/**
 * Create an AgentHandler-compatible handler for HERMES Git operations.
 *
 * Dispatches on the `command` field in the message payload:
 * - { command: 'status' } → gitStatus()
 * - { command: 'commit', taskId: string, message: string } → seapCommit()
 * - { command: 'log', maxCount?: number } → gitLog()
 * - { command: 'push', remote?: string, branch?: string } → gitPush()
 * - { command: 'diff', target?: string } → gitDiff()
 *
 * @param workspace — Workspace paths.
 * @returns AgentHandler function.
 */
export function createHermesHandler(workspace: WorkspacePaths): AgentHandler {
  return async (message: SEAPMessage, _workspace) => {
    const payload = message.payload;
    const command = typeof payload['command'] === 'string'
      ? (payload['command'] as string)
      : null;

    switch (command) {
      case 'status': {
        const status = gitStatus();
        JSON.stringify(status);
        break;
      }

      case 'commit': {
        const taskId = typeof payload['taskId'] === 'string'
          ? (payload['taskId'] as string)
          : '';
        const msg = typeof payload['message'] === 'string'
          ? (payload['message'] as string)
          : '';

        if (!taskId || !msg) {
          return {
            taskId: message.task_id,
            messageType: message.type,
            targetAgent: message.to,
            taskStatus: 'FAILED',
            success: false,
            error: 'Missing required fields: taskId and message',
          };
        }

        try {
          seapCommit(taskId, msg, workspace);
        } catch (err) {
          return {
            taskId: message.task_id,
            messageType: message.type,
            targetAgent: message.to,
            taskStatus: 'FAILED',
            success: false,
            error: err instanceof Error ? err.message : String(err),
          };
        }

        break;
      }

      case 'log': {
        const maxCount = typeof payload['maxCount'] === 'number'
          ? (payload['maxCount'] as number)
          : 10;
        const commits = gitLog(maxCount);
        JSON.stringify(commits);
        break;
      }

      case 'push': {
        const remote = typeof payload['remote'] === 'string'
          ? (payload['remote'] as string)
          : 'origin';
        const branch = typeof payload['branch'] === 'string'
          ? (payload['branch'] as string)
          : 'main';
        const pushResult = gitPush(remote, branch);

        if (typeof pushResult === 'string' && pushResult.startsWith('Error:')) {
          return {
            taskId: message.task_id,
            messageType: message.type,
            targetAgent: message.to,
            taskStatus: 'FAILED',
            success: false,
            error: pushResult,
          };
        }

        break;
      }

      case 'diff': {
        const target = typeof payload['target'] === 'string'
          ? (payload['target'] as string)
          : 'HEAD';
        void gitDiff(target);
        break;
      }

      default:
        return {
          taskId: message.task_id,
          messageType: message.type,
          targetAgent: message.to,
          taskStatus: 'FAILED',
          success: false,
          error: `Unknown command: ${command ?? 'null'}. Expected: status, commit, log, push, diff.`,
        };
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
