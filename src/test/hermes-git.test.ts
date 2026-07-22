import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import {
  gitStatus,
  gitCommit,
  gitPush,
  gitLog,
  gitDiff,
  seapCommit,
  createHermesHandler,
} from '../core/hermes-git.js';
import type { SEAPMessage } from '../core/message-bus.js';

// ── Mock child_process.execSync ───────────────────────────────────────────

vi.mock('node:child_process', () => ({
  execSync: vi.fn(),
}));

import { execSync } from 'node:child_process';

const mockExecSync = vi.mocked(execSync);

// ── Helpers ───────────────────────────────────────────────────────────────

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'seap-test-'));
}

function rmrf(dirPath: string): void {
  try {
    fs.rmSync(dirPath, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors in tests
  }
}

function writeJson(filePath: string, data: unknown): void {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
}

function makeMessage(overrides: Partial<SEAPMessage> = {}): SEAPMessage {
  return {
    message_id: 'MSG-test',
    task_id: 'task-001',
    from: 'Odin' as const,
    to: 'Griffin' as const,
    type: 'notification' as const,
    priority: 'LOW' as const,
    payload: {},
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

// ── Test Suites ───────────────────────────────────────────────────────────

describe('gitStatus', () => {
  beforeEach(() => {
    mockExecSync.mockReset();
  });

  it('returns clean=true on clean repo', () => {
    mockExecSync.mockReturnValueOnce('## main...origin/main\n');

    const status = gitStatus();

    expect(status.branch).toBe('main');
    expect(status.clean).toBe(true);
    expect(status.files).toEqual([]);
    expect(mockExecSync).toHaveBeenCalledWith(
      expect.stringContaining('git status'),
      expect.objectContaining({ stdio: 'pipe' }),
    );
  });

  it('returns clean=false with changed files', () => {
    mockExecSync.mockReturnValueOnce(
      '## main\n M src/core/hermes-git.ts\n?? src/test/hermes-git.test.ts\n',
    );

    const status = gitStatus();

    expect(status.branch).toBe('main');
    expect(status.clean).toBe(false);
    expect(status.files).toEqual(['src/core/hermes-git.ts', 'src/test/hermes-git.test.ts']);
  });

  it('handles git error gracefully', () => {
    mockExecSync.mockImplementationOnce(() => {
      throw new Error('not a git repository');
    });

    const status = gitStatus();

    expect(status.branch).toBe('unknown');
    expect(status.clean).toBe(true);
    expect(status.files).toEqual([]);
  });
});

describe('gitCommit', () => {
  beforeEach(() => {
    mockExecSync.mockReset();
  });

  it('returns commit hash', () => {
    // First call: git commit
    mockExecSync.mockReturnValueOnce(
      '[main abc1234] Test commit\n 1 file changed, 1 insertion(+)\n',
    );
    // Second call: git rev-parse HEAD
    mockExecSync.mockReturnValueOnce(
      'abc1234567890abcdef1234567890abcdef123456\n',
    );

    const hash = gitCommit('Test commit');

    expect(hash).toBe('abc1234567890abcdef1234567890abcdef123456');
    expect(mockExecSync).toHaveBeenCalledWith(
      expect.stringContaining('git commit -m'),
      expect.objectContaining({ stdio: 'pipe' }),
    );
  });

  it('handles commit failure', () => {
    mockExecSync.mockImplementationOnce(() => {
      throw new Error('nothing to commit');
    });

    const hash = gitCommit('Empty commit');

    expect(hash).toContain('Error:');
  });
});

describe('gitLog', () => {
  beforeEach(() => {
    mockExecSync.mockReset();
  });

  it('returns commit array', () => {
    mockExecSync.mockReturnValueOnce(
      'abc1234|John Doe|2026-07-21 10:00:00 +0800|Initial commit\ndef5678|Jane Smith|2026-07-21 11:00:00 +0800|Add feature\n',
    );

    const commits = gitLog();

    expect(commits).toHaveLength(2);
    expect(commits[0].hash).toBe('abc1234');
    expect(commits[0].author).toBe('John Doe');
    expect(commits[0].message).toBe('Initial commit');
    expect(commits[1].hash).toBe('def5678');
    expect(commits[1].author).toBe('Jane Smith');
    expect(commits[1].message).toBe('Add feature');
  });

  it('returns empty array on error', () => {
    mockExecSync.mockImplementationOnce(() => {
      throw new Error('not a git repository');
    });

    const commits = gitLog();

    expect(commits).toEqual([]);
  });

  it('respects maxCount parameter', () => {
    mockExecSync.mockReturnValueOnce(
      'abc1234|Author|2026-07-21|First commit\n',
    );

    gitLog(5);

    expect(mockExecSync).toHaveBeenCalledWith(
      expect.stringContaining('--max-count=5'),
      expect.anything(),
    );
  });
});

describe('gitDiff', () => {
  beforeEach(() => {
    mockExecSync.mockReset();
  });

  it('returns diff string', () => {
    const diffOutput =
      'diff --git a/src/core/hermes-git.ts b/src/core/hermes-git.ts\n' +
      'index abc1234..def5678 100644\n' +
      '--- a/src/core/hermes-git.ts\n' +
      '+++ b/src/core/hermes-git.ts\n' +
      '@@ -1,5 +1,6 @@\n' +
      '+// new line';

    mockExecSync.mockReturnValueOnce(diffOutput);

    const diff = gitDiff();

    expect(diff).toContain('diff --git');
    expect(diff).toContain('+// new line');
    expect(mockExecSync).toHaveBeenCalledWith(
      expect.stringContaining('git diff HEAD'),
      expect.anything(),
    );
  });

  it('respects target parameter', () => {
    mockExecSync.mockReturnValueOnce('');

    gitDiff('main');

    expect(mockExecSync).toHaveBeenCalledWith(
      expect.stringContaining('git diff main'),
      expect.anything(),
    );
  });
});

describe('gitPush', () => {
  beforeEach(() => {
    mockExecSync.mockReset();
  });

  it('calls exec with correct args', () => {
    mockExecSync.mockReturnValueOnce('');

    const result = gitPush('origin', 'main');

    expect(result).toBe('Push successful');
    expect(mockExecSync).toHaveBeenCalledWith(
      expect.stringContaining('git push origin main'),
      expect.objectContaining({ stdio: 'pipe' }),
    );
  });

  it('returns error on failure', () => {
    mockExecSync.mockImplementationOnce(() => {
      throw new Error('remote rejected');
    });

    const result = gitPush('origin', 'main');

    expect(typeof result).toBe('string');
    expect(result).toContain('Error:');
  });

  it('uses default remote and branch', () => {
    mockExecSync.mockReturnValueOnce('');

    gitPush();

    expect(mockExecSync).toHaveBeenCalledWith(
      expect.stringContaining('git push origin main'),
      expect.anything(),
    );
  });
});

describe('seapCommit', () => {
  let testDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    workspace = initWorkspace(testDir);
    mockExecSync.mockReset();
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('commits with task reference for valid state', () => {
    // Create a task file in REVIEWING state
    const taskPath = path.join(workspace.tasks, 'SEAP-20260721-test-123456.json');
    writeJson(taskPath, {
      id: 'SEAP-20260721-test-123456',
      status: 'REVIEWING',
    });

    // Mock git add (success)
    mockExecSync.mockReturnValueOnce('');
    // Mock git commit
    mockExecSync.mockReturnValueOnce(
      '[main abc1234] [SEAP-20260721-test-123456] Fix bug\n',
    );
    // Mock git rev-parse HEAD
    mockExecSync.mockReturnValueOnce(
      'abc1234567890abcdef1234567890abcdef123456\n',
    );

    const hash = seapCommit(
      'SEAP-20260721-test-123456',
      'Fix bug',
      workspace,
    );

    expect(hash).toBe('abc1234567890abcdef1234567890abcdef123456');
    expect(mockExecSync).toHaveBeenCalledWith(
      expect.stringContaining('git add -A'),
      expect.anything(),
    );
    expect(mockExecSync).toHaveBeenCalledWith(
      expect.stringContaining('[SEAP-20260721-test-123456] Fix bug'),
      expect.anything(),
    );
  });

  it('throws error for invalid task state', () => {
    // Create a task file in CREATED state (not committable)
    const taskPath = path.join(workspace.tasks, 'SEAP-20260721-test-123456.json');
    writeJson(taskPath, {
      id: 'SEAP-20260721-test-123456',
      status: 'CREATED',
    });

    expect(() => {
      seapCommit(
        'SEAP-20260721-test-123456',
        'Fix bug',
        workspace,
      );
    }).toThrow('Can only commit in states');
  });

  it('throws error for missing task file', () => {
    expect(() => {
      seapCommit(
        'SEAP-20260721-nonexistent-123456',
        'Fix bug',
        workspace,
      );
    }).toThrow('Task file not found');
  });

  it('commits with TESTING state', () => {
    const taskPath = path.join(workspace.tasks, 'SEAP-20260721-test-789.json');
    writeJson(taskPath, {
      id: 'SEAP-20260721-test-789',
      status: 'TESTING',
    });

    mockExecSync.mockReturnValueOnce('');
    mockExecSync.mockReturnValueOnce(
      '[main def5678] [SEAP-20260721-test-789] Update tests\n',
    );
    mockExecSync.mockReturnValueOnce(
      'def567890123456789012345678901234567890\n',
    );

    const hash = seapCommit(
      'SEAP-20260721-test-789',
      'Update tests',
      workspace,
    );

    expect(hash).toBe('def567890123456789012345678901234567890');
  });

  it('commits with APPROVED state', () => {
    const taskPath = path.join(workspace.tasks, 'SEAP-20260721-test-456.json');
    writeJson(taskPath, {
      id: 'SEAP-20260721-test-456',
      status: 'APPROVED',
    });

    mockExecSync.mockReturnValueOnce('');
    mockExecSync.mockReturnValueOnce(
      '[main abc9999] [SEAP-20260721-test-456] Final fix\n',
    );
    mockExecSync.mockReturnValueOnce(
      'abc9999999999999999999999999999999999999\n',
    );

    const hash = seapCommit(
      'SEAP-20260721-test-456',
      'Final fix',
      workspace,
    );

    expect(hash).toBe('abc9999999999999999999999999999999999999');
  });
});

describe('createHermesHandler', () => {
  let testDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    workspace = initWorkspace(testDir);
    mockExecSync.mockReset();
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('handler dispatches by command', async () => {
    const handler = createHermesHandler(workspace);

    // Mock git status
    mockExecSync.mockReturnValueOnce('## main\n');

    const message = makeMessage({
      payload: { command: 'status' },
    });

    const result = await handler(message, workspace);

    expect(result.success).toBe(true);
    expect(result.taskStatus).toBe('EXECUTING');
    expect(result.taskId).toBe('task-001');
  });

  it('handler returns error for unknown command', async () => {
    const handler = createHermesHandler(workspace);

    const message = makeMessage({
      payload: { command: 'unknown' },
    });

    const result = await handler(message, workspace);

    expect(result.success).toBe(false);
    expect(result.taskStatus).toBe('FAILED');
    expect(result.error).toContain('Unknown command');
  });

  it('handler returns error for missing command', async () => {
    const handler = createHermesHandler(workspace);

    const message = makeMessage({
      payload: {},
    });

    const result = await handler(message, workspace);

    expect(result.success).toBe(false);
    expect(result.taskStatus).toBe('FAILED');
    expect(result.error).toContain('Unknown command');
  });

  it('handler dispatches commit command', async () => {
    const handler = createHermesHandler(workspace);

    // Create a task file in REVIEWING state
    const taskPath = path.join(workspace.tasks, 'task-001.json');
    writeJson(taskPath, {
      id: 'task-001',
      status: 'REVIEWING',
    });

    // Mock git add
    mockExecSync.mockReturnValueOnce('');
    // Mock git commit
    mockExecSync.mockReturnValueOnce(
      '[main abc1234] [task-001] Test\n',
    );
    // Mock git rev-parse HEAD
    mockExecSync.mockReturnValueOnce(
      'abc1234567890abcdef1234567890abcdef123456\n',
    );

    const message = makeMessage({
      payload: { command: 'commit', taskId: 'task-001', message: 'Test' },
    });

    const result = await handler(message, workspace);

    expect(result.success).toBe(true);
  });

  it('handler dispatches log command', async () => {
    const handler = createHermesHandler(workspace);

    mockExecSync.mockReturnValueOnce(
      'abc1234|Author|2026-07-21|Test\n',
    );

    const message = makeMessage({
      payload: { command: 'log', maxCount: 5 },
    });

    const result = await handler(message, workspace);

    expect(result.success).toBe(true);
    expect(mockExecSync).toHaveBeenCalledWith(
      expect.stringContaining('--max-count=5'),
      expect.anything(),
    );
  });

  it('handler dispatches push command', async () => {
    const handler = createHermesHandler(workspace);

    mockExecSync.mockReturnValueOnce('');

    const message = makeMessage({
      payload: { command: 'push', remote: 'origin', branch: 'main' },
    });

    const result = await handler(message, workspace);

    expect(result.success).toBe(true);
    expect(mockExecSync).toHaveBeenCalledWith(
      expect.stringContaining('git push origin main'),
      expect.anything(),
    );
  });

  it('handler dispatches diff command', async () => {
    const handler = createHermesHandler(workspace);

    mockExecSync.mockReturnValueOnce('diff output');

    const message = makeMessage({
      payload: { command: 'diff', target: 'main' },
    });

    const result = await handler(message, workspace);

    expect(result.success).toBe(true);
    expect(mockExecSync).toHaveBeenCalledWith(
      expect.stringContaining('git diff main'),
      expect.anything(),
    );
  });

  it('handler returns error for commit with missing fields', async () => {
    const handler = createHermesHandler(workspace);

    const message = makeMessage({
      payload: { command: 'commit' },
    });

    const result = await handler(message, workspace);

    expect(result.success).toBe(false);
    expect(result.error).toContain('Missing required fields');
  });
});
