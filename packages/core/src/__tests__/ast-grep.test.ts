import { describe, it, expect } from 'vitest';
import { findPattern, replacePattern } from '../ast-grep.js';

describe('findPattern', () => {
  it('finds functions by name', () => {
    const results = findPattern('function hello() { return 1; }', { type: 'function', name: 'hello' });
    expect(results).toHaveLength(1);
    expect(results[0].text).toContain('hello');
  });

  it('finds classes by name', () => {
    const results = findPattern('class MyClass { }', { type: 'class', name: 'MyClass' });
    expect(results).toHaveLength(1);
  });

  it('finds imports', () => {
    const results = findPattern('import { z } from "zod";', { type: 'import' });
    expect(results).toHaveLength(1);
  });

  it('returns empty for no match', () => {
    const results = findPattern('const x = 1;', { type: 'function', name: 'foo' });
    expect(results).toEqual([]);
  });
});

describe('replacePattern', () => {
  it('replaces matched patterns', () => {
    const result = replacePattern(
      'function old() { return 1; }',
      { type: 'function', name: 'old' },
      () => 'function renamed() { return 1; }',
    );
    expect(result).toContain('renamed');
  });
});
