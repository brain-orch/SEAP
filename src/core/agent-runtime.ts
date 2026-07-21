/**
 * SEAP Agent Runtime
 *
 * Provides the processAll entry point that runs the full processing pipeline
 * and returns a ProcessReport. Used by process-cycle.ts to integrate with
 * the watchdog.
 */

import type { WorkspacePaths } from './workspace.js';
import { runPipeline } from './pipeline.js';
import type { PipelineSummary } from './pipeline.js';

// ── Types ─────────────────────────────────────────────────────────────────

/** Report produced by running the full agent processing pipeline. */
export interface ProcessReport {
  /** ISO timestamp when processing started. */
  startedAt: string;
  /** ISO timestamp when processing completed. */
  completedAt: string;
  /** Pipeline summary from runPipeline. */
  pipeline: PipelineSummary;
  /** Total tasks processed across the pipeline. */
  totalProcessed: number;
  /** Total errors encountered. */
  totalErrors: number;
}

// ── Core Functions ────────────────────────────────────────────────────────

/**
 * Run the full agent processing pipeline against the workspace.
 *
 * Executes runPipeline (which scans the outbox, processes messages,
 * creates/transitions tasks, and sends routing messages) and wraps
 * the result in a ProcessReport with timestamps.
 *
 * @param workspace — Workspace paths (must have outbox/ directory).
 * @returns ProcessReport with pipeline summary and timing.
 */
export function processAll(workspace: WorkspacePaths): ProcessReport {
  const startedAt = new Date().toISOString();
  const pipeline = runPipeline(workspace);
  const completedAt = new Date().toISOString();

  return {
    startedAt,
    completedAt,
    pipeline,
    totalProcessed: pipeline.processed,
    totalErrors: pipeline.errors,
  };
}
