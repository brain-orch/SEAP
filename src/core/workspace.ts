import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Workspace version constant — bump when .SEAP structure changes.
 */
const WORKSPACE_VERSION = '1.0';

/**
 * Paths to every subdirectory inside a .SEAP workspace.
 * All values are absolute paths.
 */
export type WorkspacePaths = {
  root: string;
  agentCards: string;
  inbox: string;
  inboxProcessed: string;
  outbox: string;
  eventQueue: string;
  tasks: string;
  plans: string;
  evidence: string;
  codegraph: string;
  codegraphSymbols: string;
  codegraphDeps: string;
  codegraphCallGraph: string;
  codegraphRefs: string;
};

/**
 * Custom error class for SEAP-specific failures.
 * `code` maps to a machine-readable constant (e.g. EACCES, EINVAL, ENOSPC).
 */
export class SEAPError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'SEAPError';
    this.code = code;
  }
}

/**
 * Map Node.js error codes to SEAP error codes.
 */
function mapNodeError(err: NodeJS.ErrnoException): SEAPError {
  switch (err.code) {
    case 'EACCES':
    case 'EPERM':
      return new SEAPError('EACCES', `Permission denied: ${err.message}`);
    case 'EINVAL':
      return new SEAPError('EINVAL', `Invalid path: ${err.message}`);
    case 'ENOSPC':
      return new SEAPError('ENOSPC', `Disk full: ${err.message}`);
    case 'ENOENT':
      return new SEAPError('EINVAL', `Invalid path — parent does not exist: ${err.message}`);
    default:
      return new SEAPError(err.code ?? 'UNKNOWN', err.message);
  }
}

/**
 * Ensure a single directory exists (recursive).
 * Skips if it already exists — no error.
 */
function ensureDir(dirPath: string): void {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
      return; // directory already exists — skip
    }
    throw mapNodeError(err as NodeJS.ErrnoException);
  }
}

/**
 * Write the .SEAP/README.md workspace header.
 * Overwrites if present — content is always canonical.
 */
function writeReadme(root: string): void {
  const readmePath = path.join(root, 'README.md');
  const content = [
    '# .SEAP Workspace',
    '',
    `Version: ${WORKSPACE_VERSION}`,
    '',
    'This directory is managed by the SEAP (Self-Evolving Agent Plugin) system.',
    'Do not edit files manually unless you know what you are doing.',
    '',
    '## Structure',
    '',
    '```',
    '.SEAP/',
    '  agent-cards/       — Agent definition files (card per agent)',
    '  inbox/             — Incoming messages (processed → inbox/processed/)',
    '  outbox/            — Outgoing messages (atomic write)',
    '  event-queue/       — Append-only event logs (JSONL per task)',
    '  tasks/             — Task state files (JSON per task)',
    '  plans/             — Plan objects (JSON per plan)',
    '  evidence/          — Evidence artifacts (test results, reviews)',
    '  codegraph/         — CodeGraph workspace root',
    '  codegraph/symbols/ — Symbol index (functions, classes, types)',
    '  codegraph/deps/    — Dependency graph data',
    '  codegraph/callgraph/ — Call graph data (caller→callee edges)',
    '  codegraph/refs/    — Cross-reference index',
    '```',
    '',
  ].join('\n');

  try {
    fs.writeFileSync(readmePath, content, 'utf-8');
  } catch (err) {
    throw mapNodeError(err as NodeJS.ErrnoException);
  }
}

/**
 * Initialize a .SEAP workspace at the given root path.
 *
 * Creates the canonical directory structure and a README.md.
 * Safe to call multiple times — existing directories are skipped,
 * README is overwritten with canonical content.
 *
 * @param rootPath — Absolute or relative path where `.SEAP/` will be created.
 * @returns WorkspacePaths with absolute paths to every subdirectory.
 * @throws {SEAPError} on permission denied, invalid path, or disk full.
 */
export function initWorkspace(rootPath: string): WorkspacePaths {
  // Resolve to absolute path for consistent WorkspacePaths output
  const seapRoot = path.resolve(rootPath, '.SEAP');

  // Validate that the path is non-empty after resolution
  if (!seapRoot || seapRoot === path.sep) {
    throw new SEAPError('EINVAL', 'Invalid root path — resolved to empty or root filesystem');
  }

  const dirs = {
    root: seapRoot,
    agentCards: path.join(seapRoot, 'agent-cards'),
    inbox: path.join(seapRoot, 'inbox'),
    inboxProcessed: path.join(seapRoot, 'inbox', 'processed'),
    outbox: path.join(seapRoot, 'outbox'),
    eventQueue: path.join(seapRoot, 'event-queue'),
    tasks: path.join(seapRoot, 'tasks'),
    plans: path.join(seapRoot, 'plans'),
    evidence: path.join(seapRoot, 'evidence'),
    codegraph: path.join(seapRoot, 'codegraph'),
    codegraphSymbols: path.join(seapRoot, 'codegraph', 'symbols'),
    codegraphDeps: path.join(seapRoot, 'codegraph', 'deps'),
    codegraphCallGraph: path.join(seapRoot, 'codegraph', 'callgraph'),
    codegraphRefs: path.join(seapRoot, 'codegraph', 'refs'),
  };

  // Create all directories (recursive, skip existing)
  for (const dirPath of Object.values(dirs)) {
    ensureDir(dirPath);
  }

  // Write README
  writeReadme(seapRoot);

  return dirs;
}
