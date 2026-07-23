/**
 * TYR Decision Support Agent
 *
 * Provides tradeoff analysis, cost-benefit analysis, and alternative
 * evaluation. TYR helps make informed architectural and design decisions
 * by analyzing options against multiple criteria.
 *
 * @module
 */

import { dispatch, getSystemPrompt } from '../../llm/src/router.js';

// ── Types ───────────────────────────────────────────────────────────────────

export interface TradeoffOption {
  name: string;
  description: string;
  pros: string[];
  cons: string[];
  effort: 'low' | 'medium' | 'high';
  risk: 'low' | 'medium' | 'high';
}

export interface TradeoffReport {
  title: string;
  options: TradeoffOption[];
  recommendation: string;
  reasoning: string;
  confidence: number; // 0-1
  generatedAt: string;
}

export interface CostBenefitAnalysis {
  proposal: string;
  costs: Array<{ category: string; amount: string; description: string }>;
  benefits: Array<{ category: string; impact: string; description: string }>;
  netValue: 'positive' | 'neutral' | 'negative';
  roi: string;
  paybackPeriod?: string;
  summary: string;
}

export interface Alternative {
  name: string;
  description: string;
  criteria: Record<string, number>; // criterion → score 0-10
}

export interface RankedAlternatives {
  goal: string;
  criteria: string[];
  weights: Record<string, number>; // criterion → weight 0-1
  rankings: Array<{
    rank: number;
    name: string;
    totalScore: number;
    breakdown: Record<string, number>;
    recommendation: string;
  }>;
  summary: string;
}

// ── Core Functions ──────────────────────────────────────────────────────────

/**
 * Analyze tradeoffs between multiple options.
 * Uses LLM to evaluate pros/cons and generate a recommendation.
 */
export async function analyzeTradeoffs(
  title: string,
  options: TradeoffOption[],
): Promise<TradeoffReport> {
  if (options.length === 0) {
    return {
      title,
      options: [],
      recommendation: 'No options provided for analysis.',
      reasoning: 'Cannot perform tradeoff analysis without options.',
      confidence: 0,
      generatedAt: new Date().toISOString(),
    };
  }

  const systemPrompt = getSystemPrompt('TYR');
  const prompt = [
    `[${systemPrompt}]`,
    `Perform tradeoff analysis for: ${title}`,
    '',
    'Options:',
    ...options.map(
      (opt, i) =>
        `${i + 1}. ${opt.name}: ${opt.description}\n` +
        `   Pros: ${opt.pros.join(', ')}\n` +
        `   Cons: ${opt.cons.join(', ')}\n` +
        `   Effort: ${opt.effort}, Risk: ${opt.risk}`,
    ),
    '',
    'Respond with a JSON object containing:',
    'recommendation (string — the recommended option name),',
    'reasoning (string), confidence (0-1 number).',
  ].join('\n');

  const response = await dispatch({ agentType: 'TYR', prompt });

  if (response.finishReason === 'error') {
    return {
      title,
      options,
      recommendation: 'Analysis unavailable',
      reasoning: `Tradeoff analysis failed: ${response.content}`,
      confidence: 0,
      generatedAt: new Date().toISOString(),
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      recommendation?: string;
      reasoning?: string;
      confidence?: number;
    };
    return {
      title,
      options,
      recommendation: parsed.recommendation ?? 'No recommendation',
      reasoning: parsed.reasoning ?? response.content,
      confidence: typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : 0.5,
      generatedAt: new Date().toISOString(),
    };
  } catch {
    return {
      title,
      options,
      recommendation: 'Analysis completed',
      reasoning: response.content,
      confidence: 0.5,
      generatedAt: new Date().toISOString(),
    };
  }
}

/**
 * Perform cost-benefit analysis for a proposal.
 */
export async function costBenefitAnalysis(
  proposal: string,
  details?: string,
): Promise<CostBenefitAnalysis> {
  const systemPrompt = getSystemPrompt('TYR');
  const prompt = [
    `[${systemPrompt}]`,
    `Perform cost-benefit analysis for: ${proposal}`,
    details ? `Details: ${details}` : '',
    '',
    'Respond with a JSON object containing:',
    'costs (array of {category, amount, description}),',
    'benefits (array of {category, impact, description}),',
    'netValue ("positive"|"neutral"|"negative"),',
    'roi (string like "150%"), paybackPeriod? (string like "6 months"),',
    'summary (string).',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await dispatch({ agentType: 'TYR', prompt });

  if (response.finishReason === 'error') {
    return {
      proposal,
      costs: [],
      benefits: [],
      netValue: 'neutral',
      roi: 'unknown',
      summary: `Cost-benefit analysis failed: ${response.content}`,
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      costs?: Array<{ category: string; amount: string; description: string }>;
      benefits?: Array<{ category: string; impact: string; description: string }>;
      netValue?: string;
      roi?: string;
      paybackPeriod?: string;
      summary?: string;
    };
    const nv = parsed.netValue as CostBenefitAnalysis['netValue'];
    return {
      proposal,
      costs: Array.isArray(parsed.costs) ? parsed.costs : [],
      benefits: Array.isArray(parsed.benefits) ? parsed.benefits : [],
      netValue: ['positive', 'neutral', 'negative'].includes(nv) ? nv : 'neutral',
      roi: parsed.roi ?? 'unknown',
      paybackPeriod: parsed.paybackPeriod,
      summary: parsed.summary ?? 'Cost-benefit analysis completed.',
    };
  } catch {
    return {
      proposal,
      costs: [],
      benefits: [],
      netValue: 'neutral',
      roi: 'unknown',
      summary: response.content,
    };
  }
}

/**
 * Evaluate and rank alternatives against weighted criteria.
 * Uses multi-criteria decision analysis via LLM.
 */
export async function evaluateAlternatives(
  goal: string,
  alternatives: Alternative[],
  weights: Record<string, number>,
): Promise<RankedAlternatives> {
  if (alternatives.length === 0) {
    return {
      goal,
      criteria: Object.keys(weights),
      weights,
      rankings: [],
      summary: 'No alternatives provided for evaluation.',
    };
  }

  const criteria = Object.keys(weights);
  if (criteria.length === 0) {
    return {
      goal,
      criteria: [],
      weights: {},
      rankings: alternatives.map((alt, i) => ({
        rank: i + 1,
        name: alt.name,
        totalScore: 0,
        breakdown: {},
        recommendation: 'No criteria defined.',
      })),
      summary: 'No evaluation criteria provided.',
    };
  }

  const systemPrompt = getSystemPrompt('TYR');
  const prompt = [
    `[${systemPrompt}]`,
    `Evaluate alternatives for: ${goal}`,
    '',
    'Criteria and weights:',
    ...criteria.map((c) => `  - ${c}: weight ${weights[c]}`),
    '',
    'Alternatives:',
    ...alternatives.map(
      (alt) =>
        `  ${alt.name}: ${alt.description}\n` +
        `    Scores: ${criteria.map((c) => `${c}=${alt.criteria[c] ?? 0}`).join(', ')}`,
    ),
    '',
    'Respond with a JSON object containing:',
    'rankings (array of {name, totalScore: number, breakdown: object, recommendation: string}),',
    'summary (string).',
    'Rank by totalScore descending. Assign rank numbers 1, 2, 3...',
  ].join('\n');

  const response = await dispatch({ agentType: 'TYR', prompt });

  if (response.finishReason === 'error') {
    return {
      goal,
      criteria,
      weights,
      rankings: alternatives.map((alt, i) => ({
        rank: i + 1,
        name: alt.name,
        totalScore: 0,
        breakdown: {},
        recommendation: `Evaluation failed: ${response.content}`,
      })),
      summary: 'Evaluation failed.',
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      rankings?: Array<{
        name: string;
        totalScore: number;
        breakdown: Record<string, number>;
        recommendation: string;
      }>;
      summary?: string;
    };
    const rankings = Array.isArray(parsed.rankings) ? parsed.rankings : [];
    return {
      goal,
      criteria,
      weights,
      rankings: rankings.map((r, i) => ({
        rank: i + 1,
        name: r.name ?? 'Unknown',
        totalScore: r.totalScore ?? 0,
        breakdown: r.breakdown ?? {},
        recommendation: r.recommendation ?? '',
      })),
      summary: parsed.summary ?? 'Evaluation completed.',
    };
  } catch {
    return {
      goal,
      criteria,
      weights,
      rankings: alternatives.map((alt, i) => ({
        rank: i + 1,
        name: alt.name,
        totalScore: 0,
        breakdown: {},
        recommendation: response.content,
      })),
      summary: response.content,
    };
  }
}
