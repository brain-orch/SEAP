import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import * as crypto from 'node:crypto';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import { buildFileCallGraph, buildProjectCallGraph } from '../core/codegraph-callgraph.js';
import type { FileCalls } from '../core/codegraph-callgraph.js';

/**
 * Create a unique temporary directory for each test.
 */
function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'seap-callgraph-test-'));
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

describe('buildFileCallGraph', () => {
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

  it('detects simple function call at top-level scope', () => {
    const absPath = writeFile(
      projectRoot,
      'src/simple.ts',
      [
        'function greet() {}',
        'greet();',
      ].join('\n'),
    );

    const result = buildFileCallGraph(workspace, absPath);

    expect(result.filePath).toBe('src/simple.ts');
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].caller).toBe('<module>');
    expect(result.calls[0].callee).toBe('greet');
    expect(result.calls[0].line).toBe(2);
    expect(result.calls[0].column).toBeGreaterThanOrEqual(1);
  });

  it('detects function call inside another function', () => {
    const absPath = writeFile(
      projectRoot,
      'src/nested.ts',
      [
        'function helper() {}',
        'function main() {',
        '  helper();',
        '}',
      ].join('\n'),
    );

    const result = buildFileCallGraph(workspace, absPath);

    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].caller).toBe('main');
    expect(result.calls[0].callee).toBe('helper');
  });

  it('detects multiple calls in same function', () => {
    const absPath = writeFile(
      projectRoot,
      'src/multi.ts',
      [
        'function a() {}',
        'function b() {}',
        'function run() {',
        '  a();',
        '  b();',
        '}',
      ].join('\n'),
    );

    const result = buildFileCallGraph(workspace, absPath);

    expect(result.calls).toHaveLength(2);
    expect(result.calls[0].caller).toBe('run');
    expect(result.calls[0].callee).toBe('a');
    expect(result.calls[1].caller).toBe('run');
    expect(result.calls[1].callee).toBe('b');
  });

  it('tracks arrow function assigned to variable as caller', () => {
    const absPath = writeFile(
      projectRoot,
      'src/arrow.ts',
      [
        'function helper() {}',
        'const run = () => {',
        '  helper();',
        '};',
      ].join('\n'),
    );

    const result = buildFileCallGraph(workspace, absPath);

    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].caller).toBe('run');
    expect(result.calls[0].callee).toBe('helper');
  });

  it('tracks method declaration with ClassName.methodName format', () => {
    const absPath = writeFile(
      projectRoot,
      'src/class.ts',
      [
        'function helper() {}',
        'class Foo {',
        '  doStuff() {',
        '    helper();',
        '  }',
        '}',
      ].join('\n'),
    );

    const result = buildFileCallGraph(workspace, absPath);

    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].caller).toBe('Foo.doStuff');
    expect(result.calls[0].callee).toBe('helper');
  });

  it('skips method calls (obj.method())', () => {
    const absPath = writeFile(
      projectRoot,
      'src/method.ts',
      [
        'const obj = {',
        '  method() {}',
        '};',
        'obj.method();',
      ].join('\n'),
    );

    const result = buildFileCallGraph(workspace, absPath);

    // Method calls should be skipped — only function calls are tracked
    expect(result.calls).toHaveLength(0);
  });

  it('detects function expression assigned to variable as caller', () => {
    const absPath = writeFile(
      projectRoot,
      'src/fn-expr.ts',
      [
        'function helper() {}',
        'const run = function() {',
        '  helper();',
        '};',
      ].join('\n'),
    );

    const result = buildFileCallGraph(workspace, absPath);

    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].caller).toBe('run');
    expect(result.calls[0].callee).toBe('helper');
  });

  it('marks cross-file callee when exported from another file', () => {
    // Create the callee file
    writeFile(
      projectRoot,
      'src/helper.ts',
      'export function helper() {}',
    );

    // Create the caller file
    const absPath = writeFile(
      projectRoot,
      'src/main.ts',
      [
        'import { helper } from "./helper";',
        'function run() {',
        '  helper();',
        '}',
      ].join('\n'),
    );

    const result = buildFileCallGraph(workspace, absPath);

    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].caller).toBe('run');
    expect(result.calls[0].callee).toBe('helper');
    expect(result.calls[0].calleeFile).toBe('src/helper.ts');
  });

  it('does not mark calleeFile when callee is a local function', () => {
    const absPath = writeFile(
      projectRoot,
      'src/local.ts',
      [
        'function local() {}',
        'function run() {',
        '  local();',
        '}',
      ].join('\n'),
    );

    const result = buildFileCallGraph(workspace, absPath);

    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].calleeFile).toBeUndefined();
  });

  it('returns empty calls for files with syntax errors (no throw)', () => {
    const absPath = writeFile(
      projectRoot,
      'src/broken.ts',
      'export function ( { : : :',
    );

    const result = buildFileCallGraph(workspace, absPath);
    expect(result.filePath).toBe('src/broken.ts');
    expect(result.calls).toEqual([]);
  });

  it('returns empty calls for oversized files (no throw)', () => {
    const absPath = writeFile(projectRoot, 'src/big.ts', 'const x = 1;\n');
    fs.writeFileSync(absPath, 'a'.repeat(1024 * 1024 + 10));

    const result = buildFileCallGraph(workspace, absPath);
    expect(result.calls).toEqual([]);
  });

  it('returns empty calls for non-existent files (no throw)', () => {
    const result = buildFileCallGraph(workspace, path.join(projectRoot, 'src/missing.ts'));
    expect(result.calls).toEqual([]);
  });

  it('handles deeply nested call scopes', () => {
    const absPath = writeFile(
      projectRoot,
      'src/deep.ts',
      [
        'function helper() {}',
        'function outer() {',
        '  function inner() {',
        '    helper();',
        '  }',
        '  inner();',
        '}',
      ].join('\n'),
    );

    const result = buildFileCallGraph(workspace, absPath);

    expect(result.calls).toHaveLength(2);
    // helper() called from inner
    expect(result.calls[0].caller).toBe('inner');
    expect(result.calls[0].callee).toBe('helper');
    // inner() called from outer
    expect(result.calls[1].caller).toBe('outer');
    expect(result.calls[1].callee).toBe('inner');
  });
});

describe('buildProjectCallGraph', () => {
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

  it('writes one callgraph file per source file under codegraphCallGraph', () => {
    writeFile(
      projectRoot,
      'src/a.ts',
      [
        'function helper() {}',
        'export function run() { helper(); }',
      ].join('\n'),
    );
    writeFile(
      projectRoot,
      'src/b.tsx',
      'export function noop() {}',
    );
    // Should be skipped
    writeFile(
      projectRoot,
      'src/skip.js',
      'export function notTs() {}',
    );

    const written = buildProjectCallGraph(workspace);

    expect(written).toBe(2);

    const files = fs.readdirSync(workspace.codegraphCallGraph);
    expect(files).toHaveLength(2);
    for (const f of files) {
      expect(f).toMatch(/^[a-f0-9]{64}\.calls\.json$/);
    }
  });

  it('skips excluded directories', () => {
    writeFile(
      projectRoot,
      'src/keep.ts',
      'function x() {}\nexport function run() { x(); }',
    );
    writeFile(
      projectRoot,
      'node_modules/lib/index.ts',
      'export function hidden() {}',
    );
    writeFile(
      projectRoot,
      'dist/out.ts',
      'export function built() {}',
    );
    writeFile(
      projectRoot,
      '.git/hooks/x.ts',
      'export function githook() {}',
    );

    const written = buildProjectCallGraph(workspace);

    expect(written).toBe(1);
    const files = fs.readdirSync(workspace.codegraphCallGraph);
    expect(files).toHaveLength(1);
  });

  it('produces valid FileCalls JSON with relative filePath', () => {
    writeFile(
      projectRoot,
      'src/deep/mod.ts',
      [
        'function helper() {}',
        'export function deep() { helper(); }',
      ].join('\n'),
    );

    buildProjectCallGraph(workspace);

    const key = crypto.createHash('sha256').update('src/deep/mod.ts').digest('hex');
    const outPath = path.join(workspace.codegraphCallGraph, `${key}.calls.json`);
    expect(fs.existsSync(outPath)).toBe(true);

    const parsed = JSON.parse(fs.readFileSync(outPath, 'utf-8')) as FileCalls;
    expect(parsed.filePath).toBe('src/deep/mod.ts');
    expect(parsed.calls).toHaveLength(1);
    expect(parsed.calls[0].caller).toBe('deep');
    expect(parsed.calls[0].callee).toBe('helper');
  });

  it('uses atomic write (tmp→rename pattern)', () => {
    writeFile(
      projectRoot,
      'src/atomic.ts',
      'function x() {}\nexport function run() { x(); }',
    );

    buildProjectCallGraph(workspace);

    const files = fs.readdirSync(workspace.codegraphCallGraph);
    expect(files).toHaveLength(1);
    // No .tmp files should remain
    const tmpFiles = files.filter((f) => f.endsWith('.tmp'));
    expect(tmpFiles).toHaveLength(0);
  });

  it('resolves cross-file callees across project', () => {
    writeFile(
      projectRoot,
      'src/helper.ts',
      'export function helper() {}',
    );
    writeFile(
      projectRoot,
      'src/main.ts',
      [
        'import { helper } from "./helper";',
        'export function run() { helper(); }',
      ].join('\n'),
    );

    buildProjectCallGraph(workspace);

    const mainKey = crypto.createHash('sha256').update('src/main.ts').digest('hex');
    const mainPath = path.join(workspace.codegraphCallGraph, `${mainKey}.calls.json`);
    const parsed = JSON.parse(fs.readFileSync(mainPath, 'utf-8')) as FileCalls;

    expect(parsed.calls).toHaveLength(1);
    expect(parsed.calls[0].callee).toBe('helper');
    expect(parsed.calls[0].calleeFile).toBe('src/helper.ts');
  });
});
