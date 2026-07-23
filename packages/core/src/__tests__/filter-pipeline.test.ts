import { describe, it, expect } from 'vitest';
import { checkComments, checkRules, checkGoalAlignment } from '../filter-pipeline.js';

describe('checkComments', () => {
  it('detects trailing comments', () => {
    const results = checkComments('const x = 1; // this is a comment');
    expect(results.some(r => r.rule === 'no-trailing-comment')).toBe(true);
  });

  it('passes clean code', () => {
    const results = checkComments('const x = 1;\nexport function add(a: number, b: number): number {\n  return a + b;\n}');
    expect(results).toEqual([]);
  });

  it('detects block comments', () => {
    const results = checkComments('/* block comment */\nconst x = 1;');
    expect(results.some(r => r.rule === 'no-block-comment')).toBe(true);
  });
});

describe('checkRules', () => {
  it('flags matching patterns', () => {
    const rules = [{ name: 'no-console', pattern: /console\.log/, message: 'No console.log', severity: 'error' as const }];
    const results = checkRules('console.log("hi")', rules);
    expect(results).toHaveLength(1);
    expect(results[0].passed).toBe(false);
  });

  it('passes clean code', () => {
    const rules = [{ name: 'no-console', pattern: /console\.log/, message: 'No console.log', severity: 'error' as const }];
    const results = checkRules('const x = 1', rules);
    expect(results).toEqual([]);
  });
});

describe('checkGoalAlignment', () => {
  it('reports addressed goals', () => {
    const goals = [{ id: '1', description: 'add auth', done: false }];
    const results = checkGoalAlignment('implement add auth feature', goals);
    expect(results[0].passed).toBe(true);
  });

  it('reports unaddressed goals', () => {
    const goals = [{ id: '1', description: 'add auth', done: false }];
    const results = checkGoalAlignment('implement logging', goals);
    expect(results[0].passed).toBe(false);
  });

  it('skips done goals', () => {
    const goals = [{ id: '1', description: 'add auth', done: true }];
    const results = checkGoalAlignment('anything', goals);
    expect(results).toEqual([]);
  });
});
