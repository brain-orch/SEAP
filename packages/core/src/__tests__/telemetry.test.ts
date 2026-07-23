import { describe, it, expect } from 'vitest';
import { Telemetry } from '../telemetry.js';

describe('Telemetry', () => {
  it('tracks and queries events', () => {
    const t = new Telemetry();
    t.track('task_created', { taskId: '1' });
    const results = t.query();
    expect(results).toHaveLength(1);
    expect(results[0].event).toBe('task_created');
  });

  it('filters by event type', () => {
    const t = new Telemetry();
    t.track('task_created');
    t.track('task_completed');
    expect(t.query({ event: 'task_created' })).toHaveLength(1);
  });

  it('counts events', () => {
    const t = new Telemetry();
    t.track('error');
    t.track('error');
    expect(t.count('error')).toBe(2);
  });

  it('calculates average duration', () => {
    const t = new Telemetry(100);
    t.track('task_completed', undefined, 100);
    t.track('task_completed', undefined, 200);
    expect(t.avgDuration('task_completed')).toBe(150);
  });

  it('clears all records', () => {
    const t = new Telemetry();
    t.track('task_created');
    t.clear();
    expect(t.query()).toHaveLength(0);
  });
});
