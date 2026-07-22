import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { main } from '../cli/odin.js';
import { resetRegistry } from '../core/agent-registry.js';
import { loadTask } from '../core/task-lifecycle.js';
import type { WorkspacePaths } from '../core/workspace.js';

// ── Helpers ──────────────────────────────────────────────────────────────

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'seap-cli-test-'));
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

function getWorkspacePaths(testDir: string): WorkspacePaths {
  const seapRoot = path.resolve(testDir, '.SEAP');
  return {
    root: seapRoot,
    agentCards: path.join(seapRoot, 'agent-cards'),
    inbox: path.join(seapRoot, 'inbox'),
    inboxProcessed: path.join(seapRoot, 'inbox', 'processed'),
    outbox: path.join(seapRoot, 'outbox'),
    eventQueue: path.join(seapRoot, 'event-queue'),
    tasks: path.join(seapRoot, 'tasks'),
    plans: path.join(seapRoot, 'plans'),
    evidence: path.join(seapRoot, 'evidence'),
    codegraph: path.join(seapRoot, 'codegraph'),
    codegraphSymbols: path.join(seapRoot, 'codegraph', 'symbols'),
    codegraphDeps: path.join(seapRoot, 'codegraph', 'deps'),
    codegraphCallGraph: path.join(seapRoot, 'codegraph', 'callgraph'),
    codegraphRefs: path.join(seapRoot, 'codegraph', 'refs'),
  };
}

function getLog(spy: ReturnType<typeof vi.spyOn>): string {
  return spy.mock.calls
    .map((call: unknown[]) => call.map((a) => String(a)).join(''))
    .join('\n');
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('ODIN CLI', () => {
  let testDir: string;

  beforeEach(() => {
    testDir = tmpDir();
    resetRegistry();
  });

  afterEach(() => {
    resetRegistry();
    rmrf(testDir);
  });

  // ── help ─────────────────────────────────────────────────────────────

  it('shows help when no args provided', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main([]);
    const output = getLog(consoleSpy);
    expect(output).toContain('ODIN CLI');
    expect(output).toContain('init');
    expect(output).toContain('plan');
    expect(output).toContain('task');
    expect(output).toContain('message');
    consoleSpy.mockRestore();
  });

  // ── init ─────────────────────────────────────────────────────────────

  it('odin init creates .SEAP/ with agent cards', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));

    const ws = getWorkspacePaths(testDir);
    expect(fs.existsSync(ws.root)).toBe(true);
    expect(fs.existsSync(ws.agentCards)).toBe(true);
    expect(fs.existsSync(ws.tasks)).toBe(true);
    expect(fs.existsSync(ws.plans)).toBe(true);
    expect(fs.existsSync(ws.outbox)).toBe(true);
    expect(fs.existsSync(ws.inbox)).toBe(true);

    // Check agent cards were created
    const cardFiles = fs.readdirSync(ws.agentCards).filter((f) => f.endsWith('.card.json'));
    expect(cardFiles.length).toBe(17);

    // Check registry index
    const indexPath = path.join(ws.root, 'agent-registry.json');
    expect(fs.existsSync(indexPath)).toBe(true);

    const output = getLog(consoleSpy);
    expect(output).toContain('✓ Workspace initialized');
    expect(output).toContain('✓ Agent registry created');
    consoleSpy.mockRestore();
  });

  // ── plan create ──────────────────────────────────────────────────────

  it('odin plan create creates plan file', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));
    await main(wsArgs(testDir, 'plan', 'create', 'Fix authentication bug'));

    const ws = getWorkspacePaths(testDir);
    const planFiles = fs.readdirSync(ws.plans).filter((f) => f.endsWith('.json'));
    expect(planFiles.length).toBe(1);

    const planContent = JSON.parse(
      fs.readFileSync(path.join(ws.plans, planFiles[0]), 'utf-8'),
    ) as Record<string, unknown>;
    expect(planContent.objective).toBe('Fix authentication bug');
    expect(planContent.status).toBe('DRAFT');

    const output = getLog(consoleSpy);
    expect(output).toContain('✓ Plan created');
    expect(output).toContain('Fix authentication bug');
    consoleSpy.mockRestore();
  });

  // ── plan list ────────────────────────────────────────────────────────

  it('odin plan list shows created plans', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));
    await main(wsArgs(testDir, 'plan', 'create', 'Refactor auth module'));
    await main(wsArgs(testDir, 'plan', 'create', 'Add logging'));

    consoleSpy.mockClear();
    await main(wsArgs(testDir, 'plan', 'list'));
    const output = getLog(consoleSpy);
    expect(output).toContain('Plans (2)');
    expect(output).toContain('Refactor auth module');
    expect(output).toContain('Add logging');
    consoleSpy.mockRestore();
  });

  // ── task create ──────────────────────────────────────────────────────

  it('odin task create creates task from JSON', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));

    const planJson = JSON.stringify({
      session_id: 'TEST-PLAN-001',
      status: 'DRAFT',
      objective: 'Test objective',
      target_files: [],
      required_agents: [],
    });

    await main(wsArgs(testDir, 'task', 'create', planJson));

    const ws = getWorkspacePaths(testDir);
    const taskFiles = fs.readdirSync(ws.tasks).filter((f) => f.endsWith('.json'));
    expect(taskFiles.length).toBe(1);

    const taskContent = JSON.parse(
      fs.readFileSync(path.join(ws.tasks, taskFiles[0]), 'utf-8'),
    ) as Record<string, unknown>;
    expect(taskContent.status).toBe('CREATED');
    const plan = taskContent.plan as Record<string, unknown>;
    expect(plan.objective).toBe('Test objective');

    const output = getLog(consoleSpy);
    expect(output).toContain('✓ Task created');
    expect(output).toContain('CREATED');
    consoleSpy.mockRestore();
  });

  // ── task list ────────────────────────────────────────────────────────

  it('odin task list returns created tasks', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));

    // Create two tasks
    await main(wsArgs(testDir, 'task', 'create', JSON.stringify({ objective: 'Task 1' })));
    await main(wsArgs(testDir, 'task', 'create', JSON.stringify({ objective: 'Task 2' })));

    consoleSpy.mockClear();
    await main(wsArgs(testDir, 'task', 'list'));
    const output = getLog(consoleSpy);
    expect(output).toContain('Tasks (2)');
    expect(output).toContain('Task 1');
    expect(output).toContain('Task 2');
    consoleSpy.mockRestore();
  });

  // ── task status ──────────────────────────────────────────────────────

  it('odin task status shows task details', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));
    await main(wsArgs(testDir, 'task', 'create', JSON.stringify({ objective: 'Show status' })));

    // Get the task ID from the file system
    const ws = getWorkspacePaths(testDir);
    const taskFiles = fs.readdirSync(ws.tasks).filter((f) => f.endsWith('.json'));
    const taskContent = JSON.parse(
      fs.readFileSync(path.join(ws.tasks, taskFiles[0]), 'utf-8'),
    ) as { id: string };

    consoleSpy.mockClear();
    await main(wsArgs(testDir, 'task', 'status', taskContent.id));
    const output = getLog(consoleSpy);
    expect(output).toContain(`Task: ${taskContent.id}`);
    expect(output).toContain('Status: CREATED');
    expect(output).toContain('Show status');
    consoleSpy.mockRestore();
  });

  // ── task transition ──────────────────────────────────────────────────

  it('odin task transition INDEXING transitions correctly', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));
    await main(wsArgs(testDir, 'task', 'create', JSON.stringify({ objective: 'Transition test' })));

    const ws = getWorkspacePaths(testDir);
    const taskFiles = fs.readdirSync(ws.tasks).filter((f) => f.endsWith('.json'));
    const taskContent = JSON.parse(
      fs.readFileSync(path.join(ws.tasks, taskFiles[0]), 'utf-8'),
    ) as { id: string };

    consoleSpy.mockClear();
    await main(wsArgs(testDir, 'task', 'transition', taskContent.id, 'INDEXING', 'Starting indexing'));

    const output = getLog(consoleSpy);
    expect(output).toContain('✓ Task');
    expect(output).toContain('CREATED → INDEXING');

    // Verify task file was updated
    const updatedTask = loadTask(ws, taskContent.id);
    expect(updatedTask).not.toBeNull();
    expect(updatedTask!.status).toBe('INDEXING');
    expect(updatedTask!.history).toHaveLength(1);
    expect(updatedTask!.history[0].fromStatus).toBe('CREATED');
    expect(updatedTask!.history[0].toStatus).toBe('INDEXING');
    expect(updatedTask!.history[0].reason).toBe('Starting indexing');
    consoleSpy.mockRestore();
  });

  // ── message send ─────────────────────────────────────────────────────

  it('odin message send sends message between agents', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));
    await main(wsArgs(testDir, 'message', 'send', 'Odin', 'Cyclops', 'coding-task'));

    const ws = getWorkspacePaths(testDir);
    const outboxFiles = fs.readdirSync(ws.outbox).filter((f) => f.endsWith('.json'));
    expect(outboxFiles.length).toBe(1);

    const msgContent = JSON.parse(
      fs.readFileSync(path.join(ws.outbox, outboxFiles[0]), 'utf-8'),
    ) as Record<string, unknown>;
    expect(msgContent.from).toBe('Odin');
    expect(msgContent.to).toBe('Cyclops');
    expect(msgContent.type).toBe('coding-task');
    expect(String(msgContent.message_id)).toMatch(/^MSG-/);

    const output = getLog(consoleSpy);
    expect(output).toContain('✓ Message sent: Odin → Cyclops');
    consoleSpy.mockRestore();
  });

  // ── message inbox ────────────────────────────────────────────────────

  it('odin message inbox reads messages for agent', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));

    // Manually place a message in the inbox for testing
    const ws = getWorkspacePaths(testDir);
    const msgJson = JSON.stringify({
      message_id: 'MSG-TEST001',
      task_id: 'manual',
      from: 'Odin',
      to: 'Cyclops',
      type: 'coding-task',
      priority: 'MEDIUM',
      payload: { detail: 'test payload' },
      timestamp: new Date().toISOString(),
    });
    fs.writeFileSync(path.join(ws.inbox, 'MSG-TEST001.json'), msgJson, 'utf-8');

    consoleSpy.mockClear();
    await main(wsArgs(testDir, 'message', 'inbox', 'Cyclops'));
    const output = getLog(consoleSpy);
    expect(output).toContain('Inbox for Cyclops');
    expect(output).toContain('coding-task');
    expect(output).toContain('MSG-TEST001');
    expect(output).toContain('test payload');
    consoleSpy.mockRestore();
  });

  // ── invalid command ──────────────────────────────────────────────────

  it('invalid command shows helpful error', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await main(['invalidcommand']);

    expect(consoleSpy.mock.calls.length).toBeGreaterThan(0);
    const output = getLog(consoleSpy);
    expect(output).toContain('Unknown command');
    expect(output).toContain('invalidcommand');

    consoleSpy.mockRestore();
  });

  // ── task list with status filter ─────────────────────────────────────

  it('odin task list with status filter shows only matching tasks', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));

    // Create two tasks
    await main(wsArgs(testDir, 'task', 'create', JSON.stringify({ objective: 'Task A' })));
    await main(wsArgs(testDir, 'task', 'create', JSON.stringify({ objective: 'Task B' })));

    // Transition one to INDEXING
    const ws = getWorkspacePaths(testDir);
    const taskFiles = fs.readdirSync(ws.tasks).filter((f) => f.endsWith('.json'));
    const task1 = JSON.parse(
      fs.readFileSync(path.join(ws.tasks, taskFiles[0]), 'utf-8'),
    ) as { id: string };
    await main(wsArgs(testDir, 'task', 'transition', task1.id, 'INDEXING', ''));

    // Filter by CREATED — should show only 1
    consoleSpy.mockClear();
    await main(wsArgs(testDir, 'task', 'list', 'CREATED'));
    const output = getLog(consoleSpy);
    expect(output).toContain('Tasks (CREATED) (1)');

    // Filter by INDEXING — should show only 1
    consoleSpy.mockClear();
    await main(wsArgs(testDir, 'task', 'list', 'INDEXING'));
    const output2 = getLog(consoleSpy);
    expect(output2).toContain('Tasks (INDEXING) (1)');

    consoleSpy.mockRestore();
  });

  // ── agents command ───────────────────────────────────────────────────

  it('odin agents lists registered agents after init', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));

    consoleSpy.mockClear();
    await main(wsArgs(testDir, 'agents'));
    const output = getLog(consoleSpy);
    expect(output).toContain('Registered agents (17)');
    expect(output).toContain('Odin');
    expect(output).toContain('Cyclops');
    expect(output).toContain('Governance');
    expect(output).toContain('Execution');
    consoleSpy.mockRestore();
  });

  // ── discover command ─────────────────────────────────────────────────

  it('odin discover finds agents by capability keyword', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));

    consoleSpy.mockClear();
    await main(wsArgs(testDir, 'discover', 'test'));
    const output = getLog(consoleSpy);
    expect(output).toContain('Agents with capability "test"');
    expect(output).toContain('Talos');
    consoleSpy.mockRestore();
  });

  // ── process ────────────────────────────────────────────────────────────

  it('odin process runs one processing cycle', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));

    consoleSpy.mockClear();
    await main(wsArgs(testDir, 'process'));
    const output = getLog(consoleSpy);
    expect(output).toContain('✓ Processing cycle complete');
    expect(output).toContain('Tasks processed:');
    expect(output).toContain('Pipeline errors:');
    expect(output).toContain('Started:');
    expect(output).toContain('Completed:');
    consoleSpy.mockRestore();
  });

  // ── task approve ───────────────────────────────────────────────────────

  it('odin task approve transitions WAITING_FOR_APPROVAL to EXECUTING', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));

    // Create a task and transition it to WAITING_FOR_APPROVAL
    await main(wsArgs(testDir, 'task', 'create', JSON.stringify({ objective: 'Approve test' })));
    const ws = getWorkspacePaths(testDir);
    const taskFiles = fs.readdirSync(ws.tasks).filter((f) => f.endsWith('.json'));
    const taskContent = JSON.parse(
      fs.readFileSync(path.join(ws.tasks, taskFiles[0]), 'utf-8'),
    ) as { id: string };

    // Transition: CREATED → INDEXING → PLANNING → WAITING_FOR_APPROVAL
    await main(wsArgs(testDir, 'task', 'transition', taskContent.id, 'INDEXING', ''));
    await main(wsArgs(testDir, 'task', 'transition', taskContent.id, 'PLANNING', ''));
    await main(wsArgs(testDir, 'task', 'transition', taskContent.id, 'WAITING_FOR_APPROVAL', ''));

    consoleSpy.mockClear();
    await main(wsArgs(testDir, 'task', 'approve', taskContent.id));
    const output = getLog(consoleSpy);
    expect(output).toContain('✓ Task');
    expect(output).toContain('approved');
    expect(output).toContain('EXECUTING');

    // Verify task file was updated
    const updatedTask = loadTask(ws, taskContent.id);
    expect(updatedTask).not.toBeNull();
    expect(updatedTask!.status).toBe('EXECUTING');
    consoleSpy.mockRestore();
  });

  // ── task reject ────────────────────────────────────────────────────────

  it('odin task reject sends task back to PLANNING with reason', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));

    // Create a task and transition it to WAITING_FOR_APPROVAL
    await main(wsArgs(testDir, 'task', 'create', JSON.stringify({ objective: 'Reject test' })));
    const ws = getWorkspacePaths(testDir);
    const taskFiles = fs.readdirSync(ws.tasks).filter((f) => f.endsWith('.json'));
    const taskContent = JSON.parse(
      fs.readFileSync(path.join(ws.tasks, taskFiles[0]), 'utf-8'),
    ) as { id: string };

    await main(wsArgs(testDir, 'task', 'transition', taskContent.id, 'INDEXING', ''));
    await main(wsArgs(testDir, 'task', 'transition', taskContent.id, 'PLANNING', ''));
    await main(wsArgs(testDir, 'task', 'transition', taskContent.id, 'WAITING_FOR_APPROVAL', ''));

    consoleSpy.mockClear();
    await main(wsArgs(testDir, 'task', 'reject', taskContent.id, 'Needs', 'more', 'details'));
    const output = getLog(consoleSpy);
    expect(output).toContain('✗ Task');
    expect(output).toContain('rejected');
    expect(output).toContain('PLANNING');
    expect(output).toContain('Needs more details');

    // Verify task file was updated
    const updatedTask = loadTask(ws, taskContent.id);
    expect(updatedTask).not.toBeNull();
    expect(updatedTask!.status).toBe('PLANNING');
    consoleSpy.mockRestore();
  });

  // ── stats ──────────────────────────────────────────────────────────────

  it('odin stats shows formatted metrics table', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));

    // Create a task so metrics have something to show
    await main(wsArgs(testDir, 'task', 'create', JSON.stringify({ objective: 'Stats test' })));

    consoleSpy.mockClear();
    await main(wsArgs(testDir, 'stats'));
    const output = getLog(consoleSpy);
    expect(output).toContain('System Metrics:');
    expect(output).toContain('Total tasks:');
    expect(output).toContain('Tasks by status:');
    expect(output).toContain('CREATED:');
    expect(output).toContain('Messages sent:');
    expect(output).toContain('Total events:');
    expect(output).toContain('Error rate:');
    consoleSpy.mockRestore();
  });

  // ── health ─────────────────────────────────────────────────────────────

  it('odin health shows workspace health status', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));

    consoleSpy.mockClear();
    await main(wsArgs(testDir, 'health'));
    const output = getLog(consoleSpy);
    expect(output).toContain('Workspace Health:');
    expect(output).toContain('Workspace exists: true');
    expect(output).toContain('Registry complete: true');
    expect(output).toContain('Task files valid:');
    expect(output).toContain('Event queue files:');
    expect(output).toContain('Lock stale:');
    consoleSpy.mockRestore();
  });

  // ── events ─────────────────────────────────────────────────────────────

  it('odin events shows event timeline for a task', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));

    await main(wsArgs(testDir, 'task', 'create', JSON.stringify({ objective: 'Events test' })));
    const ws = getWorkspacePaths(testDir);
    const taskFiles = fs.readdirSync(ws.tasks).filter((f) => f.endsWith('.json'));
    const taskContent = JSON.parse(
      fs.readFileSync(path.join(ws.tasks, taskFiles[0]), 'utf-8'),
    ) as { id: string };

    const eventLine = JSON.stringify({ event: 'INDEXING', timestamp: new Date().toISOString(), taskId: taskContent.id });
    fs.mkdirSync(ws.eventQueue, { recursive: true });
    fs.writeFileSync(path.join(ws.eventQueue, `${taskContent.id}.events.jsonl`), eventLine + '\n', 'utf-8');

    consoleSpy.mockClear();
    await main(wsArgs(testDir, 'events', taskContent.id));
    const output = getLog(consoleSpy);
    expect(output).toContain(`Events for task ${taskContent.id}`);
    expect(output).toContain('INDEXING');
    consoleSpy.mockRestore();
  });

  // ── task approve nonexistent ───────────────────────────────────────────

  it('odin task approve nonexistent task shows error', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));

    await main(wsArgs(testDir, 'task', 'approve', 'NONEXISTENT'));
    const output = getLog(consoleSpy);
    expect(output).toContain('Error:');
    expect(output).toContain('Task not found');
    consoleSpy.mockRestore();
  });

  // ── task reject without reason ─────────────────────────────────────────

  it('odin task reject without reason shows error', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await main(wsArgs(testDir, 'init'));

    await main(wsArgs(testDir, 'task', 'reject', 'SOMEID'));
    const output = getLog(consoleSpy);
    expect(output).toContain('Error:');
    expect(output).toContain('reason is required');
    consoleSpy.mockRestore();
  });

  // ── codegraph commands ────────────────────────────────────────────────

  describe('ODIN CLI > codegraph commands', () => {
    it('odin codegraph scan runs full pipeline', async () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      await main(wsArgs(testDir, 'init'));
      consoleSpy.mockClear();

      await main(wsArgs(testDir, 'codegraph', 'scan'));
      const output = getLog(consoleSpy);
      expect(output).toContain('✓ CodeGraph scan complete');
      expect(output).toContain('Symbols:');
      expect(output).toContain('Deps:');
      expect(output).toContain('CallGraph:');
      expect(output).toContain('Refs:');

      const ws = getWorkspacePaths(testDir);
      expect(fs.existsSync(ws.codegraphSymbols)).toBe(true);
      expect(fs.existsSync(ws.codegraphDeps)).toBe(true);
      expect(fs.existsSync(ws.codegraphCallGraph)).toBe(true);
      expect(fs.existsSync(ws.codegraphRefs)).toBe(true);
      consoleSpy.mockRestore();
    });

    it('odin codegraph find initWorkspace returns results', async () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      await main(wsArgs(testDir, 'init'));

      fs.writeFileSync(
        path.join(testDir, 'helper.ts'),
        'export function initWorkspace(): string { return "ok"; }\n',
        'utf-8',
      );

      await main(wsArgs(testDir, 'codegraph', 'scan'));

      consoleSpy.mockClear();
      await main(wsArgs(testDir, 'codegraph', 'find', 'initWorkspace'));
      const output = getLog(consoleSpy);
      expect(output).toContain('Found');
      expect(output).toContain('initWorkspace');
      consoleSpy.mockRestore();
    });

    it('odin codegraph find ZZZZNOTFOUND returns no results', async () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      await main(wsArgs(testDir, 'init'));

      consoleSpy.mockClear();
      await main(wsArgs(testDir, 'codegraph', 'find', 'ZZZZNOTFOUND'));
      const output = getLog(consoleSpy);
      expect(output).toContain('No results found.');
      consoleSpy.mockRestore();
    });

    it('odin codegraph deps prints imports', async () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      await main(wsArgs(testDir, 'init'));

      fs.mkdirSync(path.join(testDir, 'src'), { recursive: true });
      fs.writeFileSync(
        path.join(testDir, 'src', 'target.ts'),
        'export function greet(): string { return "hello"; }\n',
        'utf-8',
      );
      fs.writeFileSync(
        path.join(testDir, 'src', 'main.ts'),
        'import { greet } from "./target";\nexport function run(): string { return greet(); }\n',
        'utf-8',
      );

      await main(wsArgs(testDir, 'codegraph', 'scan'));

      consoleSpy.mockClear();
      await main(wsArgs(testDir, 'codegraph', 'deps', 'src/main.ts'));
      const output = getLog(consoleSpy);
      expect(output).toContain('Dependencies for');
      expect(output).toContain('Imports:');
      consoleSpy.mockRestore();
    });

    it('odin codegraph impact prints affected files', async () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      await main(wsArgs(testDir, 'init'));

      fs.mkdirSync(path.join(testDir, 'src'), { recursive: true });
      fs.writeFileSync(
        path.join(testDir, 'src', 'base.ts'),
        'export function helper(): string { return "base"; }\n',
        'utf-8',
      );
      fs.writeFileSync(
        path.join(testDir, 'src', 'consumer.ts'),
        'import { helper } from "./base";\nexport function run(): string { return helper(); }\n',
        'utf-8',
      );

      await main(wsArgs(testDir, 'codegraph', 'scan'));

      consoleSpy.mockClear();
      await main(wsArgs(testDir, 'codegraph', 'impact', 'src/base.ts'));
      const output = getLog(consoleSpy);
      expect(output).toContain('Impact analysis for');
      expect(output).toContain('Direct dependents:');
      expect(output).toContain('Total affected:');
      consoleSpy.mockRestore();
    });

    it('odin codegraph nonexistent shows error', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      await main(wsArgs(testDir, 'init'));

      consoleSpy.mockClear();
      await main(wsArgs(testDir, 'codegraph', 'nonexistent'));
      const output = getLog(consoleSpy);
      expect(output).toContain('Error:');
      expect(output).toContain('Unknown codegraph subcommand');
      consoleSpy.mockRestore();
    });

    it('odin codegraph with no subcommand shows help', async () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      await main(wsArgs(testDir, 'init'));

      consoleSpy.mockClear();
      await main(wsArgs(testDir, 'codegraph'));
      const output = getLog(consoleSpy);
      expect(output).toContain('CodeGraph');
      expect(output).toContain('scan');
      expect(output).toContain('find');
      expect(output).toContain('deps');
      expect(output).toContain('callers');
      expect(output).toContain('refs');
      expect(output).toContain('impact');
      consoleSpy.mockRestore();
    });

    it('odin codegraph scan --workspace works with custom workspace', async () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      await main(wsArgs(testDir, 'init'));

      consoleSpy.mockClear();
      await main(wsArgs(testDir, 'codegraph', 'scan'));
      const output = getLog(consoleSpy);
      expect(output).toContain('✓ CodeGraph scan complete');
      consoleSpy.mockRestore();
    });

    it('odin codegraph find requires query argument', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      await main(wsArgs(testDir, 'init'));

      consoleSpy.mockClear();
      await main(wsArgs(testDir, 'codegraph', 'find'));
      const output = getLog(consoleSpy);
      expect(output).toContain('Error:');
      expect(output).toContain('Usage: odin codegraph find');
      consoleSpy.mockRestore();
    });

    it('odin codegraph deps requires file path argument', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      await main(wsArgs(testDir, 'init'));

      consoleSpy.mockClear();
      await main(wsArgs(testDir, 'codegraph', 'deps'));
      const output = getLog(consoleSpy);
      expect(output).toContain('Error:');
      expect(output).toContain('Usage: odin codegraph deps');
      consoleSpy.mockRestore();
    });

    it('odin codegraph impact requires file path argument', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      await main(wsArgs(testDir, 'init'));

      consoleSpy.mockClear();
      await main(wsArgs(testDir, 'codegraph', 'impact'));
      const output = getLog(consoleSpy);
      expect(output).toContain('Error:');
      expect(output).toContain('Usage: odin codegraph impact');
      consoleSpy.mockRestore();
    });
  });
});
