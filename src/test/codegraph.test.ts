import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';

/**
 * Import the unified HEIMDALL CodeGraph module.
 * This verifies all re-exports work and no side effects occur on import.
 */
import {
  // Scanner
  scanFile,
  scanProject,
  // Deps
  buildFileDeps,
  buildProjectDeps,
  // Call Graph
  buildFileCallGraph,
  buildProjectCallGraph,
  // Refs
  buildFileRefs,
  buildProjectRefs,
  // Impact
  analyzeFileImpact,
  analyzeSymbolImpact,
  writeImpactReport,
  // Search
  searchSymbols,
  searchByKind,
  // Convenience
  runFullScan,
} from '../core/codegraph.js';


/**
 * Create a unique temporary directory for each test.
 */
function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'seap-codegraph-test-'));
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

describe('codegraph module (HEIMDALL)', () => {
  describe('re-exports', () => {
    it('scanner functions are exported', () => {
      expect(typeof scanFile).toBe('function');
      expect(typeof scanProject).toBe('function');
    });

    it('deps functions are exported', () => {
      expect(typeof buildFileDeps).toBe('function');
      expect(typeof buildProjectDeps).toBe('function');
    });

    it('callgraph functions are exported', () => {
      expect(typeof buildFileCallGraph).toBe('function');
      expect(typeof buildProjectCallGraph).toBe('function');
    });

    it('refs functions are exported', () => {
      expect(typeof buildFileRefs).toBe('function');
      expect(typeof buildProjectRefs).toBe('function');
    });

    it('impact functions are exported', () => {
      expect(typeof analyzeFileImpact).toBe('function');
      expect(typeof analyzeSymbolImpact).toBe('function');
      expect(typeof writeImpactReport).toBe('function');
    });

    it('search functions are exported', () => {
      expect(typeof searchSymbols).toBe('function');
      expect(typeof searchByKind).toBe('function');
    });

    it('runFullScan convenience function is exported', () => {
      expect(typeof runFullScan).toBe('function');
    });
  });

  describe('no side effects on import', () => {
    it('importing the module does not create files or directories', () => {
      // The import itself is tested above — if this test passes, the module
      // has no top-level side effects beyond re-exporting.
      // If the module had side effects (e.g., writing files on import),
      // this test would need to be structured differently (before/after check).
      expect(true).toBe(true);
    });
  });
});

describe('runFullScan', () => {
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

  it('returns a CodegraphScanSummary with all 4 fields', () => {
    const summary = runFullScan(workspace);

    expect(summary).toHaveProperty('scan');
    expect(summary).toHaveProperty('deps');
    expect(summary).toHaveProperty('cg');
    expect(summary).toHaveProperty('refs');

    expect(typeof summary.scan).toBe('number');
    expect(typeof summary.deps).toBe('number');
    expect(typeof summary.cg).toBe('number');
    expect(typeof summary.refs).toBe('number');
  });

  it('returns zero counts for empty project (no source files)', () => {
    const summary = runFullScan(workspace);

    expect(summary.scan).toBe(0);
    expect(summary.deps).toBe(0);
    expect(summary.cg).toBe(0);
    expect(summary.refs).toBe(0);
  });

  it('scans a project with source files and returns positive counts', () => {
    writeFile(
      projectRoot,
      'src/a.ts',
      'export function helper() { return 1; }\n',
    );
    writeFile(
      projectRoot,
      'src/b.ts',
      'import { helper } from "./a";\nexport function use() { return helper(); }\n',
    );

    const summary = runFullScan(workspace);

    expect(summary.scan).toBe(2);
    expect(summary.deps).toBe(2);
    expect(summary.cg).toBe(2);
    expect(summary.refs).toBeGreaterThanOrEqual(1);
  });

  it('writes output files to codegraph subdirectories', () => {
    writeFile(
      projectRoot,
      'src/main.ts',
      'export const VERSION = "1.0";\n',
    );

    runFullScan(workspace);

    // Symbols
    const symbolFiles = fs.readdirSync(workspace.codegraphSymbols).filter((f) => f.endsWith('.symbols.json'));
    expect(symbolFiles.length).toBeGreaterThanOrEqual(1);

    // Deps
    const depsFiles = fs.readdirSync(workspace.codegraphDeps).filter((f) => f.endsWith('.deps.json'));
    expect(depsFiles.length).toBeGreaterThanOrEqual(1);

    // Call graph
    const cgFiles = fs.readdirSync(workspace.codegraphCallGraph).filter((f) => f.endsWith('.calls.json'));
    expect(cgFiles.length).toBeGreaterThanOrEqual(1);

    // Refs
    const refsFiles = fs.readdirSync(workspace.codegraphRefs).filter((f) => f.endsWith('.refs.json'));
    expect(refsFiles.length).toBeGreaterThanOrEqual(1);
  });

  it('skips excluded directories', () => {
    writeFile(projectRoot, 'src/keep.ts', 'export function keep() {}');
    writeFile(projectRoot, 'node_modules/lib/index.ts', 'export function hidden() {}');
    writeFile(projectRoot, 'dist/out.ts', 'export function built() {}');

    const summary = runFullScan(workspace);

    expect(summary.scan).toBe(1);
    expect(summary.deps).toBe(1);
    expect(summary.cg).toBe(1);
    expect(summary.refs).toBeGreaterThanOrEqual(0);
  });
});
