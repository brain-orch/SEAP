import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { main } from '../cli/odin.js';
import { resetRegistry } from '../core/agent-registry.js';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import {
  scheduleTask, enqueueTask, getQueueStatus, processQueue,
} from '../core/chronos.js';
import { createRuntime } from '../core/agent-runtime.js';

// ── Helpers ──────────────────────────────────────────────────────────────

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'seap-integration-'));
}

function rmrf(dirPath: string): void {
  try {
    fs.rmSync(dirPath, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }
}

function wsArgs(testDir: string, ...args: string[]): string[] {
  return ['--workspace', testDir, ...args];
}

function getLog(spy: ReturnType<typeof vi.spyOn>): string {
  return spy.mock.calls
    .map((call: unknown[]) => call.map((a) => String(a)).join(''))
    .join('\n');
}

function createSrcProject(testDir: string): void {
  const srcDir = path.join(testDir, 'src');
  fs.mkdirSync(srcDir, { recursive: true });

  fs.writeFileSync(
    path.join(srcDir, 'index.ts'),
    "export { helper } from './utils.js';\n",
    'utf-8',
  );

  fs.writeFileSync(
    path.join(srcDir, 'utils.ts'),
    'export function helper(): number { return 42; }\n',
    'utf-8',
  );

  fs.writeFileSync(
    path.join(srcDir, 'main.ts'),
    "import { helper } from './utils.js';\nconst x = helper();\n",
    'utf-8',
  );
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('Integration: CodeGraph scan pipeline', () => {
  let testDir: string;

  beforeEach(() => {
    testDir = tmpDir();
    resetRegistry();
  });

  afterEach(() => {
    resetRegistry();
    rmrf(testDir);
  });

  // ── Test 1: full codegraph scan pipeline ──────────────────────────────

  it(
    'full codegraph scan pipeline on a temp project',
    async () => {
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      // 1-2. Create temp dir with source files under src/
      createSrcProject(testDir);

      // 3. Init workspace
      await main(wsArgs(testDir, 'init'));

      // 4. Verify init succeeded
      expect(fs.existsSync(path.join(testDir, '.SEAP'))).toBe(true);

      // 5. Run codegraph scan
      logSpy.mockClear();
      await main(wsArgs(testDir, 'codegraph', 'scan'));
      const scanOutput = getLog(logSpy);
      expect(scanOutput).toContain('✓ CodeGraph scan complete');

      // 6. Verify .SEAP/codegraph/symbols/ exists and has .symbols.json files
      const symbolsDir = path.join(testDir, '.SEAP', 'codegraph', 'symbols');
      expect(fs.existsSync(symbolsDir)).toBe(true);
      const symbolFiles = fs.readdirSync(symbolsDir).filter((f) => f.endsWith('.symbols.json'));
      expect(symbolFiles.length).toBeGreaterThan(0);

      // 7. Verify .SEAP/codegraph/deps/ exists and has .deps.json files
      const depsDir = path.join(testDir, '.SEAP', 'codegraph', 'deps');
      expect(fs.existsSync(depsDir)).toBe(true);
      const depFiles = fs.readdirSync(depsDir).filter((f) => f.endsWith('.deps.json'));
      expect(depFiles.length).toBeGreaterThan(0);

      // 8. Verify .SEAP/codegraph/callgraph/ exists and has .calls.json files
      const callgraphDir = path.join(testDir, '.SEAP', 'codegraph', 'callgraph');
      expect(fs.existsSync(callgraphDir)).toBe(true);
      const callFiles = fs.readdirSync(callgraphDir).filter((f) => f.endsWith('.calls.json'));
      expect(callFiles.length).toBeGreaterThan(0);

      // 9. Verify .SEAP/codegraph/refs/ exists and has .refs.json files
      const refsDir = path.join(testDir, '.SEAP', 'codegraph', 'refs');
      expect(fs.existsSync(refsDir)).toBe(true);
      const refFiles = fs.readdirSync(refsDir).filter((f) => f.endsWith('.refs.json'));
      expect(refFiles.length).toBeGreaterThan(0);

      // 10. Read one .symbols.json, verify filePath and symbols fields
      const firstSymbolFile = path.join(symbolsDir, symbolFiles[0]);
      const symbolData = JSON.parse(
        fs.readFileSync(firstSymbolFile, 'utf-8'),
      ) as { filePath: string; symbols: unknown[] };
      expect(typeof symbolData.filePath).toBe('string');
      expect(symbolData.filePath.length).toBeGreaterThan(0);
      expect(Array.isArray(symbolData.symbols)).toBe(true);

      // 11. Read one .deps.json, verify filePath, imports, exports fields
      const firstDepFile = path.join(depsDir, depFiles[0]);
      const depData = JSON.parse(
        fs.readFileSync(firstDepFile, 'utf-8'),
      ) as { filePath: string; imports: unknown[]; exports: unknown[] };
      expect(typeof depData.filePath).toBe('string');
      expect(depData.filePath.length).toBeGreaterThan(0);
      expect(Array.isArray(depData.imports)).toBe(true);
      expect(Array.isArray(depData.exports)).toBe(true);

      logSpy.mockRestore();
    },
    30000,
  );

  // ── Integration: Chronos + Agent Runtime ──────────────────────────

  describe('Chronos + agent-runtime integration', () => {
    let itmp: string;
    let iws: WorkspacePaths;

    beforeEach(() => {
      itmp = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-int-chronos-'));
      iws = initWorkspace(itmp);
    });

    afterEach(() => {
      try { fs.rmSync(itmp, { recursive: true, force: true }); } catch { /* ok */ }
    });

    it('end-to-end: schedule, enqueue, process through runtime', async () => {
      // 1. Schedule a task
      scheduleTask(iws, 'int-schedule-1', new Date(0).toISOString(), 'Integration schedule');
      let status = getQueueStatus(iws);
      expect(status.totalQueued).toBe(0);

      // 2. Enqueue a task
      enqueueTask(iws, 'int-queue-1', 'Integration queue');
      status = getQueueStatus(iws);
      expect(status.totalQueued).toBe(1);

      // 3. Process through agent-runtime
      const runtime = createRuntime(iws);
      const msg = {
        message_id: 'int-msg-001',
        task_id: 'int-task-001',
        type: 'coding-task' as const,
        from: 'Odin' as const,
        to: 'Chronos' as const,
        priority: 'MEDIUM' as const,
        payload: { instruction: 'process' },
        timestamp: new Date().toISOString(),
      };
      const result = await runtime.process(msg, iws);
      expect(result.success).toBe(true);

      // 4. Verify queue was processed
      const dequeued = processQueue(iws);
      expect(dequeued).toBeNull(); // nothing left
    });

    it('runtime dispatches to Chronos handler for schedule instruction', async () => {
      const runtime = createRuntime(iws);
      const msg = {
        message_id: 'int-msg-002',
        task_id: 'int-task-002',
        type: 'coding-task' as const,
        from: 'Odin' as const,
        to: 'Chronos' as const,
        priority: 'MEDIUM' as const,
        payload: {
          instruction: 'schedule',
          task_id: 'int-schedule-2',
          execute_at: new Date(Date.now() + 86400000).toISOString(),
          objective: 'Integration schedule 2',
        },
        timestamp: new Date().toISOString(),
      };
      const result = await runtime.process(msg, iws);
      expect(result.success).toBe(true);
      expect(result.taskStatus).toBe('EXECUTING');
    });
  });

  // ── Test 2: search after scan ─────────────────────────────────────────

  it(
    'returns results when searching for known symbol after scan',
    async () => {
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      // 1. Create temp project structure
      createSrcProject(testDir);

      // 2. Init and scan
      await main(wsArgs(testDir, 'init'));
      await main(wsArgs(testDir, 'codegraph', 'scan'));

      // 3. Search for the 'helper' symbol
      logSpy.mockClear();
      await main(wsArgs(testDir, 'codegraph', 'find', 'helper'));
      const output = getLog(logSpy);
      expect(output).toContain('helper');

      logSpy.mockRestore();
    },
    30000,
  );
});
