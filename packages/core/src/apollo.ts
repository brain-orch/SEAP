/**
 * APOLLO Predictive Analysis Agent
 *
 * Provides LLM-driven predictive analysis, risk forecasting, and trend
 * projection. APOLLO uses the LLM router for natural-language analysis
 * and returns structured prediction reports.
 *
 * @module
 */

import { dispatch, getSystemPrompt } from '../../llm/src/router.js';

// ── Types ───────────────────────────────────────────────────────────────────

export interface AnalysisData {
  topic: string;
  context?: string;
  dataPoints?: string[];
}

export interface PredictionReport {
  topic: string;
  prediction: string;
  confidence: number; // 0-1
  factors: string[];
  alternatives: string[];
  generatedAt: string;
}

export interface RiskScore {
  topic: string;
  overallScore: number; // 0-1
  category: 'low' | 'medium' | 'high' | 'critical';
  breakdown: Array<{ factor: string; score: number; description: string }>;
  mitigationSuggestions: string[];
}

export interface TrendForecast {
  topic: string;
  direction: 'improving' | 'stable' | 'declining' | 'volatile';
  magnitude: number; // 0-1
  timeframe: string;
  signals: string[];
  confidence: number;
}

// ── Core Functions ──────────────────────────────────────────────────────────

/**
 * Analyze data and generate a structured prediction report.
 * Uses LLM dispatch to analyze the provided topic and context.
 */
export async function analyze(data: AnalysisData): Promise<PredictionReport> {
  const systemPrompt = getSystemPrompt('APOLLO');
  const prompt = [
    `[${systemPrompt}]`,
    `Analyze the following and provide a structured prediction:`,
    `Topic: ${data.topic}`,
    data.context ? `Context: ${data.context}` : '',
    data.dataPoints?.length ? `Data points: ${data.dataPoints.join(', ')}` : '',
    '',
    'Respond with a JSON object containing: prediction (string), confidence (0-1 number),',
    'factors (string array), alternatives (string array).',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await dispatch({ agentType: 'APOLLO', prompt });

  if (response.finishReason === 'error') {
    return {
      topic: data.topic,
      prediction: `Analysis failed: ${response.content}`,
      confidence: 0,
      factors: [],
      alternatives: [],
      generatedAt: new Date().toISOString(),
    };
  }

  // Attempt to parse JSON from LLM response
  try {
    const parsed = JSON.parse(response.content) as {
      prediction?: string;
      confidence?: number;
      factors?: string[];
      alternatives?: string[];
    };
    return {
      topic: data.topic,
      prediction: parsed.prediction ?? response.content,
      confidence: typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : 0.5,
      factors: Array.isArray(parsed.factors) ? parsed.factors : [],
      alternatives: Array.isArray(parsed.alternatives) ? parsed.alternatives : [],
      generatedAt: new Date().toISOString(),
    };
  } catch {
    return {
      topic: data.topic,
      prediction: response.content,
      confidence: 0.5,
      factors: [],
      alternatives: [],
      generatedAt: new Date().toISOString(),
    };
  }
}

/**
 * Assess risk for a given topic or context.
 * Returns a structured risk score with category breakdown.
 */
export async function predictRisk(topic: string, context?: string): Promise<RiskScore> {
  const systemPrompt = getSystemPrompt('APOLLO');
  const prompt = [
    `[${systemPrompt}]`,
    `Perform a risk assessment for the following:`,
    `Topic: ${topic}`,
    context ? `Context: ${context}` : '',
    '',
    'Respond with a JSON object containing:',
    'overallScore (0-1 number), category ("low"|"medium"|"high"|"critical"),',
    'breakdown (array of {factor, score, description}),',
    'mitigationSuggestions (string array).',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await dispatch({ agentType: 'APOLLO', prompt });

  if (response.finishReason === 'error') {
    return {
      topic,
      overallScore: 0,
      category: 'low',
      breakdown: [],
      mitigationSuggestions: [],
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      overallScore?: number;
      category?: string;
      breakdown?: Array<{ factor: string; score: number; description: string }>;
      mitigationSuggestions?: string[];
    };
    const cat = parsed.category as RiskScore['category'];
    return {
      topic,
      overallScore: typeof parsed.overallScore === 'number' ? Math.max(0, Math.min(1, parsed.overallScore)) : 0,
      category: ['low', 'medium', 'high', 'critical'].includes(cat) ? cat : 'medium',
      breakdown: Array.isArray(parsed.breakdown) ? parsed.breakdown : [],
      mitigationSuggestions: Array.isArray(parsed.mitigationSuggestions) ? parsed.mitigationSuggestions : [],
    };
  } catch {
    return {
      topic,
      overallScore: 0.5,
      category: 'medium',
      breakdown: [],
      mitigationSuggestions: [],
    };
  }
}

/**
 * Forecast trends for a given topic.
 * Returns direction, magnitude, and supporting signals.
 */
export async function forecastTrend(
  topic: string,
  history?: string[],
): Promise<TrendForecast> {
  const systemPrompt = getSystemPrompt('APOLLO');
  const prompt = [
    `[${systemPrompt}]`,
    `Forecast trends for the following:`,
    `Topic: ${topic}`,
    history?.length ? `Historical data: ${history.join('; ')}` : '',
    '',
    'Respond with a JSON object containing:',
    'direction ("improving"|"stable"|"declining"|"volatile"),',
    'magnitude (0-1 number), timeframe (string),',
    'signals (string array), confidence (0-1 number).',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await dispatch({ agentType: 'APOLLO', prompt });

  if (response.finishReason === 'error') {
    return {
      topic,
      direction: 'stable',
      magnitude: 0,
      timeframe: 'unknown',
      signals: [],
      confidence: 0,
    };
  }

  try {
    const parsed = JSON.parse(response.content) as {
      direction?: string;
      magnitude?: number;
      timeframe?: string;
      signals?: string[];
      confidence?: number;
    };
    const dir = parsed.direction as TrendForecast['direction'];
    return {
      topic,
      direction: ['improving', 'stable', 'declining', 'volatile'].includes(dir) ? dir : 'stable',
      magnitude: typeof parsed.magnitude === 'number' ? Math.max(0, Math.min(1, parsed.magnitude)) : 0,
      timeframe: parsed.timeframe ?? 'unknown',
      signals: Array.isArray(parsed.signals) ? parsed.signals : [],
      confidence: typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : 0,
    };
  } catch {
    return {
      topic,
      direction: 'stable',
      magnitude: 0.5,
      timeframe: 'unknown',
      signals: [],
      confidence: 0.5,
    };
  }
}
