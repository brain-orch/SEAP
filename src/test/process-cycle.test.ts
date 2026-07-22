import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import { runProcessCycle } from '../core/process-cycle.js';

describe('Process Cycle', () => {
  let tmpDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-cycle-'));
    workspace = initWorkspace(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns a ProcessCycleResult with runtime and watchdog fields', async () => {
    const result = await runProcessCycle(workspace);
    expect(result).toHaveProperty('runtime');
    expect(result).toHaveProperty('watchdog');
  });

  it('runtime report includes startedAt, completedAt, pipeline, totalProcessed, totalErrors', async () => {
    const result = await runProcessCycle(workspace);
    expect(typeof result.runtime.startedAt).toBe('string');
    expect(typeof result.runtime.completedAt).toBe('string');
    expect(result.runtime.pipeline).toBeDefined();
    expect(typeof result.runtime.totalProcessed).toBe('number');
    expect(typeof result.runtime.totalErrors).toBe('number');
  });

  it('watchdog report includes expected fields', async () => {
    const result = await runProcessCycle(workspace);
    expect(typeof result.watchdog.checkedAt).toBe('string');
    expect(Array.isArray(result.watchdog.tasksStuck)).toBe(true);
    expect(Array.isArray(result.watchdog.tasksAutoRetried)).toBe(true);
    expect(Array.isArray(result.watchdog.tasksTimedOut)).toBe(true);
    expect(Array.isArray(result.watchdog.actionsTaken)).toBe(true);
    expect(Array.isArray(result.watchdog.errors)).toBe(true);
  });

  it('lock file is cleaned up after cycle completes', async () => {
    const lockPath = path.join(tmpDir, 'process-cycle.lock');
    expect(fs.existsSync(lockPath)).toBe(false);
    await runProcessCycle(workspace);
    expect(fs.existsSync(lockPath)).toBe(false);
  });

  it('rejects concurrent cycles with same lock', async () => {
    // Acquire lock manually at workspace.root (where acquirLock looks)
    const lockPath = path.join(workspace.root, 'process-cycle.lock');
    fs.writeFileSync(lockPath, '99999', { flag: 'wx' });

    await expect(runProcessCycle(workspace)).rejects.toThrow(/LOCK_TIMEOUT|Could not acquire lock/);
  });
});
