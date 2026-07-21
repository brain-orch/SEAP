import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import * as crypto from 'node:crypto';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import { scanProject } from '../core/codegraph-scanner.js';
import type { CodegraphSymbols, SymbolEntry } from '../core/codegraph-scanner.js';
import { searchSymbols, searchByKind } from '../core/codegraph-search.js';

/**
 * Create a unique temporary directory for each test.
 */
function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'seap-search-test-'));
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
 * Write a file under a base directory, creating parent dirs.
 */
function writeFile(base: string, rel: string, content: string): string {
  const full = path.join(base, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf-8');
  return full;
}

/**
 * Helper to create a symbols file directly in the codegraphSymbols dir.
 */
function writeSymbolsFile(workspace: WorkspacePaths, relPath: string, symbols: SymbolEntry[]): void {
  const key = crypto.createHash('sha256').update(relPath).digest('hex');
  const outPath = path.join(workspace.codegraphSymbols, `${key}.symbols.json`);
  const data: CodegraphSymbols = { filePath: relPath, symbols };
  fs.writeFileSync(outPath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
}

describe('searchSymbols', () => {
  let testDir: string;
  let projectRoot: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    projectRoot = testDir;
    workspace = initWorkspace(projectRoot);
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('finds symbols by exact name match (case-insensitive)', () => {
    writeSymbolsFile(workspace, 'src/a.ts', [
      { name: 'initWorkspace', kind: 'function', line: 1, column: 1, exported: true },
      { name: 'WorkspacePaths', kind: 'interface', line: 10, column: 1, exported: true },
    ]);
    writeSymbolsFile(workspace, 'src/b.ts', [
      { name: 'initWorkspace', kind: 'function', line: 5, column: 1, exported: false },
    ]);

    const results = searchSymbols(workspace, 'initWorkspace');

    expect(results).toHaveLength(2);
    // Exact matches first
    expect(results[0].symbol.name).toBe('initWorkspace');
    expect(results[0].filePath).toBe('src/a.ts');
  });

  it('finds symbols by substring match (case-insensitive)', () => {
    writeSymbolsFile(workspace, 'src/a.ts', [
      { name: 'parseConfig', kind: 'function', line: 1, column: 1, exported: true },
      { name: 'ConfigParser', kind: 'class', line: 10, column: 1, exported: true },
    ]);

    const results = searchSymbols(workspace, 'parse');

    expect(results).toHaveLength(2);
    const names = results.map((r) => r.symbol.name);
    expect(names).toContain('parseConfig');
    expect(names).toContain('ConfigParser');
  });

  it('returns empty array for no match', () => {
    writeSymbolsFile(workspace, 'src/a.ts', [
      { name: 'foo', kind: 'function', line: 1, column: 1, exported: true },
    ]);

    const results = searchSymbols(workspace, 'ZZZZNOTFOUND');

    expect(results).toEqual([]);
  });

  it('returns empty array for empty query', () => {
    writeSymbolsFile(workspace, 'src/a.ts', [
      { name: 'foo', kind: 'function', line: 1, column: 1, exported: true },
    ]);

    const results = searchSymbols(workspace, '');

    expect(results).toEqual([]);
  });

  it('filters by kind', () => {
    writeSymbolsFile(workspace, 'src/a.ts', [
      { name: 'Widget', kind: 'class', line: 1, column: 1, exported: true },
      { name: 'Widget', kind: 'interface', line: 10, column: 1, exported: true },
      { name: 'Widget', kind: 'function', line: 20, column: 1, exported: true },
    ]);

    const results = searchSymbols(workspace, 'Widget', { kind: 'class' });

    expect(results).toHaveLength(1);
    expect(results[0].symbol.kind).toBe('class');
  });

  it('filters by filePattern (case-insensitive substring)', () => {
    writeSymbolsFile(workspace, 'src/components/Button.ts', [
      { name: 'Button', kind: 'class', line: 1, column: 1, exported: true },
    ]);
    writeSymbolsFile(workspace, 'src/utils/helpers.ts', [
      { name: 'Button', kind: 'function', line: 1, column: 1, exported: true },
    ]);

    const results = searchSymbols(workspace, 'Button', { filePattern: 'components/' });

    expect(results).toHaveLength(1);
    expect(results[0].filePath).toBe('src/components/Button.ts');
  });

  it('filters by exportedOnly', () => {
    writeSymbolsFile(workspace, 'src/a.ts', [
      { name: 'publicFn', kind: 'function', line: 1, column: 1, exported: true },
      { name: 'privateFn', kind: 'function', line: 10, column: 1, exported: false },
    ]);

    const results = searchSymbols(workspace, 'Fn', { exportedOnly: true });

    expect(results).toHaveLength(1);
    expect(results[0].symbol.name).toBe('publicFn');
    expect(results[0].symbol.exported).toBe(true);
  });

  it('combines multiple filters (AND logic)', () => {
    writeSymbolsFile(workspace, 'src/components/Button.ts', [
      { name: 'Button', kind: 'class', line: 1, column: 1, exported: true },
      { name: 'Button', kind: 'function', line: 10, column: 1, exported: true },
    ]);
    writeSymbolsFile(workspace, 'src/utils/Button.ts', [
      { name: 'Button', kind: 'class', line: 1, column: 1, exported: false },
    ]);

    const results = searchSymbols(workspace, 'Button', {
      kind: 'class',
      filePattern: 'components/',
      exportedOnly: true,
    });

    expect(results).toHaveLength(1);
    expect(results[0].symbol.kind).toBe('class');
    expect(results[0].symbol.exported).toBe(true);
    expect(results[0].filePath).toBe('src/components/Button.ts');
  });

  it('sorts exact matches before substring matches', () => {
    writeSymbolsFile(workspace, 'src/a.ts', [
      { name: 'parseConfig', kind: 'function', line: 1, column: 1, exported: true },
      { name: 'Config', kind: 'interface', line: 10, column: 1, exported: true },
    ]);

    const results = searchSymbols(workspace, 'Config');

    expect(results).toHaveLength(2);
    // Exact match 'Config' should come first
    expect(results[0].symbol.name).toBe('Config');
    expect(results[1].symbol.name).toBe('parseConfig');
  });

  it('handles missing codegraphSymbols directory gracefully', () => {
    // Don't write any symbols files
    const results = searchSymbols(workspace, 'anything');
    expect(results).toEqual([]);
  });
});

describe('searchByKind', () => {
  let testDir: string;
  let projectRoot: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    projectRoot = testDir;
    workspace = initWorkspace(projectRoot);
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('returns all symbols of the given kind', () => {
    writeSymbolsFile(workspace, 'src/a.ts', [
      { name: 'Widget', kind: 'class', line: 1, column: 1, exported: true },
      { name: 'Shape', kind: 'interface', line: 10, column: 1, exported: true },
    ]);
    writeSymbolsFile(workspace, 'src/b.ts', [
      { name: 'Button', kind: 'class', line: 1, column: 1, exported: true },
      { name: 'Config', kind: 'typeAlias', line: 10, column: 1, exported: true },
    ]);

    const results = searchByKind(workspace, 'class');

    expect(results).toHaveLength(2);
    const names = results.map((r) => r.symbol.name).sort();
    expect(names).toEqual(['Button', 'Widget']);
  });

  it('returns empty array when no symbols of that kind exist', () => {
    writeSymbolsFile(workspace, 'src/a.ts', [
      { name: 'foo', kind: 'function', line: 1, column: 1, exported: true },
    ]);

    const results = searchByKind(workspace, 'enum');

    expect(results).toEqual([]);
  });

  it('handles missing codegraphSymbols directory gracefully', () => {
    const results = searchByKind(workspace, 'function');
    expect(results).toEqual([]);
  });
});

describe('integration with scanProject', () => {
  let testDir: string;
  let projectRoot: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    projectRoot = testDir;
    workspace = initWorkspace(projectRoot);
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('search works after scanProject creates symbol files', () => {
    writeFile(
      projectRoot,
      'src/workspace.ts',
      [
        'export function initWorkspace(root: string) { return {}; }',
        'export interface WorkspacePaths { root: string; }',
        'export class SEAPError extends Error {}',
      ].join('\n'),
    );
    writeFile(
      projectRoot,
      'src/cli/odin.ts',
      [
        "import { initWorkspace } from '../core/workspace.js';",
        'export function main() { initWorkspace("."); }',
      ].join('\n'),
    );

    scanProject(workspace);

    const results = searchSymbols(workspace, 'initWorkspace');

    expect(results.length).toBeGreaterThanOrEqual(1);
    const found = results.find((r) => r.symbol.name === 'initWorkspace');
    expect(found).toBeDefined();
    expect(found?.symbol.kind).toBe('function');
  });

  it('searchByKind works after scanProject', () => {
    writeFile(
      projectRoot,
      'src/types.ts',
      [
        'export interface Config { port: number; }',
        'export type Port = number;',
        'export enum Status { OK, ERR }',
      ].join('\n'),
    );

    scanProject(workspace);

    const interfaces = searchByKind(workspace, 'interface');
    const typeAliases = searchByKind(workspace, 'typeAlias');
    const enums = searchByKind(workspace, 'enum');

    expect(interfaces.length).toBeGreaterThanOrEqual(1);
    expect(typeAliases.length).toBeGreaterThanOrEqual(1);
    expect(enums.length).toBeGreaterThanOrEqual(1);
  });
});