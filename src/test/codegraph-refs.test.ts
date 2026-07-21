import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import * as crypto from 'node:crypto';
import { initWorkspace } from '../core/workspace.js';
import type { WorkspacePaths } from '../core/workspace.js';
import { scanProject } from '../core/codegraph-scanner.js';
import { buildProjectDeps } from '../core/codegraph-deps.js';
import { buildFileRefs, buildProjectRefs } from '../core/codegraph-refs.js';
import type { FileRefs } from '../core/codegraph-refs.js';

/**
 * Create a unique temporary directory for each test.
 */
function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'seap-refs-test-'));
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
 * Helper: run scanProject + buildProjectDeps to populate the codegraph,
 * then return the workspace.
 */
function setupCodegraph(projectRoot: string): WorkspacePaths {
  const workspace = initWorkspace(projectRoot);
  scanProject(workspace);
  buildProjectDeps(workspace);
  return workspace;
}

describe('buildFileRefs', () => {
  let testDir: string;
  let projectRoot: string;

  beforeEach(() => {
    testDir = tmpDir();
    projectRoot = testDir;
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('detects direct reference to exported function from another file', () => {
    // Target file: exports a function
    writeFile(
      projectRoot,
      'src/helper.ts',
      'export function helper() {}',
    );
    // Consumer file: uses the function directly
    writeFile(
      projectRoot,
      'src/main.ts',
      [
        'import { helper } from "./helper";',
        'function run() {',
        '  helper();',
        '}',
      ].join('\n'),
    );

    const workspace = setupCodegraph(projectRoot);
    const targetAbs = path.join(projectRoot, 'src/helper.ts');
    const result = buildFileRefs(workspace, targetAbs);

    expect(result.filePath).toBe('src/helper.ts');
    expect(result.refs.length).toBeGreaterThanOrEqual(1);

    const helperRef = result.refs.find((r) => r.symbol === 'helper');
    expect(helperRef).toBeDefined();
    expect(helperRef!.references.length).toBe(1);
    expect(helperRef!.references[0].file).toBe('src/main.ts');
    expect(helperRef!.references[0].line).toBe(3);
  });

  it('detects reference to aliased import', () => {
    writeFile(
      projectRoot,
      'src/util.ts',
      'export function formatDate() {}',
    );
    writeFile(
      projectRoot,
      'src/app.ts',
      [
        'import { formatDate as fmt } from "./util";',
        'function run() {',
        '  fmt();',
        '}',
      ].join('\n'),
    );

    const workspace = setupCodegraph(projectRoot);
    const targetAbs = path.join(projectRoot, 'src/util.ts');
    const result = buildFileRefs(workspace, targetAbs);

    const fmtRef = result.refs.find((r) => r.symbol === 'formatDate');
    expect(fmtRef).toBeDefined();
    expect(fmtRef!.references).toHaveLength(1);
    expect(fmtRef!.references[0].file).toBe('src/app.ts');
  });

  it('detects reference to default import', () => {
    writeFile(
      projectRoot,
      'src/component.ts',
      'export default function render() {}',
    );
    writeFile(
      projectRoot,
      'src/index.ts',
      [
        'import render from "./component";',
        'render();',
      ].join('\n'),
    );

    const workspace = setupCodegraph(projectRoot);
    const targetAbs = path.join(projectRoot, 'src/component.ts');
    const result = buildFileRefs(workspace, targetAbs);

    const renderRef = result.refs.find((r) => r.symbol === 'render');
    expect(renderRef).toBeDefined();
    expect(renderRef!.references).toHaveLength(1);
    expect(renderRef!.references[0].file).toBe('src/index.ts');
  });

  it('detects references from multiple files', () => {
    writeFile(
      projectRoot,
      'src/shared.ts',
      'export function shared() {}',
    );
    writeFile(
      projectRoot,
      'src/a.ts',
      [
        'import { shared } from "./shared";',
        'function run() { shared(); }',
      ].join('\n'),
    );
    writeFile(
      projectRoot,
      'src/b.ts',
      [
        'import { shared } from "./shared";',
        'function run() { shared(); }',
      ].join('\n'),
    );

    const workspace = setupCodegraph(projectRoot);
    const targetAbs = path.join(projectRoot, 'src/shared.ts');
    const result = buildFileRefs(workspace, targetAbs);

    const sharedRef = result.refs.find((r) => r.symbol === 'shared');
    expect(sharedRef).toBeDefined();
    expect(sharedRef!.references).toHaveLength(2);
    expect(sharedRef!.references[0].file).toBe('src/a.ts');
    expect(sharedRef!.references[1].file).toBe('src/b.ts');
  });

  it('detects multiple usages of same symbol in one file', () => {
    writeFile(
      projectRoot,
      'src/log.ts',
      'export function log() {}',
    );
    writeFile(
      projectRoot,
      'src/runner.ts',
      [
        'import { log } from "./log";',
        'function run() {',
        '  log();',
        '  log();',
        '}',
      ].join('\n'),
    );

    const workspace = setupCodegraph(projectRoot);
    const targetAbs = path.join(projectRoot, 'src/log.ts');
    const result = buildFileRefs(workspace, targetAbs);

    const logRef = result.refs.find((r) => r.symbol === 'log');
    expect(logRef).toBeDefined();
    expect(logRef!.references).toHaveLength(2);
    expect(logRef!.references[0].line).toBe(3);
    expect(logRef!.references[1].line).toBe(4);
  });

  it('detects namespace import usage (ns.symbol)', () => {
    writeFile(
      projectRoot,
      'src/utils.ts',
      [
        'export function helper() {}',
        'export function util() {}',
      ].join('\n'),
    );
    writeFile(
      projectRoot,
      'src/main.ts',
      [
        'import * as utils from "./utils";',
        'function run() {',
        '  utils.helper();',
        '}',
      ].join('\n'),
    );

    const workspace = setupCodegraph(projectRoot);
    const targetAbs = path.join(projectRoot, 'src/utils.ts');
    const result = buildFileRefs(workspace, targetAbs);

    const helperRef = result.refs.find((r) => r.symbol === 'helper');
    expect(helperRef).toBeDefined();
    expect(helperRef!.references).toHaveLength(1);
    expect(helperRef!.references[0].file).toBe('src/main.ts');

    // util should NOT have references (not used via namespace)
    const utilRef = result.refs.find((r) => r.symbol === 'util');
    expect(utilRef).toBeUndefined();
  });

  it('returns empty refs for file with no exports', () => {
    writeFile(
      projectRoot,
      'src/internal.ts',
      [
        'function internal() {}',
        'internal();',
      ].join('\n'),
    );
    writeFile(
      projectRoot,
      'src/main.ts',
      [
        'import { internal } from "./internal";',
        'internal();',
      ].join('\n'),
    );

    const workspace = setupCodegraph(projectRoot);
    const targetAbs = path.join(projectRoot, 'src/internal.ts');
    const result = buildFileRefs(workspace, targetAbs);

    expect(result.refs).toEqual([]);
  });

  it('returns empty refs for file with no consumers', () => {
    writeFile(
      projectRoot,
      'src/unused.ts',
      'export function unused() {}',
    );
    // No other file imports from unused.ts

    const workspace = setupCodegraph(projectRoot);
    const targetAbs = path.join(projectRoot, 'src/unused.ts');
    const result = buildFileRefs(workspace, targetAbs);

    expect(result.refs).toEqual([]);
  });

  it('does not create self-references', () => {
    writeFile(
      projectRoot,
      'src/self.ts',
      [
        'export function self() {}',
        'self();',
      ].join('\n'),
    );

    const workspace = setupCodegraph(projectRoot);
    const targetAbs = path.join(projectRoot, 'src/self.ts');
    const result = buildFileRefs(workspace, targetAbs);

    // The file uses its own export, but buildFileRefs skips self
    expect(result.refs).toEqual([]);
  });

  it('returns empty refs for files with syntax errors (no throw)', () => {
    writeFile(
      projectRoot,
      'src/broken.ts',
      'export function ( { : : :',
    );

    const workspace = setupCodegraph(projectRoot);
    const targetAbs = path.join(projectRoot, 'src/broken.ts');
    const result = buildFileRefs(workspace, targetAbs);

    expect(result.refs).toEqual([]);
  });

  it('returns empty refs for non-existent files (no throw)', () => {
    const workspace = setupCodegraph(projectRoot);
    const result = buildFileRefs(workspace, path.join(projectRoot, 'src/missing.ts'));

    expect(result.refs).toEqual([]);
  });

  it('detects multiple exported symbols with references', () => {
    writeFile(
      projectRoot,
      'src/multi.ts',
      [
        'export function alpha() {}',
        'export function beta() {}',
        'export function gamma() {}',
      ].join('\n'),
    );
    writeFile(
      projectRoot,
      'src/user.ts',
      [
        'import { alpha, beta } from "./multi";',
        'function run() {',
        '  alpha();',
        '  beta();',
        '}',
      ].join('\n'),
    );

    const workspace = setupCodegraph(projectRoot);
    const targetAbs = path.join(projectRoot, 'src/multi.ts');
    const result = buildFileRefs(workspace, targetAbs);

    expect(result.refs.length).toBeGreaterThanOrEqual(2);

    const alphaRef = result.refs.find((r) => r.symbol === 'alpha');
    expect(alphaRef).toBeDefined();
    expect(alphaRef!.references).toHaveLength(1);

    const betaRef = result.refs.find((r) => r.symbol === 'beta');
    expect(betaRef).toBeDefined();
    expect(betaRef!.references).toHaveLength(1);

    // gamma is not imported — no references
    const gammaRef = result.refs.find((r) => r.symbol === 'gamma');
    expect(gammaRef).toBeUndefined();
  });

  it('handles default import alongside named imports', () => {
    writeFile(
      projectRoot,
      'src/comp.ts',
      [
        'export default function render() {}',
        'export function init() {}',
      ].join('\n'),
    );
    writeFile(
      projectRoot,
      'src/app.ts',
      [
        'import render, { init } from "./comp";',
        'render();',
        'init();',
      ].join('\n'),
    );

    const workspace = setupCodegraph(projectRoot);
    const targetAbs = path.join(projectRoot, 'src/comp.ts');
    const result = buildFileRefs(workspace, targetAbs);

    const renderRef = result.refs.find((r) => r.symbol === 'render');
    expect(renderRef).toBeDefined();
    expect(renderRef!.references).toHaveLength(1);

    const initRef = result.refs.find((r) => r.symbol === 'init');
    expect(initRef).toBeDefined();
    expect(initRef!.references).toHaveLength(1);
  });

  it('tracks exported class references', () => {
    writeFile(
      projectRoot,
      'src/model.ts',
      'export class User {}',
    );
    writeFile(
      projectRoot,
      'src/app.ts',
      [
        'import { User } from "./model";',
        'const u = new User();',
      ].join('\n'),
    );

    const workspace = setupCodegraph(projectRoot);
    const targetAbs = path.join(projectRoot, 'src/model.ts');
    const result = buildFileRefs(workspace, targetAbs);

    const userRef = result.refs.find((r) => r.symbol === 'User');
    expect(userRef).toBeDefined();
    expect(userRef!.references).toHaveLength(1);
    expect(userRef!.references[0].file).toBe('src/app.ts');
  });

  it('tracks exported variable references', () => {
    writeFile(
      projectRoot,
      'src/constants.ts',
      'export const MAX_SIZE = 100;',
    );
    writeFile(
      projectRoot,
      'src/app.ts',
      [
        'import { MAX_SIZE } from "./constants";',
        'console.log(MAX_SIZE);',
      ].join('\n'),
    );

    const workspace = setupCodegraph(projectRoot);
    const targetAbs = path.join(projectRoot, 'src/constants.ts');
    const result = buildFileRefs(workspace, targetAbs);

    const maxRef = result.refs.find((r) => r.symbol === 'MAX_SIZE');
    expect(maxRef).toBeDefined();
    expect(maxRef!.references).toHaveLength(1);
  });

  it('handles exports without consumer files', () => {
    writeFile(
      projectRoot,
      'src/standalone.ts',
      [
        'export const x = 1;',
        'export function fn() {}',
      ].join('\n'),
    );

    const workspace = setupCodegraph(projectRoot);
    const targetAbs = path.join(projectRoot, 'src/standalone.ts');
    const result = buildFileRefs(workspace, targetAbs);

    expect(result.refs).toEqual([]);
  });
});

describe('buildProjectRefs', () => {
  let testDir: string;
  let projectRoot: string;

  beforeEach(() => {
    testDir = tmpDir();
    projectRoot = testDir;
  });

  afterEach(() => {
    rmrf(testDir);
  });

  it('writes one refs file per source file', () => {
    writeFile(
      projectRoot,
      'src/a.ts',
      'export function a() {}',
    );
    writeFile(
      projectRoot,
      'src/b.ts',
      [
        'import { a } from "./a";',
        'function run() { a(); }',
      ].join('\n'),
    );
    writeFile(
      projectRoot,
      'src/c.tsx',
      'export const x = 1;',
    );
    // Should be skipped
    writeFile(
      projectRoot,
      'src/skip.js',
      'export const y = 1;',
    );

    const workspace = setupCodegraph(projectRoot);
    const written = buildProjectRefs(workspace);

    expect(written).toBe(3);

    const files = fs.readdirSync(workspace.codegraphRefs);
    expect(files).toHaveLength(3);
    for (const f of files) {
      expect(f).toMatch(/^[a-f0-9]{64}\.refs\.json$/);
    }
  });

  it('skips excluded directories', () => {
    writeFile(
      projectRoot,
      'src/keep.ts',
      'export function keep() {}',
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

    const workspace = setupCodegraph(projectRoot);
    const written = buildProjectRefs(workspace);

    expect(written).toBe(1);
    const files = fs.readdirSync(workspace.codegraphRefs);
    expect(files).toHaveLength(1);
  });

  it('produces valid FileRefs JSON with relative filePath', () => {
    writeFile(
      projectRoot,
      'src/deep/mod.ts',
      'export function mod() {}',
    );
    writeFile(
      projectRoot,
      'src/main.ts',
      [
        'import { mod } from "./deep/mod";',
        'function run() { mod(); }',
      ].join('\n'),
    );

    const workspace = setupCodegraph(projectRoot);
    buildProjectRefs(workspace);

    const key = crypto.createHash('sha256').update('src/deep/mod.ts').digest('hex');
    const outPath = path.join(workspace.codegraphRefs, `${key}.refs.json`);
    expect(fs.existsSync(outPath)).toBe(true);

    const parsed = JSON.parse(fs.readFileSync(outPath, 'utf-8')) as FileRefs;
    expect(parsed.filePath).toBe('src/deep/mod.ts');
    expect(parsed.refs.length).toBeGreaterThanOrEqual(1);

    const modRef = parsed.refs.find((r) => r.symbol === 'mod');
    expect(modRef).toBeDefined();
    expect(modRef!.references[0].file).toBe('src/main.ts');
  });

  it('uses atomic write (tmp→rename pattern)', () => {
    writeFile(
      projectRoot,
      'src/atomic.ts',
      'export function atomic() {}',
    );

    const workspace = setupCodegraph(projectRoot);
    buildProjectRefs(workspace);

    const files = fs.readdirSync(workspace.codegraphRefs);
    expect(files).toHaveLength(1);
    // No .tmp files should remain
    const tmpFiles = files.filter((f) => f.endsWith('.tmp'));
    expect(tmpFiles).toHaveLength(0);
  });

  it('resolves cross-file references across project', () => {
    writeFile(
      projectRoot,
      'src/a.ts',
      'export function a() {}',
    );
    writeFile(
      projectRoot,
      'src/b.ts',
      'export function b() {}',
    );
    writeFile(
      projectRoot,
      'src/c.ts',
      [
        'import { a } from "./a";',
        'import { b } from "./b";',
        'function run() {',
        '  a();',
        '  b();',
        '}',
      ].join('\n'),
    );

    const workspace = setupCodegraph(projectRoot);
    buildProjectRefs(workspace);

    // Check a.ts refs
    const aKey = crypto.createHash('sha256').update('src/a.ts').digest('hex');
    const aPath = path.join(workspace.codegraphRefs, `${aKey}.refs.json`);
    const aParsed = JSON.parse(fs.readFileSync(aPath, 'utf-8')) as FileRefs;
    expect(aParsed.refs[0].symbol).toBe('a');
    expect(aParsed.refs[0].references[0].file).toBe('src/c.ts');

    // Check b.ts refs
    const bKey = crypto.createHash('sha256').update('src/b.ts').digest('hex');
    const bPath = path.join(workspace.codegraphRefs, `${bKey}.refs.json`);
    const bParsed = JSON.parse(fs.readFileSync(bPath, 'utf-8')) as FileRefs;
    expect(bParsed.refs[0].symbol).toBe('b');
    expect(bParsed.refs[0].references[0].file).toBe('src/c.ts');
  });
});
