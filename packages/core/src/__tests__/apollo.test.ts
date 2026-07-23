import { describe, it, expect, vi } from 'vitest';
import { analyze, predictRisk, forecastTrend } from '../apollo.js';

// Mock LLM router
vi.mock('../../../llm/src/router.js', () => ({
  getModelForAgent: vi.fn().mockReturnValue('mock-model'),
  getSystemPrompt: vi.fn().mockReturnValue('mock prompt'),
  dispatch: vi.fn().mockResolvedValue({
    content: JSON.stringify({
      prediction: 'The project will succeed',
      confidence: 0.85,
      factors: ['Strong team', 'Clear requirements'],
      alternatives: ['Delay by 2 weeks', 'Reduce scope'],
    }),
    model: 'mock-model',
    role: 'assistant',
    finishReason: 'stop',
  }),
}));

describe('APOLLO Predictive Analysis Agent', () => {
  describe('analyze', () => {
    it('returns structured prediction report', async () => {
      const result = await analyze({ topic: 'Project completion timeline' });
      expect(result).toHaveProperty('topic', 'Project completion timeline');
      expect(result).toHaveProperty('prediction');
      expect(result).toHaveProperty('confidence');
      expect(result).toHaveProperty('factors');
      expect(result).toHaveProperty('alternatives');
      expect(result).toHaveProperty('generatedAt');
      expect(result.factors.length).toBeGreaterThan(0);
    });

    it('handles empty topic gracefully', async () => {
      const result = await analyze({ topic: '' });
      expect(result.confidence).toBeGreaterThanOrEqual(0);
    });

    it('includes context in analysis', async () => {
      const result = await analyze({
        topic: 'Migration risk',
        context: 'Legacy system with 10K users',
      });
      expect(result.topic).toBe('Migration risk');
    });

    it('clamps confidence to 0-1 range', async () => {
      const result = await analyze({ topic: 'test', dataPoints: ['a'] });
      expect(result.confidence).toBeGreaterThanOrEqual(0);
      expect(result.confidence).toBeLessThanOrEqual(1);
    });
  });

  describe('predictRisk', () => {
    it('returns structured risk score', async () => {
      const result = await predictRisk('Database migration');
      expect(result).toHaveProperty('topic', 'Database migration');
      expect(result).toHaveProperty('overallScore');
      expect(result).toHaveProperty('category');
      expect(result).toHaveProperty('breakdown');
      expect(result).toHaveProperty('mitigationSuggestions');
      expect(['low', 'medium', 'high', 'critical']).toContain(result.category);
    });

    it('handles empty topic', async () => {
      const result = await predictRisk('');
      expect(result.overallScore).toBeGreaterThanOrEqual(0);
    });
  });

  describe('forecastTrend', () => {
    it('returns structured trend forecast', async () => {
      const result = await forecastTrend('TypeScript adoption');
      expect(result).toHaveProperty('topic', 'TypeScript adoption');
      expect(result).toHaveProperty('direction');
      expect(result).toHaveProperty('magnitude');
      expect(result).toHaveProperty('timeframe');
      expect(result).toHaveProperty('signals');
      expect(result).toHaveProperty('confidence');
      expect(['improving', 'stable', 'declining', 'volatile']).toContain(result.direction);
    });

    it('accepts optional history data', async () => {
      const result = await forecastTrend('Performance trends', ['Q1: 50ms', 'Q2: 45ms']);
      expect(result.topic).toBe('Performance trends');
    });
  });
});

