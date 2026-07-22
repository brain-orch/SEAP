import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import {
  addKnowledge,
  searchKnowledge,
  getRelated,
  buildGraph,
  exportGraph,
  ingestFromCodegraph,
  createMimirHandler,
} from '../core/mimir-knowledge.js';
import type { KnowledgeEntry } from '../core/mimir-knowledge.js';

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
 * Helper to add a knowledge entry with common defaults.
 */
function addTestEntry(
  workspace: WorkspacePaths,
  overrides: Partial<Omit<KnowledgeEntry, 'id' | 'createdAt' | 'updatedAt'>> = {},
): string {
  return addKnowledge(workspace, {
    type: 'concept',
    title: 'Test Entry',
    description: 'A test knowledge entry',
    tags: ['test'],
    relatedFiles: [],
    relatedEntries: [],
    ...overrides,
  });
}

describe('MIMIR Knowledge Graph', () => {
  let testDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    workspace = initWorkspace(testDir);
  });

  afterEach(() => {
    rmrf(testDir);
  });

  describe('addKnowledge', () => {
    it('saves entry and returns ID with kg_ prefix', () => {
      const id = addKnowledge(workspace, {
        type: 'concept',
        title: 'TypeScript Module System',
        description: 'ES modules with .js extensions in imports',
        tags: ['typescript', 'modules'],
        relatedFiles: ['src/core/workspace.ts'],
        relatedEntries: [],
      });

      expect(id).toBeTruthy();
      expect(id).toMatch(/^kg_/);

      // Verify entry was saved
      const filePath = path.join(testDir, '.SEAP', 'memory', 'knowledge-graph.json');
      expect(fs.existsSync(filePath)).toBe(true);

      const content = fs.readFileSync(filePath, 'utf-8');
      const graph = JSON.parse(content);

      expect(graph.entries.length).toBe(1);
      expect(graph.entries[0].id).toBe(id);
      expect(graph.entries[0].type).toBe('concept');
      expect(graph.entries[0].title).toBe('TypeScript Module System');
      expect(graph.entries[0].tags).toEqual(['typescript', 'modules']);
      expect(graph.entries[0].createdAt).toBeTruthy();
      expect(graph.entries[0].updatedAt).toBeTruthy();
    });
  });

  describe('searchKnowledge', () => {
    it('finds by tag, title, and description', () => {
      addKnowledge(workspace, {
        type: 'concept',
        title: 'File-based Message Bus',
        description: 'Communication via inbox/outbox directories',
        tags: ['messaging', 'file-based'],
        relatedFiles: [],
        relatedEntries: [],
      });

      addKnowledge(workspace, {
        type: 'decision',
        title: 'Use TypeScript',
        description: 'Type safety for large codebase',
        tags: ['typescript', 'language'],
        relatedFiles: [],
        relatedEntries: [],
      });

      // Search by tag
      const byTag = searchKnowledge(workspace, 'messaging');
      expect(byTag.length).toBe(1);
      expect(byTag[0].title).toBe('File-based Message Bus');

      // Search by title substring
      const byTitle = searchKnowledge(workspace, 'TypeScript');
      expect(byTitle.length).toBe(1);
      expect(byTitle[0].title).toBe('Use TypeScript');

      // Search by description substring
      const byDesc = searchKnowledge(workspace, 'inbox/outbox');
      expect(byDesc.length).toBe(1);
      expect(byDesc[0].title).toBe('File-based Message Bus');

      // Search with no matches
      const noMatch = searchKnowledge(workspace, 'nonexistent');
      expect(noMatch.length).toBe(0);
    });
  });

  describe('getRelated', () => {
    it('returns linked entries via relations and relatedEntries', () => {
      const id1 = addKnowledge(workspace, {
        type: 'concept',
        title: 'Entry A',
        description: 'First entry',
        tags: ['a'],
        relatedFiles: [],
        relatedEntries: [],
      });

      const id2 = addKnowledge(workspace, {
        type: 'concept',
        title: 'Entry B',
        description: 'Second entry',
        tags: ['b'],
        relatedFiles: [],
        relatedEntries: [id1], // Direct relation via relatedEntries
      });

      const id3 = addKnowledge(workspace, {
        type: 'decision',
        title: 'Entry C',
        description: 'Third entry',
        tags: ['c'],
        relatedFiles: [],
        relatedEntries: [],
      });

      // Add a relation between id1 and id3
      const filePath = path.join(testDir, '.SEAP', 'memory', 'knowledge-graph.json');
      const graph = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      graph.relations.push({ from: id1, to: id3, type: 'depends_on' });
      fs.writeFileSync(filePath, JSON.stringify(graph, null, 2), 'utf-8');

      // Get related for id1 — should include id2 (via relatedEntries) and id3 (via relation)
      const related = getRelated(workspace, id1);
      expect(related.length).toBe(2);
      const relatedIds = related.map((e) => e.id);
      expect(relatedIds).toContain(id2);
      expect(relatedIds).toContain(id3);

      // Get related for id2 — should include id1 (reverse relatedEntries)
      const relatedB = getRelated(workspace, id2);
      expect(relatedB.length).toBe(1);
      expect(relatedB[0].id).toBe(id1);

      // Get related for non-existent ID
      const relatedNone = getRelated(workspace, 'kg_nonexistent');
      expect(relatedNone.length).toBe(0);
    });
  });

  describe('buildGraph', () => {
    it('includes all entries and relations', () => {
      const id1 = addTestEntry(workspace, { title: 'Entry 1' });
      const id2 = addTestEntry(workspace, { title: 'Entry 2' });

      // Add a relation
      const filePath = path.join(testDir, '.SEAP', 'memory', 'knowledge-graph.json');
      const graph = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      graph.relations.push({ from: id1, to: id2, type: 'related_to' });
      fs.writeFileSync(filePath, JSON.stringify(graph, null, 2), 'utf-8');

      const fullGraph = buildGraph(workspace);
      expect(fullGraph.entries.length).toBe(2);
      expect(fullGraph.relations.length).toBe(1);
      expect(fullGraph.relations[0].from).toBe(id1);
      expect(fullGraph.relations[0].to).toBe(id2);
    });
  });

  describe('exportGraph', () => {
    it('writes valid JSON file', () => {
      addTestEntry(workspace, { title: 'Export Test' });

      // Verify file exists and is valid JSON
      const filePath = path.join(testDir, '.SEAP', 'memory', 'knowledge-graph.json');
      expect(fs.existsSync(filePath)).toBe(true);

      exportGraph(workspace);

      // Read and verify the file is valid JSON
      const content = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(content);
      expect(parsed.entries).toBeDefined();
      expect(parsed.relations).toBeDefined();
      expect(parsed.entries.length).toBe(1);
      expect(parsed.entries[0].title).toBe('Export Test');
    });
  });

  describe('ingestFromCodegraph', () => {
    it('scans workspace codegraph dir and creates entries', () => {
      // Create a mock symbols file
      const symbolsDir = path.join(testDir, '.SEAP', 'codegraph', 'symbols');
      fs.mkdirSync(symbolsDir, { recursive: true });

      const mockSymbols = {
        filePath: 'src/core/workspace.ts',
        symbols: [
          {
            name: 'initWorkspace',
            kind: 'function',
            line: 30,
            column: 1,
            exported: true,
            signature: 'function initWorkspace(rootPath: string): WorkspacePaths',
          },
          {
            name: 'SEAPError',
            kind: 'class',
            line: 15,
            column: 1,
            exported: true,
          },
          {
            name: 'internalHelper',
            kind: 'function',
            line: 50,
            column: 1,
            exported: false, // Should be skipped
          },
        ],
      };

      fs.writeFileSync(
        path.join(symbolsDir, 'workspace.symbols.json'),
        JSON.stringify(mockSymbols, null, 2),
        'utf-8',
      );

      ingestFromCodegraph(workspace);

      // Verify entries were created
      const graph = buildGraph(workspace);
      expect(graph.entries.length).toBe(2); // Only exported symbols

      const titles = graph.entries.map((e) => e.title);
      expect(titles).toContain('function: initWorkspace');
      expect(titles).toContain('class: SEAPError');
      expect(titles).not.toContain('function: internalHelper');

      // Verify entry type is 'concept'
      expect(graph.entries.every((e) => e.type === 'concept')).toBe(true);
    });
  });

  describe('empty knowledge', () => {
    it('search returns [] and buildGraph returns empty', () => {
      const results = searchKnowledge(workspace, 'anything');
      expect(results).toEqual([]);

      const graph = buildGraph(workspace);
      expect(graph.entries).toEqual([]);
      expect(graph.relations).toEqual([]);
    });
  });

  describe('corrupted file', () => {
    it('rebuilds gracefully', () => {
      // Create a corrupted knowledge graph file
      const memoryDir = path.join(testDir, '.SEAP', 'memory');
      fs.mkdirSync(memoryDir, { recursive: true });
      const filePath = path.join(memoryDir, 'knowledge-graph.json');
      fs.writeFileSync(filePath, '{ invalid json {{{', 'utf-8');

      // Should not throw — returns empty graph
      const graph = buildGraph(workspace);
      expect(graph.entries).toEqual([]);
      expect(graph.relations).toEqual([]);

      // searchKnowledge should also work
      const results = searchKnowledge(workspace, 'test');
      expect(results).toEqual([]);

      // getRelated should also work
      const related = getRelated(workspace, 'kg_nonexistent');
      expect(related).toEqual([]);

      // addKnowledge should work — overwrites corrupted file
      const id = addKnowledge(workspace, {
        type: 'concept',
        title: 'Recovery Entry',
        description: 'Created after corruption',
        tags: ['recovery'],
        relatedFiles: [],
        relatedEntries: [],
      });
      expect(id).toMatch(/^kg_/);

      // Verify the file is now valid
      const content = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(content);
      expect(parsed.entries.length).toBe(1);
      expect(parsed.entries[0].title).toBe('Recovery Entry');
    });
  });
});

describe('MIMIR Agent Handler', () => {
  let testDir: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    workspace = initWorkspace(testDir);
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('createMimirHandler returns a function', () => {
    const handler = createMimirHandler(workspace);
    expect(typeof handler).toBe('function');
  });
});
