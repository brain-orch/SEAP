import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AgentId } from './types/index.js';
import type { WorkspacePaths } from './workspace.js';
import { PRIMARY_AGENTS } from './agent-cards.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface AgentCard {
  id: AgentId;
  name: string;
  layer: 'Governance' | 'Intelligence' | 'Analysis' | 'Execution' | 'Platform' | 'Knowledge';
  mission: string;
  capabilities: string[];
  activation: 'primary' | 'secondary' | 'on-demand';
  cardPath: string;
  preferredModel?: string;
  fallbackModels?: string[];
}

export interface AgentRegistryIndex {
  version: '1.0';
  updatedAt: string;
  agents: Record<string, string>; // AgentId → cardPath
}

// ---------------------------------------------------------------------------
// Module-level registry state (populated by initRegistry)
// ---------------------------------------------------------------------------

const agentMap = new Map<AgentId, AgentCard>();

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Initialize the agent registry for a workspace.
 *
 * 1. Writes a JSON card file for each of the 7 primary agents into
 *    `{workspace.agentCards}/{name}.card.json`.
 * 2. Generates `.SEAP/agent-registry.json` index.
 * 3. Populates the in-memory registry used by getAgent / listAgents /
 *    discoverCapability.
 *
 * Safe to call multiple times — overwrites existing files.
 */
export function initRegistry(workspace: WorkspacePaths): AgentRegistryIndex {
  // Ensure the agent-cards directory exists
  fs.mkdirSync(workspace.agentCards, { recursive: true });

  const agents: Record<string, string> = {};

  for (const card of PRIMARY_AGENTS) {
    // Resolve cardPath to absolute for the JSON output, but store
    // the relative path in the index (consistent with blueprint).
    const absoluteCardPath = path.join(workspace.agentCards, `${card.id.toLowerCase()}.card.json`);

    // Write card JSON (pretty-printed)
    fs.writeFileSync(absoluteCardPath, JSON.stringify(card, null, 2) + '\n', 'utf-8');

    // Index maps AgentId → relative cardPath
    agents[card.id] = card.cardPath;

    // Populate in-memory map
    agentMap.set(card.id, { ...card, cardPath: absoluteCardPath });
  }

  // Build and persist the registry index
  const index: AgentRegistryIndex = {
    version: '1.0',
    updatedAt: new Date().toISOString(),
    agents,
  };

  const indexPath = path.join(workspace.root, 'agent-registry.json');
  fs.writeFileSync(indexPath, JSON.stringify(index, null, 2) + '\n', 'utf-8');

  return index;
}

/**
 * Retrieve a single agent card by its AgentId.
 *
 * @returns The AgentCard, or null if the id is not in the registry.
 */
export function getAgent(id: AgentId): AgentCard | null {
  return agentMap.get(id) ?? null;
}

/**
 * List agents, optionally filtered by layer.
 *
 * @param layer — If provided, only agents in this layer are returned.
 * @returns Array of matching AgentCards (empty if none match).
 */
export function listAgents(layer?: string): AgentCard[] {
  const all = Array.from(agentMap.values());
  if (!layer) return all;
  return all.filter((card) => card.layer === layer);
}

/**
 * Discover agents whose capabilities contain the given keyword
 * (case-insensitive substring match).
 *
 * @returns Array of matching AgentCards (empty if no match).
 */
export function discoverCapability(keyword: string): AgentCard[] {
  const lower = keyword.toLowerCase();
  return Array.from(agentMap.values()).filter((card) =>
    card.capabilities.some((cap) => cap.toLowerCase().includes(lower)),
  );
}

/**
 * Reset the in-memory registry state.
 * Useful for tests that need a clean slate.
 */
export function resetRegistry(): void {
  agentMap.clear();
}
