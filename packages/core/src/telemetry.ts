export type TelemetryEvent = 'task_created' | 'task_completed' | 'task_failed' | 'agent_dispatch' | 'error' | 'user_action';

export interface TelemetryRecord {
  event: TelemetryEvent;
  timestamp: number;
  duration?: number;
  metadata?: Record<string, unknown>;
}

export class Telemetry {
  private records: TelemetryRecord[] = [];
  private maxSize: number;

  constructor(maxSize = 1000) {
    this.maxSize = maxSize;
  }

  track(event: TelemetryEvent, metadata?: Record<string, unknown>, duration?: number): void {
    this.records.push({ event, timestamp: Date.now(), duration, metadata });
    if (this.records.length > this.maxSize) this.records.shift();
  }

  query(filter?: { event?: TelemetryEvent; since?: number }): TelemetryRecord[] {
    let result = this.records;
    if (filter?.event) result = result.filter(r => r.event === filter.event);
    if (filter?.since) result = result.filter(r => r.timestamp >= filter.since!);
    return [...result];
  }

  count(event: TelemetryEvent): number {
    return this.records.filter(r => r.event === event).length;
  }

  avgDuration(event: TelemetryEvent): number {
    const matching = this.records.filter(r => r.event === event && r.duration !== undefined);
    if (matching.length === 0) return 0;
    return matching.reduce((sum, r) => sum + (r.duration ?? 0), 0) / matching.length;
  }

  clear(): void {
    this.records = [];
  }
}
