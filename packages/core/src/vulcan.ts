/**
 * VULCAN Performance Optimization Agent
 *
 * Provides performance profiling, bundle analysis, and optimization
 * suggestions. VULCAN uses the LLM router for code analysis and returns
 * structured optimization reports.
 *
 * @module
 */

import * as fs from 'node:fs';
import { dispatch, getSystemPrompt } from '../../llm/src/router.js';

// ── Types ───────────────────────────────────────────────────────────────────

export interface PerfProfile {
  target: string;
  bottlenecks: Bottleneck[];
  score: number; // 0-100
  summary: string;
  profiledAt: string;
}

export interface Bottleneck {
  type: 'computation' | 'memory' | 'io' | 'rendering' | 'network' | 'bundle';
  description: string;
  severity: 'info' | 'warning' | 'critical';
  location?: string;
  suggestion?: string;
}

export interface BundleAnalysis {
  target: string;
  totalSize: number; // bytes
  modules: BundleModule[];
  duplicates: string[];
  optimizationOpportunities: string[];
  summary: string;
}

export interface BundleModule {
  name: string;
  size: number; // bytes
  estimatedImpact: 'low' | 'medium' | 'high';
}

export interface OptimizationSuggestion {
  target: string;
  category: 'algorithm' | 'caching' | 'lazy-load' | 'tree-shaking' | 'code-split' | 'memory' | 'other';
  description: string;
  estimatedImpact: 'low' | 'medium' | 'high';
  effort: 'low' | 'medium' | 'high';
  code?: string;
}

// ── Core Functions ──────────────────────────────────────────────────────────

/**
 * Profile performance of a target module or codebase.
 * Reads file content if available, then analyzes via LLM.
 */
export async function profilePerformance(
  target: string,
): Promise<PerfProfile> {
  let codeContent: string | undefined;

  if (fs.existsSync(target)) {
    try {
      const stat = fs.statSync(target);
      if (stat.isFile()) {
        codeContent = fs.readFileSync(target, 'utf-8').slice(0, 3000);
      }
    } catch {
      // Not readable
    }
  }

  const systemPrompt = getSystemPrompt('VULCAN');
  const prompt = [
    `[${systemPrompt}]`,
    `Profile performance for: ${target}`,
    codeContent ? `Code:\n\`\`\`\n${codeContent}\n\`\`\`` : '',
    '',
    'Respond with a JSON object containing:',
    'bottlenecks (array of {type: "computation"|"memory"|"io"|"rendering"|"network"|"bundle",',
    '  description, severity: "info"|"warning"|"critical", location?, suggestion?}),',
    'score (0-100 number), summary (string).',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await dispatch({ agentType: 'VULCAN', prompt });

  if (response.finishReason === 'error') {
    return {
      target,
      bottlenecks: [],
      score: 50,
      summary: `Performance profiling failed: ${response.content}`,
      profiledAt: new Date().toISOString(),
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      bottlenecks?: Array<{
        type: string;
        description: string;
        severity: 'info' | 'warning' | 'critical';
        location?: string;
        suggestion?: string;
      }>;
      score?: number;
      summary?: string;
    };
    return {
      target,
      bottlenecks: Array.isArray(parsed.bottlenecks)
        ? parsed.bottlenecks.map((b) => ({
            ...b,
            type: b.type as Bottleneck['type'],
          }))
        : [],
      score: typeof parsed.score === 'number' ? Math.max(0, Math.min(100, parsed.score)) : 50,
      summary: parsed.summary ?? 'Performance profiling completed.',
      profiledAt: new Date().toISOString(),
    };
  } catch {
    return {
      target,
      bottlenecks: [],
      score: 50,
      summary: response.content,
      profiledAt: new Date().toISOString(),
    };
  }
}

/**
 * Analyze bundle composition and size.
 * Estimates size from package.json dependencies if no real bundle data.
 */
export async function analyzeBundle(
  target: string,
): Promise<BundleAnalysis> {
  let modules: BundleModule[] = [];
  let totalSize = 0;

  // Try to read package.json for dependency-based estimation
  const pkgPath = target.endsWith('package.json')
    ? target
    : target.replace(/\/$/, '') + '/package.json';

  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as Record<string, unknown>;
      const deps = {
        ...(pkg['dependencies'] as Record<string, string> ?? {}),
        ...(pkg['devDependencies'] as Record<string, string> ?? {}),
      };
      modules = Object.entries(deps).map(([name, version]) => ({
        name: `${name}@${version}`,
        size: 1024 * 10, // estimated 10KB per dep
        estimatedImpact: 'medium' as const,
      }));
      totalSize = modules.length * 1024 * 10;
    } catch {
      // Fall through
    }
  }

  const systemPrompt = getSystemPrompt('VULCAN');
  const prompt = [
    `[${systemPrompt}]`,
    `Analyze bundle for: ${target}`,
    modules.length > 0
      ? `Detected dependencies:\n${modules.map((m) => `  - ${m.name}`).join('\n')}`
      : 'No dependencies detected.',
    '',
    'Respond with a JSON object containing:',
    'duplicates (string array of duplicate dependency names),',
    'optimizationOpportunities (string array), summary (string).',
  ].join('\n');

  const response = await dispatch({ agentType: 'VULCAN', prompt });

  if (response.finishReason === 'error') {
    return {
      target,
      totalSize,
      modules,
      duplicates: [],
      optimizationOpportunities: [],
      summary: `Bundle analysis failed: ${response.content}`,
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      duplicates?: string[];
      optimizationOpportunities?: string[];
      summary?: string;
    };
    return {
      target,
      totalSize,
      modules,
      duplicates: Array.isArray(parsed.duplicates) ? parsed.duplicates : [],
      optimizationOpportunities: Array.isArray(parsed.optimizationOpportunities)
        ? parsed.optimizationOpportunities
        : [],
      summary: parsed.summary ?? 'Bundle analysis completed.',
    };
  } catch {
    return {
      target,
      totalSize,
      modules,
      duplicates: [],
      optimizationOpportunities: [],
      summary: response.content,
    };
  }
}

/**
 * Generate optimization suggestions for a target module.
 */
export async function suggestOptimizations(
  target: string,
): Promise<OptimizationSuggestion[]> {
  let codeContent: string | undefined;

  if (fs.existsSync(target)) {
    try {
      const stat = fs.statSync(target);
      if (stat.isFile()) {
        codeContent = fs.readFileSync(target, 'utf-8').slice(0, 3000);
      }
    } catch {
      // Not readable
    }
  }

  const systemPrompt = getSystemPrompt('VULCAN');
  const prompt = [
    `[${systemPrompt}]`,
    `Suggest optimizations for: ${target}`,
    codeContent ? `Code:\n\`\`\`\n${codeContent}\n\`\`\`` : '',
    '',
    'Respond with a JSON array of optimization suggestions, each containing:',
    'category ("algorithm"|"caching"|"lazy-load"|"tree-shaking"|"code-split"|"memory"|"other"),',
    'description (string), estimatedImpact ("low"|"medium"|"high"),',
    'effort ("low"|"medium"|"high"), code? (string).',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await dispatch({ agentType: 'VULCAN', prompt });

  if (response.finishReason === 'error') {
    return [];
  }

  try {
    const parsed = JSON.parse(response.content) as Array<{
      category?: string;
      description?: string;
      estimatedImpact?: string;
      effort?: string;
      code?: string;
    }>;
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter((item) => item.description)
      .map((item) => ({
        target,
        category: item.category as OptimizationSuggestion['category'] ?? 'other',
        description: item.description ?? '',
        estimatedImpact: item.estimatedImpact as OptimizationSuggestion['estimatedImpact'] ?? 'medium',
        effort: item.effort as OptimizationSuggestion['effort'] ?? 'medium',
        code: item.code,
      }));
  } catch {
    return [
      {
        target,
        category: 'other',
        description: response.content,
        estimatedImpact: 'medium',
        effort: 'medium',
      },
    ];
  }
}
