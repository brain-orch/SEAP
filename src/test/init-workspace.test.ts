import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import { initRegistry, resetRegistry } from '../core/agent-registry.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'seap-init-workspace-test-'));
}

function rmrf(dirPath: string): void {
  try {
    fs.rmSync(dirPath, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors in tests
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('initWorkspace + initRegistry integration', () => {
  let testDir: string;

  beforeEach(() => {
    testDir = tmpDir();
    resetRegistry();
  });

  afterEach(() => {
    resetRegistry();
    rmrf(testDir);
  });

  it('initWorkspace creates .SEAP/ with all 13 subdirectories', () => {
    const paths = initWorkspace(testDir);

    // .SEAP root exists
    expect(fs.existsSync(paths.root)).toBe(true);
    expect(path.basename(paths.root)).toBe('.SEAP');

    // All 13 subdirectories
    const expectedDirs = [
      'agent-cards',
      'inbox',
      'inbox/processed',
      'outbox',
      'event-queue',
      'tasks',
      'plans',
      'evidence',
      'codegraph',
      'codegraph/symbols',
      'codegraph/deps',
      'codegraph/callgraph',
      'codegraph/refs',
    ];

    for (const subdir of expectedDirs) {
      const full = path.join(paths.root, subdir);
      expect(fs.existsSync(full), `Expected directory to exist: ${subdir}`).toBe(true);
      expect(fs.statSync(full).isDirectory(), `Should be a directory: ${subdir}`).toBe(true);
    }
  });

  it('initRegistry creates 7 agent card files + agent-registry.json', () => {
    const workspace = initWorkspace(testDir);
    const index = initRegistry(workspace);

    // Registry index
    const indexPath = path.join(workspace.root, 'agent-registry.json');
    expect(fs.existsSync(indexPath), 'agent-registry.json should exist').toBe(true);

    const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
    expect(parsed.version).toBe('1.0');
    expect(parsed.updatedAt).toBeTruthy();
    expect(Object.keys(parsed.agents)).toHaveLength(7);

    // Each agent card file
    const agentNames = ['odin', 'heimdall', 'cerberus', 'daedalus', 'cyclops', 'talos', 'griffin'];

    for (const name of agentNames) {
      const cardPath = path.join(workspace.agentCards, `${name}.card.json`);
      expect(fs.existsSync(cardPath), `${name}.card.json should exist`).toBe(true);

      const card = JSON.parse(fs.readFileSync(cardPath, 'utf-8'));
      expect(card.id).toBeTruthy();
      expect(card.name).toBeTruthy();
      expect(card.layer).toBeTruthy();
      expect(card.mission).toBeTruthy();
      expect(Array.isArray(card.capabilities)).toBe(true);
    }
  });

  it('re-init is idempotent — no error on second call', () => {
    // First init
    const paths1 = initWorkspace(testDir);
    const index1 = initRegistry(paths1);

    // Second init — should not throw
    const paths2 = initWorkspace(testDir);
    const index2 = initRegistry(paths2);

    // Same root path
    expect(paths2.root).toBe(paths1.root);

    // All directories still exist
    expect(fs.existsSync(paths2.agentCards)).toBe(true);
    expect(fs.existsSync(paths2.inbox)).toBe(true);
    expect(fs.existsSync(paths2.outbox)).toBe(true);
    expect(fs.existsSync(paths2.tasks)).toBe(true);
    expect(fs.existsSync(paths2.evidence)).toBe(true);

    // Agent count still 7
    expect(Object.keys(index2.agents)).toHaveLength(7);

    // Registry JSON is valid
    const indexPath = path.join(paths2.root, 'agent-registry.json');
    const reloaded = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
    expect(reloaded.version).toBe('1.0');
    expect(Object.keys(reloaded.agents)).toHaveLength(7);
  });

  it('odin.card.json is accessible at expected path', () => {
    const workspace = initWorkspace(testDir);
    initRegistry(workspace);

    const odinPath = path.join(workspace.agentCards, 'odin.card.json');
    expect(fs.existsSync(odinPath)).toBe(true);

    const card = JSON.parse(fs.readFileSync(odinPath, 'utf-8'));
    expect(card.id).toBe('Odin');
    expect(card.layer).toBe('Governance');
    expect(card.mission).toBe('Understand, decide, and command.');
  });

  it('agent-registry.json maps all 7 agents', () => {
    const workspace = initWorkspace(testDir);
    const index = initRegistry(workspace);

    const expectedAgents = ['Odin', 'Heimdall', 'Cerberus', 'Daedalus', 'Cyclops', 'Talos', 'Griffin'];

    for (const agentId of expectedAgents) {
      expect(index.agents[agentId], `Registry should contain ${agentId}`).toBeTruthy();
    }
  });
});
