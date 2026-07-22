/**
 * SEAP Agent Runtime
 *
 * Provides the processAll entry point that runs the full processing pipeline
 * and returns a ProcessReport. Used by process-cycle.ts to integrate with
 * the watchdog.
 *
 * Also provides the handler registry for AI-powered agent handlers that
 * call llmRouter.dispatch() for each of the 7 primary agents.
 */

import type { AgentId } from '../types/index.js';
import type { WorkspacePaths } from './workspace.js';
import type { SEAPMessage } from './message-bus.js';
import { runPipeline } from './pipeline.js';
import type { PipelineSummary, ProcessResult } from './pipeline.js';
import { getModelForAgent, getSystemPrompt, dispatch } from './llm-router.js';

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

/** Handler function signature for AI-powered agent processing. */
export type AgentHandler = (
  message: SEAPMessage,
  workspace: WorkspacePaths,
) => Promise<ProcessResult>;

// ── Handler Registry ──────────────────────────────────────────────────────

/** In-memory registry mapping AgentId → handler function. */
const handlerRegistry = new Map<AgentId, AgentHandler>();

/**
 * Register an AI handler for a specific agent.
 *
 * @param agent — The AgentId to register a handler for.
 * @param handler — The handler function to call when this agent processes a message.
 */
export function registerHandler(agent: AgentId, handler: AgentHandler): void {
  handlerRegistry.set(agent, handler);
}

/**
 * Retrieve the registered handler for a specific agent.
 *
 * @param agent — The AgentId to look up.
 * @returns The handler function, or undefined if none registered.
 */
export function getHandler(agent: AgentId): AgentHandler | undefined {
  return handlerRegistry.get(agent);
}

/**
 * Run the registered handler for a specific agent.
 *
 * If no handler is registered for the agent, returns an error result.
 * If the handler throws, catches and returns an error result.
 *
 * @param agent — The AgentId to run the handler for.
 * @param message — The SEAPMessage to process.
 * @param workspace — Workspace paths.
 * @returns ProcessResult with success/error status.
 */
export async function runAgentHandler(
  agent: AgentId,
  message: SEAPMessage,
  workspace: WorkspacePaths,
): Promise<ProcessResult> {
  const handler = handlerRegistry.get(agent);
  if (!handler) {
    return {
      taskId: message.task_id,
      messageType: message.type,
      targetAgent: agent,
      taskStatus: 'CREATED',
      success: false,
      error: `No handler registered for agent: ${agent}`,
    };
  }

  try {
    return await handler(message, workspace);
  } catch (err) {
    return {
      taskId: message.task_id,
      messageType: message.type,
      targetAgent: agent,
      taskStatus: 'CREATED',
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// ── Agent Handlers ────────────────────────────────────────────────────────

/**
 * Create a standard agent handler that calls llmRouter.dispatch().
 *
 * @param agentType — The agent type string for LLM routing (e.g., 'CYCLOPS').
 * @param defaultStatus — The task status to return on success.
 * @returns An AgentHandler function.
 */
function createAgentHandler(
  agentType: string,
  defaultStatus: ProcessResult['taskStatus'],
): AgentHandler {
  return async (message: SEAPMessage, _workspace: WorkspacePaths): Promise<ProcessResult> => {
    void getModelForAgent(agentType);
    const systemPrompt = getSystemPrompt(agentType);

    // Build prompt from message payload
    const objective = typeof message.payload['objective'] === 'string'
      ? (message.payload['objective'] as string)
      : 'No objective specified';
    const prompt = `[${systemPrompt}] ${objective}`;

    const response = await dispatch({
      agentType,
      prompt,
    });

    const success = response.finishReason !== 'error';

    return {
      taskId: message.task_id,
      messageType: message.type,
      targetAgent: message.to,
      taskStatus: success ? defaultStatus : 'FAILED',
      success,
      ...(success ? {} : { error: response.content }),
    };
  };
}

/**
 * Create a stub handler that acknowledges the message and returns success.
 * Used for secondary agents that don't yet have full AI implementations.
 */
function createStubHandler(agentType: string): AgentHandler {
  return async (message: SEAPMessage, _workspace: WorkspacePaths): Promise<ProcessResult> => {
    console.log(`[${agentType}] Stub handler acknowledged task ${message.task_id}`);
    return {
      taskId: message.task_id,
      messageType: message.type,
      targetAgent: message.to,
      taskStatus: 'EXECUTING',
      success: true,
    };
  };
}

/**
 * Register default handlers for all 21 agents.
 * 7 primary agents use LLM dispatch; 10 new secondary agents use stub handlers.
 * JANUS/MIMIR/ECHO/HERMES have separate module implementations.
 */
export function registerDefaultHandlers(): void {
  // Governance layer
  registerHandler('Odin', createAgentHandler('ODIN', 'EXECUTING'));

  // Intelligence layer
  registerHandler('Heimdall', createAgentHandler('HEIMDALL', 'EXECUTING'));

  // Analysis layer
  registerHandler('Cerberus', createAgentHandler('CERBERUS', 'EXECUTING'));
  registerHandler('Daedalus', createAgentHandler('DAEDALUS', 'EXECUTING'));

  // Execution layer
  registerHandler('Cyclops', createAgentHandler('CYCLOPS', 'EXECUTING'));
  registerHandler('Talos', createAgentHandler('TALOS', 'EXECUTING'));
  registerHandler('Griffin', createAgentHandler('GRIFFIN', 'EXECUTING'));

  // Secondary agents — Intelligence
  registerHandler('Hecate', createStubHandler('HECATE'));
  registerHandler('Apollo', createStubHandler('APOLLO'));

  // Secondary agents — Analysis
  registerHandler('Morpheus', createStubHandler('MORPHEUS'));
  registerHandler('Nemesis', createStubHandler('NEMESIS'));

  // Secondary agents — Execution
  registerHandler('Vulcan', createStubHandler('VULCAN'));

  // Secondary agents — Platform
  registerHandler('Phoenix', createStubHandler('PHOENIX'));

  // Secondary agents — Knowledge
  registerHandler('Iris', createStubHandler('IRIS'));

  // Secondary agents — Governance
  registerHandler('Themis', createStubHandler('THEMIS'));
  registerHandler('Tyr', createStubHandler('TYR'));
  registerHandler('Merlin', createStubHandler('MERLIN'));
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
export async function processAll(workspace: WorkspacePaths): Promise<ProcessReport> {
  const startedAt = new Date().toISOString();
  const pipeline = await runPipeline(workspace);
  const completedAt = new Date().toISOString();

  return {
    startedAt,
    completedAt,
    pipeline,
    totalProcessed: pipeline.processed,
    totalErrors: pipeline.errors,
  };
}
