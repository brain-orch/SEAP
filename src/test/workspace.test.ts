import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace, SEAPError } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';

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

describe('initWorkspace', () => {
  let testDir: string;

  beforeEach(() => {
    testDir = tmpDir();
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('creates all 13 required directories plus README', () => {
    const paths = initWorkspace(testDir);

    // Verify all directories exist
    const expectedDirs = [
      paths.root,
      paths.agentCards,
      paths.inbox,
      paths.inboxProcessed,
      paths.outbox,
      paths.eventQueue,
      paths.tasks,
      paths.plans,
      paths.evidence,
      paths.codegraph,
      paths.codegraphSymbols,
      paths.codegraphDeps,
      paths.codegraphCallGraph,
      paths.codegraphRefs,
    ];

    for (const dir of expectedDirs) {
      expect(fs.existsSync(dir), `Directory should exist: ${dir}`).toBe(true);
      expect(fs.statSync(dir).isDirectory(), `Should be a directory: ${dir}`).toBe(true);
    }

    // Verify README exists
    const readmePath = path.join(paths.root, 'README.md');
    expect(fs.existsSync(readmePath), 'README.md should exist').toBe(true);

    // Verify README contains version
    const readmeContent = fs.readFileSync(readmePath, 'utf-8');
    expect(readmeContent).toContain('Version: 1.0');
  });

  it('is idempotent — calling twice on same path is safe', () => {
    const paths1 = initWorkspace(testDir);
    const paths2 = initWorkspace(testDir);

    // Both calls should succeed
    expect(paths1.root).toBe(paths2.root);

    // All directories should still exist
    expect(fs.existsSync(paths2.agentCards)).toBe(true);
    expect(fs.existsSync(paths2.inbox)).toBe(true);
    expect(fs.existsSync(paths2.inboxProcessed)).toBe(true);
    expect(fs.existsSync(paths2.outbox)).toBe(true);
    expect(fs.existsSync(paths2.eventQueue)).toBe(true);
    expect(fs.existsSync(paths2.tasks)).toBe(true);
    expect(fs.existsSync(paths2.plans)).toBe(true);
    expect(fs.existsSync(paths2.evidence)).toBe(true);
    expect(fs.existsSync(paths2.codegraph)).toBe(true);
    expect(fs.existsSync(paths2.codegraphSymbols)).toBe(true);
    expect(fs.existsSync(paths2.codegraphDeps)).toBe(true);
    expect(fs.existsSync(paths2.codegraphCallGraph)).toBe(true);
    expect(fs.existsSync(paths2.codegraphRefs)).toBe(true);

    // README should still be valid
    const readmePath = path.join(paths2.root, 'README.md');
    const readmeContent = fs.readFileSync(readmePath, 'utf-8');
    expect(readmeContent).toContain('Version: 1.0');
  });

  it('throws SEAPError for invalid path', () => {
    // An empty string resolved against nothing useful
    // We test with an invalid path character that should fail
    expect(() => {
      initWorkspace('\0invalid\x00path');
    }).toThrow(SEAPError);
  });

  it('returns WorkspacePaths with correct absolute paths', () => {
    const paths = initWorkspace(testDir) as WorkspacePaths;

    // Root should be <testDir>/.SEAP
    const expectedRoot = path.resolve(testDir, '.SEAP');
    expect(paths.root).toBe(expectedRoot);

    // All paths should be absolute
    expect(path.isAbsolute(paths.root)).toBe(true);
    expect(path.isAbsolute(paths.agentCards)).toBe(true);
    expect(path.isAbsolute(paths.inbox)).toBe(true);
    expect(path.isAbsolute(paths.inboxProcessed)).toBe(true);
    expect(path.isAbsolute(paths.outbox)).toBe(true);
    expect(path.isAbsolute(paths.eventQueue)).toBe(true);
    expect(path.isAbsolute(paths.tasks)).toBe(true);
    expect(path.isAbsolute(paths.plans)).toBe(true);
    expect(path.isAbsolute(paths.evidence)).toBe(true);
    expect(path.isAbsolute(paths.codegraph)).toBe(true);
    expect(path.isAbsolute(paths.codegraphSymbols)).toBe(true);
    expect(path.isAbsolute(paths.codegraphDeps)).toBe(true);
    expect(path.isAbsolute(paths.codegraphCallGraph)).toBe(true);
    expect(path.isAbsolute(paths.codegraphRefs)).toBe(true);

    // Path structure should be correct
    expect(paths.agentCards).toBe(path.join(expectedRoot, 'agent-cards'));
    expect(paths.inbox).toBe(path.join(expectedRoot, 'inbox'));
    expect(paths.inboxProcessed).toBe(path.join(expectedRoot, 'inbox', 'processed'));
    expect(paths.outbox).toBe(path.join(expectedRoot, 'outbox'));
    expect(paths.eventQueue).toBe(path.join(expectedRoot, 'event-queue'));
    expect(paths.tasks).toBe(path.join(expectedRoot, 'tasks'));
    expect(paths.plans).toBe(path.join(expectedRoot, 'plans'));
    expect(paths.evidence).toBe(path.join(expectedRoot, 'evidence'));
    expect(paths.codegraph).toBe(path.join(expectedRoot, 'codegraph'));
    expect(paths.codegraphSymbols).toBe(path.join(expectedRoot, 'codegraph', 'symbols'));
    expect(paths.codegraphDeps).toBe(path.join(expectedRoot, 'codegraph', 'deps'));
    expect(paths.codegraphCallGraph).toBe(path.join(expectedRoot, 'codegraph', 'callgraph'));
    expect(paths.codegraphRefs).toBe(path.join(expectedRoot, 'codegraph', 'refs'));
  });

  it('returns codegraph fields as non-empty absolute paths', () => {
    const paths = initWorkspace(testDir) as WorkspacePaths;

    // All codegraph fields must be non-empty strings
    expect(paths.codegraph).toBeTruthy();
    expect(paths.codegraphSymbols).toBeTruthy();
    expect(paths.codegraphDeps).toBeTruthy();
    expect(paths.codegraphCallGraph).toBeTruthy();
    expect(paths.codegraphRefs).toBeTruthy();

    // All must be absolute paths
    expect(path.isAbsolute(paths.codegraph)).toBe(true);
    expect(path.isAbsolute(paths.codegraphSymbols)).toBe(true);
    expect(path.isAbsolute(paths.codegraphDeps)).toBe(true);
    expect(path.isAbsolute(paths.codegraphCallGraph)).toBe(true);
    expect(path.isAbsolute(paths.codegraphRefs)).toBe(true);

    // Must all be under the codegraph directory
    expect(paths.codegraphSymbols).toMatch(/codegraph[/\\]symbols$/);
    expect(paths.codegraphDeps).toMatch(/codegraph[/\\]deps$/);
    expect(paths.codegraphCallGraph).toMatch(/codegraph[/\\]callgraph$/);
    expect(paths.codegraphRefs).toMatch(/codegraph[/\\]refs$/);
  });
});

describe('SEAPError', () => {
  it('has correct name and code properties', () => {
    const err = new SEAPError('EACCES', 'Permission denied');
    expect(err).toBeInstanceOf(SEAPError);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('SEAPError');
    expect(err.code).toBe('EACCES');
    expect(err.message).toBe('Permission denied');
  });

  it('preserves stack trace', () => {
    const err = new SEAPError('ENOSPC', 'Disk full');
    expect(err.stack).toBeDefined();
    expect(err.stack).toContain('SEAPError');
  });
});
