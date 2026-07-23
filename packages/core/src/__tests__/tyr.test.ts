import { describe, it, expect, vi } from 'vitest';
import { analyzeTradeoffs, costBenefitAnalysis, evaluateAlternatives } from '../tyr.js';

// Mock LLM router
vi.mock('../../llm/src/router.js', () => ({
  getModelForAgent: vi.fn().mockReturnValue('mock-model'),
  getSystemPrompt: vi.fn().mockReturnValue('mock prompt'),
  dispatch: vi.fn().mockResolvedValue({
    content: JSON.stringify({
      recommendation: 'Option A',
      reasoning: 'Lower risk and effort',
      confidence: 0.8,
    }),
    model: 'mock-model',
    role: 'assistant',
    finishReason: 'stop',
  }),
}));

describe('TYR Decision Support Agent', () => {
  const sampleOptions = [
    {
      name: 'Option A',
      description: 'Rewrite from scratch',
      pros: ['Clean codebase', 'Modern stack'],
      cons: ['High effort', 'Long timeline'],
      effort: 'high' as const,
      risk: 'high' as const,
    },
    {
      name: 'Option B',
      description: 'Refactor incrementally',
      pros: ['Low risk', 'Fast delivery'],
      cons: ['Legacy debt remains'],
      effort: 'low' as const,
      risk: 'low' as const,
    },
  ];

  describe('analyzeTradeoffs', () => {
    it('returns tradeoff analysis', async () => {
      const result = await analyzeTradeoffs('Migration strategy', sampleOptions);
      expect(result).toHaveProperty('title', 'Migration strategy');
      expect(result).toHaveProperty('options');
      expect(result.options.length).toBe(2);
      expect(result).toHaveProperty('recommendation');
      expect(result).toHaveProperty('reasoning');
      expect(result).toHaveProperty('confidence');
      expect(result).toHaveProperty('generatedAt');
      expect(result.confidence).toBeGreaterThanOrEqual(0);
      expect(result.confidence).toBeLessThanOrEqual(1);
    });

    it('handles empty options array', async () => {
      const result = await analyzeTradeoffs('Empty analysis', []);
      expect(result.recommendation).toContain('No options provided');
      expect(result.confidence).toBe(0);
    });

    it('handles single option', async () => {
      const result = await analyzeTradeoffs('Single option', [sampleOptions[0]]);
      expect(result.options.length).toBe(1);
    });
  });

  describe('costBenefitAnalysis', () => {
    it('returns cost-benefit analysis', async () => {
      const mockCBA = { costs: [], benefits: [], netValue: 'positive', roi: '150%', summary: 'Good investment' };
      vi.mocked(await import('../../llm/src/router.js')).dispatch
        .mockResolvedValueOnce({
          content: JSON.stringify(mockCBA),
          model: '',
          role: 'worker',
          finishReason: 'stop',
        });
      const result = await costBenefitAnalysis('Adopt TypeScript strict mode');
      expect(result).toHaveProperty('proposal', 'Adopt TypeScript strict mode');
      expect(result).toHaveProperty('costs');
      expect(result).toHaveProperty('benefits');
      expect(result).toHaveProperty('netValue');
      expect(result).toHaveProperty('roi');
      expect(result).toHaveProperty('summary');
      expect(['positive', 'neutral', 'negative']).toContain(result.netValue);
    });

    it('includes optional details', async () => {
      const result = await costBenefitAnalysis('Migration', '5 developers, 3 months');
      expect(result.proposal).toBe('Migration');
    });
  });

  describe('evaluateAlternatives', () => {
    const alternatives = [
      {
        name: 'PostgreSQL',
        description: 'Relational DB',
        criteria: { performance: 8, scalability: 7, easeOfUse: 8 },
      },
      {
        name: 'MongoDB',
        description: 'Document DB',
        criteria: { performance: 7, scalability: 9, easeOfUse: 6 },
      },
    ];

    it('returns ranked alternatives', async () => {
      const result = await evaluateAlternatives(
        'Choose database',
        alternatives,
        { performance: 0.4, scalability: 0.3, easeOfUse: 0.3 },
      );
      expect(result).toHaveProperty('goal', 'Choose database');
      expect(result).toHaveProperty('criteria');
      expect(result).toHaveProperty('weights');
      expect(result).toHaveProperty('rankings');
      expect(result).toHaveProperty('summary');
      expect(result.criteria.length).toBeGreaterThan(0);
    });

    it('handles empty alternatives', async () => {
      const result = await evaluateAlternatives('Nothing', [], {});
      expect(result.rankings).toHaveLength(0);
    });

    it('handles missing criteria gracefully', async () => {
      const result = await evaluateAlternatives(
        'Test',
        [alternatives[0]],
        {},
      );
      expect(result.rankings[0].totalScore).toBe(0);
    });
  });
});

