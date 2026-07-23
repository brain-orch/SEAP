/**
 * SEAP Echo Documentation Agent
 *
 * Generates documentation (README, changelog, data dictionary, agent docs)
 * from workspace state. All functions return markdown strings — they do NOT
 * write files. The caller decides whether to write.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AgentHandler } from './agent-runtime.js';
import type { WorkspacePaths } from './workspace.js';

import type { AgentCard } from './agent-registry.js';

// ── Types ─────────────────────────────────────────────────────────────────

/** Configuration for documentation generation. */
export interface DocConfig {
  /** Output directory (unused — functions return strings). */
  outputDir: string;
  /** Format of generated docs (markdown or json). */
  format: 'markdown' | 'json';
  /** Whether to include test information. */
  includeTests: boolean;
}

// ── Helpers ───────────────────────────────────────────────────────────────

/**
 * Read a JSON file safely, returning null on any error.
 */
function readJsonFile(filePath: string): Record<string, unknown> | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Read a text file safely, returning empty string on any error.
 */
function readFileSafe(filePath: string): string {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return '';
  }
}

/**
 * Read all agent card JSON files from the workspace.agentCards directory.
 * Returns an array of AgentCard objects (empty if none found).
 */
function readAgentCards(workspace: WorkspacePaths): AgentCard[] {
  const cards: AgentCard[] = [];

  if (!fs.existsSync(workspace.agentCards)) {
    return cards;
  }

  const files = fs.readdirSync(workspace.agentCards);

  for (const file of files) {
    if (!file.endsWith('.card.json')) {
      continue;
    }

    const filePath = path.join(workspace.agentCards, file);
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      continue;
    }

    const data = readJsonFile(filePath);
    if (data && typeof data === 'object') {
      cards.push(data as unknown as AgentCard);
    }
  }

  return cards;
}

/**
 * Read all event files from the event-queue directory.
 * Returns an array of parsed event objects with taskId metadata.
 */
interface EventEntry {
  event: string;
  timestamp: string;
  taskId: string;
}

function readEventEntries(workspace: WorkspacePaths): EventEntry[] {
  const entries: EventEntry[] = [];

  if (!fs.existsSync(workspace.eventQueue)) {
    return entries;
  }

  const files = fs.readdirSync(workspace.eventQueue);

  for (const file of files) {
    if (!file.endsWith('.events.jsonl')) {
      continue;
    }

    const filePath = path.join(workspace.eventQueue, file);
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      continue;
    }

    const taskId = file.replace('.events.jsonl', '');
    const raw = readFileSafe(filePath);

    if (!raw) {
      continue;
    }

    const lines = raw.split('\n');

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }

      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        if (typeof parsed.event === 'string' && typeof parsed.timestamp === 'string') {
          entries.push({
            event: parsed.event,
            timestamp: parsed.timestamp,
            taskId,
          });
        }
      } catch {
        // skip malformed lines
      }
    }
  }

  return entries;
}

// ── Core Functions ────────────────────────────────────────────────────────

/**
 * Generate a README.md from package.json, agent cards, and workspace state.
 *
 * @param workspace — Workspace paths.
 * @param config — Optional configuration (currently unused).
 * @returns Markdown string for README.md.
 */
export function generateReadme(
  workspace: WorkspacePaths,
  _config?: Partial<DocConfig>,
): string {
  // Read package.json from project root (parent of .SEAP)
  const projectRoot = path.resolve(workspace.root, '..');
  const pkgPath = path.join(projectRoot, 'package.json');
  const pkg = readJsonFile(pkgPath);

  const name = (typeof pkg?.name === 'string' ? pkg.name : 'seap') as string;
  const version = (typeof pkg?.version === 'string' ? pkg.version : '0.0.0') as string;
  const description = (typeof pkg?.description === 'string' ? pkg.description : 'SEAP Project') as string;

  // Read agent cards
  const cards = readAgentCards(workspace);

  // Build markdown
  const lines: string[] = [];

  lines.push(`# ${name}`);
  lines.push('');
  lines.push(`Version: ${version}`);
  lines.push('');
  lines.push(description);
  lines.push('');

  // Agent list
  if (cards.length > 0) {
    lines.push('## Agents');
    lines.push('');
    lines.push('| Agent | Layer | Mission |');
    lines.push('|-------|-------|---------|');

    for (const card of cards) {
      lines.push(`| ${card.name} | ${card.layer} | ${card.mission} |`);
    }

    lines.push('');
  }

  // Workspace structure
  lines.push('## Workspace Structure');
  lines.push('');
  lines.push('```');
  lines.push('.SEAP/');
  lines.push('  agent-cards/       — Agent definition files');
  lines.push('  inbox/             — Incoming messages');
  lines.push('  outbox/            — Outgoing messages');
  lines.push('  event-queue/       — Append-only event logs');
  lines.push('  tasks/             — Task state files');
  lines.push('  plans/             — Plan objects');
  lines.push('  evidence/          — Evidence artifacts');
  lines.push('```');
  lines.push('');

  return lines.join('\n');
}

/**
 * Generate a changelog from event-queue entries.
 *
 * @param workspace — Workspace paths.
 * @returns Markdown string for CHANGELOG.md.
 */
export function generateChangelog(workspace: WorkspacePaths): string {
  const entries = readEventEntries(workspace);

  const lines: string[] = [];

  lines.push('# Changelog');
  lines.push('');

  if (entries.length === 0) {
    lines.push('No events recorded yet.');
    lines.push('');
    return lines.join('\n');
  }

  // Group events by taskId
  const taskEvents = new Map<string, EventEntry[]>();

  for (const entry of entries) {
    const existing = taskEvents.get(entry.taskId) ?? [];
    existing.push(entry);
    taskEvents.set(entry.taskId, existing);
  }

  // Sort by most recent timestamp
  const sortedTasks = Array.from(taskEvents.entries()).sort((a, b) => {
    const aLatest = a[1].reduce((max, e) => (e.timestamp > max ? e.timestamp : max), '');
    const bLatest = b[1].reduce((max, e) => (e.timestamp > max ? e.timestamp : max), '');
    return bLatest.localeCompare(aLatest);
  });

  for (const [taskId, taskEntries] of sortedTasks) {
    lines.push(`## Task: ${taskId}`);
    lines.push('');

    // Sort events chronologically
    const sorted = taskEntries.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

    for (const entry of sorted) {
      const date = entry.timestamp.split('T')[0] ?? entry.timestamp;
      lines.push(`- [${date}] ${entry.event}`);
    }

    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Generate a data dictionary from types/index.ts and agent cards.
 *
 * @param workspace — Workspace paths.
 * @returns Markdown string for data dictionary.
 */
export function generateDataDictionary(workspace: WorkspacePaths): string {
  const lines: string[] = [];

  lines.push('# Data Dictionary');
  lines.push('');

  // Read types/index.ts from project source
  const projectRoot = path.resolve(workspace.root, '..');
  const typesPath = path.join(projectRoot, 'src', 'types', 'index.ts');
  const typesContent = readFileSafe(typesPath);

  if (typesContent) {
    lines.push('## Core Types');
    lines.push('');

    // Extract type definitions using regex
    const typeRegex = /export\s+type\s+(\w+)\s*=\s*([\s\S]*?);/g;
    let match;

    while ((match = typeRegex.exec(typesContent)) !== null) {
      const typeName = match[1];
      const typeBody = match[2]?.trim() ?? '';

      lines.push(`### ${typeName}`);
      lines.push('');
      lines.push('```typescript');
      lines.push(`export type ${typeName} = ${typeBody};`);
      lines.push('```');
      lines.push('');
    }
  }

  // Agent card schema
  lines.push('## Agent Card Schema');
  lines.push('');
  lines.push('Each agent card (`*.card.json`) contains:');
  lines.push('');
  lines.push('| Field | Type | Description |');
  lines.push('|-------|------|-------------|');
  lines.push('| id | string | Agent identifier (e.g., "Odin") |');
  lines.push('| name | string | Display name |');
  lines.push('| layer | string | Architecture layer |');
  lines.push('| mission | string | Agent purpose |');
  lines.push('| capabilities | string[] | List of capabilities |');
  lines.push('| activation | string | Activation type |');
  lines.push('| cardPath | string | Path to card file |');
  lines.push('');

  return lines.join('\n');
}

/**
 * Generate documentation for each agent from card files.
 *
 * @param workspace — Workspace paths.
 * @returns Markdown string with per-agent documentation.
 */
export function generateAgentDocs(workspace: WorkspacePaths): string {
  const cards = readAgentCards(workspace);

  const lines: string[] = [];

  lines.push('# Agent Documentation');
  lines.push('');

  if (cards.length === 0) {
    lines.push('No agent cards found.');
    lines.push('');
    return lines.join('\n');
  }

  for (const card of cards) {
    lines.push(`## ${card.name}`);
    lines.push('');
    lines.push(`**Layer:** ${card.layer}`);
    lines.push('');
    lines.push(`**Mission:** ${card.mission}`);
    lines.push('');
    lines.push(`**Activation:** ${card.activation}`);
    lines.push('');

    if (card.capabilities && card.capabilities.length > 0) {
      lines.push('### Capabilities');
      lines.push('');

      for (const cap of card.capabilities) {
        lines.push(`- ${cap}`);
      }

      lines.push('');
    }

    lines.push('---');
    lines.push('');
  }

  return lines.join('\n');
}

// ── Echo Handler ──────────────────────────────────────────────────────────

/**
 * Create an AgentHandler-compatible handler for the Echo Documentation Agent.
 *
 * Interprets message payload commands:
 * - { command: 'generateReadme', context: {...} } → calls generateReadme
 * - { command: 'generateChangelog', context: {...} } → calls generateChangelog
 * - { command: 'generateDataDictionary', context: {...} } → calls generateDataDictionary
 * - { command: 'generateAgentDocs', context: {...} } → calls generateAgentDocs
 *
 * @param workspace — Workspace paths.
 * @returns AgentHandler function.
 */
export function createEchoHandler(workspace: WorkspacePaths): AgentHandler {
  return async (message, _workspace) => {
    const payload = message.payload;

    // Extract command from payload
    const command = typeof payload['command'] === 'string'
      ? payload['command'] as string
      : null;

    switch (command) {
      case 'generateReadme':
        generateReadme(workspace);
        break;
      case 'generateChangelog':
        generateChangelog(workspace);
        break;
      case 'generateDataDictionary':
        generateDataDictionary(workspace);
        break;
      case 'generateAgentDocs':
        generateAgentDocs(workspace);
        break;
      default:
        return {
          taskId: message.task_id,
          messageType: message.type,
          targetAgent: message.to,
          taskStatus: 'FAILED',
          success: false,
          error: `Unknown command: ${command ?? 'null'}. Expected: generateReadme, generateChangelog, generateDataDictionary, or generateAgentDocs.`,
        };
    }

    return {
      taskId: message.task_id,
      messageType: message.type,
      targetAgent: message.to,
      taskStatus: 'EXECUTING',
      success: true,
    };
  };
}
