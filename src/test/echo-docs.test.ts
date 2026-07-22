import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import {
  generateReadme,
  generateChangelog,
  generateDataDictionary,
  generateAgentDocs,
  createEchoHandler,
} from '../core/echo-docs.js';
import type { AgentCard } from '../core/agent-registry.js';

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

/**
 * Write a JSON file.
 */
function writeJson(filePath: string, data: unknown): void {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
}

/**
 * Create a mock agent card file.
 */
function createAgentCard(workspace: WorkspacePaths, card: AgentCard): void {
  const cardPath = path.join(workspace.agentCards, `${card.id.toLowerCase()}.card.json`);
  writeJson(cardPath, card);
}

/**
 * Create a mock event file.
 */
function createEventFile(
  workspace: WorkspacePaths,
  taskId: string,
  events: Array<{ event: string; timestamp: string }>,
): void {
  const filePath = path.join(workspace.eventQueue, `${taskId}.events.jsonl`);
  const lines = events.map((e) => JSON.stringify(e)).join('\n') + '\n';
  fs.writeFileSync(filePath, lines, 'utf-8');
}

describe('generateReadme', () => {
  let testDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    workspace = initWorkspace(testDir);
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('returns markdown with project info', () => {
    // Create a package.json in project root
    const projectRoot = path.resolve(workspace.root, '..');
    const pkgPath = path.join(projectRoot, 'package.json');
    writeJson(pkgPath, {
      name: 'test-project',
      version: '2.0.0',
      description: 'A test project',
    });

    const result = generateReadme(workspace);

    expect(result).toContain('# test-project');
    expect(result).toContain('Version: 2.0.0');
    expect(result).toContain('A test project');
  });

  it('contains agent list', () => {
    // Create a package.json
    const projectRoot = path.resolve(workspace.root, '..');
    const pkgPath = path.join(projectRoot, 'package.json');
    writeJson(pkgPath, { name: 'seap', version: '1.0.0', description: 'SEAP' });

    // Create agent cards
    createAgentCard(workspace, {
      id: 'Odin',
      name: 'Odin',
      layer: 'Governance',
      mission: 'Understand, decide, and command.',
      capabilities: ['Task Planning'],
      activation: 'primary',
      cardPath: 'agent-cards/odin.card.json',
    });

    createAgentCard(workspace, {
      id: 'Cyclops',
      name: 'Cyclops',
      layer: 'Execution',
      mission: 'Build and modify software.',
      capabilities: ['Feature Implementation'],
      activation: 'primary',
      cardPath: 'agent-cards/cyclops.card.json',
    });

    const result = generateReadme(workspace);

    expect(result).toContain('## Agents');
    expect(result).toContain('| Odin | Governance | Understand, decide, and command. |');
    expect(result).toContain('| Cyclops | Execution | Build and modify software. |');
  });

  it('handles missing package.json gracefully', () => {
    const result = generateReadme(workspace);

    // Should use defaults
    expect(result).toContain('# seap');
    expect(result).toContain('Version: 0.0.0');
  });
});

describe('generateChangelog', () => {
  let testDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    workspace = initWorkspace(testDir);
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('returns markdown with event entries', () => {
    // Create event files
    createEventFile(workspace, 'task-001', [
      { event: 'TASK_CREATED', timestamp: '2025-01-01T10:00:00.000Z' },
      { event: 'EXECUTING', timestamp: '2025-01-01T10:05:00.000Z' },
      { event: 'ARCHIVED', timestamp: '2025-01-01T10:10:00.000Z' },
    ]);

    const result = generateChangelog(workspace);

    expect(result).toContain('# Changelog');
    expect(result).toContain('## Task: task-001');
    expect(result).toContain('- [2025-01-01] TASK_CREATED');
    expect(result).toContain('- [2025-01-01] EXECUTING');
    expect(result).toContain('- [2025-01-01] ARCHIVED');
  });

  it('returns minimal message for empty workspace', () => {
    const result = generateChangelog(workspace);

    expect(result).toContain('# Changelog');
    expect(result).toContain('No events recorded yet.');
  });

  it('sorts tasks by most recent event', () => {
    createEventFile(workspace, 'task-old', [
      { event: 'TASK_CREATED', timestamp: '2025-01-01T10:00:00.000Z' },
    ]);

    createEventFile(workspace, 'task-new', [
      { event: 'TASK_CREATED', timestamp: '2025-06-01T10:00:00.000Z' },
    ]);

    const result = generateChangelog(workspace);

    // task-new should appear before task-old
    const newIdx = result.indexOf('## Task: task-new');
    const oldIdx = result.indexOf('## Task: task-old');
    expect(newIdx).toBeLessThan(oldIdx);
  });
});

describe('generateDataDictionary', () => {
  let testDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    workspace = initWorkspace(testDir);
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('returns markdown with type definitions', () => {
    // Create types/index.ts in project source
    const projectRoot = path.resolve(workspace.root, '..');
    const typesDir = path.join(projectRoot, 'src', 'types');
    fs.mkdirSync(typesDir, { recursive: true });

    const typesContent = `
export type AgentId = 'Odin' | 'Cyclops';

export type MessageType = 'coding-task' | 'review-task';
`;
    fs.writeFileSync(path.join(typesDir, 'index.ts'), typesContent, 'utf-8');

    const result = generateDataDictionary(workspace);

    expect(result).toContain('# Data Dictionary');
    expect(result).toContain('## Core Types');
    expect(result).toContain('### AgentId');
    expect(result).toContain('### MessageType');
  });

  it('includes agent card schema', () => {
    const result = generateDataDictionary(workspace);

    expect(result).toContain('## Agent Card Schema');
    expect(result).toContain('| Field | Type | Description |');
    expect(result).toContain('| id | string | Agent identifier');
  });
});

describe('generateAgentDocs', () => {
  let testDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    workspace = initWorkspace(testDir);
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('returns markdown per agent', () => {
    createAgentCard(workspace, {
      id: 'Odin',
      name: 'Odin',
      layer: 'Governance',
      mission: 'Understand, decide, and command.',
      capabilities: ['Task Planning', 'Workflow Management'],
      activation: 'primary',
      cardPath: 'agent-cards/odin.card.json',
    });

    createAgentCard(workspace, {
      id: 'Talos',
      name: 'Talos',
      layer: 'Execution',
      mission: 'Verify everything.',
      capabilities: ['Unit Tests', 'Integration Tests'],
      activation: 'primary',
      cardPath: 'agent-cards/talos.card.json',
    });

    const result = generateAgentDocs(workspace);

    expect(result).toContain('# Agent Documentation');
    expect(result).toContain('## Odin');
    expect(result).toContain('**Layer:** Governance');
    expect(result).toContain('**Mission:** Understand, decide, and command.');
    expect(result).toContain('- Task Planning');
    expect(result).toContain('- Workflow Management');
    expect(result).toContain('## Talos');
    expect(result).toContain('**Layer:** Execution');
    expect(result).toContain('- Unit Tests');
    expect(result).toContain('- Integration Tests');
  });

  it('returns minimal message for empty workspace', () => {
    const result = generateAgentDocs(workspace);

    expect(result).toContain('# Agent Documentation');
    expect(result).toContain('No agent cards found.');
  });
});

describe('createEchoHandler', () => {
  let testDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    workspace = initWorkspace(testDir);
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('dispatches on command field', async () => {
    const handler = createEchoHandler(workspace);

    // Create a package.json for generateReadme
    const projectRoot = path.resolve(workspace.root, '..');
    const pkgPath = path.join(projectRoot, 'package.json');
    writeJson(pkgPath, { name: 'test', version: '1.0.0', description: 'test' });

    // Test generateReadme command
    const message = {
      message_id: 'MSG-test1',
      task_id: 'task-001',
      from: 'Odin' as const,
      to: 'Griffin' as const,
      type: 'notification' as const,
      priority: 'LOW' as const,
      payload: { command: 'generateReadme' },
      timestamp: new Date().toISOString(),
    };

    const result = await handler(message, workspace);

    expect(result.success).toBe(true);
    expect(result.taskStatus).toBe('EXECUTING');
    expect(result.taskId).toBe('task-001');
  });

  it('returns error for unknown command', async () => {
    const handler = createEchoHandler(workspace);

    const message = {
      message_id: 'MSG-test2',
      task_id: 'task-002',
      from: 'Odin' as const,
      to: 'Griffin' as const,
      type: 'notification' as const,
      priority: 'LOW' as const,
      payload: { command: 'unknownCommand' },
      timestamp: new Date().toISOString(),
    };

    const result = await handler(message, workspace);

    expect(result.success).toBe(false);
    expect(result.taskStatus).toBe('FAILED');
    expect(result.error).toContain('Unknown command');
  });

  it('returns error for missing command', async () => {
    const handler = createEchoHandler(workspace);

    const message = {
      message_id: 'MSG-test3',
      task_id: 'task-003',
      from: 'Odin' as const,
      to: 'Griffin' as const,
      type: 'notification' as const,
      priority: 'LOW' as const,
      payload: {},
      timestamp: new Date().toISOString(),
    };

    const result = await handler(message, workspace);

    expect(result.success).toBe(false);
    expect(result.taskStatus).toBe('FAILED');
    expect(result.error).toContain('Unknown command');
  });
});

describe('Empty workspace handling', () => {
  let testDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    workspace = initWorkspace(testDir);
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('generateReadme returns minimal valid markdown', () => {
    const result = generateReadme(workspace);

    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
    expect(result).toContain('# ');
  });

  it('generateChangelog returns minimal valid markdown', () => {
    const result = generateChangelog(workspace);

    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
    expect(result).toContain('# Changelog');
  });

  it('generateDataDictionary returns minimal valid markdown', () => {
    const result = generateDataDictionary(workspace);

    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
    expect(result).toContain('# Data Dictionary');
  });

  it('generateAgentDocs returns minimal valid markdown', () => {
    const result = generateAgentDocs(workspace);

    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
    expect(result).toContain('# Agent Documentation');
  });
});
