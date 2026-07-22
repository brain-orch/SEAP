import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import {
  scheduleTask,
  cancelSchedule,
  getDueSchedules,
  listSchedules,
  enqueueTask,
  processQueue,
  getQueueStatus,
  updateQueueItem,
  registerCron,
  getDueCronEntries,
  markCronFired,
  parseCronExpression,
} from '../core/chronos.js';

describe('CHRONOS Scheduling & Queue Agent', () => {
  let tmpDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-chronos-'));
    workspace = initWorkspace(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── Scheduling ─────────────────────────────────────────────────────────

  describe('scheduleTask', () => {
    it('creates a schedule file', () => {
      const executeAt = new Date(Date.now() + 86400000).toISOString();
      const result = scheduleTask(workspace, 'task-001', executeAt, 'Test task');
      expect(result.success).toBe(true);
      expect(result.taskId).toBe('task-001');
      expect(result.executeAt).toBe(executeAt);
    });

    it('returns taskId even on error', () => {
      const result = scheduleTask(workspace, 'task-002', 'invalid-date', '');
      expect(result.taskId).toBe('task-002');
    });
  });

  describe('cancelSchedule', () => {
    it('cancels an existing schedule', () => {
      scheduleTask(workspace, 'task-003', new Date().toISOString(), 'Cancel me');
      const cancelled = cancelSchedule(workspace, 'task-003');
      expect(cancelled).toBe(true);
    });

    it('returns false for non-existent schedule', () => {
      const result = cancelSchedule(workspace, 'nonexistent');
      expect(result).toBe(false);
    });
  });

  describe('getDueSchedules', () => {
    it('returns empty array when no schedules exist', () => {
      const due = getDueSchedules(workspace);
      expect(due).toHaveLength(0);
    });

    it('returns due schedules and marks them executed', () => {
      scheduleTask(workspace, 'task-due', new Date(0).toISOString(), 'Past task');
      const due = getDueSchedules(workspace);
      expect(due.length).toBeGreaterThanOrEqual(1);
      expect(due[0].status).toBe('executed');
    });

    it('does not return future schedules', () => {
      scheduleTask(workspace, 'task-future', new Date(Date.now() + 9999999999).toISOString(), 'Future');
      const due = getDueSchedules(workspace);
      expect(due).toHaveLength(0);
    });
  });

  describe('listSchedules', () => {
    it('lists all schedules', () => {
      scheduleTask(workspace, 'list-1', new Date().toISOString(), 'Item 1');
      const all = listSchedules(workspace);
      expect(all.length).toBeGreaterThanOrEqual(1);
    });

    it('filters by status', () => {
      const all = listSchedules(workspace, 'pending');
      expect(Array.isArray(all)).toBe(true);
    });
  });

  // ── Queue ─────────────────────────────────────────────────────────────

  describe('enqueueTask', () => {
    it('adds task to queue', () => {
      const result = enqueueTask(workspace, 'queue-001', 'Process me', 'high');
      expect(result).toBe(true);
    });

    it('uses default priority', () => {
      const result = enqueueTask(workspace, 'queue-002', 'Normal priority');
      expect(result).toBe(true);
    });
  });

  describe('processQueue / dequeueNext', () => {
    it('returns null for empty queue', () => {
      const item = processQueue(workspace);
      expect(item).toBeNull();
    });

    it('returns highest priority item first', () => {
      enqueueTask(workspace, 'normal-item', 'Normal', 'normal');
      enqueueTask(workspace, 'high-item', 'High priority', 'high');
      const item = processQueue(workspace);
      expect(item).not.toBeNull();
      expect(item!.taskId).toBe('high-item');
      expect(item!.status).toBe('processing');
    });
  });

  describe('getQueueStatus', () => {
    it('returns zeros for empty queue', () => {
      const status = getQueueStatus(workspace);
      expect(status.totalQueued).toBe(0);
      expect(status.processing).toBe(0);
      expect(status.completed).toBe(0);
      expect(status.failed).toBe(0);
    });

    it('reflects queue state', () => {
      enqueueTask(workspace, 'q1', 'Task 1', 'normal');
      enqueueTask(workspace, 'q2', 'Task 2', 'low');
      const status = getQueueStatus(workspace);
      expect(status.totalQueued).toBe(2);
    });
  });

  describe('updateQueueItem', () => {
    it('marks item as completed', () => {
      enqueueTask(workspace, 'complete-me', 'Complete', 'normal');
      const updated = updateQueueItem(workspace, 'complete-me', 'completed');
      expect(updated).toBe(true);
      const status = getQueueStatus(workspace);
      expect(status.completed).toBe(1);
    });

    it('returns false for non-existent item', () => {
      const result = updateQueueItem(workspace, 'ghost', 'completed');
      expect(result).toBe(false);
    });
  });

  // ── Cron ──────────────────────────────────────────────────────────────

  describe('registerCron', () => {
    it('registers a cron entry', () => {
      const result = registerCron(workspace, 'hourly-check', 'every 1 hour', 'Health check');
      expect(result).toBe(true);
    });
  });

  describe('getDueCronEntries', () => {
    it('returns empty when no cron entries', () => {
      const due = getDueCronEntries(workspace);
      expect(due).toHaveLength(0);
    });

    it('returns due entries based on expression', () => {
      registerCron(workspace, 'frequent', 'every 1 second', 'Quick task');
      const due = getDueCronEntries(workspace);
      expect(due.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('markCronFired', () => {
    it('marks cron entry as fired', () => {
      registerCron(workspace, 'fire-me', 'every 1 hour', 'Fire');
      const fired = markCronFired(workspace, 'fire-me');
      expect(fired).toBe(true);
    });
  });

  describe('parseCronExpression', () => {
    it('parses minutes', () => {
      expect(parseCronExpression('every 5 minutes')).toBe(5 * 60 * 1000);
      expect(parseCronExpression('every 1 minute')).toBe(60 * 1000);
    });

    it('parses hours', () => {
      expect(parseCronExpression('every 2 hours')).toBe(2 * 60 * 60 * 1000);
    });

    it('parses seconds', () => {
      expect(parseCronExpression('every 30 seconds')).toBe(30 * 1000);
    });

    it('returns null for invalid expressions', () => {
      expect(parseCronExpression('daily')).toBeNull();
      expect(parseCronExpression('*/5 * * * *')).toBeNull();
      expect(parseCronExpression('')).toBeNull();
    });
  });
});
