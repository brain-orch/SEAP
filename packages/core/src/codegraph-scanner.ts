import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import type { WorkspacePaths } from './workspace.js';
import { sha256, collectSourceFiles } from './codegraph-utils.js';

/**
 * Maximum file size to scan, in bytes (1 MB).
 * Larger files are skipped to avoid pathological memory use.
 */
const MAX_FILE_SIZE = 1024 * 1024;

/**
 * Symbol kinds extracted by the scanner.
 */
export type SymbolKind =
  | 'function'
  | 'class'
  | 'interface'
  | 'typeAlias'
  | 'enum'
  | 'variable';

/**
 * A single extracted symbol.
 */
export type SymbolEntry = {
  name: string;
  kind: SymbolKind;
  line: number;
  column: number;
  exported: boolean;
  signature?: string;
};

/**
 * Result of scanning a single file.
 */
export type CodegraphSymbols = {
  filePath: string;
  symbols: SymbolEntry[];
};

/**
 * Convert a 0-based TS position to 1-based line/column.
 */
function positionOf(sourceFile: ts.SourceFile, pos: number): { line: number; column: number } {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(pos);
  return { line: line + 1, column: character + 1 };
}

/**
 * Determine whether a declaration node is exported.
 * Handles `export ...`, `export default ...`, and `export { ... }` re-exports
 * by checking modifiers and the parent export specifier.
 */
function isExported(node: ts.Node): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  if (modifiers && modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
    return true;
  }
  // export default X
  if (modifiers && modifiers.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) {
    return true;
  }
  // export { foo }
  let parent = node.parent;
  while (parent) {
    if (ts.isExportSpecifier(parent)) {
      return true;
    }
    if (ts.isExportDeclaration(parent)) {
      return true;
    }
    parent = parent.parent;
  }
  return false;
}

/**
 * Build a short signature string for a node, when available.
 */
function buildSignature(node: ts.Node, sourceFile: ts.SourceFile): string | undefined {
  if (ts.isFunctionDeclaration(node) && node.name) {
    const params = node.parameters
      .map((p) => p.name.getText(sourceFile))
      .join(', ');
    return `${node.name.getText(sourceFile)}(${params})`;
  }
  if (ts.isClassDeclaration(node) && node.name) {
    return `class ${node.name.getText(sourceFile)}`;
  }
  if (ts.isInterfaceDeclaration(node)) {
    return `interface ${node.name.getText(sourceFile)}`;
  }
  if (ts.isTypeAliasDeclaration(node)) {
    return `type ${node.name.getText(sourceFile)}`;
  }
  if (ts.isEnumDeclaration(node)) {
    return `enum ${node.name.getText(sourceFile)}`;
  }
  return undefined;
}

/**
 * Walk a source file and collect symbol entries.
 * Returns an empty array when the file has syntax errors (caller decides
 * whether to skip).
 */
function collectSymbols(sourceFile: ts.SourceFile): SymbolEntry[] {
  const symbols: SymbolEntry[] = [];

  const visit = (node: ts.Node): void => {
    let entry: SymbolEntry | undefined;

    if (ts.isFunctionDeclaration(node) && node.name) {
      const { line, column } = positionOf(sourceFile, node.name.getStart(sourceFile));
      entry = {
        name: node.name.getText(sourceFile),
        kind: 'function',
        line,
        column,
        exported: isExported(node),
        signature: buildSignature(node, sourceFile),
      };
    } else if (ts.isClassDeclaration(node) && node.name) {
      const { line, column } = positionOf(sourceFile, node.name.getStart(sourceFile));
      entry = {
        name: node.name.getText(sourceFile),
        kind: 'class',
        line,
        column,
        exported: isExported(node),
        signature: buildSignature(node, sourceFile),
      };
    } else if (ts.isInterfaceDeclaration(node)) {
      const { line, column } = positionOf(sourceFile, node.name.getStart(sourceFile));
      entry = {
        name: node.name.getText(sourceFile),
        kind: 'interface',
        line,
        column,
        exported: isExported(node),
        signature: buildSignature(node, sourceFile),
      };
    } else if (ts.isTypeAliasDeclaration(node)) {
      const { line, column } = positionOf(sourceFile, node.name.getStart(sourceFile));
      entry = {
        name: node.name.getText(sourceFile),
        kind: 'typeAlias',
        line,
        column,
        exported: isExported(node),
        signature: buildSignature(node, sourceFile),
      };
    } else if (ts.isEnumDeclaration(node)) {
      const { line, column } = positionOf(sourceFile, node.name.getStart(sourceFile));
      entry = {
        name: node.name.getText(sourceFile),
        kind: 'enum',
        line,
        column,
        exported: isExported(node),
        signature: buildSignature(node, sourceFile),
      };
    } else if (ts.isVariableStatement(node)) {
      // A variable statement may declare multiple bindings (const a, b = ...)
      for (const decl of node.declarationList.declarations) {
        const name = decl.name;
        if (ts.isIdentifier(name)) {
          const { line, column } = positionOf(sourceFile, name.getStart(sourceFile));
          symbols.push({
            name: name.getText(sourceFile),
            kind: 'variable',
            line,
            column,
            exported: isExported(node),
          });
        }
      }
    }

    if (entry) {
      symbols.push(entry);
    }

    ts.forEachChild(node, visit);
  };

  ts.forEachChild(sourceFile, visit);
  return symbols;
}

/**
 * Scan a single TypeScript file and return its symbols.
 *
 * @param workspace — WorkspacePaths (used for relative-path resolution root).
 * @param absolutePath — Absolute path to the `.ts`/`.tsx` file to scan.
 * @returns CodegraphSymbols with a project-root-relative filePath, or
 *          `{ filePath, symbols: [] }` when the file is skipped (too large,
 *          unreadable, or has syntax errors). Never throws.
 */
export function scanFile(workspace: WorkspacePaths, absolutePath: string): CodegraphSymbols {
  // Project root is the parent of the `.SEAP` directory (workspace.root).
  const root = path.dirname(workspace.root);
  const relativePath = path.relative(root, absolutePath).split(path.sep).join('/');

  const result: CodegraphSymbols = { filePath: relativePath, symbols: [] };

  let stat: fs.Stats;
  try {
    stat = fs.statSync(absolutePath);
  } catch {
    return result;
  }

  if (!stat.isFile() || stat.size > MAX_FILE_SIZE) {
    return result;
  }

  let content: string;
  try {
    content = fs.readFileSync(absolutePath, 'utf-8');
  } catch {
    return result;
  }

  const sourceFile = ts.createSourceFile(
    absolutePath,
    content,
    ts.ScriptTarget.Latest,
    true,
  );

  // Skip files with syntax errors — log a warning, return gracefully.
  // `parseDiagnostics` is an internal field not on the public SourceFile type,
  // so we read it via a narrow cast.
  const parseDiagnostics = (sourceFile as unknown as {
    parseDiagnostics?: ReadonlyArray<unknown>;
  }).parseDiagnostics;
  if (parseDiagnostics && parseDiagnostics.length > 0) {
    console.warn(
      `[codegraph-scanner] Skipping "${relativePath}": ${parseDiagnostics.length} syntax error(s)`,
    );
    return result;
  }

  result.symbols = collectSymbols(sourceFile);
  return result;
}

/**
 * Atomically write a CodegraphSymbols payload to disk.
 * Writes to `<name>.tmp` then renames to `<name>.json`.
 */
function atomicWriteJson(targetPath: string, data: CodegraphSymbols): void {
  const tmpPath = `${targetPath}.tmp`;
  const content = JSON.stringify(data, null, 2) + '\n';
  fs.writeFileSync(tmpPath, content, 'utf-8');
  fs.renameSync(tmpPath, targetPath);
}

/**
 * Scan an entire project and write one symbols file per source file.
 *
 * @param workspace — WorkspacePaths (root + codegraphSymbols dir).
 * @returns The number of files successfully written.
 *
 * Behaviour:
 * - Crawls all `.ts`/`.tsx` files under `workspace.root`'s parent project.
 *   (root is `<project>/.SEAP`, so the project root is its parent.)
 * - Skips excluded dirs (node_modules, dist, .SEAP, .git, etc.).
 * - Writes `.SEAP/codegraph/symbols/<sha256-of-relative-path>.symbols.json`.
 * - Never throws — syntax errors and I/O failures are logged and skipped.
 */
export function scanProject(workspace: WorkspacePaths): number {
  const projectRoot = path.dirname(workspace.root);
  const sourceFiles: string[] = [];
  collectSourceFiles(projectRoot, sourceFiles);

  let written = 0;
  for (const absPath of sourceFiles) {
    const relativePath = path.relative(projectRoot, absPath).split(path.sep).join('/');
    const key = sha256(relativePath);
    const outPath = path.join(workspace.codegraphSymbols, `${key}.symbols.json`);

    try {
      const symbols = scanFile(workspace, absPath);
      atomicWriteJson(outPath, symbols);
      written += 1;
    } catch (err) {
      console.warn(
        `[codegraph-scanner] Failed to write symbols for "${relativePath}": ${String(err)}`,
      );
    }
  }

  return written;
}
