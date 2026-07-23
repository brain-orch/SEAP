import { describe, it, expect, vi } from 'vitest';
import { BackgroundManager } from '../background-manager.js';

describe('BackgroundManager', () => {
  it('submits and completes a task', async () => {
    const mgr = new BackgroundManager(1);
    mgr.submit('t1', async () => 'hello');
    await vi.waitFor(() => expect(mgr.getStatus('t1')).toBe('completed'));
    expect(mgr.getResult<string>('t1')).toBe('hello');
  });

  it('captures errors', async () => {
    const mgr = new BackgroundManager(1);
    mgr.submit('t1', async () => { throw new Error('oops'); });
    await vi.waitFor(() => expect(mgr.getStatus('t1')).toBe('failed'));
    expect(mgr.getError('t1')).toContain('oops');
  });

  it('respects concurrency limit', async () => {
    const mgr = new BackgroundManager(2);
    let concurrent = 0;
    let maxConcurrent = 0;
    const makeTask = (id: string, ms: number) => async () => {
      concurrent++;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      await new Promise(r => setTimeout(r, ms));
      concurrent--;
      return id;
    };
    mgr.submit('a', makeTask('a', 50));
    mgr.submit('b', makeTask('b', 50));
    mgr.submit('c', makeTask('c', 50));
    await vi.waitFor(() => expect(mgr.allComplete()).toBe(true));
    expect(maxConcurrent).toBeLessThanOrEqual(2);
  });

  it('reports pending count', () => {
    const mgr = new BackgroundManager(1);
    expect(mgr.pendingCount()).toBe(0);
    mgr.submit('a', async () => 'a');
    mgr.submit('b', async () => 'b');
    expect(mgr.pendingCount()).toBe(1);
  });

  it('clear removes all tasks', () => {
    const mgr = new BackgroundManager(1);
    mgr.submit('a', async () => 'a');
    mgr.clear();
    expect(mgr.getStatus('a')).toBeUndefined();
  });
});
