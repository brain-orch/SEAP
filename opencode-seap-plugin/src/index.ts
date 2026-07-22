#!/usr/bin/env node
/**
 * OpenCode SEAP Plugin — MCP Server
 *
 * Exposes SEAP core tools as MCP (Model Context Protocol) tools.
 * This allows AI agents to interact with the SEAP workspace through
 * the standardized MCP interface.
 *
 * Tools:
 *   - seap_init: Initialize .SEAP workspace
 *   - seap_task_create: Create a new task
 *   - seap_task_status: Check task status
 *   - seap_task_approve: Approve pending task
 *   - seap_task_reject: Reject task
 *   - seap_codegraph_scan: Run codegraph scan
 *   - seap_codegraph_find: Search symbols
 *   - seap_codegraph_deps: Show dependencies
 *   - seap_codegraph_impact: Impact analysis
 *   - seap_health: Health check
 *   - seap_stats: System metrics
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio';
import * as z from 'zod/v4';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { pathToFileURL } from 'node:url';

// ── SEAP Core Type Imports (for type annotations only) ───────────────────

import type { WorkspacePaths } from '../../src/core/workspace.js';
import type { PlanObject, Task } from '../../src/core/task-lifecycle.js';
import type { SearchResult } from '../../src/core/codegraph-search.js';

// ── Workspace Resolution ─────────────────────────────────────────────────

/**
 * Resolve workspace path from arguments or current directory.
 * Looks for .SEAP/ directory in the given path or its parents.
 */
function resolveWorkspacePath(inputPath?: string): string {
  const startPath = inputPath ?? process.cwd();
  let current = path.resolve(startPath);

  // Walk up directory tree looking for .SEAP/
  for (let i = 0; i < 10; i++) {
    const seapDir = path.join(current, '.SEAP');
    if (fs.existsSync(seapDir) && fs.statSync(seapDir).isDirectory()) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  // If not found, return the start path (init will create it)
  return startPath;
}

/**
 * Get workspace paths for the resolved workspace.
 */
function getWorkspace(inputPath?: string): WorkspacePaths {
  const root = resolveWorkspacePath(inputPath);
  const seapDir = path.join(root, '.SEAP');

  if (!fs.existsSync(seapDir)) {
    throw new Error(`No .SEAP workspace found. Run seap_init first.`);
  }

  // Build workspace paths manually (same structure as initWorkspace)
  return {
    root: seapDir,
    agentCards: path.join(seapDir, 'agent-cards'),
    inbox: path.join(seapDir, 'inbox'),
    inboxProcessed: path.join(seapDir, 'inbox', 'processed'),
    outbox: path.join(seapDir, 'outbox'),
    eventQueue: path.join(seapDir, 'event-queue'),
    tasks: path.join(seapDir, 'tasks'),
    plans: path.join(seapDir, 'plans'),
    evidence: path.join(seapDir, 'evidence'),
    codegraph: path.join(seapDir, 'codegraph'),
    codegraphSymbols: path.join(seapDir, 'codegraph', 'symbols'),
    codegraphDeps: path.join(seapDir, 'codegraph', 'deps'),
    codegraphCallGraph: path.join(seapDir, 'codegraph', 'callgraph'),
    codegraphRefs: path.join(seapDir, 'codegraph', 'refs'),
  };
}

// ── SEAP Core Module Loader ──────────────────────────────────────────────

const SEAP_CORE_PATH = path.resolve(import.meta.dirname, '../../src/core');

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
async function loadSeapCore() {
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
  const coreImport = (mod: string) =>
    import(pathToFileURL(path.join(SEAP_CORE_PATH, mod)).href);

  const [
    workspaceMod,
    taskLifecycleMod,
    hitlGateMod,
    seleneMod,
    codegraphScannerMod,
    codegraphSearchMod,
    codegraphDepsMod,
    codegraphImpactMod,
    codegraphCallgraphMod,
    codegraphRefsMod,
    agentRegistryMod,
  ] = await Promise.all([
    coreImport('workspace.js'),
    coreImport('task-lifecycle.js'),
    coreImport('hitl-gate.js'),
    coreImport('selene.js'),
    coreImport('codegraph-scanner.js'),
    coreImport('codegraph-search.js'),
    coreImport('codegraph-deps.js'),
    coreImport('codegraph-impact.js'),
    coreImport('codegraph-callgraph.js'),
    coreImport('codegraph-refs.js'),
    coreImport('agent-registry.js'),
  ]);

  return {
    initWorkspace: workspaceMod.initWorkspace,
    createTask: taskLifecycleMod.createTask,
    saveTask: taskLifecycleMod.saveTask,
    loadTask: taskLifecycleMod.loadTask,
    approveTask: hitlGateMod.approveTask,
    rejectTask: hitlGateMod.rejectTask,
    checkHealth: seleneMod.checkHealth,
    collectMetrics: seleneMod.collectMetrics,
    scanProject: codegraphScannerMod.scanProject,
    searchSymbols: codegraphSearchMod.searchSymbols,
    buildProjectDeps: codegraphDepsMod.buildProjectDeps,
    buildFileDeps: codegraphDepsMod.buildFileDeps,
    analyzeFileImpact: codegraphImpactMod.analyzeFileImpact,
    buildProjectCallGraph: codegraphCallgraphMod.buildProjectCallGraph,
    buildProjectRefs: codegraphRefsMod.buildProjectRefs,
    initRegistry: agentRegistryMod.initRegistry,
  };
}

// ── MCP Server Setup ─────────────────────────────────────────────────────

const server = new McpServer({
  name: 'opencode-seap-plugin',
  version: '1.0.0',
});

// ── Tool Definitions ─────────────────────────────────────────────────────

let seap: Awaited<ReturnType<typeof loadSeapCore>>;

// 1. seap_init — Initialize workspace
server.registerTool(
  'seap_init',
  {
    description: 'Initialize a .SEAP workspace in the specified directory. Creates the canonical directory structure and agent registry.',
    inputSchema: z.object({
      path: z.string().optional().describe('Directory path where .SEAP/ will be created (default: current directory)'),
    }),
  },
  async ({ path: inputPath }: { path?: string }) => {
    try {
      const root = inputPath ?? process.cwd();
      const paths = seap.initWorkspace(root);
      seap.initRegistry(paths);

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            success: true,
            workspaceRoot: paths.root,
            message: 'Workspace initialized successfully',
            directories: Object.keys(paths),
          }, null, 2),
        }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: 'text' as const, text: `Error initializing workspace: ${message}` }],
        isError: true,
      };
    }
  }
);

// 2. seap_task_create — Create task
server.registerTool(
  'seap_task_create',
  {
    description: 'Create a new task in the SEAP workspace from a plan object.',
    inputSchema: z.object({
      session_id: z.string().optional().describe('Session ID for the plan (auto-generated if not provided)'),
      objective: z.string().describe('Task objective description'),
      target_files: z.array(z.string()).optional().describe('List of target files for the task'),
      required_agents: z.array(z.string()).optional().describe('List of required agent IDs'),
      workspace_path: z.string().optional().describe('Workspace root path (default: auto-detect)'),
    }),
  },
  async (args: { session_id?: string; objective: string; target_files?: string[]; required_agents?: string[]; workspace_path?: string }) => {
    try {
      const workspace = getWorkspace(args.workspace_path);
      const plan: PlanObject = {
        session_id: args.session_id ?? `PLAN-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        status: 'DRAFT',
        objective: args.objective,
        target_files: args.target_files ?? [],
        required_agents: (args.required_agents ?? []) as PlanObject['required_agents'],
      };

      const task = seap.createTask(plan);
      seap.saveTask(workspace, task);

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            success: true,
            taskId: task.id,
            status: task.status,
            objective: plan.objective,
            message: 'Task created successfully',
          }, null, 2),
        }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: 'text' as const, text: `Error creating task: ${message}` }],
        isError: true,
      };
    }
  }
);

// 3. seap_task_status — Check task status
server.registerTool(
  'seap_task_status',
  {
    description: 'Check the status and history of a specific task.',
    inputSchema: z.object({
      task_id: z.string().describe('Task ID to check'),
      workspace_path: z.string().optional().describe('Workspace root path (default: auto-detect)'),
    }),
  },
  async (args: { task_id: string; workspace_path?: string }) => {
    try {
      const workspace = getWorkspace(args.workspace_path);
      const task: Task | null = seap.loadTask(workspace, args.task_id);

      if (!task) {
        return {
          content: [{ type: 'text' as const, text: `Task not found: ${args.task_id}` }],
          isError: true,
        };
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            taskId: task.id,
            status: task.status,
            objective: task.plan.objective,
            createdAt: task.createdAt,
            updatedAt: task.updatedAt,
            iteration: task.state.iteration_count,
            history: task.history.map(h => ({
              from: h.fromStatus ?? '(initial)',
              to: h.toStatus,
              reason: h.reason,
              timestamp: h.timestamp,
            })),
          }, null, 2),
        }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: 'text' as const, text: `Error checking task status: ${message}` }],
        isError: true,
      };
    }
  }
);

// 4. seap_task_approve — Approve pending task
server.registerTool(
  'seap_task_approve',
  {
    description: 'Approve a task at the WAITING_FOR_APPROVAL gate. Transitions task to EXECUTING status.',
    inputSchema: z.object({
      task_id: z.string().describe('Task ID to approve'),
      workspace_path: z.string().optional().describe('Workspace root path (default: auto-detect)'),
    }),
  },
  async (args: { task_id: string; workspace_path?: string }) => {
    try {
      const workspace = getWorkspace(args.workspace_path);
      const task = seap.approveTask(workspace, args.task_id);

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            success: true,
            taskId: task.id,
            status: task.status,
            planStatus: task.plan.status,
            message: 'Task approved and moved to EXECUTING',
          }, null, 2),
        }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: 'text' as const, text: `Error approving task: ${message}` }],
        isError: true,
      };
    }
  }
);

// 5. seap_task_reject — Reject task
server.registerTool(
  'seap_task_reject',
  {
    description: 'Reject a task at the WAITING_FOR_APPROVAL gate. Sends task back to PLANNING with feedback.',
    inputSchema: z.object({
      task_id: z.string().describe('Task ID to reject'),
      reason: z.string().describe('Rejection reason (required)'),
      feedback: z.string().optional().describe('Optional feedback for the planner'),
      workspace_path: z.string().optional().describe('Workspace root path (default: auto-detect)'),
    }),
  },
  async (args: { task_id: string; reason: string; feedback?: string; workspace_path?: string }) => {
    try {
      const workspace = getWorkspace(args.workspace_path);
      const task = seap.rejectTask(workspace, args.task_id, args.reason, args.feedback);

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            success: true,
            taskId: task.id,
            status: task.status,
            planStatus: task.plan.status,
            reason: args.reason,
            message: 'Task rejected and sent back to PLANNING',
          }, null, 2),
        }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: 'text' as const, text: `Error rejecting task: ${message}` }],
        isError: true,
      };
    }
  }
);

// 6. seap_codegraph_scan — Run codegraph scan
server.registerTool(
  'seap_codegraph_scan',
  {
    description: 'Run full codegraph pipeline: scan symbols, build dependencies, call graph, and references.',
    inputSchema: z.object({
      workspace_path: z.string().optional().describe('Workspace root path (default: auto-detect)'),
    }),
  },
  async (args: { workspace_path?: string }) => {
    try {
      const workspace = getWorkspace(args.workspace_path);

      const symCount = seap.scanProject(workspace);
      const depsCount = seap.buildProjectDeps(workspace);
      const callsCount = seap.buildProjectCallGraph(workspace);
      const refsCount = seap.buildProjectRefs(workspace);

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            success: true,
            symbols: symCount,
            dependencies: depsCount,
            callGraph: callsCount,
            references: refsCount,
            message: 'CodeGraph scan complete',
          }, null, 2),
        }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: 'text' as const, text: `Error running codegraph scan: ${message}` }],
        isError: true,
      };
    }
  }
);

// 7. seap_codegraph_find — Search symbols
server.registerTool(
  'seap_codegraph_find',
  {
    description: 'Search for symbols by name in the codegraph index.',
    inputSchema: z.object({
      query: z.string().describe('Search query (case-insensitive substring match)'),
      kind: z.enum(['function', 'class', 'interface', 'typeAlias', 'enum', 'variable']).optional().describe('Filter by symbol kind'),
      file_pattern: z.string().optional().describe('Filter by file path pattern'),
      exported_only: z.boolean().optional().describe('Only show exported symbols'),
      workspace_path: z.string().optional().describe('Workspace root path (default: auto-detect)'),
    }),
  },
  async (args: { query: string; kind?: string; file_pattern?: string; exported_only?: boolean; workspace_path?: string }) => {
    try {
      const workspace = getWorkspace(args.workspace_path);
      const results = seap.searchSymbols(workspace, args.query, {
        kind: args.kind as 'function' | 'class' | 'interface' | 'typeAlias' | 'enum' | 'variable' | undefined,
        filePattern: args.file_pattern,
        exportedOnly: args.exported_only,
      });

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            query: args.query,
            count: results.length,
            results: results.map((r: SearchResult) => ({
              name: r.symbol.name,
              kind: r.symbol.kind,
              file: r.filePath,
              line: r.symbol.line,
              exported: r.symbol.exported,
              signature: r.symbol.signature,
            })),
          }, null, 2),
        }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: 'text' as const, text: `Error searching symbols: ${message}` }],
        isError: true,
      };
    }
  }
);

// 8. seap_codegraph_deps — Show dependencies
server.registerTool(
  'seap_codegraph_deps',
  {
    description: 'Show import/export dependencies for a specific file.',
    inputSchema: z.object({
      file_path: z.string().describe('File path to analyze (relative to project root)'),
      workspace_path: z.string().optional().describe('Workspace root path (default: auto-detect)'),
    }),
  },
  async (args: { file_path: string; workspace_path?: string }) => {
    try {
      const workspace = getWorkspace(args.workspace_path);
      const root = path.dirname(workspace.root);
      const absPath = path.resolve(root, args.file_path);

      // Check if we have cached deps
      const crypto = await import('node:crypto');
      const relativePath = path.relative(root, absPath).split(path.sep).join('/');
      const key = crypto.createHash('sha256').update(relativePath).digest('hex');
      const depsFile = path.join(workspace.codegraphDeps, `${key}.deps.json`);

      if (fs.existsSync(depsFile)) {
        const content = fs.readFileSync(depsFile, 'utf-8');
        const deps = JSON.parse(content);
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify(deps, null, 2),
          }],
        };
      }

      // Build deps on-the-fly if not cached
      const deps = seap.buildFileDeps(workspace, absPath);
      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify(deps, null, 2),
        }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: 'text' as const, text: `Error getting dependencies: ${message}` }],
        isError: true,
      };
    }
  }
);

// 9. seap_codegraph_impact — Impact analysis
server.registerTool(
  'seap_codegraph_impact',
  {
    description: 'Analyze the impact of modifying a file. Shows direct and indirect dependents.',
    inputSchema: z.object({
      file_path: z.string().describe('File path to analyze impact for'),
      workspace_path: z.string().optional().describe('Workspace root path (default: auto-detect)'),
    }),
  },
  async (args: { file_path: string; workspace_path?: string }) => {
    try {
      const workspace = getWorkspace(args.workspace_path);
      const report = seap.analyzeFileImpact(workspace, args.file_path);

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            target: report.target,
            depth: report.depth,
            directDependents: report.directDependents,
            indirectDependents: report.indirectDependents,
            totalAffected: report.affectedFiles.length,
          }, null, 2),
        }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: 'text' as const, text: `Error analyzing impact: ${message}` }],
        isError: true,
      };
    }
  }
);

// 10. seap_health — Health check
server.registerTool(
  'seap_health',
  {
    description: 'Check workspace health status including registry, task files, and lock status.',
    inputSchema: z.object({
      workspace_path: z.string().optional().describe('Workspace root path (default: auto-detect)'),
    }),
  },
  async (args: { workspace_path?: string }) => {
    try {
      const workspace = getWorkspace(args.workspace_path);
      const health = seap.checkHealth(workspace);

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            healthy: health.healthy,
            workspaceExists: health.workspaceExists,
            registryComplete: health.registryComplete,
            taskFilesValid: health.taskFilesValid,
            corruptedFiles: health.corruptedFiles,
            eventQueueFiles: health.eventQueueFiles,
            lockStale: health.lockStale,
            issues: health.issues,
          }, null, 2),
        }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: 'text' as const, text: `Error checking health: ${message}` }],
        isError: true,
      };
    }
  }
);

// 11. seap_stats — System metrics
server.registerTool(
  'seap_stats',
  {
    description: 'Get system metrics including task counts, event counts, and error rates.',
    inputSchema: z.object({
      workspace_path: z.string().optional().describe('Workspace root path (default: auto-detect)'),
    }),
  },
  async (args: { workspace_path?: string }) => {
    try {
      const workspace = getWorkspace(args.workspace_path);
      const metrics = seap.collectMetrics(workspace);

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            collectedAt: metrics.collectedAt,
            totalTasks: metrics.totalTasks,
            tasksByStatus: metrics.tasksByStatus,
            tasksCreatedToday: metrics.tasksCreatedToday,
            tasksArchivedToday: metrics.tasksArchivedToday,
            tasksFailedToday: metrics.tasksFailedToday,
            totalMessagesSent: metrics.totalMessagesSent,
            totalEvents: metrics.totalEvents,
            errorRate: metrics.errorRate,
          }, null, 2),
        }],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        content: [{ type: 'text' as const, text: `Error getting stats: ${message}` }],
        isError: true,
      };
    }
  }
);

// ── Server Startup ───────────────────────────────────────────────────────

async function main(): Promise<void> {
  // Load SEAP core modules
  seap = await loadSeapCore();

  // Start MCP server over stdio
  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error('SEAP MCP Server started');
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
