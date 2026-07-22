import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import {
  initRegistry,
  getAgent,
  listAgents,
  discoverCapability,
  resetRegistry,
} from '../core/agent-registry.js';
import type { AgentId } from '../types/index.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'seap-agent-registry-test-'));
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

describe('Agent Registry', () => {
  let testDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    workspace = initWorkspace(testDir);
    resetRegistry();
  });

  afterEach(() => {
    resetRegistry();
    rmrf(testDir);
  });

  // ---- Test 1: initRegistry creates files ----

  it('initRegistry creates 19 card files + registry.json', () => {
    const index = initRegistry(workspace);

    // Registry index file exists
    const indexPath = path.join(workspace.root, 'agent-registry.json');
    expect(fs.existsSync(indexPath), 'agent-registry.json should exist').toBe(true);

    // Registry index is valid JSON with correct structure
    expect(index.version).toBe('1.0');
    expect(index.updatedAt).toBeTruthy();
    expect(Object.keys(index.agents)).toHaveLength(19);

    // Each agent card file exists
    const agentNames = [
      'odin',
      'heimdall',
      'cerberus',
      'daedalus',
      'cyclops',
      'talos',
      'griffin',
      'hecate',
      'apollo',
      'morpheus',
      'nemesis',
      'vulcan',
      'phoenix',
      'iris',
      'themis',
      'tyr',
      'merlin',
      'chronos',
      'selene',
    ];

    for (const name of agentNames) {
      const cardPath = path.join(workspace.agentCards, `${name}.card.json`);
      expect(fs.existsSync(cardPath), `${name}.card.json should exist`).toBe(true);

      // Card is valid JSON
      const content = fs.readFileSync(cardPath, 'utf-8');
      const card = JSON.parse(content);
      expect(card.id).toBeTruthy();
      expect(card.name).toBeTruthy();
      expect(card.layer).toBeTruthy();
      expect(card.mission).toBeTruthy();
      expect(Array.isArray(card.capabilities)).toBe(true);
    }
  });

  // ---- Test 2: getAgent returns correct mission ----

  it('getAgent("Cyclops") returns correct mission', () => {
    initRegistry(workspace);

    const cyclops = getAgent('Cyclops');
    expect(cyclops).not.toBeNull();
    expect(cyclops!.id).toBe('Cyclops');
    expect(cyclops!.name).toBe('Cyclops');
    expect(cyclops!.mission).toBe('Build and modify software.');
    expect(cyclops!.layer).toBe('Execution');
    expect(cyclops!.capabilities).toContain('Feature Implementation');
    expect(cyclops!.capabilities).toContain('Refactoring');
    expect(cyclops!.activation).toBe('primary');
  });

  // ---- Test 3: listAgents by layer ----

  it('listAgents("Execution") returns Cyclops, Talos, Griffin, Vulcan', () => {
    initRegistry(workspace);

    const executionAgents = listAgents('Execution');
    expect(executionAgents).toHaveLength(4);

    const ids = executionAgents.map((a) => a.id).sort();
    expect(ids).toEqual(['Cyclops', 'Griffin', 'Talos', 'Vulcan']);

    // All should be Execution layer
    for (const agent of executionAgents) {
      expect(agent.layer).toBe('Execution');
    }
  });

  // ---- Test 4: discoverCapability by keyword ----

  it('discoverCapability("test") returns Talos', () => {
    initRegistry(workspace);

    const results = discoverCapability('test');
    expect(results.length).toBeGreaterThanOrEqual(1);

    const talos = results.find((a) => a.id === 'Talos');
    expect(talos).toBeDefined();
    expect(talos!.mission).toBe('Verify everything.');

    // Talos capabilities all contain "Test" or "Edge Cases"
    const testCaps = talos!.capabilities.filter((c) =>
      c.toLowerCase().includes('test'),
    );
    expect(testCaps.length).toBeGreaterThanOrEqual(1);
  });

  // ---- Test 5: getAgent with invalid name returns null ----

  it('getAgent("InvalidName") returns null (not throw)', () => {
    initRegistry(workspace);

    // AgentId is a union type, but runtime callers could pass any string.
    // We cast to satisfy TypeScript while testing runtime behavior.
    const result = getAgent('InvalidName' as AgentId);
    expect(result).toBeNull();
  });

  // ---- Test 6: corrupted card file validation ----

  it('handles corrupted card file gracefully', () => {
    initRegistry(workspace);

    // Overwrite a card file with invalid JSON
    const corruptedPath = path.join(workspace.agentCards, 'cyclops.card.json');
    fs.writeFileSync(corruptedPath, '{ invalid json {{{', 'utf-8');

    // Reading the file should not crash, but parsing will fail.
    // The in-memory registry still holds the original data from initRegistry,
    // so getAgent should still work (it uses the in-memory map, not re-reads files).
    const cyclops = getAgent('Cyclops');
    expect(cyclops).not.toBeNull();
    expect(cyclops!.id).toBe('Cyclops');

    // But the file on disk is corrupted — verify by reading it
    const rawContent = fs.readFileSync(corruptedPath, 'utf-8');
    expect(() => JSON.parse(rawContent)).toThrow();
  });
});
