/**
 * SEAP MIMIR Knowledge Graph Agent
 *
 * Manages a knowledge graph with entries (concepts, decisions, patterns,
 * dependencies, architecture) and relations between them.
 * File-based JSON storage for persistence across sessions.
 *
 * Named after MIMIR — the Knowledge layer agent responsible for
 * maintaining the project's collective intelligence.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { WorkspacePaths } from './workspace.js';
import { SEAPError } from './workspace.js';
import type { AgentHandler } from './agent-runtime.js';
import type { SEAPMessage } from './message-bus.js';
import type { ProcessResult } from './pipeline.js';
import type { CodegraphSymbols } from './codegraph-scanner.js';

// ── Types ─────────────────────────────────────────────────────────────────

export interface KnowledgeEntry {
  id: string;
  type: 'concept' | 'decision' | 'pattern' | 'dependency' | 'architecture';
  title: string;
  description: string;
  tags: string[];
  relatedFiles: string[];
  relatedEntries: string[];
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeRelation {
  from: string;
  to: string;
  type: string;
}

export interface KnowledgeGraph {
  entries: KnowledgeEntry[];
  relations: KnowledgeRelation[];
}

// ── Storage Paths ─────────────────────────────────────────────────────────

const KNOWLEDGE_GRAPH_FILE = 'knowledge-graph.json';

/**
 * Get the path to the knowledge graph JSON file.
 */
function getKnowledgeGraphPath(workspaceRoot: string): string {
  return path.join(workspaceRoot, 'memory', KNOWLEDGE_GRAPH_FILE);
}

/**
 * Ensure the memory directory exists.
 */
function ensureMemoryDir(workspaceRoot: string): void {
  const memoryDir = path.join(workspaceRoot, 'memory');
  try {
    fs.mkdirSync(memoryDir, { recursive: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
      throw new SEAPError('EACCES', `Failed to create memory directory: ${(err as Error).message}`);
    }
  }
}

// ── JSON Helpers ──────────────────────────────────────────────────────────

/**
 * Read the knowledge graph from file, or return empty graph if missing/corrupt.
 */
function readKnowledgeGraph(filePath: string): KnowledgeGraph {
  try {
    if (!fs.existsSync(filePath)) {
      return { entries: [], relations: [] };
    }
    const content = fs.readFileSync(filePath, 'utf-8').trim();
    if (!content) {
      return { entries: [], relations: [] };
    }
    const parsed = JSON.parse(content) as Partial<KnowledgeGraph>;
    return {
      entries: Array.isArray(parsed.entries) ? parsed.entries : [],
      relations: Array.isArray(parsed.relations) ? parsed.relations : [],
    };
  } catch {
    // Corrupted file — rebuild gracefully with empty graph
    return { entries: [], relations: [] };
  }
}

/**
 * Write the knowledge graph to file (atomic via tmp+rename).
 */
function writeKnowledgeGraph(filePath: string, graph: KnowledgeGraph): void {
  try {
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(graph, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    throw new SEAPError('UNKNOWN', `Failed to write ${filePath}: ${(err as Error).message}`);
  }
}

// ── ID Generation ─────────────────────────────────────────────────────────

/**
 * Generate a unique knowledge entry ID with kg_ prefix.
 */
function generateKnowledgeId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `kg_${timestamp}_${random}`;
}

// ── Public API ────────────────────────────────────────────────────────────

/**
 * Add a new knowledge entry to the graph.
 *
 * @param workspace - Workspace paths.
 * @param entry - Knowledge entry data (without id, createdAt, updatedAt).
 * @returns The generated entry ID.
 */
export function addKnowledge(
  workspace: WorkspacePaths,
  entry: Omit<KnowledgeEntry, 'id' | 'createdAt' | 'updatedAt'>,
): string {
  ensureMemoryDir(workspace.root);
  const filePath = getKnowledgeGraphPath(workspace.root);
  const graph = readKnowledgeGraph(filePath);

  const id = generateKnowledgeId();
  const now = new Date().toISOString();

  const fullEntry: KnowledgeEntry = {
    ...entry,
    id,
    createdAt: now,
    updatedAt: now,
  };

  graph.entries.push(fullEntry);
  writeKnowledgeGraph(filePath, graph);

  return id;
}

/**
 * Search knowledge entries by query string.
 * Matches against tags (exact), title (substring), and description (substring).
 *
 * @param workspace - Workspace paths.
 * @param query - Search query.
 * @returns Matching entries.
 */
export function searchKnowledge(workspace: WorkspacePaths, query: string): KnowledgeEntry[] {
  const filePath = getKnowledgeGraphPath(workspace.root);
  const graph = readKnowledgeGraph(filePath);

  const lowerQuery = query.toLowerCase();

  return graph.entries.filter((entry) => {
    // Tag matching (case-insensitive)
    if (entry.tags.some((tag) => tag.toLowerCase() === lowerQuery)) {
      return true;
    }
    // Title substring match
    if (entry.title.toLowerCase().includes(lowerQuery)) {
      return true;
    }
    // Description substring match
    if (entry.description.toLowerCase().includes(lowerQuery)) {
      return true;
    }
    return false;
  });
}

/**
 * Get entries related to a given entry by relations or relatedEntries.
 *
 * @param workspace - Workspace paths.
 * @param id - Entry ID to find relations for.
 * @returns Related entries (excluding the entry itself).
 */
export function getRelated(workspace: WorkspacePaths, id: string): KnowledgeEntry[] {
  const filePath = getKnowledgeGraphPath(workspace.root);
  const graph = readKnowledgeGraph(filePath);

  const entry = graph.entries.find((e) => e.id === id);
  if (!entry) {
    return [];
  }

  const relatedIds = new Set<string>();

  // 1. Collect IDs from this entry's own relatedEntries field
  for (const relatedId of entry.relatedEntries) {
    relatedIds.add(relatedId);
  }

  // 2. Collect IDs from relations where this entry is from or to
  for (const rel of graph.relations) {
    if (rel.from === id) {
      relatedIds.add(rel.to);
    }
    if (rel.to === id) {
      relatedIds.add(rel.from);
    }
  }

  // 3. Reverse lookup: find entries whose relatedEntries field contains this entry's id
  for (const other of graph.entries) {
    if (other.id !== id && other.relatedEntries.includes(id)) {
      relatedIds.add(other.id);
    }
  }

  // Remove self-reference
  relatedIds.delete(id);

  // Return matching entries
  return graph.entries.filter((e) => relatedIds.has(e.id));
}

/**
 * Build and return the complete knowledge graph.
 *
 * @param workspace - Workspace paths.
 * @returns The full KnowledgeGraph with all entries and relations.
 */
export function buildGraph(workspace: WorkspacePaths): KnowledgeGraph {
  const filePath = getKnowledgeGraphPath(workspace.root);
  return readKnowledgeGraph(filePath);
}

/**
 * Export the knowledge graph to the storage file.
 * This re-writes the current state (useful after in-memory modifications).
 *
 * @param workspace - Workspace paths.
 */
export function exportGraph(workspace: WorkspacePaths): void {
  const filePath = getKnowledgeGraphPath(workspace.root);
  const graph = readKnowledgeGraph(filePath);
  writeKnowledgeGraph(filePath, graph);
}

/**
 * Ingest symbols from codegraph scan files into the knowledge graph.
 * Creates a KnowledgeEntry of type 'concept' per exported symbol.
 *
 * @param workspace - Workspace paths with codegraphSymbols directory.
 */
export function ingestFromCodegraph(workspace: WorkspacePaths): void {
  ensureMemoryDir(workspace.root);
  const filePath = getKnowledgeGraphPath(workspace.root);
  const graph = readKnowledgeGraph(filePath);

  const symbolsDir = workspace.codegraphSymbols;
  if (!fs.existsSync(symbolsDir)) {
    return; // No symbols to ingest
  }

  const files = fs.readdirSync(symbolsDir).filter((f) => f.endsWith('.symbols.json'));

  for (const file of files) {
    const filePath = path.join(symbolsDir, file);
    try {
      const content = fs.readFileSync(filePath, 'utf-8').trim();
      if (!content) continue;

      const symbols = JSON.parse(content) as CodegraphSymbols;

      for (const sym of symbols.symbols) {
        // Only ingest exported symbols
        if (!sym.exported) continue;

        const id = generateKnowledgeId();
        const now = new Date().toISOString();

        const entry: KnowledgeEntry = {
          id,
          type: 'concept',
          title: `${sym.kind}: ${sym.name}`,
          description: sym.signature || `Exported ${sym.kind} from ${symbols.filePath}`,
          tags: [sym.kind, sym.name.toLowerCase()],
          relatedFiles: [symbols.filePath],
          relatedEntries: [],
          createdAt: now,
          updatedAt: now,
        };

        graph.entries.push(entry);
      }
    } catch {
      // Skip corrupt symbol files
      continue;
    }
  }

  writeKnowledgeGraph(filePath, graph);
}

// ── Agent Handler ─────────────────────────────────────────────────────────

/**
 * Create an AgentHandler-compatible handler for MIMIR knowledge agent.
 *
 * @param workspace - Workspace paths.
 * @returns AgentHandler function.
 */
export function createMimirHandler(workspace: WorkspacePaths): AgentHandler {
  return async (message: SEAPMessage, _workspace: WorkspacePaths): Promise<ProcessResult> => {
    const objective = typeof message.payload['objective'] === 'string'
      ? (message.payload['objective'] as string)
      : 'No objective specified';

    const action = objective.toLowerCase();

    if (action.includes('search') || action.includes('find')) {
      void searchKnowledge(workspace, objective);
      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'EXECUTING',
        success: true,
      };
    }

    if (action.includes('related') || action.includes('graph')) {
      void buildGraph(workspace);
      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'EXECUTING',
        success: true,
      };
    }

    if (action.includes('ingest') || action.includes('codegraph')) {
      void ingestFromCodegraph(workspace);
      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'EXECUTING',
        success: true,
      };
    }

    // Default: acknowledge the message
    return {
      taskId: message.task_id,
      messageType: message.type,
      targetAgent: message.to,
      taskStatus: 'EXECUTING',
      success: true,
    };
  };
}
