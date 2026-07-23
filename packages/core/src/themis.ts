/**
 * THEMIS Standards Enforcement Agent
 *
 * Provides standards enforcement, policy checking, convention validation,
 * and quality gate evaluation. THEMIS uses the LLM router for code analysis
 * and returns structured compliance reports.
 *
 * @module
 */

import * as fs from 'node:fs';
import { dispatch, getSystemPrompt } from '../../llm/src/router.js';

// ── Types ───────────────────────────────────────────────────────────────────

export interface StandardsReport {
  target: string;
  standard: string;
  passed: boolean;
  score: number; // 0-100
  violations: StandardsViolation[];
  summary: string;
}

export interface StandardsViolation {
  rule: string;
  description: string;
  severity: 'info' | 'warning' | 'error';
  location?: string;
  remediation?: string;
}

export interface PolicyReport {
  target: string;
  policy: string;
  compliant: boolean;
  checks: PolicyCheck[];
  summary: string;
}

export interface PolicyCheck {
  rule: string;
  status: 'pass' | 'fail' | 'skip';
  detail: string;
}

export interface ConventionReport {
  target: string;
  conventions: string[];
  adherence: number; // 0-100
  issues: ConventionIssue[];
  suggestions: string[];
}

export interface ConventionIssue {
  convention: string;
  description: string;
  location?: string;
  severity: 'style' | 'warning' | 'error';
}

// ── Core Functions ──────────────────────────────────────────────────────────

/**
 * Enforce a named standard against a target.
 * Reads file content if target is a valid file path, then analyzes via LLM.
 */
export async function enforceStandards(
  target: string,
  standard: string,
): Promise<StandardsReport> {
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

  const systemPrompt = getSystemPrompt('THEMIS');
  const prompt = [
    `[${systemPrompt}]`,
    `Enforce standard "${standard}" against: ${target}`,
    codeContent ? `Code:\n\`\`\`\n${codeContent}\n\`\`\`` : '',
    '',
    'Respond with a JSON object containing:',
    'passed (boolean), score (0-100 number),',
    'violations (array of {rule, description, severity: "info"|"warning"|"error", location?, remediation?}),',
    'summary (string).',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await dispatch({ agentType: 'THEMIS', prompt });

  if (response.finishReason === 'error') {
    return {
      target,
      standard,
      passed: false,
      score: 0,
      violations: [],
      summary: `Standards enforcement failed: ${response.content}`,
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      passed?: boolean;
      score?: number;
      violations?: Array<{
        rule: string;
        description: string;
        severity: 'info' | 'warning' | 'error';
        location?: string;
        remediation?: string;
      }>;
      summary?: string;
    };
    return {
      target,
      standard,
      passed: parsed.passed ?? false,
      score: typeof parsed.score === 'number' ? Math.max(0, Math.min(100, parsed.score)) : 0,
      violations: Array.isArray(parsed.violations) ? parsed.violations : [],
      summary: parsed.summary ?? 'Standards enforcement completed.',
    };
  } catch {
    return {
      target,
      standard,
      passed: false,
      score: 0,
      violations: [],
      summary: response.content,
    };
  }
}

/**
 * Check code against a custom policy definition.
 * Policy can be a named standard or free-text description.
 */
export async function checkPolicy(
  target: string,
  policy: string,
): Promise<PolicyReport> {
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

  const systemPrompt = getSystemPrompt('THEMIS');
  const prompt = [
    `[${systemPrompt}]`,
    `Check policy "${policy}" against: ${target}`,
    codeContent ? `Code:\n\`\`\`\n${codeContent}\n\`\`\`` : '',
    '',
    'Respond with a JSON object containing:',
    'compliant (boolean),',
    'checks (array of {rule, status: "pass"|"fail"|"skip", detail}),',
    'summary (string).',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await dispatch({ agentType: 'THEMIS', prompt });

  if (response.finishReason === 'error') {
    return {
      target,
      policy,
      compliant: false,
      checks: [],
      summary: `Policy check failed: ${response.content}`,
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      compliant?: boolean;
      checks?: Array<{ rule: string; status: 'pass' | 'fail' | 'skip'; detail: string }>;
      summary?: string;
    };
    return {
      target,
      policy,
      compliant: parsed.compliant ?? false,
      checks: Array.isArray(parsed.checks) ? parsed.checks : [],
      summary: parsed.summary ?? 'Policy check completed.',
    };
  } catch {
    return {
      target,
      policy,
      compliant: false,
      checks: [],
      summary: response.content,
    };
  }
}

/**
 * Validate code against project conventions.
 * Reads file content and uses LLM to identify convention violations.
 */
export async function validateConventions(
  target: string,
): Promise<ConventionReport> {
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

  const systemPrompt = getSystemPrompt('THEMIS');
  const prompt = [
    `[${systemPrompt}]`,
    `Validate conventions for: ${target}`,
    codeContent ? `Code:\n\`\`\`\n${codeContent}\n\`\`\`` : '',
    '',
    'Respond with a JSON object containing:',
    'conventions (string array -- conventions checked),',
    'adherence (0-100 number),',
    'issues (array of {convention, description, location?, severity: "style"|"warning"|"error"}),',
    'suggestions (string array).',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await dispatch({ agentType: 'THEMIS', prompt });

  if (response.finishReason === 'error') {
    return {
      target,
      conventions: [],
      adherence: 50,
      issues: [],
      suggestions: [],
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      conventions?: string[];
      adherence?: number;
      issues?: Array<{
        convention: string;
        description: string;
        location?: string;
        severity: 'style' | 'warning' | 'error';
      }>;
      suggestions?: string[];
    };
    return {
      target,
      conventions: Array.isArray(parsed.conventions) ? parsed.conventions : [],
      adherence: typeof parsed.adherence === 'number' ? Math.max(0, Math.min(100, parsed.adherence)) : 50,
      issues: Array.isArray(parsed.issues) ? parsed.issues : [],
      suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
    };
  } catch {
    return {
      target,
      conventions: [],
      adherence: 50,
      issues: [],
      suggestions: [response.content],
    };
  }
}
