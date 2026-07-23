export type BgTaskStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface BgTask<T = unknown> {
  id: string;
  status: BgTaskStatus;
  execute: () => Promise<T>;
  result?: T;
  error?: string;
  startedAt?: number;
  completedAt?: number;
}

export class BackgroundManager {
  private tasks = new Map<string, BgTask>();
  private concurrency: number;
  private running = 0;

  constructor(concurrency = 4) {
    this.concurrency = concurrency;
  }

  submit<T>(id: string, execute: () => Promise<T>): void {
    this.tasks.set(id, { id, status: 'pending', execute });
    this.drain();
  }

  getStatus(id: string): BgTaskStatus | undefined {
    return this.tasks.get(id)?.status;
  }

  getResult<T>(id: string): T | undefined {
    return this.tasks.get(id)?.result as T | undefined;
  }

  getError(id: string): string | undefined {
    return this.tasks.get(id)?.error;
  }

  allComplete(): boolean {
    return [...this.tasks.values()].every(t => t.status === 'completed' || t.status === 'failed');
  }

  pendingCount(): number {
    return [...this.tasks.values()].filter(t => t.status === 'pending').length;
  }

  clear(): void {
    this.tasks.clear();
  }

  private drain(): void {
    const pending = [...this.tasks.values()].filter(t => t.status === 'pending');
    while (this.running < this.concurrency && pending.length > 0) {
      const task = pending.shift()!;
      this.running++;
      task.status = 'running';
      task.startedAt = Date.now();
      task.execute()
        .then(r => { task.result = r; task.status = 'completed'; })
        .catch(e => { task.error = e instanceof Error ? e.message : String(e); task.status = 'failed'; })
        .finally(() => { this.running--; task.completedAt = Date.now(); this.drain(); });
    }
  }
}
