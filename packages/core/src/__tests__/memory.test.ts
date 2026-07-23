import { describe, it, expect } from 'vitest';
import { MemorySystem } from '../memory.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function createMem() {
  const dir = mkdtempSync(join(tmpdir(), 'mem-test-'));
  return new MemorySystem(join(dir, 'test.jsonl'));
}

describe('MemorySystem', () => {
  it('saves and retrieves entries', () => {
    const mem = createMem();
    const saved = mem.save({ type: 'decision', scope: 'project', title: 'Use JWT', content: 'Switched from sessions', tags: ['auth'], project: 'seap' });
    expect(saved.id).toBeTruthy();
    expect(mem.getById(saved.id)?.title).toBe('Use JWT');
  });

  it('searches by keyword', () => {
    const mem = createMem();
    mem.save({ type: 'learning', scope: 'project', title: 'FTS5 syntax', content: 'Wrap terms in quotes', tags: ['fts5', 'search'], project: 'seap' });
    mem.save({ type: 'bugfix', scope: 'project', title: 'Fixed crash', content: 'Null pointer in parser', tags: ['crash'], project: 'seap' });
    const results = mem.search('FTS5 quotes');
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0].title).toContain('FTS5');
  });

  it('returns recent entries in order', () => {
    const mem = createMem();
    mem.save({ type: 'learning', scope: 'project', title: 'First', content: '', tags: [], project: 'seap' });
    mem.save({ type: 'decision', scope: 'project', title: 'Second', content: '', tags: [], project: 'seap' });
    const recent = mem.recent(2);
    expect(recent[0].title).toBe('Second');
  });

  it('filters by type', () => {
    const mem = createMem();
    mem.save({ type: 'bugfix', scope: 'project', title: 'Bug 1', content: '', tags: [], project: 'seap' });
    mem.save({ type: 'decision', scope: 'project', title: 'Dec 1', content: '', tags: [], project: 'seap' });
    mem.save({ type: 'bugfix', scope: 'project', title: 'Bug 2', content: '', tags: [], project: 'seap' });
    const bugs = mem.filterByType('bugfix');
    expect(bugs).toHaveLength(2);
  });

  it('search returns empty for no match', () => {
    const mem = createMem();
    mem.save({ type: 'learning', scope: 'project', title: 'Node.js', content: '', tags: [], project: 'seap' });
    expect(mem.search('zzzzzz')).toEqual([]);
  });
});
