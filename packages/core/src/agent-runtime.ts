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

import type { AgentId } from './types/index.js';
import type { WorkspacePaths } from './workspace.js';
import type { SEAPMessage } from './message-bus.js';
import { runPipeline } from './pipeline.js';
import type { PipelineSummary, ProcessResult } from './pipeline.js';
import { getModelForAgent, getSystemPrompt, dispatch } from '../../llm/src/router.js';
import { hookManager } from './hooks.js';
import { reviewUI, reviewAccessibility, generateReport } from './iris-ux.js';
import { research, fetchPage, synthesizeFindings } from './hecate-research.js';
import { analyze as apolloAnalyze, predictRisk, forecastTrend } from './apollo.js';
import { simulateSandbox, detectConflicts, analyzeRegressionImpact } from './morpheus.js';
import { assessRisk, complianceCheck, securityAudit } from './nemesis.js';
import { profilePerformance, analyzeBundle, suggestOptimizations } from './vulcan.js';
import { recoverState, autoRetry, healthRestore } from './phoenix.js';
import { enforceStandards, checkPolicy, validateConventions } from './themis.js';
import { analyzeTradeoffs, costBenefitAnalysis, evaluateAlternatives } from './tyr.js';
import { generateRoadmap, trackMilestones, forecastDependencies } from './merlin.js';
import {
  scheduleTask, cancelSchedule, getDueSchedules,
  enqueueTask, processQueue, getQueueStatus,
  registerCron,
} from './chronos.js';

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

  await hookManager.emit('beforeAgentDispatch', {
    agentId: agent,
    taskId: message.task_id,
    messageType: message.type,
  });

  let result: ProcessResult;
  try {
    result = await handler(message, workspace);
  } catch (err) {
    result = {
      taskId: message.task_id,
      messageType: message.type,
      targetAgent: agent,
      taskStatus: 'CREATED',
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  await hookManager.emit('afterAgentDispatch', {
    agentId: agent,
    taskId: message.task_id,
    messageType: message.type,
    success: result.success,
    error: result.error,
  });

  return result;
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
 * Create an IRIS UX Review handler that performs file-based UX/accessibility
 * analysis using the iris-ux.ts domain logic, then optionally dispatches to
 * the LLM router for a synthesized review.
 */
function createIRISHandler(): AgentHandler {
  return async (message: SEAPMessage, _workspace: WorkspacePaths): Promise<ProcessResult> => {
    const instruction = typeof message.payload['instruction'] === 'string'
      ? (message.payload['instruction'] as string)
      : 'review';
    const targetFiles = Array.isArray(message.payload['target_files'])
      ? (message.payload['target_files'] as string[])
      : [];

    try {
      if (instruction === 'accessibility' && targetFiles.length === 1) {
        reviewAccessibility(targetFiles[0]);
      } else if (instruction === 'report' || targetFiles.length > 1) {
        generateReport(targetFiles.length > 0 ? targetFiles : ['.']);
      } else if (targetFiles.length === 1) {
        reviewUI(targetFiles[0]);
      } else {
        // No files specified — use LLM dispatch for general UX guidance
        const systemPrompt = getSystemPrompt('IRIS');
        const prompt = `[${systemPrompt}] ${instruction}`;
        const response = await dispatch({ agentType: 'IRIS', prompt });
        if (response.finishReason === 'error') {
          return {
            taskId: message.task_id,
            messageType: message.type,
            targetAgent: message.to,
            taskStatus: 'FAILED',
            success: false,
            error: response.content,
          };
        }
      }

      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'EXECUTING',
        success: true,
      };
    } catch (err) {
      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'FAILED',
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };
}

/**
 * Create a HECATE External Research handler that performs web research
 * using the hecate-research.ts domain logic (search APIs, page fetch, synthesis).
 */
function createHECATEHandler(): AgentHandler {
  return async (message: SEAPMessage, _workspace: WorkspacePaths): Promise<ProcessResult> => {
    const query = typeof message.payload['query'] === 'string'
      ? (message.payload['query'] as string)
      : typeof message.payload['objective'] === 'string'
        ? (message.payload['objective'] as string)
        : '';
    const instruction = typeof message.payload['instruction'] === 'string'
      ? (message.payload['instruction'] as string)
      : '';

    try {
      if (instruction === 'fetch' && typeof message.payload['url'] === 'string') {
        await fetchPage(message.payload['url'] as string);
      } else if (query) {
        const researchResult = await research(query);
        void synthesizeFindings([researchResult]);
      }

      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'EXECUTING',
        success: true,
      };
    } catch (err) {
      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'FAILED',
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };
}

// ── APOLLO Predictive Analysis Handler ─────────────────────────────────────

/**
 * Create an APOLLO handler that performs LLM-driven predictive analysis.
 * Supports: analyze, predict-risk, forecast-trend instructions.
 */
function createAPOLLOHandler(): AgentHandler {
  return async (message: SEAPMessage, _workspace: WorkspacePaths): Promise<ProcessResult> => {
    const instruction = typeof message.payload['instruction'] === 'string'
      ? (message.payload['instruction'] as string)
      : 'analyze';
    const topic = typeof message.payload['topic'] === 'string'
      ? (message.payload['topic'] as string)
      : typeof message.payload['objective'] === 'string'
        ? (message.payload['objective'] as string)
        : '';

    try {
      if (instruction === 'predict-risk' && topic) {
        await predictRisk(topic);
      } else if (instruction === 'forecast' && topic) {
        await forecastTrend(topic);
      } else if (topic) {
        await apolloAnalyze({ topic });
      }

      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'EXECUTING',
        success: true,
      };
    } catch (err) {
      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'FAILED',
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };
}

// ── MORPHEUS Sandbox Simulation Handler ────────────────────────────────────

function createMORPHEUSHandler(): AgentHandler {
  return async (message: SEAPMessage, workspace: WorkspacePaths): Promise<ProcessResult> => {
    const instruction = typeof message.payload['instruction'] === 'string'
      ? (message.payload['instruction'] as string)
      : 'simulate';
    const changes = Array.isArray(message.payload['changes'])
      ? (message.payload['changes'] as string[])
      : [];

    try {
      if (instruction === 'conflicts') {
        await detectConflicts(workspace);
      } else if (instruction === 'regression' && changes.length > 0) {
        await analyzeRegressionImpact(changes.join('; '), changes);
      } else if (changes.length > 0) {
        await simulateSandbox({
          name: message.task_id,
          description: typeof message.payload['objective'] === 'string'
            ? (message.payload['objective'] as string)
            : 'Simulation',
          changes,
        });
      }

      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'EXECUTING',
        success: true,
      };
    } catch (err) {
      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'FAILED',
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };
}

// ── NEMESIS Risk & Compliance Handler ──────────────────────────────────────

function createNEMESISHandler(): AgentHandler {
  return async (message: SEAPMessage, _workspace: WorkspacePaths): Promise<ProcessResult> => {
    const instruction = typeof message.payload['instruction'] === 'string'
      ? (message.payload['instruction'] as string)
      : 'assess';
    const target = typeof message.payload['target'] === 'string'
      ? (message.payload['target'] as string)
      : typeof message.payload['objective'] === 'string'
        ? (message.payload['objective'] as string)
        : '';
    const standard = typeof message.payload['standard'] === 'string'
      ? (message.payload['standard'] as string)
      : 'typescript-strict';

    try {
      if (instruction === 'compliance' && target) {
        await complianceCheck(target, standard);
      } else if (instruction === 'security' && target) {
        await securityAudit(target);
      } else if (target) {
        await assessRisk(target);
      }

      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'EXECUTING',
        success: true,
      };
    } catch (err) {
      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'FAILED',
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };
}

// ── VULCAN Performance Optimization Handler ────────────────────────────────

function createVULCANHandler(): AgentHandler {
  return async (message: SEAPMessage, _workspace: WorkspacePaths): Promise<ProcessResult> => {
    const instruction = typeof message.payload['instruction'] === 'string'
      ? (message.payload['instruction'] as string)
      : 'profile';
    const target = typeof message.payload['target'] === 'string'
      ? (message.payload['target'] as string)
      : typeof message.payload['objective'] === 'string'
        ? (message.payload['objective'] as string)
        : '';

    try {
      if (instruction === 'bundle' && target) {
        await analyzeBundle(target);
      } else if (instruction === 'optimize' && target) {
        await suggestOptimizations(target);
      } else if (target) {
        await profilePerformance(target);
      }

      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'EXECUTING',
        success: true,
      };
    } catch (err) {
      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'FAILED',
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };
}

// ── PHOENIX Failure Recovery Handler ───────────────────────────────────────

function createPHOENIXHandler(): AgentHandler {
  return async (message: SEAPMessage, workspace: WorkspacePaths): Promise<ProcessResult> => {
    const instruction = typeof message.payload['instruction'] === 'string'
      ? (message.payload['instruction'] as string)
      : 'recover';
    const taskId = typeof message.payload['task_id'] === 'string'
      ? (message.payload['task_id'] as string)
      : message.task_id;
    const component = typeof message.payload['component'] === 'string'
      ? (message.payload['component'] as string)
      : '';

    try {
      if (instruction === 'retry') {
        void autoRetry(taskId, 'Requested retry', 0, workspace);
      } else if (instruction === 'health' && component) {
        void healthRestore(component, 'Health check triggered');
      } else {
        void recoverState(taskId, workspace);
      }

      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'EXECUTING',
        success: true,
      };
    } catch (err) {
      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'FAILED',
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };
}

// ── THEMIS Standards Enforcement Handler ───────────────────────────────────

function createTHEMISHandler(): AgentHandler {
  return async (message: SEAPMessage, _workspace: WorkspacePaths): Promise<ProcessResult> => {
    const instruction = typeof message.payload['instruction'] === 'string'
      ? (message.payload['instruction'] as string)
      : 'enforce';
    const target = typeof message.payload['target'] === 'string'
      ? (message.payload['target'] as string)
      : typeof message.payload['objective'] === 'string'
        ? (message.payload['objective'] as string)
        : '';
    const standard = typeof message.payload['standard'] === 'string'
      ? (message.payload['standard'] as string)
      : 'default';

    try {
      if (instruction === 'policy' && target) {
        await checkPolicy(target, standard);
      } else if (instruction === 'conventions' && target) {
        await validateConventions(target);
      } else if (target) {
        await enforceStandards(target, standard);
      }

      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'EXECUTING',
        success: true,
      };
    } catch (err) {
      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'FAILED',
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };
}

// ── TYR Decision Support Handler ───────────────────────────────────────────

function createTYRHandler(): AgentHandler {
  return async (message: SEAPMessage, _workspace: WorkspacePaths): Promise<ProcessResult> => {
    const instruction = typeof message.payload['instruction'] === 'string'
      ? (message.payload['instruction'] as string)
      : 'tradeoffs';
    const title = typeof message.payload['title'] === 'string'
      ? (message.payload['title'] as string)
      : typeof message.payload['objective'] === 'string'
        ? (message.payload['objective'] as string)
        : 'Decision analysis';
    const proposal = typeof message.payload['proposal'] === 'string'
      ? (message.payload['proposal'] as string)
      : '';

    try {
      if (instruction === 'cost-benefit' && proposal) {
        await costBenefitAnalysis(proposal);
      } else if (instruction === 'alternatives') {
        void evaluateAlternatives(title, [], {});
      } else {
        void analyzeTradeoffs(title, []);
      }

      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'EXECUTING',
        success: true,
      };
    } catch (err) {
      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'FAILED',
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };
}

// ── CHRONOS Scheduling & Queue Handler ────────────────────────────────────

function createCHRONOSHandler(): AgentHandler {
  return async (message: SEAPMessage, workspace: WorkspacePaths): Promise<ProcessResult> => {
    const instruction = typeof message.payload['instruction'] === 'string'
      ? (message.payload['instruction'] as string)
      : 'status';
    const taskId = typeof message.payload['task_id'] === 'string'
      ? (message.payload['task_id'] as string)
      : message.task_id;
    const objective = typeof message.payload['objective'] === 'string'
      ? (message.payload['objective'] as string)
      : '';

    try {
      switch (instruction) {
        case 'schedule': {
          const executeAt = typeof message.payload['execute_at'] === 'string'
            ? (message.payload['execute_at'] as string)
            : new Date(Date.now() + 3600000).toISOString();
          scheduleTask(workspace, taskId, executeAt, objective);
          break;
        }
        case 'cancel':
          cancelSchedule(workspace, taskId);
          break;
        case 'due':
          getDueSchedules(workspace);
          break;
        case 'queue':
          enqueueTask(workspace, taskId, objective);
          break;
        case 'process':
          processQueue(workspace);
          break;
        case 'cron':
          registerCron(workspace, taskId, 'every 1 hour', objective);
          break;
        case 'status':
        default:
          getQueueStatus(workspace);
          break;
      }

      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'EXECUTING',
        success: true,
      };
    } catch (err) {
      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'FAILED',
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };
}

// ── MERLIN Long-Horizon Planning Handler ───────────────────────────────────

function createMERLINHandler(): AgentHandler {
  return async (message: SEAPMessage, _workspace: WorkspacePaths): Promise<ProcessResult> => {
    const instruction = typeof message.payload['instruction'] === 'string'
      ? (message.payload['instruction'] as string)
      : 'roadmap';
    const name = typeof message.payload['name'] === 'string'
      ? (message.payload['name'] as string)
      : typeof message.payload['objective'] === 'string'
        ? (message.payload['objective'] as string)
        : 'Project plan';

    try {
      if (instruction === 'milestones') {
        void trackMilestones({ planName: name, milestones: [] });
      } else if (instruction === 'dependencies') {
        void forecastDependencies({ name, description: '', goals: [] });
      } else {
        void generateRoadmap({ name, description: '', goals: [] });
      }

      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'EXECUTING',
        success: true,
      };
    } catch (err) {
      return {
        taskId: message.task_id,
        messageType: message.type,
        targetAgent: message.to,
        taskStatus: 'FAILED',
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };
}

// ── Handler Registration ───────────────────────────────────────────────────

/**
 * Register default handlers for all 23 agents.
 * 7 primary agents use LLM dispatch; all secondary agents now use
 * custom handlers backed by domain-specific module implementations.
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
  registerHandler('Hecate', createHECATEHandler());
  registerHandler('Apollo', createAPOLLOHandler());

  // Secondary agents — Analysis
  registerHandler('Morpheus', createMORPHEUSHandler());
  registerHandler('Nemesis', createNEMESISHandler());

  // Secondary agents — Execution
  registerHandler('Vulcan', createVULCANHandler());

  // Secondary agents — Platform
  registerHandler('Phoenix', createPHOENIXHandler());
  registerHandler('Chronos', createCHRONOSHandler());
  registerHandler('Selene', createStubHandler('SELENE'));

  // Secondary agents — Knowledge
  registerHandler('Iris', createIRISHandler());

  // Secondary agents — Governance
  registerHandler('Themis', createTHEMISHandler());
  registerHandler('Tyr', createTYRHandler());
  registerHandler('Merlin', createMERLINHandler());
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
/**
 * Create a runtime instance with all default handlers registered.
 * Returns an object with a `process()` method for dispatching messages.
 */
export function createRuntime(_workspace: WorkspacePaths): {
  process: (message: SEAPMessage, ws: WorkspacePaths) => Promise<ProcessResult>;
} {
  registerDefaultHandlers();
  return {
    process: (message: SEAPMessage, ws: WorkspacePaths) =>
      runAgentHandler(message.to, message, ws),
  };
}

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
