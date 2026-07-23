import { describe, it, expect } from 'vitest';
import { registerSkill, getSkill, listSkills, searchSkills, executeSkill } from '../skill-mcp.js';

describe('SkillMCP', () => {
  it('registers and retrieves skills', () => {
    registerSkill({ name: 'test-skill', description: 'A test skill', commands: ['echo hello'] });
    const s = getSkill('test-skill');
    expect(s).toBeDefined();
    expect(s!.description).toBe('A test skill');
  });

  it('lists all registered skills', () => {
    registerSkill({ name: 'skill-a', description: 'First', commands: [] });
    registerSkill({ name: 'skill-b', description: 'Second', commands: [] });
    const all = listSkills();
    expect(all.length).toBeGreaterThanOrEqual(2);
  });

  it('searches skills by name/description', () => {
    registerSkill({ name: 'data-analyzer', description: 'Analyze data files', commands: [] });
    const results = searchSkills('analyze');
    expect(results.length).toBeGreaterThanOrEqual(1);
  });

  it('executeSkill returns success for known skill', () => {
    registerSkill({ name: 'greet', description: 'Greets', commands: ['echo hi'] });
    const result = executeSkill('greet', ['world']);
    expect(result.success).toBe(true);
  });

  it('executeSkill returns failure for unknown skill', () => {
    const result = executeSkill('nonexistent', []);
    expect(result.success).toBe(false);
    expect(result.output).toContain('not found');
  });
});
