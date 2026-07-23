import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import type { WorkspacePaths } from './workspace.js';
import type { SymbolEntry, CodegraphSymbols } from './codegraph-scanner.js';
import type { FileDeps } from './codegraph-deps.js';
import { stripExtension, sha256, readJsonFile, collectSourceFiles } from './codegraph-utils.js';

/**
 * Maximum file size to scan, in bytes (1 MB).
 * Larger files are skipped to avoid pathological memory use.
 */
const MAX_FILE_SIZE = 1024 * 1024;

/**
 * A single reference to an exported symbol from another file.
 */
export type SymbolRef = {
  /** The exported symbol being referenced. */
  symbol: string;
  /** All locations where this symbol is referenced. */
  references: { file: string; line: number }[];
};

/**
 * Reference information for all exported symbols of a single file.
 */
export type FileRefs = {
  /** Project-root-relative file path. */
  filePath: string;
  /** References for each exported symbol found across the project. */
  refs: SymbolRef[];
};

/**
 * Atomically write a FileRefs payload to disk.
 * Writes to `<name>.tmp` then renames to `<name>.json`.
 */
function atomicWriteJson(targetPath: string, data: FileRefs): void {
  const tmpPath = `${targetPath}.tmp`;
  const content = JSON.stringify(data, null, 2) + '\n';
  fs.writeFileSync(tmpPath, content, 'utf-8');
  fs.renameSync(tmpPath, targetPath);
}

/**
 * Build a local import map for a file: localName → { exportedName, sourceFile }.
 *
 * Handles:
 * - Named imports: `import { foo } from './mod'` → localName=`foo`, exportedName=`foo`
 * - Aliased imports: `import { foo as bar } from './mod'` → localName=`bar`, exportedName=`foo`
 * - Default imports: `import Foo from './mod'` → localName=`Foo`, exportedName=`default`
 *
 * For namespace imports (`import * as ns from './mod'`), the namespace itself is stored
 * with exportedName='*'. Usage via PropertyAccessExpression (e.g., `ns.helper`) is handled
 * by walking up from the PropertyAccessExpression to the namespace identifier.
 *
 * NOTE: The deps module (codegraph-deps.ts) resolves relative module specifiers to
 * project-root-relative paths WITHOUT extension (e.g., `./utils` → `src/utils`).
 * We use `imp.module` directly as the map key instead of re-resolving.
 */
function buildLocalImportMap(
  fileDeps: FileDeps,
  symbolMap: Map<string, SymbolEntry[]>,
): Map<string, { exportedName: string; sourceFile: string }> {
  const importMap = new Map<string, { exportedName: string; sourceFile: string }>();

  for (const imp of fileDeps.imports) {
    // The module field from deps is already a project-root-relative path
    // (without extension) for relative imports, or the bare specifier for
    // non-relative imports. Strip extension to normalize.
    const sourceFileRel = stripExtension(imp.module);

    // Verify the source file exists in the symbol map
    if (!symbolMap.has(sourceFileRel)) continue;

    for (const sym of imp.symbols) {
      importMap.set(sym.name, {
        exportedName: sym.importedName,
        sourceFile: sourceFileRel,
      });
    }
  }

  return importMap;
}

/**
 * Walk a source file and collect all Identifier references that match
 * the target file's exported symbols.
 *
 * Matching logic:
 * 1. If the identifier is used via a namespace import (PropertyAccessExpression),
 *    check if the namespace's source file contains the property as an exported symbol.
 * 2. If the identifier is in the local import map, record a reference to the
 *    import source's exported symbol.
 * 3. Otherwise, check if the identifier name directly matches a target symbol name.
 */
function collectRefs(
  sourceFile: ts.SourceFile,
  targetSymbols: SymbolEntry[],
  importMap: Map<string, { exportedName: string; sourceFile: string }>,
  currentFileRel: string,
  symbolMap: Map<string, SymbolEntry[]>,
): SymbolRef[] {
  const symbolSet = new Set(targetSymbols.map((s) => s.name));
  const result = new Map<string, { file: string; line: number }[]>();

  const visit = (node: ts.Node): void => {
    // Handle namespace usage: `ns.helper` → PropertyAccessExpression
    if (ts.isPropertyAccessExpression(node)) {
      const nsIdentifier = node.expression;
      if (ts.isIdentifier(nsIdentifier)) {
        const nsName = nsIdentifier.getText(sourceFile);
        const nsEntry = importMap.get(nsName);

        if (nsEntry && nsEntry.exportedName === '*') {
          // Namespace import — check if the accessed property is exported from source
          const sourceSymbols = symbolMap.get(nsEntry.sourceFile);
          if (sourceSymbols) {
            const propName = node.name.getText(sourceFile);
            const found = sourceSymbols.find(
              (s) => s.name === propName && s.exported,
            );
            if (found) {
              const { line } = sourceFile.getLineAndCharacterOfPosition(
                node.getStart(sourceFile),
              );
              const refs = result.get(found.name) ?? [];
              refs.push({ file: currentFileRel, line: line + 1 });
              result.set(found.name, refs);
            }
          }
        }
      }
      // Don't recurse into PropertyAccessExpression — we handled it above
      return;
    }

    if (ts.isIdentifier(node)) {
      // Skip import declaration binding names — these are declarations, not usage sites
      const parent = node.parent;
      if (parent && ts.isImportSpecifier(parent) && (parent.name === node || parent.propertyName === node)) {
        ts.forEachChild(node, visit);
        return;
      }
      if (parent && ts.isImportClause(parent) && parent.name === node) {
        ts.forEachChild(node, visit);
        return;
      }

      const name = node.getText(sourceFile);

      // Check import map first (imported symbols)
      const importEntry = importMap.get(name);
      if (importEntry && importEntry.exportedName !== '*') {
        // This is an imported symbol — check if the source file is our target
        const sourceSymbols = symbolMap.get(importEntry.sourceFile);
        if (sourceSymbols) {
          // For default imports, the scanner names the symbol by its actual
          // function/class name (e.g., 'render'), not 'default'. Use the
          // local name (the Map key = identifier text) to match.
          const matchName =
            importEntry.exportedName === 'default'
              ? name
              : importEntry.exportedName;
          const found = sourceSymbols.find(
            (s) => s.name === matchName && s.exported,
          );
          if (found && symbolSet.has(found.name)) {
            const { line } = sourceFile.getLineAndCharacterOfPosition(
              node.getStart(sourceFile),
            );
            const refs = result.get(found.name) ?? [];
            refs.push({ file: currentFileRel, line: line + 1 });
            result.set(found.name, refs);
          }
        }
      } else if (symbolSet.has(name)) {
        const { line } = sourceFile.getLineAndCharacterOfPosition(
          node.getStart(sourceFile),
        );
        const refs = result.get(name) ?? [];
        refs.push({ file: currentFileRel, line: line + 1 });
        result.set(name, refs);
      }
    }

    ts.forEachChild(node, visit);
  };

  ts.forEachChild(sourceFile, visit);

  // Convert map to SymbolRef array
  const refs: SymbolRef[] = [];
  for (const [symbol, locations] of result) {
    refs.push({ symbol, references: locations });
  }
  return refs;
}

/**
 * Build references for all exported symbols of a single file.
 *
 * Scans every other project file for Identifier nodes that reference
 * the target file's exported symbols, using name-based matching.
 *
 * **KNOWN LIMITATION**: This is name-based matching, NOT type-aware.
 * Identical symbol names in different modules will have merged references.
 * For example, if both `src/a.ts` and `src/b.ts` export a function called
 * `helper`, all references to `helper` (regardless of which module imported
 * it) will be attributed to whichever symbol is being tracked.
 *
 * @param workspace — WorkspacePaths (used for relative-path resolution).
 * @param filePath — Absolute path to the target `.ts`/`.tsx` file.
 * @returns FileRefs with all cross-file references, or empty refs on error.
 */
export function buildFileRefs(
  workspace: WorkspacePaths,
  filePath: string,
): FileRefs {
  const projectRoot = path.dirname(workspace.root);
  const targetRelative = path
    .relative(projectRoot, filePath)
    .split(path.sep)
    .join('/');
  const targetKey = stripExtension(targetRelative);

  const result: FileRefs = { filePath: targetRelative, refs: [] };

  // Read target file's symbols
  const targetSymbolKey = sha256(targetRelative);
  const targetSymbolPath = path.join(
    workspace.codegraphSymbols,
    `${targetSymbolKey}.symbols.json`,
  );
  const targetSymbolsData = readJsonFile<CodegraphSymbols>(targetSymbolPath);
  if (!targetSymbolsData) return result;

  const targetSymbols = targetSymbolsData.symbols.filter((s) => s.exported);
  if (targetSymbols.length === 0) return result;

  // Load all deps and build a map of filePath → FileDeps
  const depsDir = workspace.codegraphDeps;
  const allDeps: FileDeps[] = [];
  const depsEntries = fs.readdirSync(depsDir);
  for (const entry of depsEntries) {
    if (!entry.endsWith('.deps.json')) continue;
    const deps = readJsonFile<FileDeps>(path.join(depsDir, entry));
    if (deps) allDeps.push(deps);
  }

  // Build a map of filePath → FileDeps for quick lookup
  const depsMap = new Map<string, FileDeps>();
  for (const dep of allDeps) {
    depsMap.set(dep.filePath, dep);
  }

  // Load all symbols into a map for quick lookup
  const symbolsDir = workspace.codegraphSymbols;
  const symbolMap = new Map<string, SymbolEntry[]>();
  const symEntries = fs.readdirSync(symbolsDir);
  for (const entry of symEntries) {
    if (!entry.endsWith('.symbols.json')) continue;
    const syms = readJsonFile<CodegraphSymbols>(
      path.join(symbolsDir, entry),
    );
    if (syms) symbolMap.set(stripExtension(syms.filePath), syms.symbols);
  }

  // Crawl all project source files and collect references
  const sourceFiles: string[] = [];
  collectSourceFiles(projectRoot, sourceFiles);

  for (const absPath of sourceFiles) {
    const relPath = path
      .relative(projectRoot, absPath)
      .split(path.sep)
      .join('/');

    // Skip the target file itself — no self-references
    if (stripExtension(relPath) === targetKey) continue;

    // Skip files with syntax errors (unreadable)
    let content: string;
    try {
      content = fs.readFileSync(absPath, 'utf-8');
    } catch {
      continue;
    }

    if (Buffer.byteLength(content, 'utf-8') > MAX_FILE_SIZE) continue;

    const sourceFile = ts.createSourceFile(
      absPath,
      content,
      ts.ScriptTarget.Latest,
      true,
    );

    // Skip files with syntax errors
    const parseDiagnostics = (sourceFile as unknown as {
      parseDiagnostics?: ReadonlyArray<unknown>;
    }).parseDiagnostics;
    if (parseDiagnostics && parseDiagnostics.length > 0) continue;

    // Get deps for this file
    const fileDeps = depsMap.get(relPath);
    if (!fileDeps) continue;

    // Build import map for this file
    const importMap = buildLocalImportMap(
      fileDeps,
      symbolMap,
    );

    // Collect references to target symbols from this file
    const refs = collectRefs(
      sourceFile,
      targetSymbols,
      importMap,
      relPath,
      symbolMap,
    );

    // Merge refs into result
    for (const ref of refs) {
      const existing = result.refs.find((r) => r.symbol === ref.symbol);
      if (existing) {
        existing.references.push(...ref.references);
      } else {
        result.refs.push(ref);
      }
    }
  }

  return result;
}

/**
 * Scan all project files and write one refs file per source file.
 *
 * @param workspace — WorkspacePaths (root + codegraphRefs dir).
 * @returns The number of files successfully written.
 *
 * Behaviour:
 * - Reads symbols and deps from the codegraph output directories.
 * - For each source file, calls buildFileRefs to find cross-file references.
 * - Writes `.SEAP/codegraph/refs/<sha256-of-relative-path>.refs.json`.
 * - Never throws — I/O failures are logged and skipped.
 */
export function buildProjectRefs(workspace: WorkspacePaths): number {
  const projectRoot = path.dirname(workspace.root);
  const sourceFiles: string[] = [];
  collectSourceFiles(projectRoot, sourceFiles);

  let written = 0;
  for (const absPath of sourceFiles) {
    const relativePath = path.relative(projectRoot, absPath).split(path.sep).join('/');
    const key = sha256(relativePath);
    const outPath = path.join(workspace.codegraphRefs, `${key}.refs.json`);

    try {
      const refs = buildFileRefs(workspace, absPath);
      atomicWriteJson(outPath, refs);
      written += 1;
    } catch (err) {
      console.warn(
        `[codegraph-refs] Failed to write refs for "${relativePath}": ${String(err)}`,
      );
    }
  }

  return written;
}
