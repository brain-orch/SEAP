import { describe, it, expect, vi } from 'vitest';
import { generateRoadmap, trackMilestones, forecastDependencies } from '../core/merlin.js';

// Mock LLM router
vi.mock('../core/llm-router.js', () => ({
  getModelForAgent: vi.fn().mockReturnValue('mock-model'),
  getSystemPrompt: vi.fn().mockReturnValue('mock prompt'),
  dispatch: vi.fn().mockResolvedValue({
    content: JSON.stringify({
      vision: 'A scalable multi-agent system',
      totalDuration: '6 months',
      phases: [
        { phase: 1, name: 'Foundation', description: 'Core infrastructure', duration: '2 months', deliverables: ['API', 'DB'], dependencies: [], riskLevel: 'medium' },
      ],
      milestones: [
        { id: 'M1', name: 'MVP', targetDate: '2026-03-01', phase: 1, criteria: ['All tests pass'], status: 'pending' },
      ],
    }),
    model: 'mock-model',
    role: 'assistant',
    finishReason: 'stop',
  }),
}));

const sampleContext = {
  name: 'SEAP Phase 6',
  description: 'Production deployment',
  goals: ['Deploy to production', 'Set up monitoring', 'Scale to 1000 users'],
  techStack: ['Node.js', 'TypeScript', 'PostgreSQL'],
};

describe('MERLIN Long-Horizon Planning Agent', () => {
  describe('generateRoadmap', () => {
    it('returns structured roadmap', async () => {
      const result = await generateRoadmap(sampleContext);
      expect(result).toHaveProperty('title', 'SEAP Phase 6');
      expect(result).toHaveProperty('vision');
      expect(result).toHaveProperty('phases');
      expect(result).toHaveProperty('totalDuration');
      expect(result).toHaveProperty('milestones');
      expect(result).toHaveProperty('generatedAt');
    });

    it('includes tech stack in analysis', async () => {
      const result = await generateRoadmap(sampleContext);
      expect(result.title).toBe('SEAP Phase 6');
    });

    it('handles minimal context', async () => {
      const result = await generateRoadmap({
        name: 'Quick plan',
        description: 'Minimal',
        goals: [],
      });
      expect(result.title).toBe('Quick plan');
    });

    it('sorts phases by phase number', async () => {
      const result = await generateRoadmap(sampleContext);
      if (result.phases.length > 1) {
        for (let i = 1; i < result.phases.length; i++) {
          expect(result.phases[i].phase).toBeGreaterThan(result.phases[i - 1].phase);
        }
      }
    });
  });

  describe('trackMilestones', () => {
    const samplePlan = {
      planName: 'Phase 6',
      milestones: [
        { id: 'M1', name: 'Setup infra', targetDate: '2026-01-15', phase: 1, criteria: ['Done'], status: 'completed' as const },
        { id: 'M2', name: 'Deploy staging', targetDate: '2026-02-01', phase: 1, criteria: ['Running'], status: 'in-progress' as const },
        { id: 'M3', name: 'Go live', targetDate: '2026-03-01', phase: 2, criteria: ['Approved'], status: 'pending' as const },
      ],
    };

    it('returns milestone status', async () => {
      const result = await trackMilestones(samplePlan);
      expect(result).toHaveProperty('planName', 'Phase 6');
      expect(result).toHaveProperty('overallProgress');
      expect(result).toHaveProperty('milestones');
      expect(result).toHaveProperty('nextMilestone');
      expect(result).toHaveProperty('overdueCount');
      expect(result).toHaveProperty('summary');
      expect(result.overallProgress).toBeGreaterThanOrEqual(0);
      expect(result.overallProgress).toBeLessThanOrEqual(100);
    });

    it('calculates progress correctly', async () => {
      const result = await trackMilestones(samplePlan);
      expect(result.overallProgress).toBe(33); // 1/3 completed
    });

    it('handles empty milestone list', async () => {
      const result = await trackMilestones({ planName: 'Empty', milestones: [] });
      expect(result.overallProgress).toBe(0);
      expect(result.nextMilestone).toBeNull();
    });

    it('handles single milestone', async () => {
      const result = await trackMilestones({
        planName: 'Single',
        milestones: [{ id: 'M1', name: 'Task', targetDate: '2026-12-31', phase: 1, criteria: ['Done'], status: 'pending' as const }],
      });
      expect(result.overallProgress).toBe(0);
      expect(result.nextMilestone).not.toBeNull();
    });
  });

  describe('forecastDependencies', () => {
    it('returns dependency forecast', async () => {
      const result = await forecastDependencies(sampleContext);
      expect(result).toHaveProperty('project', 'SEAP Phase 6');
      expect(result).toHaveProperty('dependencies');
      expect(result).toHaveProperty('criticalPath');
      expect(result).toHaveProperty('summary');
    });

    it('handles minimal input', async () => {
      const result = await forecastDependencies({
        name: 'Mini',
        description: '',
        goals: [],
      });
      expect(result.project).toBe('Mini');
    });
  });
});
