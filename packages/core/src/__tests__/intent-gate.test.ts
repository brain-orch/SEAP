import { describe, it, expect } from 'vitest';
import { classifyIntent } from '../intent-gate.js';

describe('classifyIntent', () => {
  it('detects fix intent', () => {
    const r = classifyIntent('There is a bug in the login page, it crashes when I submit');
    expect(r.category).toBe('fix');
    expect(r.confidence).toBeGreaterThan(0);
    expect(r.reasons.length).toBeGreaterThan(0);
  });

  it('detects fix intent from "not working"', () => {
    const r = classifyIntent('The build is not working after the last merge');
    expect(r.category).toBe('fix');
  });

  it('detects implementation intent', () => {
    const r = classifyIntent('Create a new authentication module with JWT support');
    expect(r.category).toBe('implementation');
    expect(r.confidence).toBeGreaterThan(0);
  });

  it('detects research intent', () => {
    const r = classifyIntent('Explain how the message bus works in SEAP');
    expect(r.category).toBe('research');
  });

  it('detects investigation intent', () => {
    const r = classifyIntent('Look into why the pipeline is stalling');
    expect(r.category).toBe('investigation');
  });

  it('detects refactor intent', () => {
    const r = classifyIntent('Refactor the agent-runtime module to reduce duplication');
    expect(r.category).toBe('refactor');
  });

  it('detects config intent', () => {
    const r = classifyIntent('Set up the CI/CD pipeline with GitHub Actions');
    expect(r.category).toBe('config');
  });

  it('returns clarify for ambiguous input', () => {
    const r = classifyIntent('Hello');
    expect(r.category).toBe('clarify');
    expect(r.confidence).toBe(0);
  });

  it('empty string returns clarify', () => {
    const r = classifyIntent('');
    expect(r.category).toBe('clarify');
  });
});
