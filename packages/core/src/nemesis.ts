/**
 * NEMESIS Risk & Compliance Agent
 *
 * Provides risk assessment, compliance checking, security audit, and
 * dependency vulnerability scanning. NEMESIS uses the LLM router for
 * code analysis and returns structured compliance reports.
 *
 * @module
 */

import * as fs from 'node:fs';
import { dispatch, getSystemPrompt } from '../../llm/src/router.js';

// ── Types ───────────────────────────────────────────────────────────────────

export interface RiskAssessment {
  target: string;
  overallRisk: 'low' | 'medium' | 'high' | 'critical';
  score: number; // 0-100
  findings: RiskFinding[];
  summary: string;
  assessedAt: string;
}

export interface RiskFinding {
  category: string;
  description: string;
  severity: 'info' | 'warning' | 'error' | 'critical';
  recommendation?: string;
}

export interface ComplianceReport {
  standard: string;
  target: string;
  compliant: boolean;
  score: number; // 0-100
  violations: ComplianceViolation[];
  summary: string;
}

export interface ComplianceViolation {
  rule: string;
  description: string;
  severity: 'minor' | 'major' | 'critical';
  location?: string;
  remediation?: string;
}

export interface SecurityAuditResult {
  target: string;
  vulnerabilities: Vulnerability[];
  overallSeverity: 'none' | 'low' | 'medium' | 'high' | 'critical';
  summary: string;
  recommendations: string[];
  auditedAt: string;
}

export interface Vulnerability {
  type: string;
  description: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  location?: string;
  cwe?: string;
  remediation?: string;
}

// ── Constants ───────────────────────────────────────────────────────────────

const COMPLIANCE_STANDARDS = [
  'owasp-top-10',
  'typescript-strict',
  'eslint-recommended',
] as const;

// ── Core Functions ──────────────────────────────────────────────────────────

/**
 * Assess risk for a given target (module, dependency, or code area).
 * Uses LLM analysis to identify risk factors and score them.
 */
export async function assessRisk(
  target: string,
  context?: string,
): Promise<RiskAssessment> {
  const systemPrompt = getSystemPrompt('NEMESIS');
  const prompt = [
    `[${systemPrompt}]`,
    `Perform a risk assessment for: ${target}`,
    context ? `Context: ${context}` : '',
    '',
    'Respond with a JSON object containing:',
    'overallRisk ("low"|"medium"|"high"|"critical"), score (0-100 number),',
    'findings (array of {category, description, severity: "info"|"warning"|"error"|"critical", recommendation?}),',
    'summary (string).',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await dispatch({ agentType: 'NEMESIS', prompt });

  if (response.finishReason === 'error') {
    return {
      target,
      overallRisk: 'medium',
      score: 50,
      findings: [],
      summary: `Risk assessment failed: ${response.content}`,
      assessedAt: new Date().toISOString(),
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      overallRisk?: string;
      score?: number;
      findings?: Array<{
        category: string;
        description: string;
        severity: 'info' | 'warning' | 'error' | 'critical';
        recommendation?: string;
      }>;
      summary?: string;
    };
    const or = parsed.overallRisk as RiskAssessment['overallRisk'];
    return {
      target,
      overallRisk: ['low', 'medium', 'high', 'critical'].includes(or) ? or : 'medium',
      score: typeof parsed.score === 'number' ? Math.max(0, Math.min(100, parsed.score)) : 50,
      findings: Array.isArray(parsed.findings) ? parsed.findings : [],
      summary: parsed.summary ?? 'Risk assessment completed.',
      assessedAt: new Date().toISOString(),
    };
  } catch {
    return {
      target,
      overallRisk: 'medium',
      score: 50,
      findings: [],
      summary: response.content,
      assessedAt: new Date().toISOString(),
    };
  }
}

/**
 * Check compliance against a named standard.
 * Built-in standards: owasp-top-10, typescript-strict, eslint-recommended.
 * Custom standards are analyzed via LLM.
 */
export async function complianceCheck(
  target: string,
  standard: string = 'typescript-strict',
  codeContent?: string,
): Promise<ComplianceReport> {
  const isBuiltIn = COMPLIANCE_STANDARDS.includes(standard as typeof COMPLIANCE_STANDARDS[number]);
  const standardDesc = isBuiltIn ? standard : `custom: ${standard}`;

  const systemPrompt = getSystemPrompt('NEMESIS');
  const prompt = [
    `[${systemPrompt}]`,
    `Check compliance against "${standardDesc}" for: ${target}`,
    codeContent ? `Code:\n\`\`\`\n${codeContent.slice(0, 2000)}\n\`\`\`` : '',
    '',
    'Respond with a JSON object containing:',
    'compliant (boolean), score (0-100 number),',
    'violations (array of {rule, description, severity: "minor"|"major"|"critical", location?, remediation?}),',
    'summary (string).',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await dispatch({ agentType: 'NEMESIS', prompt });

  if (response.finishReason === 'error') {
    return {
      standard: standardDesc,
      target,
      compliant: false,
      score: 50,
      violations: [],
      summary: `Compliance check failed: ${response.content}`,
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      compliant?: boolean;
      score?: number;
      violations?: Array<{
        rule: string;
        description: string;
        severity: 'minor' | 'major' | 'critical';
        location?: string;
        remediation?: string;
      }>;
      summary?: string;
    };
    return {
      standard: standardDesc,
      target,
      compliant: parsed.compliant ?? false,
      score: typeof parsed.score === 'number' ? Math.max(0, Math.min(100, parsed.score)) : 50,
      violations: Array.isArray(parsed.violations) ? parsed.violations : [],
      summary: parsed.summary ?? 'Compliance check completed.',
    };
  } catch {
    return {
      standard: standardDesc,
      target,
      compliant: false,
      score: 50,
      violations: [],
      summary: response.content,
    };
  }
}

/**
 * Perform a security audit on a target (file, module, or codebase).
 * Reads file content if it's a valid path, then analyzes via LLM.
 */
export async function securityAudit(
  target: string,
): Promise<SecurityAuditResult> {
  let codeContent: string | undefined;

  // Try to read as file path
  if (fs.existsSync(target)) {
    try {
      codeContent = fs.readFileSync(target, 'utf-8').slice(0, 3000);
    } catch {
      // Not readable as file, use as description
    }
  }

  const systemPrompt = getSystemPrompt('NEMESIS');
  const prompt = [
    `[${systemPrompt}]`,
    `Perform a security audit on: ${target}`,
    codeContent ? `Code:\n\`\`\`\n${codeContent}\n\`\`\`` : '',
    '',
    'Respond with a JSON object containing:',
    'vulnerabilities (array of {type, description, severity: "low"|"medium"|"high"|"critical", location?, cwe?, remediation?}),',
    'overallSeverity ("none"|"low"|"medium"|"high"|"critical"),',
    'summary (string), recommendations (string array).',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await dispatch({ agentType: 'NEMESIS', prompt });

  if (response.finishReason === 'error') {
    return {
      target,
      vulnerabilities: [],
      overallSeverity: 'medium',
      summary: `Security audit failed: ${response.content}`,
      recommendations: ['Retry the audit or review manually'],
      auditedAt: new Date().toISOString(),
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      vulnerabilities?: Array<{
        type: string;
        description: string;
        severity: 'low' | 'medium' | 'high' | 'critical';
        location?: string;
        cwe?: string;
        remediation?: string;
      }>;
      overallSeverity?: string;
      summary?: string;
      recommendations?: string[];
    };
    const os = parsed.overallSeverity as SecurityAuditResult['overallSeverity'];
    return {
      target,
      vulnerabilities: Array.isArray(parsed.vulnerabilities) ? parsed.vulnerabilities : [],
      overallSeverity: ['none', 'low', 'medium', 'high', 'critical'].includes(os) ? os : 'medium',
      summary: parsed.summary ?? 'Security audit completed.',
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
      auditedAt: new Date().toISOString(),
    };
  } catch {
    return {
      target,
      vulnerabilities: [],
      overallSeverity: 'medium',
      summary: response.content,
      recommendations: [],
      auditedAt: new Date().toISOString(),
    };
  }
}
