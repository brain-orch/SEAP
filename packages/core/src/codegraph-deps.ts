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
 * Kind of import/export statement.
 */
export type ImportKind =
  | 'named'
  | 'default'
  | 'namespace'
  | 'side-effect'
  | 'type-only';

export type ExportKind =
  | 'named'
  | 'namespace'
  | 'default'
  | 're-export';

/**
 * A single imported symbol.
 */
export type ImportedSymbol = {
  /** Local name (what it's called in this file). */
  name: string;
  /** Original name if aliased, otherwise same as `name`. */
  importedName: string;
  /** True if `import type { ... }`. */
  typeOnly: boolean;
};

/**
 * A single imported module entry.
 */
export type ImportEntry = {
  /** Module specifier string (e.g., './foo' or '../bar/baz'). */
  module: string;
  /** Symbols imported from the module. Empty for side-effect imports. */
  symbols: ImportedSymbol[];
  /** Kind of import. */
  kind: ImportKind;
};

/**
 * A single exported symbol entry.
 */
export type ExportedSymbol = {
  /** Local name (what it's called in this file). */
  name: string;
  /** Exported name if aliased, otherwise same as `name`. */
  exportedName: string;
  /** True if `export type { ... }`. */
  typeOnly: boolean;
};

/**
 * A single export entry.
 */
export type ExportEntry = {
  /** Module specifier for re-exports. Undefined for local exports. */
  module?: string;
  /** Symbols exported. Empty for namespace re-exports. */
  symbols: ExportedSymbol[];
  /** Kind of export. */
  kind: ExportKind;
};

/**
 * Dependency information for a single file.
 */
export type FileDeps = {
  /** Project-root-relative file path (e.g., 'src/core/foo.ts'). */
  filePath: string;
  /** All import statements found in the file. */
  imports: ImportEntry[];
  /** All export statements found in the file. */
  exports: ExportEntry[];
};

/**
 * Resolve a module specifier relative to the importing file.
 * Only resolves relative paths (starting with './' or '../').
 * Returns undefined for bare specifiers (e.g., 'lodash').
 */
function resolveRelativeModule(
  moduleSpecifier: string,
  fromFilePath: string,
): string | undefined {
  // Only resolve relative paths
  if (!moduleSpecifier.startsWith('.') && !moduleSpecifier.startsWith('/')) {
    return undefined;
  }

  const fromDir = path.dirname(fromFilePath);
  const resolved = path.resolve(fromDir, moduleSpecifier);
  return resolved;
}

/**
 * Extract named import specifiers from an import declaration.
 */
function extractNamedImports(
  elements: ts.NodeArray<ts.ImportSpecifier>,
  sourceFile: ts.SourceFile,
  isTypeOnly: boolean,
): ImportedSymbol[] {
  const symbols: ImportedSymbol[] = [];

  for (const element of elements) {
    const localName = element.name.getText(sourceFile);
    const importedName = element.propertyName
      ? element.propertyName.getText(sourceFile)
      : localName;

    symbols.push({
      name: localName,
      importedName,
      typeOnly: isTypeOnly || !!element.isTypeOnly,
    });
  }

  return symbols;
}

/**
 * Extract import entries from an ImportDeclaration node.
 */
function processImportDeclaration(
  node: ts.ImportDeclaration,
  sourceFile: ts.SourceFile,
  projectRoot: string,
  currentFilePath: string,
): ImportEntry | null {
  const moduleSpecifier = node.moduleSpecifier.getText(sourceFile).slice(1, -1); // Strip quotes
  const isTypeOnly = !!node.importClause?.isTypeOnly;

  // Resolve relative path to absolute
  const resolvedPath = resolveRelativeModule(moduleSpecifier, currentFilePath);
  const resolvedModule = resolvedPath
    ? path.relative(projectRoot, resolvedPath).split(path.sep).join('/')
    : moduleSpecifier;

  // Side-effect import: `import 'module'`
  if (!node.importClause) {
    return {
      module: resolvedModule,
      symbols: [],
      kind: 'side-effect',
    };
  }

  const importClause = node.importClause;

  // Namespace import: `import * as ns from 'module'`
  if (importClause.name) {
    // Default import: `import foo from 'module'`
    return {
      module: resolvedModule,
      symbols: [
        {
          name: importClause.name.getText(sourceFile),
          importedName: 'default',
          typeOnly: isTypeOnly,
        },
      ],
      kind: 'default',
    };
  }

  if (importClause.namedBindings) {
    // Namespace import: `import * as ns from 'module'`
    if (ts.isNamespaceImport(importClause.namedBindings)) {
      return {
        module: resolvedModule,
        symbols: [
          {
            name: importClause.namedBindings.name.getText(sourceFile),
            importedName: '*',
            typeOnly: isTypeOnly,
          },
        ],
        kind: 'namespace',
      };
    }

    // Named imports: `import { foo, bar as baz } from 'module'`
    if (ts.isNamedImports(importClause.namedBindings)) {
      const symbols = extractNamedImports(
        importClause.namedBindings.elements,
        sourceFile,
        isTypeOnly,
      );
      return {
        module: resolvedModule,
        symbols,
        kind: 'named',
      };
    }
  }

  return null;
}

/**
 * Extract export entries from an ExportDeclaration node.
 */
function processExportDeclaration(
  node: ts.ExportDeclaration,
  sourceFile: ts.SourceFile,
  projectRoot: string,
  currentFilePath: string,
): ExportEntry | null {
  const isTypeOnly = !!node.isTypeOnly;

  // Re-export: `export * from 'module'` or `export { foo } from 'module'`
  if (node.moduleSpecifier) {
    const moduleSpecifier = node.moduleSpecifier.getText(sourceFile).slice(1, -1);
    const resolvedPath = resolveRelativeModule(moduleSpecifier, currentFilePath);
    const resolvedModule = resolvedPath
      ? path.relative(projectRoot, resolvedPath).split(path.sep).join('/')
      : moduleSpecifier;

    // Namespace re-export: `export * from 'module'`
    if (!node.exportClause) {
      return {
        module: resolvedModule,
        symbols: [],
        kind: 'namespace',
      };
    }

    // Named re-export: `export { foo, bar as baz } from 'module'`
    if (ts.isNamedExports(node.exportClause)) {
      const symbols: ExportedSymbol[] = [];
      for (const element of node.exportClause.elements) {
        const exportedName = element.name.getText(sourceFile);
        const localName = element.propertyName
          ? element.propertyName.getText(sourceFile)
          : exportedName;
        symbols.push({
          name: localName,
          exportedName,
          typeOnly: isTypeOnly || !!element.isTypeOnly,
        });
      }
      return {
        module: resolvedModule,
        symbols,
        kind: 're-export',
      };
    }

    // Namespace re-export: `export * as ns from 'module'`
    if (ts.isNamespaceExport(node.exportClause)) {
      const nsName = node.exportClause.name.getText(sourceFile);
      return {
        module: resolvedModule,
        symbols: [
          {
            name: nsName,
            exportedName: nsName,
            typeOnly: false,
          },
        ],
        kind: 'namespace',
      };
    }
  }

  // Local export: `export { foo, bar as baz }`
  if (node.exportClause && ts.isNamedExports(node.exportClause)) {
    const symbols: ExportedSymbol[] = [];
    for (const element of node.exportClause.elements) {
      const exportedName = element.name.getText(sourceFile);
      const localName = element.propertyName
        ? element.propertyName.getText(sourceFile)
        : exportedName;
      symbols.push({
        name: localName,
        exportedName,
        typeOnly: isTypeOnly || !!element.isTypeOnly,
      });
    }
    return {
      symbols,
      kind: 'named',
    };
  }

  return null;
}

function collectExportedDeclarations(
  node: ts.Node,
  sourceFile: ts.SourceFile,
): ExportEntry[] {
  const results: ExportEntry[] = [];
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  const hasExport = modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  const hasDefault = modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);

  if (!hasExport) return results;

  if (hasDefault) {
    results.push({
      symbols: [
        {
          name: 'default',
          exportedName: 'default',
          typeOnly: false,
        },
      ],
      kind: 'default',
    });
    return results;
  }

  if (ts.isFunctionDeclaration(node) && node.name) {
    results.push({
      symbols: [
        {
          name: node.name.getText(sourceFile),
          exportedName: node.name.getText(sourceFile),
          typeOnly: false,
        },
      ],
      kind: 'named',
    });
  } else if (ts.isClassDeclaration(node) && node.name) {
    results.push({
      symbols: [
        {
          name: node.name.getText(sourceFile),
          exportedName: node.name.getText(sourceFile),
          typeOnly: false,
        },
      ],
      kind: 'named',
    });
  } else if (ts.isInterfaceDeclaration(node)) {
    results.push({
      symbols: [
        {
          name: node.name.getText(sourceFile),
          exportedName: node.name.getText(sourceFile),
          typeOnly: false,
        },
      ],
      kind: 'named',
    });
  } else if (ts.isTypeAliasDeclaration(node)) {
    results.push({
      symbols: [
        {
          name: node.name.getText(sourceFile),
          exportedName: node.name.getText(sourceFile),
          typeOnly: true,
        },
      ],
      kind: 'named',
    });
  } else if (ts.isEnumDeclaration(node)) {
    results.push({
      symbols: [
        {
          name: node.name.getText(sourceFile),
          exportedName: node.name.getText(sourceFile),
          typeOnly: false,
        },
      ],
      kind: 'named',
    });
  } else if (ts.isVariableStatement(node)) {
    for (const decl of node.declarationList.declarations) {
      if (ts.isIdentifier(decl.name)) {
        results.push({
          symbols: [
            {
              name: decl.name.getText(sourceFile),
              exportedName: decl.name.getText(sourceFile),
              typeOnly: false,
            },
          ],
          kind: 'named',
        });
      }
    }
  }

  return results;
}

function collectDependencies(sourceFile: ts.SourceFile, projectRoot: string): FileDeps {
  const currentFilePath = sourceFile.fileName;
  const relativePath = path
    .relative(projectRoot, currentFilePath)
    .split(path.sep)
    .join('/');

  const imports: ImportEntry[] = [];
  const exports: ExportEntry[] = [];

  ts.forEachChild(sourceFile, (node) => {
    if (ts.isImportDeclaration(node)) {
      const entry = processImportDeclaration(node, sourceFile, projectRoot, currentFilePath);
      if (entry) {
        imports.push(entry);
      }
    }

    if (ts.isExportDeclaration(node)) {
      const entry = processExportDeclaration(node, sourceFile, projectRoot, currentFilePath);
      if (entry) {
        exports.push(entry);
      }
    }

    if (ts.isExportAssignment(node)) {
      exports.push({
        symbols: [
          {
            name: 'default',
            exportedName: 'default',
            typeOnly: false,
          },
        ],
        kind: 'default',
      });
    }

    if (
      ts.isFunctionDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isVariableStatement(node)
    ) {
      const declExports = collectExportedDeclarations(node, sourceFile);
      exports.push(...declExports);
    }
  });

  return { filePath: relativePath, imports, exports };
}

/**
 * Scan a single TypeScript file and return its dependency graph.
 *
 * @param workspace — WorkspacePaths (used for relative-path resolution root).
 * @param absolutePath — Absolute path to the `.ts`/`.tsx` file to scan.
 * @returns FileDeps with project-root-relative filePath, or
 *          empty imports/exports when the file is skipped (too large,
 *          unreadable, or has syntax errors). Never throws.
 */
export function buildFileDeps(workspace: WorkspacePaths, absolutePath: string): FileDeps {
  const projectRoot = path.dirname(workspace.root);

  let stat: fs.Stats;
  try {
    stat = fs.statSync(absolutePath);
  } catch {
    const relativePath = path
      .relative(projectRoot, absolutePath)
      .split(path.sep)
      .join('/');
    return { filePath: relativePath, imports: [], exports: [] };
  }

  if (!stat.isFile() || stat.size > MAX_FILE_SIZE) {
    const relativePath = path
      .relative(projectRoot, absolutePath)
      .split(path.sep)
      .join('/');
    return { filePath: relativePath, imports: [], exports: [] };
  }

  let content: string;
  try {
    content = fs.readFileSync(absolutePath, 'utf-8');
  } catch {
    const relativePath = path
      .relative(projectRoot, absolutePath)
      .split(path.sep)
      .join('/');
    return { filePath: relativePath, imports: [], exports: [] };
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
    const relativePath = path
      .relative(projectRoot, absolutePath)
      .split(path.sep)
      .join('/');
    console.warn(
      `[codegraph-deps] Skipping "${relativePath}": ${parseDiagnostics.length} syntax error(s)`,
    );
    return { filePath: relativePath, imports: [], exports: [] };
  }

  return collectDependencies(sourceFile, projectRoot);
}

/**
 * Atomically write a FileDeps payload to disk.
 * Writes to `<name>.tmp` then renames to `<name>.json`.
 */
function atomicWriteJson(targetPath: string, data: FileDeps): void {
  const tmpPath = `${targetPath}.tmp`;
  const content = JSON.stringify(data, null, 2) + '\n';
  fs.writeFileSync(tmpPath, content, 'utf-8');
  fs.renameSync(tmpPath, targetPath);
}

/**
 * Scan an entire project and write one dependency file per source file.
 *
 * @param workspace — WorkspacePaths (root + codegraphDeps dir).
 * @returns The number of files successfully written.
 *
 * Behaviour:
 * - Crawls all `.ts`/`.tsx` files under `workspace.root`'s parent project.
 * - Skips excluded dirs (node_modules, dist, .SEAP, .git, etc.).
 * - Writes `.SEAP/codegraph/deps/<sha256-of-relative-path>.deps.json`.
 * - Never throws — syntax errors and I/O failures are logged and skipped.
 */
export function buildProjectDeps(workspace: WorkspacePaths): number {
  const projectRoot = path.dirname(workspace.root);
  const sourceFiles: string[] = [];
  collectSourceFiles(projectRoot, sourceFiles);

  let written = 0;
  for (const absPath of sourceFiles) {
    const relativePath = path.relative(projectRoot, absPath).split(path.sep).join('/');
    const key = sha256(relativePath);
    const outPath = path.join(workspace.codegraphDeps, `${key}.deps.json`);

    try {
      const deps = buildFileDeps(workspace, absPath);
      atomicWriteJson(outPath, deps);
      written += 1;
    } catch (err) {
      console.warn(
        `[codegraph-deps] Failed to write deps for "${relativePath}": ${String(err)}`,
      );
    }
  }

  return written;
}
