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
 * A single caller→callee edge in the call graph.
 */
export type CallEdge = {
  /** Name of the function containing the call site. */
  caller: string;
  /** Name of the function being called. */
  callee: string;
  /** File where the callee is defined, if resolved to another file. */
  calleeFile?: string;
  /** 1-based line number of the call expression. */
  line: number;
  /** 1-based column number of the call expression. */
  column: number;
};

/**
 * Call graph for a single file.
 */
export type FileCalls = {
  /** Project-root-relative file path. */
  filePath: string;
  /** All call edges found in the file. */
  calls: CallEdge[];
};

/**
 * Convert a 0-based TS position to 1-based line/column.
 */
function positionOf(sourceFile: ts.SourceFile, pos: number): { line: number; column: number } {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(pos);
  return { line: line + 1, column: character + 1 };
}

/**
 * Extract the callee name from a CallExpression node.
 * Returns undefined for non-identifier calls (e.g., obj.method(), fn()()).
 */
function getCalleeName(node: ts.CallExpression, sourceFile: ts.SourceFile): string | undefined {
  const expr = node.expression;

  // Simple identifier call: foo()
  if (ts.isIdentifier(expr)) {
    return expr.getText(sourceFile);
  }

  // Property access: obj.method() — skip per spec
  // We only handle simple function calls, not method calls
  return undefined;
}

/**
 * Find the enclosing function scope for a given node by walking up the parent chain.
 *
 * Stops at: FunctionDeclaration, FunctionExpression, ArrowFunctionExpression,
 * MethodDeclaration, or SourceFile (top-level).
 *
 * Returns the caller name string.
 */
function findEnclosingScope(
  node: ts.Node,
  sourceFile: ts.SourceFile,
): string {
  let current = node.parent;

  while (current && current !== sourceFile) {
    // FunctionDeclaration: use node.name
    if (ts.isFunctionDeclaration(current)) {
      return current.name?.getText(sourceFile) ?? '<anonymous>';
    }

    // FunctionExpression: check named first, then parent VariableDeclaration
    if (ts.isFunctionExpression(current)) {
      if (current.name) {
        return current.name.getText(sourceFile);
      }
      const varDecl = findParentVariableDeclaration(current);
      if (varDecl) {
        return varDecl.name.getText(sourceFile);
      }
      return '<anonymous>';
    }

    // ArrowFunctionExpression: check nearest VariableDeclaration parent
    if (ts.isArrowFunction(current)) {
      const varDecl = findParentVariableDeclaration(current);
      if (varDecl) {
        return varDecl.name.getText(sourceFile);
      }
      return '<anonymous>';
    }

    // MethodDeclaration: use ClassName.methodName
    if (ts.isMethodDeclaration(current)) {
      const methodName = current.name.getText(sourceFile);
      const classDecl = findParentClassDeclaration(current);
      if (classDecl && classDecl.name) {
        return `${classDecl.name.getText(sourceFile)}.${methodName}`;
      }
      return methodName;
    }

    current = current.parent;
  }

  // Reached SourceFile — top-level scope
  return '<module>';
}

/**
 * Walk up from an ArrowFunction to find its nearest VariableDeclaration parent.
 */
function findParentVariableDeclaration(node: ts.Node): ts.VariableDeclaration | undefined {
  let current = node.parent;
  while (current) {
    if (ts.isVariableDeclaration(current)) {
      return current;
    }
    // Stop at function boundary — don't cross into enclosing function
    if (
      ts.isFunctionDeclaration(current) ||
      ts.isFunctionExpression(current) ||
      ts.isArrowFunction(current) ||
      ts.isMethodDeclaration(current)
    ) {
      return undefined;
    }
    current = current.parent;
  }
  return undefined;
}

/**
 * Walk up from a MethodDeclaration to find its parent ClassDeclaration.
 */
function findParentClassDeclaration(node: ts.Node): ts.ClassDeclaration | undefined {
  let current = node.parent;
  while (current) {
    if (ts.isClassDeclaration(current)) {
      return current;
    }
    // Stop at function boundary
    if (
      ts.isFunctionDeclaration(current) ||
      ts.isFunctionExpression(current) ||
      ts.isArrowFunction(current)
    ) {
      return undefined;
    }
    current = current.parent;
  }
  return undefined;
}

/**
 * Build a map of exported symbol names → file paths from all source files.
 * Used for cross-file callee resolution.
 */
function buildExportMap(workspace: WorkspacePaths): Map<string, string> {
  const projectRoot = path.dirname(workspace.root);
  const sourceFiles: string[] = [];
  collectSourceFiles(projectRoot, sourceFiles);

  const exportMap = new Map<string, string>();

  for (const absPath of sourceFiles) {
    const relativePath = path.relative(projectRoot, absPath).split(path.sep).join('/');

    let content: string;
    try {
      content = fs.readFileSync(absPath, 'utf-8');
    } catch {
      continue;
    }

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
    if (parseDiagnostics && parseDiagnostics.length > 0) {
      continue;
    }

    // Collect exported function/class names
    ts.forEachChild(sourceFile, (node) => {
      const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
      const hasExport = modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

      if (!hasExport) return;

      if (ts.isFunctionDeclaration(node) && node.name) {
        exportMap.set(node.name.getText(sourceFile), relativePath);
      } else if (ts.isClassDeclaration(node) && node.name) {
        exportMap.set(node.name.getText(sourceFile), relativePath);
      }
    });
  }

  return exportMap;
}

/**
 * Collect all function definitions in a file for local callee matching.
 */
function collectFunctionDefs(sourceFile: ts.SourceFile): Set<string> {
  const defs = new Set<string>();

  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name) {
      defs.add(node.name.getText(sourceFile));
    } else if (ts.isClassDeclaration(node) && node.name) {
      defs.add(node.name.getText(sourceFile));
    } else if (ts.isVariableStatement(node)) {
      for (const decl of node.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer) {
          // Arrow function or function expression assigned to variable
          if (
            ts.isArrowFunction(decl.initializer) ||
            ts.isFunctionExpression(decl.initializer)
          ) {
            defs.add(decl.name.getText(sourceFile));
          }
        }
      }
    }

    ts.forEachChild(node, visit);
  };

  ts.forEachChild(sourceFile, visit);
  return defs;
}

/**
 * Walk a source file and collect call edges.
 * Returns an empty array when the file has syntax errors.
 */
function collectCalls(
  sourceFile: ts.SourceFile,
  localDefs: Set<string>,
  exportMap: Map<string, string>,
): CallEdge[] {
  const calls: CallEdge[] = [];

  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const calleeName = getCalleeName(node, sourceFile);
      if (calleeName) {
        const caller = findEnclosingScope(node, sourceFile);
        const { line, column } = positionOf(sourceFile, node.getStart(sourceFile));

        const edge: CallEdge = {
          caller,
          callee: calleeName,
          line,
          column,
        };

        // If callee is not a local function, check if it's exported from another file
        if (!localDefs.has(calleeName) && exportMap.has(calleeName)) {
          edge.calleeFile = exportMap.get(calleeName);
        }

        calls.push(edge);
      }
    }

    ts.forEachChild(node, visit);
  };

  ts.forEachChild(sourceFile, visit);
  return calls;
}

/**
 * Scan a single TypeScript file and return its call graph.
 *
 * @param workspace — WorkspacePaths (used for relative-path resolution root).
 * @param absolutePath — Absolute path to the `.ts`/`.tsx` file to scan.
 * @param exportMap — Pre-built map of exported symbol names → file paths.
 * @returns FileCalls with project-root-relative filePath, or
 *          empty calls when the file is skipped (too large,
 *          unreadable, or has syntax errors). Never throws.
 */
export function buildFileCallGraph(
  workspace: WorkspacePaths,
  absolutePath: string,
  exportMap?: Map<string, string>,
): FileCalls {
  const projectRoot = path.dirname(workspace.root);
  const relativePath = path
    .relative(projectRoot, absolutePath)
    .split(path.sep)
    .join('/');

  const result: FileCalls = { filePath: relativePath, calls: [] };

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

  // Skip files with syntax errors
  const parseDiagnostics = (sourceFile as unknown as {
    parseDiagnostics?: ReadonlyArray<unknown>;
  }).parseDiagnostics;
  if (parseDiagnostics && parseDiagnostics.length > 0) {
    console.warn(
      `[codegraph-callgraph] Skipping "${relativePath}": ${parseDiagnostics.length} syntax error(s)`,
    );
    return result;
  }

  const localDefs = collectFunctionDefs(sourceFile);
  const resolvedExportMap = exportMap ?? buildExportMap(workspace);

  result.calls = collectCalls(sourceFile, localDefs, resolvedExportMap);
  return result;
}

/**
 * Atomically write a FileCalls payload to disk.
 * Writes to `<name>.tmp` then renames to `<name>.json`.
 */
function atomicWriteJson(targetPath: string, data: FileCalls): void {
  const tmpPath = `${targetPath}.tmp`;
  const content = JSON.stringify(data, null, 2) + '\n';
  fs.writeFileSync(tmpPath, content, 'utf-8');
  fs.renameSync(tmpPath, targetPath);
}

/**
 * Scan an entire project and write one call graph file per source file.
 *
 * @param workspace — WorkspacePaths (root + codegraphCallGraph dir).
 * @returns The number of files successfully written.
 *
 * Behaviour:
 * - Crawls all `.ts`/`.tsx` files under `workspace.root`'s parent project.
 * - Skips excluded dirs (node_modules, dist, .SEAP, .git, etc.).
 * - Writes `.SEAP/codegraph/callgraph/<sha256-of-relative-path>.calls.json`.
 * - Never throws — syntax errors and I/O failures are logged and skipped.
 */
export function buildProjectCallGraph(workspace: WorkspacePaths): number {
  const projectRoot = path.dirname(workspace.root);
  const sourceFiles: string[] = [];
  collectSourceFiles(projectRoot, sourceFiles);

  // Build export map once for cross-file resolution
  const exportMap = buildExportMap(workspace);

  let written = 0;
  for (const absPath of sourceFiles) {
    const relativePath = path.relative(projectRoot, absPath).split(path.sep).join('/');
    const key = sha256(relativePath);
    const outPath = path.join(workspace.codegraphCallGraph, `${key}.calls.json`);

    try {
      const calls = buildFileCallGraph(workspace, absPath, exportMap);
      atomicWriteJson(outPath, calls);
      written += 1;
    } catch (err) {
      console.warn(
        `[codegraph-callgraph] Failed to write callgraph for "${relativePath}": ${String(err)}`,
      );
    }
  }

  return written;
}
