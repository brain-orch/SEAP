import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';

/**
 * Directories excluded from project crawling.
 */
export const SKIP_DIRS: ReadonlySet<string> = new Set([
  'node_modules',
  'dist',
  '.SEAP',
  '.git',
  '.codegraph',
  '.omo',
  '.projectmem',
]);

/**
 * Strip .ts or .tsx extension from a file path.
 * Used for normalizing paths between import map entries and file paths.
 */
export function stripExtension(p: string): string {
  return p.replace(/\.(ts|tsx)$/, '');
}

/**
 * Compute the sha256 hex digest of a string.
 */
export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

/**
 * Read a single JSON file and return the parsed content.
 * Returns undefined on any error (file not found, parse error, etc.).
 */
export function readJsonFile<T>(filePath: string): T | undefined {
  let content: string;
  try {
    content = fs.readFileSync(filePath, 'utf-8');
  } catch {
    return undefined;
  }
  try {
    return JSON.parse(content) as T;
  } catch {
    return undefined;
  }
}

/**
 * Recursively collect all `.ts`/`.tsx` files under a directory,
 * skipping excluded directories.
 */
export function collectSourceFiles(dir: string, out: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) {
        continue;
      }
      collectSourceFiles(path.join(dir, entry.name), out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name);
      if (ext === '.ts' || ext === '.tsx') {
        out.push(path.join(dir, entry.name));
      }
    }
  }
}