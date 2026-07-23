/**
 * ODIN CLI — Codegraph command handlers.
 *
 * Extracted from odin.ts to keep the main CLI file focused on
 * command routing. All functions are exported for use by odin.ts.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { scanProject } from '../../packages/core/src/codegraph-scanner.js';
import { buildProjectDeps } from '../../packages/core/src/codegraph-deps.js';
import { buildProjectCallGraph } from '../../packages/core/src/codegraph-callgraph.js';
import { buildProjectRefs } from '../../packages/core/src/codegraph-refs.js';
import { analyzeFileImpact } from '../../packages/core/src/codegraph-impact.js';
import { searchSymbols } from '../../packages/core/src/codegraph-search.js';
import { getWorkspace } from './odin-helpers.js';

// ── Codegraph Command ──────────────────────────────────────────────────

export function cmdCodegraphHelp(): void {
  console.log(`
CodeGraph — HEIMDALL Code Graph Engine

Usage: odin codegraph <subcommand> [args...]

Subcommands:
  scan [--include <pattern>]   Run scan + deps + callgraph + refs (full pipeline)
  find <query> [--kind <kind>] Search symbols by name (case-insensitive)
  deps <file-path>             Show dependencies for a file
  callers <function-name>      Show who calls a function
  refs <symbol-name>           Show where a symbol is referenced
  impact <file-path>           Show impact analysis for a file

Options:
  --workspace <path>           Set workspace root (default: cwd)

Examples:
  odin codegraph scan
  odin codegraph find initWorkspace
  odin codegraph find parse --kind function
  odin codegraph deps src/core/workspace.ts
  odin codegraph callers cmdInit
  odin codegraph refs WorkspacePaths
  odin codegraph impact src/core/workspace.ts
  `);
}

export function cmdCodegraphScan(root: string): void {
  const workspace = getWorkspace(root);

  console.log('Scanning project symbols...');
  const symCount = scanProject(workspace);
  console.log(`  ✓ Symbols: ${symCount} files indexed`);

  console.log('Building dependency graph...');
  const depsCount = buildProjectDeps(workspace);
  console.log(`  ✓ Deps: ${depsCount} files indexed`);

  console.log('Building call graph...');
  const callsCount = buildProjectCallGraph(workspace);
  console.log(`  ✓ CallGraph: ${callsCount} files indexed`);

  console.log('Building reference map...');
  const refsCount = buildProjectRefs(workspace);
  console.log(`  ✓ Refs: ${refsCount} files indexed`);

  console.log('\n✓ CodeGraph scan complete');
}

export function cmdCodegraphFind(root: string, query: string, kindFilter?: string): void {
  const workspace = getWorkspace(root);

  const results = searchSymbols(workspace, query, { kind: kindFilter as never });
  if (results.length === 0) {
    console.log('No results found.');
    return;
  }

  console.log(`Found ${results.length} symbol(s):\n`);
  for (const r of results) {
    const exported = r.symbol.exported ? ' [exported]' : '';
    console.log(`  ${r.symbol.kind.padEnd(12)} ${r.symbol.name}  (${r.filePath}:${r.symbol.line})${exported}`);
  }
}

export function cmdCodegraphDeps(root: string, filePath: string): void {
  const workspace = getWorkspace(root);

  const absPath = path.resolve(root, filePath);

  const depsDir = workspace.codegraphDeps;
  if (!fs.existsSync(depsDir)) {
    console.log('No dependency data found. Run "odin codegraph scan" first.');
    return;
  }

  const relativePath = path.relative(root, absPath).split(path.sep).join('/');
  const key = crypto.createHash('sha256').update(relativePath).digest('hex');
  const depsFile = path.join(depsDir, `${key}.deps.json`);

  if (!fs.existsSync(depsFile)) {
    console.log(`No dependency data for "${filePath}". Run "odin codegraph scan" first.`);
    return;
  }

  const content = fs.readFileSync(depsFile, 'utf-8');
  const deps = JSON.parse(content) as { filePath: string; imports: Array<{ module: string; symbols: Array<{ name: string; importedName?: string }>; kind: string }>; exports: Array<{ module?: string; symbols: Array<{ name: string; exportedName?: string }>; kind: string }> };

  console.log(`Dependencies for ${deps.filePath}:\n`);
  console.log('Imports:');
  if (deps.imports.length === 0) {
    console.log('  (none)');
  } else {
    for (const imp of deps.imports) {
      const symNames = imp.symbols.map((s) => s.name).join(', ');
      console.log(`  ${imp.kind.padEnd(10)} ${imp.module}${symNames ? ` → {${symNames}}` : ''}`);
    }
  }

  console.log('\nExports:');
  if (deps.exports.length === 0) {
    console.log('  (none)');
  } else {
    for (const exp of deps.exports) {
      const symNames = exp.symbols.map((s) => s.exportedName ?? s.name).join(', ');
      console.log(`  ${exp.kind.padEnd(10)} ${symNames}`);
    }
  }
}

export function cmdCodegraphCallers(root: string, functionName: string): void {
  const workspace = getWorkspace(root);

  const callgraphDir = workspace.codegraphCallGraph;
  if (!fs.existsSync(callgraphDir)) {
    console.log('No call graph data found. Run "odin codegraph scan" first.');
    return;
  }

  const entries = fs.readdirSync(callgraphDir).filter((f) => f.endsWith('.calls.json'));
  const callers: Array<{ caller: string; file: string; line: number }> = [];

  for (const entry of entries) {
    const content = fs.readFileSync(path.join(callgraphDir, entry), 'utf-8');
    const data = JSON.parse(content) as { filePath: string; calls: Array<{ caller: string; callee: string; line: number }> };
    for (const call of data.calls) {
      if (call.callee === functionName) {
        callers.push({ caller: call.caller, file: data.filePath, line: call.line });
      }
    }
  }

  if (callers.length === 0) {
    console.log(`No callers found for "${functionName}".`);
    return;
  }

  console.log(`Callers of ${functionName} (${callers.length}):\n`);
  for (const c of callers) {
    console.log(`  ${c.caller.padEnd(30)} ${c.file}:${c.line}`);
  }
}

export function cmdCodegraphRefs(root: string, symbolName: string): void {
  const workspace = getWorkspace(root);

  const refsDir = workspace.codegraphRefs;
  if (!fs.existsSync(refsDir)) {
    console.log('No reference data found. Run "odin codegraph scan" first.');
    return;
  }

  const entries = fs.readdirSync(refsDir).filter((f) => f.endsWith('.refs.json'));
  const allRefs: Array<{ file: string; line: number }> = [];

  for (const entry of entries) {
    const content = fs.readFileSync(path.join(refsDir, entry), 'utf-8');
    const data = JSON.parse(content) as { filePath: string; refs: Array<{ symbol: string; references: Array<{ file: string; line: number }> }> };
    for (const ref of data.refs) {
      if (ref.symbol === symbolName) {
        allRefs.push(...ref.references);
      }
    }
  }

  if (allRefs.length === 0) {
    console.log(`No references found for "${symbolName}".`);
    return;
  }

  console.log(`References to ${symbolName} (${allRefs.length}):\n`);
  for (const r of allRefs) {
    console.log(`  ${r.file}:${r.line}`);
  }
}

export function cmdCodegraphImpact(root: string, filePath: string): void {
  const workspace = getWorkspace(root);

  const report = analyzeFileImpact(workspace, filePath);
  console.log(`Impact analysis for ${report.target}:\n`);
  console.log(`  Depth: ${report.depth}`);
  console.log(`  Direct dependents: ${report.directDependents.length}`);
  for (const f of report.directDependents) {
    console.log(`    ${f}`);
  }
  console.log(`  Indirect dependents: ${report.indirectDependents.length}`);
  for (const f of report.indirectDependents) {
    console.log(`    ${f}`);
  }
  console.log(`  Total affected: ${report.affectedFiles.length}`);
}
