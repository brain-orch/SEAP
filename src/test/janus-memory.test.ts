import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import {
  startSession,
  endSession,
  recordDecision,
  recordEvent,
  getRecentContext,
  findSimilarFailures,
  recordPattern,
} from '../core/janus-memory.js';

/**
 * Create a unique temporary directory for each test.
 */
function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'seap-test-'));
}

/**
 * Recursively remove a directory (best-effort).
 */
function rmrf(dirPath: string): void {
  try {
    fs.rmSync(dirPath, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors in tests
  }
}

describe('JANUS Session Memory', () => {
  let testDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    workspace = initWorkspace(testDir);
  });

  afterEach(() => {
    rmrf(testDir);
  });

  describe('startSession', () => {
    it('creates session file and returns valid ID', () => {
      const sessionId = startSession(workspace, 'seap');

      expect(sessionId).toBeTruthy();
      expect(sessionId).toMatch(/^ses_/);

      // Verify session file exists
      const sessionsPath = path.join(testDir, '.SEAP', 'memory', 'sessions.jsonl');
      expect(fs.existsSync(sessionsPath)).toBe(true);

      const content = fs.readFileSync(sessionsPath, 'utf-8');
      const lines = content.trim().split('\n');
      expect(lines.length).toBe(1);

      const record = JSON.parse(lines[0]);
      expect(record.sessionId).toBe(sessionId);
      expect(record.project).toBe('seap');
      expect(record.startedAt).toBeTruthy();
      expect(record.lastActivity).toBeTruthy();
    });
  });

  describe('endSession', () => {
    it('updates lastActivity timestamp', () => {
      const sessionId = startSession(workspace, 'seap');

      // Small delay to ensure timestamp changes
      const before = new Date().toISOString();
      endSession(workspace, sessionId);

      // Read session and verify lastActivity was updated
      const sessionsPath = path.join(testDir, '.SEAP', 'memory', 'sessions.jsonl');
      const content = fs.readFileSync(sessionsPath, 'utf-8');
      const record = JSON.parse(content.trim());

      expect(record.lastActivity >= before).toBe(true);
    });
  });

  describe('recordDecision', () => {
    it('appends to decisions file', () => {
      const sessionId = startSession(workspace, 'seap');

      const dec1 = recordDecision(workspace, sessionId, 'Use TypeScript', 'Better type safety');
      const dec2 = recordDecision(workspace, sessionId, 'Use Vitest', 'Faster tests');

      expect(dec1.id).toMatch(/^dec_/);
      expect(dec2.id).toMatch(/^dec_/);
      expect(dec1.id).not.toBe(dec2.id);

      // Verify decisions file
      const decisionsPath = path.join(testDir, '.SEAP', 'memory', 'decisions.json');
      expect(fs.existsSync(decisionsPath)).toBe(true);

      const content = fs.readFileSync(decisionsPath, 'utf-8');
      const records = JSON.parse(content);
      expect(records.length).toBe(2);
      expect(records[0].decision).toBe('Use TypeScript');
      expect(records[1].decision).toBe('Use Vitest');
    });
  });

  describe('recordEvent', () => {
    it('appends to session events', () => {
      const sessionId = startSession(workspace, 'seap');

      recordEvent(workspace, sessionId, 'Build started');
      recordEvent(workspace, sessionId, 'Tests passed');
      recordEvent(workspace, sessionId, 'Deploy complete');

      // Read session and verify events
      const sessionsPath = path.join(testDir, '.SEAP', 'memory', 'sessions.jsonl');
      const content = fs.readFileSync(sessionsPath, 'utf-8');
      const record = JSON.parse(content.trim());

      expect(record.events.length).toBe(3);
      expect(record.events[0]).toBe('Build started');
      expect(record.events[2]).toBe('Deploy complete');
    });
  });

  describe('getRecentContext', () => {
    it('returns formatted text', () => {
      const sessionId = startSession(workspace, 'seap');
      recordDecision(workspace, sessionId, 'Use ES modules', 'Modern Node.js');
      recordEvent(workspace, sessionId, 'Session started');

      const context = getRecentContext(workspace, 'seap');

      expect(context).toContain('Session:');
      expect(context).toContain('Started:');
      expect(context).toContain('Last Activity:');
      expect(context).toContain('Use ES modules');
    });
  });

  describe('findSimilarFailures', () => {
    it('matches by error substring', () => {
      // Record some patterns
      recordPattern(workspace, 'TypeError: cannot read property', 'Add null check', 'src/auth.ts');
      recordPattern(workspace, 'ReferenceError: x is not defined', 'Declare variable', 'src/utils.ts');
      recordPattern(workspace, 'TypeError: null is not an object', 'Add guard', 'src/api.ts');

      // Search for partial match
      const results = findSimilarFailures(workspace, 'TypeError');

      expect(results.length).toBe(2);
      expect(results.every((r) => r.error.includes('TypeError'))).toBe(true);
      // Should be sorted by count (descending)
      expect(results[0].count >= results[1].count).toBe(true);
    });
  });

  describe('recordPattern', () => {
    it('stores and returns pattern', () => {
      const pattern = recordPattern(
        workspace,
        'SyntaxError: unexpected token',
        'Fix JSON parsing',
        'src/parser.ts',
      );

      expect(pattern.id).toMatch(/^pat_/);
      expect(pattern.error).toBe('SyntaxError: unexpected token');
      expect(pattern.solution).toBe('Fix JSON parsing');
      expect(pattern.file).toBe('src/parser.ts');
      expect(pattern.count).toBe(1);

      // Verify patterns file
      const patternsPath = path.join(testDir, '.SEAP', 'memory', 'patterns.json');
      expect(fs.existsSync(patternsPath)).toBe(true);

      const content = fs.readFileSync(patternsPath, 'utf-8');
      const records = JSON.parse(content);
      expect(records.length).toBe(1);
      expect(records[0].id).toBe(pattern.id);
    });
  });

  describe('empty memory', () => {
    it('getRecentContext returns empty string', () => {
      const context = getRecentContext(workspace, 'seap');
      expect(context).toBe('');
    });
  });
});
