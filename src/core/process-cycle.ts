/**
 * SEAP Process Cycle
 *
 * Orchestrates a single processing cycle:
 * 1. Acquire file-based lock (prevents concurrent cycles)
 * 2. Run processAll (pipeline processes outbox messages)
 * 3. Run runWatchdog (detect stuck/failed tasks, auto-retry)
 * 4. Release lock
 * 5. Return combined report
 *
 * This is the main entry point for the automated processing loop.
 * Call it on a schedule or manually — it is NOT a background thread.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { WorkspacePaths } from './workspace.js';
import { SEAPError } from './workspace.js';
import { processAll } from './agent-runtime.js';
import type { ProcessReport } from './agent-runtime.js';
import { runWatchdog } from './watchdog.js';
import type { WatchdogReport, WatchdogConfig } from './watchdog.js';

// ── Types ─────────────────────────────────────────────────────────────────

/** Combined report from a single process cycle. */
export interface ProcessCycleResult {
  /** Runtime report from processAll (pipeline processing). */
  runtime: ProcessReport;
  /** Watchdog report from runWatchdog (stuck/failed task detection). */
  watchdog: WatchdogReport;
}

/** Configuration for a process cycle. */
export interface ProcessCycleConfig {
  /** Watchdog configuration (optional, defaults applied). */
  watchdogConfig?: WatchdogConfig;
}

// ── Constants ─────────────────────────────────────────────────────────────

/** Lock file path inside the .SEAP directory. */
const LOCKFILE_NAME = 'process-cycle.lock';

/** Maximum time to wait for lock acquisition (ms). */
const LOCK_TIMEOUT_MS = 10_000;

/** Polling interval while waiting for lock (ms). */
const LOCK_POLL_MS = 100;

// ── Helpers ───────────────────────────────────────────────────────────────

/**
 * Attempt to acquire the process cycle lock.
 *
 * Uses a file-based lock: writes PID to lockfile.
 * Throws if lock cannot be acquired within timeout.
 *
 * @param lockPath — Absolute path to the lock file.
 * @throws {SEAPError} with code 'LOCK_TIMEOUT' if lock cannot be acquired.
 */
function acquireLock(lockPath: string): void {
  const deadline = Date.now() + LOCK_TIMEOUT_MS;

  while (Date.now() < deadline) {
    try {
      // Try to create lockfile exclusively — fails if exists
      fs.writeFileSync(lockPath, String(process.pid), {
        flag: 'wx', // exclusive create
        encoding: 'utf-8',
      });
      return; // Lock acquired
    } catch (err) {
      const nodeErr = err as NodeJS.ErrnoException;
      if (nodeErr.code === 'EEXIST') {
        // Lock exists — wait and retry
        // Synchronous sleep via busy-wait (acceptable for short waits)
        const now = Date.now();
        while (Date.now() - now < LOCK_POLL_MS) {
          // busy wait
        }
        continue;
      }
      throw new SEAPError(
        'LOCK_ERROR',
        `Failed to acquire lock: ${nodeErr.message}`,
      );
    }
  }

  throw new SEAPError(
    'LOCK_TIMEOUT',
    `Could not acquire lock within ${LOCK_TIMEOUT_MS}ms — another cycle may be running`,
  );
}

/**
 * Release the process cycle lock by removing the lockfile.
 *
 * @param lockPath — Absolute path to the lock file.
 */
function releaseLock(lockPath: string): void {
  try {
    if (fs.existsSync(lockPath)) {
      fs.unlinkSync(lockPath);
    }
  } catch {
    // Best-effort release — log but don't throw
    console.error(`[process-cycle] Failed to release lock: ${lockPath}`);
  }
}

// ── Core Functions ────────────────────────────────────────────────────────

/**
 * Run a single process cycle against the workspace.
 *
 * Steps:
 * 1. Acquire file-based lock
 * 2. Run processAll (process outbox messages via pipeline)
 * 3. Run runWatchdog (detect stuck/failed tasks)
 * 4. Release lock
 * 5. Return combined report
 *
 * @param workspace — Workspace paths.
 * @param config — Optional cycle configuration.
 * @returns ProcessCycleResult with runtime and watchdog reports.
 * @throws {SEAPError} if lock cannot be acquired.
 */
export async function runProcessCycle(
  workspace: WorkspacePaths,
  config?: ProcessCycleConfig,
): Promise<ProcessCycleResult> {
  const lockPath = path.join(workspace.root, LOCKFILE_NAME);

  // 1. Acquire lock
  acquireLock(lockPath);

  try {
    // 2. Run processAll (runtime)
    const runtime = await processAll(workspace);

    // 3. Run runWatchdog
    const watchdog = runWatchdog(workspace, config?.watchdogConfig);

    // 4. Return combined report (lock released in finally)
    return { runtime, watchdog };
  } finally {
    // 5. Release lock (always, even on error)
    releaseLock(lockPath);
  }
}
