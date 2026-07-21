import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import * as crypto from 'node:crypto';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import { buildFileDeps, buildProjectDeps } from '../core/codegraph-deps.js';
import type { FileDeps, ImportEntry, ExportEntry } from '../core/codegraph-deps.js';

/**
 * Create a unique temporary directory for each test.
 */
function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'seap-deps-test-'));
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
 * Find an import entry by module specifier.
 */
function findImport(deps: FileDeps, moduleSpecifier: string): ImportEntry | undefined {
  return deps.imports.find((imp) => imp.module === moduleSpecifier);
}

/**
 * Find an export entry by kind.
 */
function findExportByKind(deps: FileDeps, kind: ExportEntry['kind']): ExportEntry | undefined {
  return deps.exports.find((exp) => exp.kind === kind);
}

describe('buildFileDeps', () => {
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

  it('parses named imports: import { foo, bar as baz }', () => {
    const absPath = writeFile(
      projectRoot,
      'src/named-import.ts',
      [
        "import { foo, bar as baz } from './utils';",
        'export const x = 1;',
      ].join('\n'),
    );

    const result = buildFileDeps(workspace, absPath);

    expect(result.filePath).toBe('src/named-import.ts');
    expect(result.imports).toHaveLength(1);

    const imp = result.imports[0];
    expect(imp.module).toBe('src/utils');
    expect(imp.kind).toBe('named');
    expect(imp.symbols).toHaveLength(2);
    expect(imp.symbols[0]).toEqual({
      name: 'foo',
      importedName: 'foo',
      typeOnly: false,
    });
    expect(imp.symbols[1]).toEqual({
      name: 'baz',
      importedName: 'bar',
      typeOnly: false,
    });
  });

  it('parses default import: import foo from', () => {
    const absPath = writeFile(
      projectRoot,
      'src/default-import.ts',
      "import Foo from './foo';\nexport const x = 1;",
    );

    const result = buildFileDeps(workspace, absPath);

    const imp = findImport(result, 'src/foo');
    expect(imp).toBeDefined();
    expect(imp!.kind).toBe('default');
    expect(imp!.symbols).toHaveLength(1);
    expect(imp!.symbols[0]).toEqual({
      name: 'Foo',
      importedName: 'default',
      typeOnly: false,
    });
  });

  it('parses namespace import: import * as ns', () => {
    const absPath = writeFile(
      projectRoot,
      'src/ns-import.ts',
      "import * as React from 'react';\nexport const x = 1;",
    );

    const result = buildFileDeps(workspace, absPath);

    const imp = findImport(result, 'react');
    expect(imp).toBeDefined();
    expect(imp!.kind).toBe('namespace');
    expect(imp!.symbols).toHaveLength(1);
    expect(imp!.symbols[0]).toEqual({
      name: 'React',
      importedName: '*',
      typeOnly: false,
    });
  });

  it('parses side-effect import: import "module"', () => {
    const absPath = writeFile(
      projectRoot,
      'src/side-effect.ts',
      "import './polyfills';\nimport './styles.css';\nexport const x = 1;",
    );

    const result = buildFileDeps(workspace, absPath);

    expect(result.imports).toHaveLength(2);
    for (const imp of result.imports) {
      expect(imp.kind).toBe('side-effect');
      expect(imp.symbols).toEqual([]);
    }
    expect(result.imports[0].module).toBe('src/polyfills');
    expect(result.imports[1].module).toBe('src/styles.css');
  });

  it('parses type-only import: import type { Foo }', () => {
    const absPath = writeFile(
      projectRoot,
      'src/type-import.ts',
      "import type { Shape, Circle as C } from './types';\nexport const x = 1;",
    );

    const result = buildFileDeps(workspace, absPath);

    const imp = findImport(result, 'src/types');
    expect(imp).toBeDefined();
    expect(imp!.kind).toBe('named');
    expect(imp!.symbols).toHaveLength(2);
    expect(imp!.symbols[0].typeOnly).toBe(true);
    expect(imp!.symbols[1].typeOnly).toBe(true);
    expect(imp!.symbols[1].importedName).toBe('Circle');
  });

  it('parses named export: export { foo, bar as baz }', () => {
    const absPath = writeFile(
      projectRoot,
      'src/named-export.ts',
      [
        'const foo = 1;',
        'const bar = 2;',
        'export { foo, bar as baz };',
      ].join('\n'),
    );

    const result = buildFileDeps(workspace, absPath);

    const exp = findExportByKind(result, 'named');
    expect(exp).toBeDefined();
    expect(exp!.symbols).toHaveLength(2);
    expect(exp!.symbols[0]).toEqual({
      name: 'foo',
      exportedName: 'foo',
      typeOnly: false,
    });
    expect(exp!.symbols[1]).toEqual({
      name: 'bar',
      exportedName: 'baz',
      typeOnly: false,
    });
  });

  it('parses re-export: export { foo } from "./module"', () => {
    const absPath = writeFile(
      projectRoot,
      'src/re-export.ts',
      "export { helper } from './helpers';\nexport const local = 1;",
    );

    const result = buildFileDeps(workspace, absPath);

    const exp = result.exports.find((e) => e.kind === 're-export');
    expect(exp).toBeDefined();
    expect(exp!.module).toBe('src/helpers');
    expect(exp!.symbols).toHaveLength(1);
    expect(exp!.symbols[0]).toEqual({
      name: 'helper',
      exportedName: 'helper',
      typeOnly: false,
    });
  });

  it('parses namespace re-export: export * from "./module"', () => {
    const absPath = writeFile(
      projectRoot,
      'src/ns-re-export.ts',
      "export * from './utils';\nexport * as utils from './helpers';",
    );

    const result = buildFileDeps(workspace, absPath);

    const namespaceReExports = result.exports.filter((e) => e.kind === 'namespace');
    expect(namespaceReExports).toHaveLength(2);
    expect(namespaceReExports[0].module).toBe('src/utils');
    expect(namespaceReExports[0].symbols).toEqual([]);
    expect(namespaceReExports[1].module).toBe('src/helpers');
    expect(namespaceReExports[1].symbols).toHaveLength(1);
  });

  it('parses export default', () => {
    const absPath = writeFile(
      projectRoot,
      'src/default-export.ts',
      'export default function main() { return 1; }',
    );

    const result = buildFileDeps(workspace, absPath);

    const exp = findExportByKind(result, 'default');
    expect(exp).toBeDefined();
    expect(exp!.symbols).toHaveLength(1);
    expect(exp!.symbols[0]).toEqual({
      name: 'default',
      exportedName: 'default',
      typeOnly: false,
    });
  });

  it('resolves relative paths to project-root-relative', () => {
    const absPath = writeFile(
      projectRoot,
      'src/deep/nested/module.ts',
      "import { helper } from '../../helpers';\nexport const x = 1;",
    );

    const result = buildFileDeps(workspace, absPath);

    expect(result.filePath).toBe('src/deep/nested/module.ts');
    const imp = findImport(result, 'src/helpers');
    expect(imp).toBeDefined();
  });

  it('does not resolve bare specifiers (only relative paths)', () => {
    const absPath = writeFile(
      projectRoot,
      'src/bare-spec.ts',
      [
        "import lodash from 'lodash';",
        "import React from 'react';",
        'export const x = 1;',
      ].join('\n'),
    );

    const result = buildFileDeps(workspace, absPath);

    const lodashImp = findImport(result, 'lodash');
    expect(lodashImp).toBeDefined();
    const reactImp = findImport(result, 'react');
    expect(reactImp).toBeDefined();
  });

  it('returns empty imports/exports for files with syntax errors (no throw)', () => {
    const absPath = writeFile(
      projectRoot,
      'src/broken.ts',
      'export function ( { : : :',
    );

    const result = buildFileDeps(workspace, absPath);

    expect(result.filePath).toBe('src/broken.ts');
    expect(result.imports).toEqual([]);
    expect(result.exports).toEqual([]);
  });

  it('returns empty imports/exports for oversized files (no throw)', () => {
    const absPath = writeFile(projectRoot, 'src/big.ts', 'const x = 1;\n');
    fs.writeFileSync(absPath, 'a'.repeat(1024 * 1024 + 10));

    const result = buildFileDeps(workspace, absPath);
    expect(result.imports).toEqual([]);
    expect(result.exports).toEqual([]);
  });

  it('returns empty imports/exports for non-existent files (no throw)', () => {
    const result = buildFileDeps(workspace, path.join(projectRoot, 'src/missing.ts'));
    expect(result.imports).toEqual([]);
    expect(result.exports).toEqual([]);
  });

  it('handles multiple imports from different modules', () => {
    const absPath = writeFile(
      projectRoot,
      'src/multi-import.ts',
      [
        "import { foo } from './a';",
        "import Bar from './b';",
        "import * as ns from './c';",
        "import './d';",
        'export const x = 1;',
      ].join('\n'),
    );

    const result = buildFileDeps(workspace, absPath);

    expect(result.imports).toHaveLength(4);
    expect(findImport(result, 'src/a')?.kind).toBe('named');
    expect(findImport(result, 'src/b')?.kind).toBe('default');
    expect(findImport(result, 'src/c')?.kind).toBe('namespace');
    expect(findImport(result, 'src/d')?.kind).toBe('side-effect');
  });

  it('handles combined import and export in same file', () => {
    const absPath = writeFile(
      projectRoot,
      'src/combined.ts',
      [
        "import { helper } from './helpers';",
        'export const value = helper();',
        'export default value;',
      ].join('\n'),
    );

    const result = buildFileDeps(workspace, absPath);

    expect(result.imports).toHaveLength(1);
    expect(result.imports[0].module).toBe('src/helpers');
    expect(result.exports.length).toBeGreaterThanOrEqual(2);
    expect(findExportByKind(result, 'default')).toBeDefined();
  });
});

describe('buildProjectDeps', () => {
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

  it('writes one deps file per source file under codegraphDeps', () => {
    writeFile(
      projectRoot,
      'src/a.ts',
      "import { foo } from './b';\nexport const A = 1;",
    );
    writeFile(
      projectRoot,
      'src/b.tsx',
      'export function foo() { return 1; }',
    );
    // Should be skipped
    writeFile(
      projectRoot,
      'src/skip.js',
      'export function notTs() {}',
    );

    const written = buildProjectDeps(workspace);

    expect(written).toBe(2);

    const files = fs.readdirSync(workspace.codegraphDeps);
    expect(files).toHaveLength(2);
    for (const f of files) {
      expect(f).toMatch(/^[a-f0-9]{64}\.deps\.json$/);
    }
  });

  it('skips excluded directories', () => {
    writeFile(projectRoot, 'src/keep.ts', "import { x } from './x';\nexport const K = 1;");
    writeFile(projectRoot, 'node_modules/lib/index.ts', 'export function hidden() {}');
    writeFile(projectRoot, 'dist/out.ts', 'export function built() {}');
    writeFile(projectRoot, '.git/hooks/x.ts', 'export function githook() {}');

    const written = buildProjectDeps(workspace);

    expect(written).toBe(1);
    const files = fs.readdirSync(workspace.codegraphDeps);
    expect(files).toHaveLength(1);
  });

  it('produces valid FileDeps JSON with relative filePath', () => {
    writeFile(
      projectRoot,
      'src/deep/mod.ts',
      "import { helper } from '../helpers';\nexport function deep() {}",
    );

    buildProjectDeps(workspace);

    const key = crypto.createHash('sha256').update('src/deep/mod.ts').digest('hex');
    const outPath = path.join(workspace.codegraphDeps, `${key}.deps.json`);
    expect(fs.existsSync(outPath)).toBe(true);

    const parsed = JSON.parse(fs.readFileSync(outPath, 'utf-8')) as FileDeps;
    expect(parsed.filePath).toBe('src/deep/mod.ts');
    expect(parsed.imports).toHaveLength(1);
    expect(parsed.imports[0].module).toBe('src/helpers');
    expect(parsed.exports).toHaveLength(1);
    expect(parsed.exports[0].kind).toBe('named');
  });

  it('uses atomic write (tmp→rename pattern)', () => {
    writeFile(projectRoot, 'src/atomic.ts', "import { x } from './x';\nexport const A = 1;");

    buildProjectDeps(workspace);

    const files = fs.readdirSync(workspace.codegraphDeps);
    expect(files).toHaveLength(1);
    // No .tmp files should remain
    const tmpFiles = files.filter((f) => f.endsWith('.tmp'));
    expect(tmpFiles).toHaveLength(0);
  });
});
