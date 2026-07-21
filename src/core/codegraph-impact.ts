import * as fs from 'node:fs';
import * as path from 'node:path';
import type { WorkspacePaths } from './workspace.js';
import type { CodegraphSymbols } from './codegraph-scanner.js';
import type { FileDeps } from './codegraph-deps.js';
import { stripExtension, readJsonFile } from './codegraph-utils.js';

/**
 * Load all FileDeps from the codegraph deps directory.
 * Returns a Map of filePath → FileDeps for quick lookup.
 */
function loadAllDeps(workspace: WorkspacePaths): Map<string, FileDeps> {
  const depsMap = new Map<string, FileDeps>();
  let entries: string[];
  try {
    entries = fs.readdirSync(workspace.codegraphDeps);
  } catch {
    return depsMap;
  }
  for (const entry of entries) {
    if (!entry.endsWith('.deps.json')) continue;
    const deps = readJsonFile<FileDeps>(path.join(workspace.codegraphDeps, entry));
    if (deps) {
      depsMap.set(deps.filePath, deps);
    }
  }
  return depsMap;
}

/**
 * Load all CodegraphSymbols from the codegraph symbols directory.
 * Returns a Map of filePath (without extension) → CodegraphSymbols.
 */
function loadAllSymbols(workspace: WorkspacePaths): Map<string, CodegraphSymbols> {
  const symbolMap = new Map<string, CodegraphSymbols>();
  let entries: string[];
  try {
    entries = fs.readdirSync(workspace.codegraphSymbols);
  } catch {
    return symbolMap;
  }
  for (const entry of entries) {
    if (!entry.endsWith('.symbols.json')) continue;
    const syms = readJsonFile<CodegraphSymbols>(path.join(workspace.codegraphSymbols, entry));
    if (syms) {
      symbolMap.set(stripExtension(syms.filePath), syms);
    }
  }
  return symbolMap;
}

/**
 * Build a reverse dependency map: for each target file, which files depend on it.
 *
 * Maps normalized module path (without extension) → Set<dependentFilePath>.
 *
 * Edges come from two sources:
 * 1. Import statements: `import { x } from './target'` → target is in imports[].module
 * 2. Re-export statements: `export { x } from './target'` or `export * from './target'`
 *    → target is in exports[].module
 *
 * Both create a dependency: if the target changes, the dependent file is affected.
 */
function buildReverseGraph(depsMap: Map<string, FileDeps>): Map<string, Set<string>> {
  const reverse = new Map<string, Set<string>>();

  function addEdge(target: string, dependent: string): void {
    let dependents = reverse.get(target);
    if (!dependents) {
      dependents = new Set();
      reverse.set(target, dependents);
    }
    dependents.add(dependent);
  }

  for (const [, deps] of depsMap) {
    // Edges from import statements
    for (const imp of deps.imports) {
      const target = stripExtension(imp.module);
      addEdge(target, deps.filePath);
    }

    // Edges from re-export statements (export { x } from './mod', export * from './mod')
    for (const exp of deps.exports) {
      if (exp.module) {
        const target = stripExtension(exp.module);
        addEdge(target, deps.filePath);
      }
    }
  }

  return reverse;
}

/**
 * Result of file impact analysis.
 */
export type FileImpactReport = {
  /** The target file (project-root-relative path). */
  target: string;
  /** Files that directly import the target. */
  directDependents: string[];
  /** Files that transitively depend on the target (not including direct). */
  indirectDependents: string[];
  /** Union of direct + indirect dependents. */
  affectedFiles: string[];
  /** Maximum dependency depth (1 = only direct, 2 = direct + one level indirect, etc.). */
  depth: number;
};

/**
 * Analyze the impact of modifying a file.
 *
 * Computes:
 * 1. Direct dependents — files that import the target.
 * 2. Indirect dependents — transitive closure via BFS over the reverse dependency graph.
 * 3. Affected files — union of direct + indirect.
 *
 * Uses BFS to handle circular dependencies (tracks visited set).
 *
 * @param workspace — WorkspacePaths with codegraphDeps populated.
 * @param filePath — Project-root-relative path (e.g., 'src/utils.ts').
 *                   Extensions (.ts/.tsx) are optional and will be stripped.
 * @returns FileImpactReport with all affected files.
 */
export function analyzeFileImpact(
  workspace: WorkspacePaths,
  filePath: string,
): FileImpactReport {
  // Normalize the target path — strip extension to match deps format
  const target = stripExtension(filePath);

  const depsMap = loadAllDeps(workspace);
  const reverseGraph = buildReverseGraph(depsMap);

  // Direct dependents
  const directSet = reverseGraph.get(target) ?? new Set<string>();
  const directDependents = Array.from(directSet);

  // BFS for transitive closure — include target in visited to prevent cycles back to it
  const visited = new Set<string>([target, ...directDependents]);
  const indirectDependents: string[] = [];
  let frontier = directDependents;
  let depth = directDependents.length > 0 ? 1 : 0;

  while (frontier.length > 0) {
    const nextFrontier: string[] = [];
    for (const file of frontier) {
      // Normalize to extensionless for reverse graph lookup
      const fileKey = stripExtension(file);
      const dependentsOfFrontier = reverseGraph.get(fileKey);
      if (!dependentsOfFrontier) continue;
      for (const dep of dependentsOfFrontier) {
        if (!visited.has(dep)) {
          visited.add(dep);
          nextFrontier.push(dep);
          indirectDependents.push(dep);
        }
      }
    }
    if (nextFrontier.length > 0) {
      depth += 1;
    }
    frontier = nextFrontier;
  }

  const affectedFiles = [...directDependents, ...indirectDependents];

  return {
    target,
    directDependents,
    indirectDependents,
    affectedFiles,
    depth,
  };
}

/**
 * Result of symbol impact analysis.
 */
export type SymbolImpactReport = {
  /** The target symbol name. */
  symbol: string;
  /** Files that define/export the symbol. */
  definitions: string[];
  /** All files affected (via file impact of each definition). */
  affectedFiles: string[];
  /** All direct dependents across all definition files. */
  directDependents: string[];
  /** All indirect dependents across all definition files. */
  indirectDependents: string[];
};

/**
 * Analyze the impact of modifying a symbol.
 *
 * Steps:
 * 1. Find all files that export the symbol name (from symbols data).
 * 2. For each definition file, run analyzeFileImpact.
 * 3. Aggregate all affected files across definitions.
 *
 * @param workspace — WorkspacePaths with codegraphDeps + codegraphSymbols populated.
 * @param symbolName — The symbol name to analyze.
 * @returns SymbolImpactReport with aggregated impact data.
 */
export function analyzeSymbolImpact(
  workspace: WorkspacePaths,
  symbolName: string,
): SymbolImpactReport {
  const symbolMap = loadAllSymbols(workspace);

  // Find files exporting this symbol
  const definitions: string[] = [];
  for (const [, codegraphSymbols] of symbolMap) {
    const found = codegraphSymbols.symbols.find(
      (s) => s.name === symbolName && s.exported,
    );
    if (found) {
      definitions.push(codegraphSymbols.filePath);
    }
  }

  // Aggregate impact from all definition files
  const allAffected = new Set<string>();
  const allDirect = new Set<string>();
  const allIndirect = new Set<string>();

  for (const defFile of definitions) {
    const report = analyzeFileImpact(workspace, defFile);
    for (const f of report.affectedFiles) allAffected.add(f);
    for (const f of report.directDependents) allDirect.add(f);
    for (const f of report.indirectDependents) allIndirect.add(f);
  }

  return {
    symbol: symbolName,
    definitions,
    affectedFiles: Array.from(allAffected),
    directDependents: Array.from(allDirect),
    indirectDependents: Array.from(allIndirect),
  };
}

/**
 * Write an impact report to the evidence directory.
 * Useful for CLI integration (Todo 8) or HEIMDALL handler (Todo 9).
 *
 * @param workspace — WorkspacePaths with evidence directory.
 * @param report — The FileImpactReport or SymbolImpactReport to write.
 * @param name — Filename stem (e.g., 'file-impact' or 'symbol-impact').
 */
export function writeImpactReport(
  workspace: WorkspacePaths,
  report: FileImpactReport | SymbolImpactReport,
  name: string,
): void {
  const outPath = path.join(workspace.evidence, `${name}.json`);
  const tmpPath = `${outPath}.tmp`;
  const content = JSON.stringify(report, null, 2) + '\n';
  fs.writeFileSync(tmpPath, content, 'utf-8');
  fs.renameSync(tmpPath, outPath);
}
