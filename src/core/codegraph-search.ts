import * as fs from 'node:fs';
import * as path from 'node:path';
import type { WorkspacePaths } from './workspace.js';
import type { CodegraphSymbols, SymbolEntry, SymbolKind } from './codegraph-scanner.js';

/**
 * A search result pairs a symbol with its source file path.
 */
export type SearchResult = {
  symbol: SymbolEntry;
  filePath: string;
};

/**
 * Options for narrowing a symbol search.
 *
 * All fields are optional — when omitted the corresponding filter is not applied.
 * Multiple filters are combined via AND logic.
 */
export type SearchOptions = {
  /** Filter by symbol kind (exact match). */
  kind?: SymbolKind;
  /** Filter by file path — matches if `filePath` contains this substring (case-insensitive). */
  filePattern?: string;
  /**
   * Filter to only exported symbols.
   * When `true`, only symbols with `exported === true` are returned.
   */
  exportedOnly?: boolean;
};

/**
 * Load every `.symbols.json` file from `workspace.codegraphSymbols` and
 * return them as a flat array of CodegraphSymbols objects.
 *
 * Files that cannot be read or parsed are silently skipped.
 */
function loadAllSymbolFiles(workspace: WorkspacePaths): CodegraphSymbols[] {
  const dir = workspace.codegraphSymbols;

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const results: CodegraphSymbols[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.symbols.json')) {
      continue;
    }

    const filePath = path.join(dir, entry.name);
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as CodegraphSymbols;
      if (parsed && Array.isArray(parsed.symbols)) {
        results.push(parsed);
      }
    } catch {
      // Silently skip unparseable files — scanner may have written partial data.
    }
  }

  return results;
}

/**
 * Search across all indexed symbols by name (case-insensitive substring match).
 *
 * @param workspace — WorkspacePaths pointing to the `.SEAP` workspace.
 * @param query — The search string. Matched case-insensitively against symbol names.
 *                Empty string returns an empty array.
 * @param options — Optional filters for kind, filePattern, and exportedOnly.
 * @returns Array of SearchResult objects sorted by relevance:
 *          1. Exact (case-insensitive) name matches first
 *          2. Then substring matches, sorted alphabetically by name
 *
 * @example
 * ```ts
 * // Find all functions whose name contains "parse"
 * searchSymbols(workspace, 'parse', { kind: 'function' });
 *
 * // Find exported classes in a specific file pattern
 * searchSymbols(workspace, 'Widget', { kind: 'class', filePattern: 'components/' });
 * ```
 */
export function searchSymbols(
  workspace: WorkspacePaths,
  query: string,
  options?: SearchOptions,
): SearchResult[] {
  if (!query) {
    return [];
  }

  const queryLower = query.toLowerCase();
  const allFiles = loadAllSymbolFiles(workspace);
  const results: SearchResult[] = [];

  for (const file of allFiles) {
    // File pattern filter
    if (options?.filePattern) {
      const patternLower = options.filePattern.toLowerCase();
      if (!file.filePath.toLowerCase().includes(patternLower)) {
        continue;
      }
    }

    for (const symbol of file.symbols) {
      // Kind filter
      if (options?.kind && symbol.kind !== options.kind) {
        continue;
      }

      // Exported-only filter
      if (options?.exportedOnly && !symbol.exported) {
        continue;
      }

      // Name filter: case-insensitive substring match
      if (!symbol.name.toLowerCase().includes(queryLower)) {
        continue;
      }

      results.push({ symbol, filePath: file.filePath });
    }
  }

  // Sort: exact matches first, then alphabetical by name
  results.sort((a, b) => {
    const aExact = a.symbol.name.toLowerCase() === queryLower;
    const bExact = b.symbol.name.toLowerCase() === queryLower;
    if (aExact && !bExact) return -1;
    if (!aExact && bExact) return 1;
    return a.symbol.name.localeCompare(b.symbol.name);
  });

  return results;
}

/**
 * Search across all indexed symbols by kind.
 *
 * @param workspace — WorkspacePaths pointing to the `.SEAP` workspace.
 * @param kind — The symbol kind to filter by (exact match).
 * @returns Array of all matching SearchResult objects.
 *
 * @example
 * ```ts
 * // Find all interface declarations
 * const interfaces = searchByKind(workspace, 'interface');
 * ```
 */
export function searchByKind(
  workspace: WorkspacePaths,
  kind: SymbolKind,
): SearchResult[] {
  const allFiles = loadAllSymbolFiles(workspace);
  const results: SearchResult[] = [];

  for (const file of allFiles) {
    for (const symbol of file.symbols) {
      if (symbol.kind === kind) {
        results.push({ symbol, filePath: file.filePath });
      }
    }
  }

  return results;
}
