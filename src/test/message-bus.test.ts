import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import {
  createMessage,
  sendMessage,
  readInbox,
  logEvent,
  getEvents,
} from '../core/message-bus.js';
import type { SEAPMessage, TaskEvent } from '../core/message-bus.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'seap-msgbus-'));
}

function rmrf(dirPath: string): void {
  try {
    fs.rmSync(dirPath, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors in tests
  }
}

/** Create a minimal valid SEAPMessage for tests. */
function makeMessage(overrides: Partial<SEAPMessage> = {}): SEAPMessage {
  return createMessage({
    task_id: 'TASK-001',
    from: 'Odin',
    to: 'Heimdall',
    type: 'coding-task',
    priority: 'MEDIUM',
    payload: { prompt: 'Write a function' },
    ...overrides,
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('message-bus', () => {
  let testDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    workspace = initWorkspace(testDir);
  });

  afterEach(() => {
    rmrf(testDir);
  });

  // -----------------------------------------------------------------------
  // sendMessage
  // -----------------------------------------------------------------------

  describe('sendMessage', () => {
    it('creates a JSON file in outbox via atomic write', () => {
      const msg = makeMessage();
      sendMessage(workspace, msg);

      const filePath = path.join(workspace.outbox, `${msg.message_id}.json`);
      expect(fs.existsSync(filePath)).toBe(true);

      // .tmp file should NOT remain
      const tmpPath = path.join(workspace.outbox, `${msg.message_id}.tmp`);
      expect(fs.existsSync(tmpPath)).toBe(false);

      // Content should be valid JSON matching the original message
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as SEAPMessage;
      expect(parsed.message_id).toBe(msg.message_id);
      expect(parsed.from).toBe('Odin');
      expect(parsed.to).toBe('Heimdall');
      expect(parsed.type).toBe('coding-task');
    });

    it('throws when message fails validation', () => {
      const badMsg = {
        message_id: '',
        task_id: 'TASK-001',
        from: 'Odin',
        to: 'Heimdall',
        type: 'coding-task',
        priority: 'MEDIUM',
        payload: {},
        timestamp: new Date().toISOString(),
      } as unknown as SEAPMessage;

      expect(() => sendMessage(workspace, badMsg)).toThrow('message_id must be a non-empty string');
    });
  });

  // -----------------------------------------------------------------------
  // readInbox
  // -----------------------------------------------------------------------

  describe('readInbox', () => {
    it('returns messages for the correct agent and moves to processed/', () => {
      // Place two messages in the inbox — one for Heimdall, one for Talos
      const msgForHeimdall = makeMessage({ to: 'Heimdall' });
      const msgForTalos = makeMessage({ to: 'Talos' });

      fs.writeFileSync(
        path.join(workspace.inbox, `${msgForHeimdall.message_id}.json`),
        JSON.stringify(msgForHeimdall),
        'utf-8',
      );
      fs.writeFileSync(
        path.join(workspace.inbox, `${msgForTalos.message_id}.json`),
        JSON.stringify(msgForTalos),
        'utf-8',
      );

      // Read as Heimdall — should only get Heimdall's message
      const results = readInbox(workspace, 'Heimdall');
      expect(results).toHaveLength(1);
      expect(results[0].message_id).toBe(msgForHeimdall.message_id);

      // Original file should be moved to processed/
      expect(
        fs.existsSync(path.join(workspace.inbox, `${msgForHeimdall.message_id}.json`)),
      ).toBe(false);
      expect(
        fs.existsSync(path.join(workspace.inboxProcessed, `${msgForHeimdall.message_id}.json`)),
      ).toBe(true);

      // Talos's message should still be in inbox (not addressed to Heimdall,
      // but still moved to processed on read)
      expect(
        fs.existsSync(path.join(workspace.inbox, `${msgForTalos.message_id}.json`)),
      ).toBe(false);
      expect(
        fs.existsSync(path.join(workspace.inboxProcessed, `${msgForTalos.message_id}.json`)),
      ).toBe(true);
    });

    it('returns empty array when inbox is empty', () => {
      const results = readInbox(workspace, 'Odin');
      expect(results).toEqual([]);
    });

    it('does not return already-processed messages (idempotent)', () => {
      const msg = makeMessage({ to: 'Cerberus' });

      // Place in inbox, read, verify it moved
      fs.writeFileSync(
        path.join(workspace.inbox, `${msg.message_id}.json`),
        JSON.stringify(msg),
        'utf-8',
      );
      readInbox(workspace, 'Cerberus');

      // Inbox should be empty now
      const results2 = readInbox(workspace, 'Cerberus');
      expect(results2).toEqual([]);
    });

    it('skips corrupted JSON files in inbox (does not crash)', () => {
      const validMsg = makeMessage({ to: 'Griffin' });
      const corruptedFile = 'MSG-corrupted.json';
      const invalidContent = '{ not valid json }{{{';

      // Write valid message
      fs.writeFileSync(
        path.join(workspace.inbox, `${validMsg.message_id}.json`),
        JSON.stringify(validMsg),
        'utf-8',
      );
      // Write corrupted file
      fs.writeFileSync(
        path.join(workspace.inbox, corruptedFile),
        invalidContent,
        'utf-8',
      );

      // Should not throw — corrupted file is skipped
      const results = readInbox(workspace, 'Griffin');
      expect(results).toHaveLength(1);
      expect(results[0].message_id).toBe(validMsg.message_id);

      // Corrupted file should also be moved to processed
      expect(
        fs.existsSync(path.join(workspace.inboxProcessed, corruptedFile)),
      ).toBe(true);
    });
  });

  // -----------------------------------------------------------------------
  // logEvent
  // -----------------------------------------------------------------------

  describe('logEvent', () => {
    it('appends to JSONL file', () => {
      logEvent(workspace, 'TASK-001', 'TASK_CREATED');
      logEvent(workspace, 'TASK-001', 'INDEXING');
      logEvent(workspace, 'TASK-001', 'PLANNING');

      const filePath = path.join(workspace.eventQueue, 'TASK-001.events.jsonl');
      expect(fs.existsSync(filePath)).toBe(true);

      const raw = fs.readFileSync(filePath, 'utf-8');
      const lines = raw.trim().split('\n');
      expect(lines).toHaveLength(3);

      // Each line should be valid JSON with the expected structure
      for (const line of lines) {
        const parsed = JSON.parse(line) as { event: string; timestamp: string; taskId: string };
        expect(parsed.taskId).toBe('TASK-001');
        expect(typeof parsed.timestamp).toBe('string');
        expect(parsed.timestamp.length).toBeGreaterThan(0);
      }
    });

    it('throws on invalid TaskEvent', () => {
      expect(() =>
        logEvent(workspace, 'TASK-001', 'INVALID_EVENT' as TaskEvent),
      ).toThrow('invalid TaskEvent');
    });

    it('throws on empty taskId', () => {
      expect(() => logEvent(workspace, '', 'INDEXING')).toThrow(
        'taskId must be a non-empty string',
      );
    });
  });

  // -----------------------------------------------------------------------
  // getEvents
  // -----------------------------------------------------------------------

  describe('getEvents', () => {
    it('reads JSONL file correctly', () => {
      // Write events
      logEvent(workspace, 'TASK-42', 'TASK_CREATED');
      logEvent(workspace, 'TASK-42', 'EXECUTING');
      logEvent(workspace, 'TASK-42', 'ARCHIVED');

      const events = getEvents(workspace, 'TASK-42');
      expect(events).toEqual(['TASK_CREATED', 'EXECUTING', 'ARCHIVED']);
    });

    it('returns empty array for non-existent task', () => {
      const events = getEvents(workspace, 'NONEXISTENT');
      expect(events).toEqual([]);
    });

    it('skips malformed JSONL lines gracefully', () => {
      const filePath = path.join(workspace.eventQueue, 'TASK-MALFORMED.events.jsonl');
      const lines = [
        JSON.stringify({ event: 'TASK_CREATED', timestamp: new Date().toISOString(), taskId: 'TASK-MALFORMED' }),
        'THIS IS NOT JSON',
        JSON.stringify({ event: 'INDEXING', timestamp: new Date().toISOString(), taskId: 'TASK-MALFORMED' }),
        '', // empty line
        JSON.stringify({ event: 'ARCHIVED', timestamp: new Date().toISOString(), taskId: 'TASK-MALFORMED' }),
      ].join('\n');

      fs.writeFileSync(filePath, lines, 'utf-8');

      const events = getEvents(workspace, 'TASK-MALFORMED');
      expect(events).toEqual(['TASK_CREATED', 'INDEXING', 'ARCHIVED']);
    });
  });

  // -----------------------------------------------------------------------
  // Validation
  // -----------------------------------------------------------------------

  describe('SEAPMessage validation', () => {
    it('rejects message with missing message_id', () => {
      const badMsg = {
        message_id: '',
        task_id: 'TASK-001',
        from: 'Odin',
        to: 'Heimdall',
        type: 'coding-task',
        priority: 'MEDIUM',
        payload: {},
        timestamp: new Date().toISOString(),
      } as unknown as SEAPMessage;

      expect(() => sendMessage(workspace, badMsg)).toThrow('message_id');
    });

    it('rejects message with invalid AgentId', () => {
      const badMsg = {
        message_id: 'MSG-test0001',
        task_id: 'TASK-001',
        from: 'InvalidAgent',
        to: 'Heimdall',
        type: 'coding-task',
        priority: 'MEDIUM',
        payload: {},
        timestamp: new Date().toISOString(),
      } as unknown as SEAPMessage;

      expect(() => sendMessage(workspace, badMsg)).toThrow('from must be a valid AgentId');
    });

    it('rejects message with invalid type', () => {
      const badMsg = {
        message_id: 'MSG-test0002',
        task_id: 'TASK-001',
        from: 'Odin',
        to: 'Heimdall',
        type: 'invalid-type',
        priority: 'MEDIUM',
        payload: {},
        timestamp: new Date().toISOString(),
      } as unknown as SEAPMessage;

      expect(() => sendMessage(workspace, badMsg)).toThrow('MessageType');
    });

    it('rejects message with invalid priority', () => {
      const badMsg = {
        message_id: 'MSG-test0003',
        task_id: 'TASK-001',
        from: 'Odin',
        to: 'Heimdall',
        type: 'coding-task',
        priority: 'URGENT',
        payload: {},
        timestamp: new Date().toISOString(),
      } as unknown as SEAPMessage;

      expect(() => sendMessage(workspace, badMsg)).toThrow('priority');
    });

    it('rejects message with non-object payload', () => {
      const badMsg = {
        message_id: 'MSG-test0004',
        task_id: 'TASK-001',
        from: 'Odin',
        to: 'Heimdall',
        type: 'coding-task',
        priority: 'MEDIUM',
        payload: 'not an object',
        timestamp: new Date().toISOString(),
      } as unknown as SEAPMessage;

      expect(() => sendMessage(workspace, badMsg)).toThrow('payload must be a plain object');
    });
  });
});
