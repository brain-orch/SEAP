/**
 * Tests for the HECATE External Research Agent (hecate-research.ts)
 *
 * Tests the research, fetchPage, synthesizeFindings, and extractKeywords
 * functions. Web-dependent tests use mocked fetch where possible.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  research,
  fetchPage,
  synthesizeFindings,
  extractKeywords,
  type ResearchResult,
  type FetchResult,
} from '../core/hecate-research.js';

// ── Mocks ───────────────────────────────────────────────────────────────────

function mockFetchWithHTML(title: string, body: string): void {
  const html = `<!DOCTYPE html><html><head><title>${title}</title></head><body>${body}</body></html>`;
  globalThis.fetch = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    statusText: 'OK',
    headers: new Headers({ 'content-type': 'text/html' }),
    text: vi.fn().mockResolvedValue(html),
    json: vi.fn().mockRejectedValue(new Error('Not JSON')),
  } as unknown as Response);
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe('HECATE External Research Agent', () => {
  describe('extractKeywords', () => {
    it('extracts meaningful keywords from text', () => {
      const text = 'The quick brown fox jumps over the lazy dog near the river bank';
      const keywords = extractKeywords(text);
      expect(keywords.length).toBeGreaterThan(0);
      expect(keywords).toContain('quick');
      expect(keywords).toContain('brown');
    });

    it('filters common stop words', () => {
      const text = 'the and or for with of a an in on at to is';
      const keywords = extractKeywords(text);
      // None of these should appear as keywords
      const filtered = keywords.filter((k) =>
        ['the', 'and', 'or', 'for', 'with'].includes(k),
      );
      expect(filtered).toHaveLength(0);
    });

    it('returns empty array for empty text', () => {
      expect(extractKeywords('')).toHaveLength(0);
    });

    it('returns max 20 keywords', () => {
      const text = Array.from({ length: 50 }, (_, i) => `word${i}`).join(' ');
      expect(extractKeywords(text).length).toBeLessThanOrEqual(20);
    });
  });

  describe('synthesizeFindings', () => {
    it('returns fallback message for empty results', () => {
      const result = synthesizeFindings([]);
      expect(result).toContain('No research findings');
    });

    it('formats ResearchResult entries', () => {
      const results: ResearchResult[] = [
        {
          query: 'test query',
          summary: 'A test summary',
          sources: [
            {
              title: 'Source 1',
              url: 'https://example.com',
              snippet: 'A snippet',
              relevance: 'high',
            },
          ],
          timestamp: new Date().toISOString(),
        },
      ];
      const output = synthesizeFindings(results);
      expect(output).toContain('test query');
      expect(output).toContain('A test summary');
      expect(output).toContain('Source 1');
    });

    it('formats FetchResult entries', () => {
      const results: FetchResult[] = [
        {
          url: 'https://example.com/page',
          title: 'Example Page',
          content: 'This is some example content for testing.',
          fetchedAt: new Date().toISOString(),
        },
      ];
      const output = synthesizeFindings(results);
      expect(output).toContain('Example Page');
      expect(output).toContain('example content');
    });
  });

  describe('research', () => {
    it('returns error for empty query', async () => {
      const result = await research('');
      expect(result.sources).toHaveLength(0);
      expect(result.summary).toBe('No query provided.');
    });

    it('returns error for whitespace-only query', async () => {
      const result = await research('   ');
      expect(result.sources).toHaveLength(0);
    });

    it('uses trimmed query', async () => {
      const result = await research('  hello world  ');
      expect(result.query).toBe('hello world');
    });

    it('returns empty results when APIs are unreachable', async () => {
      // Simulate network failure
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('Network error'));
      const result = await research('something unreachable');
      expect(result.sources).toHaveLength(0);
      expect(result.summary).toContain('No results found');
    });
  });

  describe('fetchPage', () => {
    beforeEach(() => {
      vi.restoreAllMocks();
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('returns empty for empty URL', async () => {
      const result = await fetchPage('');
      expect(result.content).toBe('');
      expect(result.title).toBe('');
    });

    it('fetches HTML and extracts title', async () => {
      mockFetchWithHTML('Test Page', '<p>Hello world</p>');
      const result = await fetchPage('https://example.com');
      expect(result.title).toBe('Test Page');
      expect(result.url).toBe('https://example.com');
    });

    it('strips HTML tags from content', async () => {
      mockFetchWithHTML('Page', '<div><p>Hello <b>world</b></p><script>alert("x")</script></div>');
      const result = await fetchPage('https://example.com');
      expect(result.content).not.toContain('<div>');
      expect(result.content).not.toContain('<script>');
    });

    it('handles HTTP errors gracefully', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        headers: new Headers(),
        text: vi.fn().mockResolvedValue(''),
        json: vi.fn().mockRejectedValue(new Error('Not JSON')),
      } as unknown as Response);
      const result = await fetchPage('https://example.com/notfound');
      expect(result.content).toContain('Error');
    });

    it('handles network errors gracefully', async () => {
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('Network error'));
      const result = await fetchPage('https://example.com');
      expect(result.content).toContain('Error fetching');
    });

    it('handles JSON content type', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: new Headers({ 'content-type': 'application/json' }),
        text: vi.fn().mockResolvedValue(JSON.stringify({ key: 'value', nested: { a: 1 } })),
        json: vi.fn().mockResolvedValue({ key: 'value', nested: { a: 1 } }),
      } as unknown as Response);
      const result = await fetchPage('https://api.example.com/data');
      expect(result.content).toContain('"key"');
      expect(result.content).toContain('"value"');
    });
  });
});
