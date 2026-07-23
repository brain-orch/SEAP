/**
 * MORPHEUS Sandbox Simulation Agent
 *
 * Provides sandbox analysis, what-if simulation, dependency conflict
 * detection, and regression impact analysis. MORPHEUS helps anticipate
 * the effects of changes before they are made.
 *
 * @module
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { dispatch, getSystemPrompt } from '../../llm/src/router.js';
import type { WorkspacePaths } from './workspace.js';

// ── Types ───────────────────────────────────────────────────────────────────

export interface SimulationScenario {
  name: string;
  description: string;
  changes: string[];
  affectedFiles?: string[];
  dependencies?: Dependency[];
}

export interface Dependency {
  name: string;
  version: string;
  usedBy: string[];
  type: 'direct' | 'dev' | 'peer';
}

export interface SimulationResult {
  scenarioName: string;
  feasible: boolean;
  impact: string;
  risks: string[];
  recommendations: string[];
  simulatedAt: string;
}

export interface ConflictReport {
  dependencies: Dependency[];
  conflicts: Array<{
    dependency: string;
    versions: string[];
    description: string;
    severity: 'warning' | 'error';
  }>;
  summary: string;
}

export interface RegressionImpact {
  change: string;
  affectedModules: string[];
  riskLevel: 'low' | 'medium' | 'high';
  estimatedTests: number;
  description: string;
}

// ── Core Functions ──────────────────────────────────────────────────────────

/**
 * Run a sandbox simulation for a given scenario.
 * Analyzes the proposed changes and returns feasibility, impact, and risks.
 */
export async function simulateSandbox(scenario: SimulationScenario): Promise<SimulationResult> {
  const systemPrompt = getSystemPrompt('MORPHEUS');
  const prompt = [
    `[${systemPrompt}]`,
    `Run a sandbox simulation for this scenario:`,
    `Name: ${scenario.name}`,
    `Description: ${scenario.description}`,
    `Proposed changes:`,
    ...scenario.changes.map((c, i) => `  ${i + 1}. ${c}`),
    scenario.affectedFiles?.length
      ? `Affected files:\n${scenario.affectedFiles.map((f) => `  - ${f}`).join('\n')}`
      : '',
    '',
    'Respond with a JSON object containing:',
    'feasible (boolean), impact (string),',
    'risks (string array), recommendations (string array).',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await dispatch({ agentType: 'MORPHEUS', prompt });

  if (response.finishReason === 'error') {
    return {
      scenarioName: scenario.name,
      feasible: false,
      impact: `Simulation failed: ${response.content}`,
      risks: ['Unable to complete simulation'],
      recommendations: ['Review the scenario and try again'],
      simulatedAt: new Date().toISOString(),
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      feasible?: boolean;
      impact?: string;
      risks?: string[];
      recommendations?: string[];
    };
    return {
      scenarioName: scenario.name,
      feasible: parsed.feasible ?? false,
      impact: parsed.impact ?? 'Unknown impact',
      risks: Array.isArray(parsed.risks) ? parsed.risks : [],
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
      simulatedAt: new Date().toISOString(),
    };
  } catch {
    return {
      scenarioName: scenario.name,
      feasible: true,
      impact: response.content,
      risks: [],
      recommendations: [],
      simulatedAt: new Date().toISOString(),
    };
  }
}

/**
 * Detect dependency conflicts within a project.
 * Reads package.json if available, then analyzes with LLM.
 */
export async function detectConflicts(
  workspace: WorkspacePaths,
  extraDeps?: Dependency[],
): Promise<ConflictReport> {
  const deps: Dependency[] = extraDeps ?? [];

  // Try to read package.json for real dependencies
  const pkgPath = path.join(workspace.root, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as Record<string, unknown>;
      const addDeps = (obj: Record<string, string> | undefined, type: Dependency['type']): void => {
        if (!obj) return;
        for (const [name, version] of Object.entries(obj)) {
          // Avoid duplicates
          if (!deps.some((d) => d.name === name)) {
            deps.push({ name, version, usedBy: ['root'], type });
          }
        }
      };
      addDeps(pkg['dependencies'] as Record<string, string> | undefined, 'direct');
      addDeps(pkg['devDependencies'] as Record<string, string> | undefined, 'dev');
      addDeps(pkg['peerDependencies'] as Record<string, string> | undefined, 'peer');
    } catch {
      // If package.json is malformed, proceed with provided deps
    }
  }

  if (deps.length === 0) {
    return {
      dependencies: [],
      conflicts: [],
      summary: 'No dependencies to analyze.',
    };
  }

  const systemPrompt = getSystemPrompt('MORPHEUS');
  const prompt = [
    `[${systemPrompt}]`,
    `Analyze these dependencies for conflicts:`,
    ...deps.map((d) => `  - ${d.name}@${d.version} (${d.type}, used by: ${d.usedBy.join(', ') || 'root'})`),
    '',
    'Respond with a JSON object containing:',
    'conflicts (array of {dependency, versions, description, severity: "warning"|"error"}),',
    'summary (string describing the overall dependency health).',
  ].join('\n');

  const response = await dispatch({ agentType: 'MORPHEUS', prompt });

  if (response.finishReason === 'error') {
    return {
      dependencies: deps,
      conflicts: [],
      summary: `Conflict analysis failed: ${response.content}`,
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      conflicts?: Array<{
        dependency: string;
        versions: string[];
        description: string;
        severity: 'warning' | 'error';
      }>;
      summary?: string;
    };
    return {
      dependencies: deps,
      conflicts: Array.isArray(parsed.conflicts) ? parsed.conflicts : [],
      summary: parsed.summary ?? 'No conflicts detected.',
    };
  } catch {
    return {
      dependencies: deps,
      conflicts: [],
      summary: response.content,
    };
  }
}

/**
 * Analyze regression impact for a set of proposed changes.
 * Returns affected modules, risk level, and estimated test count.
 */
export async function analyzeRegressionImpact(
  change: string,
  affectedFiles: string[],
): Promise<RegressionImpact> {
  const systemPrompt = getSystemPrompt('MORPHEUS');
  const prompt = [
    `[${systemPrompt}]`,
    `Analyze regression impact for this change:`,
    `Change: ${change}`,
    `Affected files:\n${affectedFiles.map((f) => `  - ${f}`).join('\n')}`,
    '',
    'Respond with a JSON object containing:',
    'affectedModules (string array), riskLevel ("low"|"medium"|"high"),',
    'estimatedTests (number), description (string).',
  ].join('\n');

  const response = await dispatch({ agentType: 'MORPHEUS', prompt });

  if (response.finishReason === 'error') {
    return {
      change,
      affectedModules: affectedFiles,
      riskLevel: 'medium',
      estimatedTests: affectedFiles.length,
      description: `Regression analysis failed: ${response.content}`,
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      affectedModules?: string[];
      riskLevel?: string;
      estimatedTests?: number;
      description?: string;
    };
    const rl = parsed.riskLevel as RegressionImpact['riskLevel'];
    return {
      change,
      affectedModules: Array.isArray(parsed.affectedModules) ? parsed.affectedModules : affectedFiles,
      riskLevel: ['low', 'medium', 'high'].includes(rl) ? rl : 'medium',
      estimatedTests: typeof parsed.estimatedTests === 'number' ? parsed.estimatedTests : affectedFiles.length,
      description: parsed.description ?? 'No description provided.',
    };
  } catch {
    return {
      change,
      affectedModules: affectedFiles,
      riskLevel: 'medium',
      estimatedTests: affectedFiles.length,
      description: response.content,
    };
  }
}
