import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import { scanProject } from '../core/codegraph-scanner.js';
import { buildProjectDeps } from '../core/codegraph-deps.js';
import {
  analyzeFileImpact,
  analyzeSymbolImpact,
  writeImpactReport,
} from '../core/codegraph-impact.js';
import type { FileImpactReport, SymbolImpactReport } from '../core/codegraph-impact.js';

/**
 * Create a unique temporary directory for each test.
 */
function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'seap-impact-test-'));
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
 * Build codegraph (symbols + deps) for all files in the project.
 */
function buildCodegraph(workspace: WorkspacePaths): void {
  scanProject(workspace);
  buildProjectDeps(workspace);
}

describe('analyzeFileImpact', () => {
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

  it('returns empty impact for a file with no dependents', () => {
    writeFile(projectRoot, 'src/leaf.ts', 'export const x = 1;\n');
    writeFile(projectRoot, 'src/isolated.ts', 'export const y = 2;\n');
    buildCodegraph(workspace);

    const report = analyzeFileImpact(workspace, 'src/isolated.ts');

    expect(report.target).toBe('src/isolated');
    expect(report.directDependents).toEqual([]);
    expect(report.indirectDependents).toEqual([]);
    expect(report.affectedFiles).toEqual([]);
    expect(report.depth).toBe(0);
  });

  it('detects a direct dependent', () => {
    writeFile(projectRoot, 'src/utils.ts', 'export function helper() { return 1; }\n');
    writeFile(projectRoot, 'src/main.ts', "import { helper } from './utils';\nconsole.log(helper());\n");
    buildCodegraph(workspace);

    const report = analyzeFileImpact(workspace, 'src/utils.ts');

    expect(report.target).toBe('src/utils');
    expect(report.directDependents).toContain('src/main.ts');
    expect(report.affectedFiles).toContain('src/main.ts');
    expect(report.depth).toBeGreaterThanOrEqual(1);
  });

  it('detects indirect dependents via BFS', () => {
    // Chain: a ← b ← c (c imports b, b imports a)
    writeFile(projectRoot, 'src/a.ts', 'export const val = 1;\n');
    writeFile(projectRoot, 'src/b.ts', "import { val } from './a';\nexport const bVal = val;\n");
    writeFile(projectRoot, 'src/c.ts', "import { bVal } from './b';\nconsole.log(bVal);\n");
    buildCodegraph(workspace);

    const report = analyzeFileImpact(workspace, 'src/a.ts');

    expect(report.target).toBe('src/a');
    expect(report.directDependents).toContain('src/b.ts');
    expect(report.indirectDependents).toContain('src/c.ts');
    expect(report.affectedFiles).toContain('src/b.ts');
    expect(report.affectedFiles).toContain('src/c.ts');
    expect(report.depth).toBeGreaterThanOrEqual(2);
  });

  it('handles circular dependencies without infinite loop', () => {
    // a imports b, b imports a
    writeFile(projectRoot, 'src/a.ts', "import { val } from './b';\nexport const aVal = 1;\n");
    writeFile(projectRoot, 'src/b.ts', "import { aVal } from './a';\nexport const val = 2;\n");
    buildCodegraph(workspace);

    // Should complete without hanging
    const report = analyzeFileImpact(workspace, 'src/a.ts');

    expect(report.target).toBe('src/a');
    expect(report.directDependents).toContain('src/b.ts');
    // b.ts is already visited as direct, so it shouldn't appear in indirect
    expect(report.indirectDependents).not.toContain('src/b.ts');
  });

  it('handles star re-exports as dependent', () => {
    writeFile(projectRoot, 'src/core.ts', 'export function core() { return 1; }\n');
    writeFile(projectRoot, 'src/index.ts', "export * from './core';\n");
    buildCodegraph(workspace);

    const report = analyzeFileImpact(workspace, 'src/core.ts');

    expect(report.target).toBe('src/core');
    expect(report.directDependents).toContain('src/index.ts');
  });

  it('accepts path with extension', () => {
    writeFile(projectRoot, 'src/utils.ts', 'export const x = 1;\n');
    writeFile(projectRoot, 'src/main.ts', "import { x } from './utils';\nconsole.log(x);\n");
    buildCodegraph(workspace);

    const report = analyzeFileImpact(workspace, 'src/utils.ts');

    expect(report.target).toBe('src/utils');
    expect(report.directDependents).toContain('src/main.ts');
  });

  it('returns empty impact for unknown file', () => {
    writeFile(projectRoot, 'src/a.ts', 'export const x = 1;\n');
    buildCodegraph(workspace);

    const report = analyzeFileImpact(workspace, 'src/nonexistent.ts');

    expect(report.target).toBe('src/nonexistent');
    expect(report.directDependents).toEqual([]);
    expect(report.affectedFiles).toEqual([]);
  });

  it('aggregates multiple direct dependents', () => {
    writeFile(projectRoot, 'src/shared.ts', 'export const value = 42;\n');
    writeFile(projectRoot, 'src/a.ts', "import { value } from './shared';\nconsole.log(value);\n");
    writeFile(projectRoot, 'src/b.ts', "import { value } from './shared';\nconsole.log(value * 2);\n");
    writeFile(projectRoot, 'src/c.ts', "import { value } from './shared';\nconsole.log(value * 3);\n");
    buildCodegraph(workspace);

    const report = analyzeFileImpact(workspace, 'src/shared.ts');

    expect(report.target).toBe('src/shared');
    expect(report.directDependents.length).toBe(3);
    expect(report.directDependents).toContain('src/a.ts');
    expect(report.directDependents).toContain('src/b.ts');
    expect(report.directDependents).toContain('src/c.ts');
  });
});

describe('analyzeSymbolImpact', () => {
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

  it('returns empty impact for symbol with no exports', () => {
    writeFile(projectRoot, 'src/a.ts', 'const local = 1;\n');
    buildCodegraph(workspace);

    const report = analyzeSymbolImpact(workspace, 'nonexistent');

    expect(report.symbol).toBe('nonexistent');
    expect(report.definitions).toEqual([]);
    expect(report.affectedFiles).toEqual([]);
  });

  it('finds definition file and its dependents', () => {
    writeFile(projectRoot, 'src/helpers.ts', 'export function greet(name: string) { return `Hi ${name}`; }\n');
    writeFile(projectRoot, 'src/app.ts', "import { greet } from './helpers';\nconsole.log(greet('world'));\n");
    buildCodegraph(workspace);

    const report = analyzeSymbolImpact(workspace, 'greet');

    expect(report.symbol).toBe('greet');
    expect(report.definitions).toContain('src/helpers.ts');
    expect(report.directDependents).toContain('src/app.ts');
    expect(report.affectedFiles).toContain('src/app.ts');
  });

  it('aggregates impact across multiple definition files', () => {
    // Two files export the same symbol name (name-based matching)
    writeFile(projectRoot, 'src/a.ts', 'export function helper() { return 1; }\n');
    writeFile(projectRoot, 'src/b.ts', 'export function helper() { return 2; }\n');
    writeFile(projectRoot, 'src/use-a.ts', "import { helper } from './a';\nconsole.log(helper());\n");
    writeFile(projectRoot, 'src/use-b.ts', "import { helper } from './b';\nconsole.log(helper());\n");
    buildCodegraph(workspace);

    const report = analyzeSymbolImpact(workspace, 'helper');

    expect(report.symbol).toBe('helper');
    expect(report.definitions.length).toBe(2);
    expect(report.definitions).toContain('src/a.ts');
    expect(report.definitions).toContain('src/b.ts');
    // Both dependents should be aggregated
    expect(report.affectedFiles).toContain('src/use-a.ts');
    expect(report.affectedFiles).toContain('src/use-b.ts');
  });

  it('handles transitive impact for symbol', () => {
    writeFile(projectRoot, 'src/core.ts', 'export const DATA = 42;\n');
    writeFile(projectRoot, 'src/mid.ts', "import { DATA } from './core';\nexport const doubled = DATA * 2;\n");
    writeFile(projectRoot, 'src/leaf.ts', "import { doubled } from './mid';\nconsole.log(doubled);\n");
    buildCodegraph(workspace);

    const report = analyzeSymbolImpact(workspace, 'DATA');

    expect(report.symbol).toBe('DATA');
    expect(report.definitions).toContain('src/core.ts');
    expect(report.directDependents).toContain('src/mid.ts');
    expect(report.indirectDependents).toContain('src/leaf.ts');
    expect(report.affectedFiles).toContain('src/mid.ts');
    expect(report.affectedFiles).toContain('src/leaf.ts');
  });

  it('does not report non-exported symbols', () => {
    writeFile(projectRoot, 'src/a.ts', 'const localFn = () => 1;\n');
    buildCodegraph(workspace);

    const report = analyzeSymbolImpact(workspace, 'localFn');

    expect(report.definitions).toEqual([]);
    expect(report.affectedFiles).toEqual([]);
  });
});

describe('writeImpactReport', () => {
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

  it('writes a FileImpactReport to evidence directory', () => {
    const report: FileImpactReport = {
      target: 'src/a',
      directDependents: ['src/b.ts'],
      indirectDependents: ['src/c.ts'],
      affectedFiles: ['src/b.ts', 'src/c.ts'],
      depth: 2,
    };

    writeImpactReport(workspace, report, 'file-impact');

    const outPath = path.join(workspace.evidence, 'file-impact.json');
    expect(fs.existsSync(outPath)).toBe(true);

    const written = JSON.parse(fs.readFileSync(outPath, 'utf-8'));
    expect(written.target).toBe('src/a');
    expect(written.directDependents).toEqual(['src/b.ts']);
  });

  it('writes a SymbolImpactReport to evidence directory', () => {
    const report: SymbolImpactReport = {
      symbol: 'helper',
      definitions: ['src/a.ts'],
      affectedFiles: ['src/b.ts'],
      directDependents: ['src/b.ts'],
      indirectDependents: [],
    };

    writeImpactReport(workspace, report, 'symbol-impact');

    const outPath = path.join(workspace.evidence, 'symbol-impact.json');
    expect(fs.existsSync(outPath)).toBe(true);

    const written = JSON.parse(fs.readFileSync(outPath, 'utf-8'));
    expect(written.symbol).toBe('helper');
    expect(written.definitions).toEqual(['src/a.ts']);
  });
});
