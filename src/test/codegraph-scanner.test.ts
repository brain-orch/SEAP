import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import * as crypto from 'node:crypto';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import { scanFile, scanProject } from '../core/codegraph-scanner.js';
import type { CodegraphSymbols, SymbolEntry } from '../core/codegraph-scanner.js';

/**
 * Create a unique temporary directory for each test.
 */
function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'seap-scanner-test-'));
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

describe('scanFile', () => {
  let testDir: string;
  let projectRoot: string;
  let workspace: WorkspacePaths;

  beforeEach(() => {
    testDir = tmpDir();
    projectRoot = testDir; // project root is the temp dir; .SEAP lives inside it
    workspace = initWorkspace(projectRoot);
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('extracts functions, classes, interfaces, type aliases, enums, and variables', () => {
    const absPath = writeFile(
      projectRoot,
      'src/sample.ts',
      [
        'export function greet(name: string): string {',
        '  return `hi ${name}`;',
        '}',
        '',
        'export class Widget {',
        '  constructor(public id: number) {}',
        '}',
        '',
        'export interface Shape {',
        '  area(): number;',
        '}',
        '',
        'export type Id = string | number;',
        '',
        'export enum Color {',
        '  Red,',
        '  Green,',
        '}',
        '',
        'export const VERSION = "1.0";',
        'const internal = 42;',
        '',
        'function privateFn() {}',
      ].join('\n'),
    );

    const result = scanFile(workspace, absPath);

    expect(result.filePath).toBe('src/sample.ts');
    const names = result.symbols.map((s) => s.name);

    expect(names).toContain('greet');
    expect(names).toContain('Widget');
    expect(names).toContain('Shape');
    expect(names).toContain('Id');
    expect(names).toContain('Color');
    expect(names).toContain('VERSION');
    expect(names).toContain('internal');
    expect(names).toContain('privateFn');
  });

  it('marks exported symbols correctly', () => {
    const absPath = writeFile(
      projectRoot,
      'src/exp.ts',
      [
        'export function pub() {}',
        'function priv() {}',
        'export const EXPORTED = 1;',
        'const local = 2;',
      ].join('\n'),
    );

    const result = scanFile(workspace, absPath);
    const byName = new Map<string, SymbolEntry>(result.symbols.map((s) => [s.name, s]));

    expect(byName.get('pub')?.exported).toBe(true);
    expect(byName.get('priv')?.exported).toBe(false);
    expect(byName.get('EXPORTED')?.exported).toBe(true);
    expect(byName.get('local')?.exported).toBe(false);
  });

  it('records line and column positions (1-based)', () => {
    const absPath = writeFile(
      projectRoot,
      'src/pos.ts',
      ['', '', 'export function atLine3() {}'].join('\n'),
    );

    const result = scanFile(workspace, absPath);
    const fn = result.symbols.find((s) => s.name === 'atLine3');
    expect(fn).toBeDefined();
    expect(fn?.line).toBe(3);
    expect(fn?.column).toBeGreaterThanOrEqual(1);
  });

  it('returns empty symbols for files with syntax errors (no throw)', () => {
    const absPath = writeFile(
      projectRoot,
      'src/broken.ts',
      'export function ( { : : :',
    );

    const result = scanFile(workspace, absPath);
    expect(result.filePath).toBe('src/broken.ts');
    expect(result.symbols).toEqual([]);
  });

  it('returns empty symbols for oversized files (no throw)', () => {
    const absPath = writeFile(projectRoot, 'src/big.ts', 'const x = 1;\n');
    // Force the size check by truncating nothing — instead simulate via a huge file
    fs.writeFileSync(absPath, 'a'.repeat(1024 * 1024 + 10));

    const result = scanFile(workspace, absPath);
    expect(result.symbols).toEqual([]);
  });

  it('returns empty symbols for non-existent files (no throw)', () => {
    const result = scanFile(workspace, path.join(projectRoot, 'src/missing.ts'));
    expect(result.symbols).toEqual([]);
  });

  it('includes a signature for functions and classes', () => {
    const absPath = writeFile(
      projectRoot,
      'src/sig.ts',
      'export function add(a: number, b: number): number { return a + b; }',
    );

    const result = scanFile(workspace, absPath);
    const fn = result.symbols.find((s) => s.name === 'add');
    expect(fn?.signature).toBe('add(a, b)');
  });
});

describe('scanProject', () => {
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

  it('writes one symbols file per source file under codegraphSymbols', () => {
    writeFile(
      projectRoot,
      'src/a.ts',
      'export function a() {}\nexport const A = 1;',
    );
    writeFile(
      projectRoot,
      'src/b.tsx',
      'export class B {}',
    );
    // Should be skipped
    writeFile(
      projectRoot,
      'src/skip.js',
      'export function notTs() {}',
    );

    const written = scanProject(workspace);

    expect(written).toBe(2);

    const files = fs.readdirSync(workspace.codegraphSymbols);
    expect(files).toHaveLength(2);
    for (const f of files) {
      expect(f).toMatch(/^[a-f0-9]{64}\.symbols\.json$/);
    }
  });

  it('skips excluded directories (node_modules, dist, .SEAP, .git, etc.)', () => {
    writeFile(projectRoot, 'src/keep.ts', 'export function keep() {}');
    writeFile(projectRoot, 'node_modules/lib/index.ts', 'export function hidden() {}');
    writeFile(projectRoot, 'dist/out.ts', 'export function built() {}');
    writeFile(projectRoot, '.git/hooks/x.ts', 'export function githook() {}');

    const written = scanProject(workspace);

    expect(written).toBe(1);
    const files = fs.readdirSync(workspace.codegraphSymbols);
    expect(files).toHaveLength(1);
  });

  it('produces valid CodegraphSymbols JSON with relative filePath', () => {
    const absA = writeFile(projectRoot, 'src/deep/mod.ts', 'export function deep() {}');

    scanProject(workspace);

    scanFile(workspace, absA);
    const key = crypto.createHash('sha256').update('src/deep/mod.ts').digest('hex');
    const outPath = path.join(workspace.codegraphSymbols, `${key}.symbols.json`);
    expect(fs.existsSync(outPath)).toBe(true);

    const parsed = JSON.parse(fs.readFileSync(outPath, 'utf-8')) as CodegraphSymbols;
    expect(parsed.filePath).toBe('src/deep/mod.ts');
    expect(parsed.symbols.some((s) => s.name === 'deep')).toBe(true);
  });
});
