/**
 * MERLIN Long-Horizon Planning Agent
 *
 * Provides roadmap generation, milestone tracking, and dependency
 * forecasting for long-term project planning. MERLIN uses the LLM
 * router for strategic analysis and returns structured plans.
 *
 * @module
 */

import { dispatch, getSystemPrompt } from '../../llm/src/router.js';

// ── Types ───────────────────────────────────────────────────────────────────

export interface RoadmapPhase {
  phase: number;
  name: string;
  description: string;
  duration: string;
  deliverables: string[];
  dependencies: string[];
  riskLevel: 'low' | 'medium' | 'high';
}

export interface Roadmap {
  title: string;
  vision: string;
  phases: RoadmapPhase[];
  totalDuration: string;
  milestones: Milestone[];
  generatedAt: string;
}

export interface Milestone {
  id: string;
  name: string;
  targetDate: string;
  phase: number;
  criteria: string[];
  status: 'pending' | 'in-progress' | 'completed' | 'at-risk' | 'delayed';
}

export interface MilestoneStatus {
  planName: string;
  overallProgress: number; // 0-100
  milestones: Milestone[];
  nextMilestone: Milestone | null;
  overdueCount: number;
  summary: string;
}

export interface MilestonePlan {
  planName: string;
  milestones: Milestone[];
}

export interface DependencyForecast {
  project: string;
  dependencies: Array<{
    name: string;
    type: 'internal' | 'external' | 'team' | 'infrastructure';
    criticality: 'low' | 'medium' | 'high' | 'blocking';
    estimatedAvailability: string;
    riskFactors: string[];
    mitigation: string;
  }>;
  criticalPath: string[];
  summary: string;
}

export interface ProjectContext {
  name: string;
  description: string;
  goals: string[];
  constraints?: string[];
  techStack?: string[];
}

// ── Core Functions ──────────────────────────────────────────────────────────

/**
 * Generate a multi-phase roadmap for a project or initiative.
 * Uses LLM to break down goals into phases with deliverables and milestones.
 */
export async function generateRoadmap(context: ProjectContext): Promise<Roadmap> {
  const systemPrompt = getSystemPrompt('MERLIN');
  const prompt = [
    `[${systemPrompt}]`,
    `Generate a roadmap for: ${context.name}`,
    `Description: ${context.description}`,
    `Goals:\n${context.goals.map((g) => `  - ${g}`).join('\n')}`,
    context.constraints?.length
      ? `Constraints:\n${context.constraints.map((c) => `  - ${c}`).join('\n')}`
      : '',
    context.techStack?.length
      ? `Tech stack:\n${context.techStack.map((t) => `  - ${t}`).join('\n')}`
      : '',
    '',
    'Respond with a JSON object containing:',
    'vision (string), totalDuration (string),',
    'phases (array of {phase: number, name, description, duration,',
    '  deliverables: string[], dependencies: string[], riskLevel: "low"|"medium"|"high"}),',
    'milestones (array of {id, name, targetDate, phase, criteria: string[], status: "pending"|"in-progress"|"completed"|"at-risk"|"delayed"}).',
  ].join('\n');

  const response = await dispatch({ agentType: 'MERLIN', prompt });

  if (response.finishReason === 'error') {
    return {
      title: context.name,
      vision: `Roadmap generation failed: ${response.content}`,
      phases: [],
      totalDuration: 'unknown',
      milestones: [],
      generatedAt: new Date().toISOString(),
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      vision?: string;
      totalDuration?: string;
      phases?: Array<{
        phase: number;
        name: string;
        description: string;
        duration: string;
        deliverables: string[];
        dependencies: string[];
        riskLevel: 'low' | 'medium' | 'high';
      }>;
      milestones?: Array<{
        id: string;
        name: string;
        targetDate: string;
        phase: number;
        criteria: string[];
        status: 'pending' | 'in-progress' | 'completed' | 'at-risk' | 'delayed';
      }>;
    };
    return {
      title: context.name,
      vision: parsed.vision ?? '',
      phases: Array.isArray(parsed.phases) ? parsed.phases.sort((a, b) => a.phase - b.phase) : [],
      totalDuration: parsed.totalDuration ?? 'unknown',
      milestones: Array.isArray(parsed.milestones) ? parsed.milestones : [],
      generatedAt: new Date().toISOString(),
    };
  } catch {
    return {
      title: context.name,
      vision: response.content,
      phases: [],
      totalDuration: 'unknown',
      milestones: [],
      generatedAt: new Date().toISOString(),
    };
  }
}

/**
 * Track milestone progress against a plan.
 * Calculates overall progress and identifies overdue/at-risk milestones.
 */
export async function trackMilestones(plan: MilestonePlan): Promise<MilestoneStatus> {
  const milestones = plan.milestones;
  const today = new Date();

  const overdue = milestones.filter(
    (m) => m.status !== 'completed' && new Date(m.targetDate) < today,
  );
  const completed = milestones.filter((m) => m.status === 'completed');
  const overallProgress = milestones.length > 0
    ? Math.round((completed.length / milestones.length) * 100)
    : 0;

  const nextMilestone = milestones
    .filter((m) => m.status === 'pending' || m.status === 'in-progress')
    .sort((a, b) => new Date(a.targetDate).getTime() - new Date(b.targetDate).getTime())[0] ?? null;

  // Use LLM for strategic summary if there are enough milestones
  let summary = `${completed.length}/${milestones.length} milestones completed (${overallProgress}%).`;
  if (overdue.length > 0) {
    summary += ` ${overdue.length} milestone(s) overdue.`;
  }

  if (milestones.length >= 3) {
    const systemPrompt = getSystemPrompt('MERLIN');
    const prompt = [
      `[${systemPrompt}]`,
      `Analyze milestone status for plan "${plan.planName}":`,
      ...milestones.map(
        (m) =>
          `  - ${m.name}: ${m.status} (target: ${m.targetDate})`,
      ),
      '',
      'Respond with a JSON object containing:',
      'summary (string — strategic assessment of progress and risks).',
    ].join('\n');

    const response = await dispatch({ agentType: 'MERLIN', prompt });
    if (response.finishReason !== 'error') {
      try {
        const parsed = JSON.parse(response.content) as { summary?: string };
        if (parsed.summary) summary = parsed.summary;
      } catch {
        // Keep default summary
      }
    }
  }

  return {
    planName: plan.planName,
    overallProgress,
    milestones,
    nextMilestone,
    overdueCount: overdue.length,
    summary,
  };
}

/**
 * Forecast dependencies for a project.
 * Analyzes internal and external dependencies to identify risks
 * and critical path items.
 */
export async function forecastDependencies(
  project: ProjectContext,
): Promise<DependencyForecast> {
  const systemPrompt = getSystemPrompt('MERLIN');
  const prompt = [
    `[${systemPrompt}]`,
    `Forecast dependencies for project: ${project.name}`,
    `Description: ${project.description}`,
    `Goals:\n${project.goals.map((g) => `  - ${g}`).join('\n')}`,
    project.techStack?.length
      ? `Tech stack:\n${project.techStack.map((t) => `  - ${t}`).join('\n')}`
      : '',
    '',
    'Respond with a JSON object containing:',
    'dependencies (array of {name, type: "internal"|"external"|"team"|"infrastructure",',
    '  criticality: "low"|"medium"|"high"|"blocking",',
    '  estimatedAvailability (string), riskFactors (string array), mitigation (string)}),',
    'criticalPath (string array), summary (string).',
  ].join('\n');

  const response = await dispatch({ agentType: 'MERLIN', prompt });

  if (response.finishReason === 'error') {
    return {
      project: project.name,
      dependencies: [],
      criticalPath: [],
      summary: `Dependency forecast failed: ${response.content}`,
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      dependencies?: Array<{
        name: string;
        type: 'internal' | 'external' | 'team' | 'infrastructure';
        criticality: 'low' | 'medium' | 'high' | 'blocking';
        estimatedAvailability: string;
        riskFactors: string[];
        mitigation: string;
      }>;
      criticalPath?: string[];
      summary?: string;
    };
    return {
      project: project.name,
      dependencies: Array.isArray(parsed.dependencies) ? parsed.dependencies : [],
      criticalPath: Array.isArray(parsed.criticalPath) ? parsed.criticalPath : [],
      summary: parsed.summary ?? 'Dependency forecast completed.',
    };
  } catch {
    return {
      project: project.name,
      dependencies: [],
      criticalPath: [],
      summary: response.content,
    };
  }
}
