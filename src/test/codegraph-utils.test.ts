import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {
  SKIP_DIRS,
  stripExtension,
  sha256,
  readJsonFile,
  collectSourceFiles,
} from '../core/codegraph-utils.js';

describe('codegraph-utils', () => {
  describe('SKIP_DIRS', () => {
    it('contains node_modules, dist, .SEAP, .git', () => {
      expect(SKIP_DIRS.has('node_modules')).toBe(true);
      expect(SKIP_DIRS.has('dist')).toBe(true);
      expect(SKIP_DIRS.has('.SEAP')).toBe(true);
      expect(SKIP_DIRS.has('.git')).toBe(true);
    });
  });

  describe('stripExtension', () => {
    it('strips .ts extension', () => {
      expect(stripExtension('foo.ts')).toBe('foo');
    });

    it('strips .tsx extension', () => {
      expect(stripExtension('bar.tsx')).toBe('bar');
    });

    it('leaves path without extension unchanged', () => {
      expect(stripExtension('baz')).toBe('baz');
    });

    it('strips extension from path with directory', () => {
      expect(stripExtension('src/utils/helper.ts')).toBe('src/utils/helper');
    });

    it('only strips final .ts extension from .d.ts', () => {
      expect(stripExtension('types.d.ts')).toBe('types.d');
    });
  });

  describe('sha256', () => {
    it('returns a 64-character hex string', () => {
      const hash = sha256('hello');
      expect(hash).toHaveLength(64);
      expect(/^[a-f0-9]+$/.test(hash)).toBe(true);
    });

    it('is deterministic', () => {
      expect(sha256('test')).toBe(sha256('test'));
    });

    it('produces different hashes for different inputs', () => {
      expect(sha256('abc')).not.toBe(sha256('xyz'));
    });

    it('handles empty string', () => {
      const hash = sha256('');
      expect(hash).toHaveLength(64);
    });
  });

  describe('readJsonFile', () => {
    it('returns parsed content for valid JSON files', () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'utils-test-'));
      const filePath = path.join(tmp, 'test.json');
      fs.writeFileSync(filePath, JSON.stringify({ a: 1, b: [2, 3] }), 'utf-8');
      const result = readJsonFile<{ a: number; b: number[] }>(filePath);
      expect(result).toEqual({ a: 1, b: [2, 3] });
      fs.rmSync(tmp, { recursive: true, force: true });
    });

    it('returns undefined for non-existent file', () => {
      const result = readJsonFile('/nonexistent/path.json');
      expect(result).toBeUndefined();
    });

    it('returns undefined for malformed JSON', () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'utils-test-'));
      const filePath = path.join(tmp, 'bad.json');
      fs.writeFileSync(filePath, '{ invalid json }', 'utf-8');
      const result = readJsonFile(filePath);
      expect(result).toBeUndefined();
      fs.rmSync(tmp, { recursive: true, force: true });
    });
  });

  describe('collectSourceFiles', () => {
    it('collects .ts and .tsx files recursively', () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'utils-test-'));
      fs.mkdirSync(path.join(tmp, 'sub'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'a.ts'), '');
      fs.writeFileSync(path.join(tmp, 'b.tsx'), '');
      fs.writeFileSync(path.join(tmp, 'c.js'), ''); // not collected
      fs.writeFileSync(path.join(tmp, 'sub', 'd.ts'), '');

      const files: string[] = [];
      collectSourceFiles(tmp, files);
      const basenames = files.map((f) => path.basename(f)).sort();
      expect(basenames).toEqual(['a.ts', 'b.tsx', 'd.ts']);
      fs.rmSync(tmp, { recursive: true, force: true });
    });

    it('skips directories in SKIP_DIRS', () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'utils-test-'));
      fs.mkdirSync(path.join(tmp, 'node_modules', 'pkg'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'node_modules', 'pkg', 'index.ts'), '');

      const files: string[] = [];
      collectSourceFiles(tmp, files);
      expect(files).toHaveLength(0);
      fs.rmSync(tmp, { recursive: true, force: true });
    });

    it('returns empty for non-existent directory', () => {
      const files: string[] = [];
      collectSourceFiles('/nonexistent/dir', files);
      expect(files).toHaveLength(0);
    });
  });
});
