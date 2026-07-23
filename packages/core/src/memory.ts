import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';

export type MemoryType = 'decision' | 'bugfix' | 'pattern' | 'learning' | 'config';
export type MemoryScope = 'project' | 'personal';

export interface MemoryEntry {
  id: string;
  type: MemoryType;
  scope: MemoryScope;
  title: string;
  content: string;
  tags: string[];
  createdAt: number;
  project?: string;
}

interface SearchIndexEntry {
  id: string;
  tokens: string[];
}

export class MemorySystem {
  private entries: MemoryEntry[] = [];
  private index: SearchIndexEntry[] = [];
  private dbPath: string;

  constructor(dbPath?: string) {
    this.dbPath = dbPath ?? path.join(process.cwd(), '.SEAP', 'memory.jsonl');
    this.load();
  }

  save(entry: Omit<MemoryEntry, 'id' | 'createdAt'>): MemoryEntry {
    const full: MemoryEntry = { ...entry, id: randomUUID(), createdAt: Date.now() };
    this.entries.push(full);
    this.indexEntry(full);
    this.appendToFile(full);
    return full;
  }

  search(query: string, limit = 10): MemoryEntry[] {
    const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return [];
    const scored = this.index
      .map(entry => {
        const matchCount = tokens.filter(t => entry.tokens.some(idx => idx.includes(t))).length;
        return { id: entry.id, score: matchCount / tokens.length };
      })
      .filter(e => e.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
    return scored.map(s => this.entries.find(e => e.id === s.id)!).filter(Boolean);
  }

  getById(id: string): MemoryEntry | undefined {
    return this.entries.find(e => e.id === id);
  }

  recent(limit = 10): MemoryEntry[] {
    return this.entries
      .map((entry, index) => ({ entry, index }))
      .sort((a, b) => b.entry.createdAt - a.entry.createdAt || b.index - a.index)
      .slice(0, limit)
      .map(({ entry }) => entry);
  }

  filterByType(type: MemoryType): MemoryEntry[] {
    return this.entries.filter(e => e.type === type);
  }

  private indexEntry(entry: MemoryEntry): void {
    const text = `${entry.title} ${entry.content} ${entry.tags.join(' ')} ${entry.project ?? ''}`;
    const tokens = [...new Set(text.toLowerCase().split(/\s+/).filter(Boolean))];
    this.index.push({ id: entry.id, tokens });
  }

  private appendToFile(entry: MemoryEntry): void {
    try {
      const dir = path.dirname(this.dbPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(this.dbPath, JSON.stringify(entry) + '\n', 'utf-8');
    } catch { /* silent */ }
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.dbPath)) return;
      const data = fs.readFileSync(this.dbPath, 'utf-8').trim();
      if (!data) return;
      for (const line of data.split('\n')) {
        try {
          const entry = JSON.parse(line) as MemoryEntry;
          this.entries.push(entry);
          this.indexEntry(entry);
        } catch { /* skip malformed lines */ }
      }
    } catch { /* silent */ }
  }
}
