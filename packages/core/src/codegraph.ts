// src/core/codegraph.ts — HEIMDALL CodeGraph Agent
//
// Unified public API for the CodeGraph engine.
// Re-exports all CodeGraph functions as a single module, plus a convenience
// `runFullScan` that executes all 4 scan stages in sequence.
//
// This is a pure function library — no side effects on import.

import type { WorkspacePaths } from './workspace.js';

// ── Scanner (symbols) ───
export { scanFile, scanProject } from './codegraph-scanner.js';
export type { SymbolKind, SymbolEntry, CodegraphSymbols } from './codegraph-scanner.js';

// ── Dependency Mapper ───
export { buildFileDeps, buildProjectDeps } from './codegraph-deps.js';
export type {
  ImportKind,
  ExportKind,
  ImportedSymbol,
  ImportEntry,
  ExportedSymbol,
  ExportEntry,
  FileDeps,
} from './codegraph-deps.js';

// ── Call Graph ───
export { buildFileCallGraph, buildProjectCallGraph } from './codegraph-callgraph.js';
export type { CallEdge, FileCalls } from './codegraph-callgraph.js';

// ── Reference Tracker ───
export { buildFileRefs, buildProjectRefs } from './codegraph-refs.js';
export type { SymbolRef, FileRefs } from './codegraph-refs.js';

// ── Impact Analyzer ───
export { analyzeFileImpact, analyzeSymbolImpact, writeImpactReport } from './codegraph-impact.js';
export type { FileImpactReport, SymbolImpactReport } from './codegraph-impact.js';

// ── Symbol Search ───
export { searchSymbols, searchByKind } from './codegraph-search.js';
export type { SearchResult, SearchOptions } from './codegraph-search.js';

// ── Convenience: import scan functions locally for runFullScan ───
import { scanProject } from './codegraph-scanner.js';
import { buildProjectDeps } from './codegraph-deps.js';
import { buildProjectCallGraph } from './codegraph-callgraph.js';
import { buildProjectRefs } from './codegraph-refs.js';

/**
 * Summary of a full CodeGraph scan across all 4 stages.
 * Each field is the count of files written by that stage.
 */
export type CodegraphScanSummary = {
  /** Number of symbol files written (scanner stage). */
  scan: number;
  /** Number of dependency files written (deps stage). */
  deps: number;
  /** Number of call graph files written (callgraph stage). */
  cg: number;
  /** Number of reference files written (refs stage). */
  refs: number;
};

/**
 * Run all 4 CodeGraph scan stages in sequence and return a summary.
 *
 * Stages:
 * 1. **scan** — Extract symbols from all source files (scanner)
 * 2. **deps** — Build import/export dependency graph (deps)
 * 3. **cg** — Build caller→callee call graph (callgraph)
 * 4. **refs** — Build cross-file reference index (refs)
 *
 * Each stage reads from the workspace's source files and writes output
 * to the corresponding `.SEAP/codegraph/` subdirectory.
 *
 * @param workspace — WorkspacePaths (must be initialized via `initWorkspace`).
 * @returns CodegraphScanSummary with file counts per stage.
 */
export function runFullScan(workspace: WorkspacePaths): CodegraphScanSummary {
  const scan = scanProject(workspace);
  const deps = buildProjectDeps(workspace);
  const cg = buildProjectCallGraph(workspace);
  const refs = buildProjectRefs(workspace);
  return { scan, deps, cg, refs };
}
