/**
 * HECATE External Research Agent
 *
 * Provides web research capabilities using public APIs (no auth required).
 * HECATE can search the web, fetch page content, and synthesize findings
 * into structured research reports.
 *
 * @module
 */

// ── Types ───────────────────────────────────────────────────────────────────

export interface ResearchResult {
  query: string;
  summary: string;
  sources: ResearchSource[];
  timestamp: string;
}

export interface ResearchSource {
  title: string;
  url: string;
  snippet: string;
  relevance?: string;
}

export interface FetchResult {
  url: string;
  title: string;
  content: string;
  fetchedAt: string;
}

export interface ResearchError {
  query: string;
  error: string;
  timestamp: string;
}

// ── Configuration ───────────────────────────────────────────────────────────

const USER_AGENT = 'SEAP-HECATE/1.0 (+https://github.com/brain-orch/SEAP)';
const REQUEST_TIMEOUT_MS = 10_000;

// ── Core Functions ──────────────────────────────────────────────────────────

/**
 * Perform external research on a given query using public APIs.
 *
 * First attempts DuckDuckGo Instant Answer API. If that returns no results,
 * falls back to a Wikipedia summary lookup. Returns structured findings.
 *
 * @param query — The research topic or question to investigate.
 * @returns A ResearchResult with summary, sources, and timestamp.
 */
export async function research(query: string): Promise<ResearchResult> {
  if (!query || query.trim().length === 0) {
    return {
      query,
      summary: 'No query provided.',
      sources: [],
      timestamp: new Date().toISOString(),
    };
  }

  const trimmedQuery = query.trim();

  // Try DuckDuckGo Instant Answer API first
  try {
    const ddgResult = await searchDuckDuckGo(trimmedQuery);
    if (ddgResult && ddgResult.sources.length > 0) {
      return ddgResult;
    }
  } catch {
    // Fall through to Wikipedia fallback
  }

  // Fallback: Wikipedia summary
  try {
    const wikiResult = await searchWikipedia(trimmedQuery);
    if (wikiResult && wikiResult.sources.length > 0) {
      return wikiResult;
    }
  } catch {
    // Fall through to error response
  }

  return {
    query: trimmedQuery,
    summary: `No results found for "${trimmedQuery}". The query may be too specific or the topic may not be available through public APIs.`,
    sources: [],
    timestamp: new Date().toISOString(),
  };
}

/**
 * Fetch a URL and extract its text content.
 *
 * @param url — The URL to fetch.
 * @returns A FetchResult with title, content, and metadata.
 */
export async function fetchPage(url: string): Promise<FetchResult> {
  if (!url || url.trim().length === 0) {
    return {
      url,
      title: '',
      content: '',
      fetchedAt: new Date().toISOString(),
    };
  }

  const trimmedUrl = url.trim();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(trimmedUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html, text/plain, application/json, */*',
      },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const contentType = response.headers.get('content-type') || '';
    const text = await response.text();

    // Extract title from HTML if present
    let title = '';
    let content = text;

    if (contentType.includes('text/html')) {
      const titleMatch = text.match(/<title[^>]*>([^<]*)<\/title>/i);
      if (titleMatch) {
        title = titleMatch[1].trim();
      }
      // Strip HTML tags for content
      content = text
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 10_000); // Limit content length
    } else if (contentType.includes('application/json')) {
      // Pretty-print JSON content
      try {
        const parsed = JSON.parse(text);
        content = JSON.stringify(parsed, null, 2).slice(0, 10_000);
      } catch {
        content = text.slice(0, 10_000);
      }
      title = trimmedUrl;
    } else {
      content = text.slice(0, 10_000);
      title = trimmedUrl;
    }

    return {
      url: trimmedUrl,
      title,
      content,
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return {
      url: trimmedUrl,
      title: '',
      content: `Error fetching URL: ${errorMsg}`,
      fetchedAt: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Synthesize multiple research sources into a concise summary.
 *
 * @param results — Array of ResearchResult or FetchResult to summarize.
 * @returns A formatted summary string.
 */
export function synthesizeFindings(
  results: Array<ResearchResult | FetchResult>,
): string {
  if (results.length === 0) {
    return 'No research findings to synthesize.';
  }

  const parts: string[] = [`Research synthesis based on ${results.length} source(s):\n`];

  for (const result of results) {
    if ('query' in result) {
      // ResearchResult
      parts.push(`Topic: "${result.query}"`);
      parts.push(`Summary: ${result.summary}`);
      if (result.sources.length > 0) {
        parts.push(`Sources found: ${result.sources.length}`);
        for (const src of result.sources.slice(0, 3)) {
          parts.push(`  - ${src.title}: ${src.snippet}`);
        }
      }
    } else {
      // FetchResult
      parts.push(`Source: ${result.title || result.url}`);
      const preview = result.content.length > 200
        ? `${result.content.slice(0, 200)}...`
        : result.content;
      parts.push(`Content: ${preview}`);
    }
    parts.push('');
  }

  return parts.join('\n');
}

/**
 * Extract key terms and topics from research text.
 * Simple keyword extraction by filtering common stop words.
 *
 * @param text — The text to analyze.
 * @returns Array of extracted keywords (max 20).
 */
export function extractKeywords(text: string): string[] {
  const stopWords = new Set([
    'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to',
    'for', 'of', 'with', 'by', 'from', 'is', 'are', 'was', 'were',
    'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did',
    'will', 'would', 'could', 'should', 'may', 'might', 'shall',
    'can', 'need', 'dare', 'ought', 'used', 'this', 'that', 'these',
    'those', 'it', 'its', 'they', 'them', 'their', 'we', 'our',
    'you', 'your', 'he', 'she', 'him', 'her', 'his', 'not', 'no',
    'nor', 'so', 'if', 'then', 'than', 'too', 'very', 'just', 'about',
    'also', 'more', 'some', 'any', 'each', 'every', 'all', 'both',
    'few', 'most', 'other', 'into', 'over', 'such', 'only', 'own',
    'same', 'how', 'what', 'which', 'who', 'whom', 'where', 'when',
    'why', 'get', 'got', 'gotten', 'make', 'made', 'take', 'took',
    'taken', 'use', 'used', 'using', 'like', 'well', 'back', 'even',
    'still', 'already', 'yet', 'because', 'while', 'since', 'until',
    'during', 'before', 'after', 'above', 'below', 'between',
    'through', 'without', 'within', 'along', 'around', 'about',
    'across', 'against', 'among', 'upon', 'down', 'up', 'off',
  ]);

  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stopWords.has(w));

  const frequency = new Map<string, number>();
  for (const word of words) {
    frequency.set(word, (frequency.get(word) || 0) + 1);
  }

  return Array.from(frequency.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([word]) => word);
}

// ── API Helpers ─────────────────────────────────────────────────────────────

/**
 * Search DuckDuckGo Instant Answer API.
 * Returns `null` on failure so callers can fall through.
 */
async function searchDuckDuckGo(query: string): Promise<ResearchResult | null> {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT },
    });

    if (!response.ok) return null;

    const data = (await response.json()) as {
      AbstractText?: string;
      AbstractSource?: string;
      AbstractURL?: string;
      Heading?: string;
      RelatedTopics?: Array<{
        Text?: string;
        FirstURL?: string;
        Result?: string;
        Topics?: Array<{ Text?: string; FirstURL?: string }>;
      }>;
    };

    const sources: ResearchSource[] = [];

    // Extract abstract if available
    if (data.AbstractText) {
      sources.push({
        title: data.Heading || 'Abstract',
        url: data.AbstractURL || '',
        snippet: data.AbstractText.slice(0, 500),
        relevance: 'high',
      });
    }

    // Extract related topics
    if (data.RelatedTopics) {
      for (const topic of data.RelatedTopics) {
        // Handle nested topics (some DDG results have sub-topics)
        const topicsList = topic.Topics || [topic];
        for (const sub of topicsList) {
          if (sub.Text && sources.length < 8) {
            const snippet = sub.Text.replace(/<[^>]+>/g, '').slice(0, 300);
            sources.push({
              title: snippet.split(' - ')[0] || 'Related',
              url: sub.FirstURL || '',
              snippet,
              relevance: 'medium',
            });
          }
        }
      }
    }

    const summary = data.AbstractText
      ? data.AbstractText.slice(0, 1000)
      : `Found ${sources.length} related topics for "${query}".`;

    return {
      query,
      summary,
      sources,
      timestamp: new Date().toISOString(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Search Wikipedia API for a topic summary.
 */
async function searchWikipedia(query: string): Promise<ResearchResult | null> {
  // Try exact page match first
  const pageUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query.replace(/\s+/g, '_'))}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(pageUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT },
    });

    if (response.ok) {
      const data = (await response.json()) as {
        title?: string;
        extract?: string;
        content_urls?: { desktop?: { page?: string } };
      };

      if (data.extract) {
        const sources: ResearchSource[] = [
          {
            title: data.title || query,
            url: data.content_urls?.desktop?.page || '',
            snippet: data.extract.slice(0, 500),
            relevance: 'high',
          },
        ];

        return {
          query,
          summary: data.extract.slice(0, 1000),
          sources,
          timestamp: new Date().toISOString(),
        };
      }
    }

    // Try search as fallback
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=3&format=json`;
    const searchResponse = await fetch(searchUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT },
    });

    if (searchResponse.ok) {
      const searchData = (await searchResponse.json()) as [string, string[], string[], string[]];
      const [, titles, snippets, urls] = searchData;

      if (titles && titles.length > 0) {
        const sources: ResearchSource[] = titles.slice(0, 3).map((title, i) => ({
          title,
          url: urls[i] || '',
          snippet: snippets[i] || '',
          relevance: 'medium' as const,
        }));

        return {
          query,
          summary: `Found ${titles.length} Wikipedia articles about "${query}". Top result: ${titles[0]}`,
          sources,
          timestamp: new Date().toISOString(),
        };
      }
    }

    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}
