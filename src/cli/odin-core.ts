/**
 * ODIN Core — Command handler functions extracted from odin.ts.
 *
 * These are the Phase 1-2 command handlers that deal with workspace,
 * registry, task lifecycle, messaging, and monitoring.
 */


import { initWorkspace } from '../../packages/core/src/workspace.js';
import { initRegistry, listAgents, discoverCapability } from '../../packages/core/src/agent-registry.js';
import {
  createTask,
  transitionTask,
  saveTask,
  loadTask,
  listTasks,
  type PlanObject,
} from '../../packages/core/src/task-lifecycle.js';
import {
  createMessage,
  sendMessage,
  readInbox,
} from '../../packages/core/src/message-bus.js';
import type { AgentId } from '../../packages/core/src/types/index.js';
import { processAll } from '../../packages/core/src/agent-runtime.js';
import { runWatchdog } from '../../packages/core/src/watchdog.js';
import { approveTask, rejectTask } from '../../packages/core/src/hitl-gate.js';
import { collectMetrics, checkHealth, getTaskEvents } from '../../packages/core/src/selene.js';
import { randomId, getWorkspace, asAgentId, asMessageType, asTaskStatus, savePlan, listPlanFiles } from './odin-helpers.js';

// ── Command Handlers ─────────────────────────────────────────────────────

export function cmdInit(root: string): void {
  const paths = initWorkspace(root);
  initRegistry(paths);
  console.log('✓ Workspace initialized at:', paths.root);
  console.log('✓ Agent registry created with 7 primary agents');
}

export function cmdPlanCreate(root: string, objective: string): void {
  const workspace = getWorkspace(root);
  const session_id = `PLAN-${Date.now()}-${randomId()}`;
  const plan: PlanObject = {
    session_id,
    status: 'DRAFT',
    objective,
    target_files: [],
    required_agents: [],
  };
  savePlan(workspace, plan);
  console.log('✓ Plan created:', plan.session_id);
  console.log('  Objective:', plan.objective);
  console.log('  Status:', plan.status);
}

export function cmdPlanList(root: string): void {
  const workspace = getWorkspace(root);
  const plans = listPlanFiles(workspace);
  if (plans.length === 0) {
    console.log('No plans found.');
    return;
  }
  console.log(`Plans (${plans.length}):\n`);
  for (const plan of plans) {
    console.log(`  ${plan.session_id}`);
    console.log(`    Objective: ${plan.objective}`);
    console.log(`    Status: ${plan.status}`);
    console.log('');
  }
}

export function cmdTaskCreate(root: string, jsonStr: string): void {
  const workspace = getWorkspace(root);
  let planData: Record<string, unknown>;
  try {
    planData = JSON.parse(jsonStr) as Record<string, unknown>;
  } catch {
    throw new Error(`Invalid JSON: ${jsonStr}`);
  }

  // Build PlanObject from parsed data, filling defaults
  const plan: PlanObject = {
    session_id: (typeof planData.session_id === 'string' ? planData.session_id : undefined) ?? `PLAN-${Date.now()}-${randomId()}`,
    status: (typeof planData.status === 'string' ? planData.status : 'DRAFT') as PlanObject['status'],
    objective: typeof planData.objective === 'string' ? planData.objective : 'No objective provided',
    target_files: Array.isArray(planData.target_files) ? (planData.target_files as string[]) : [],
    required_agents: Array.isArray(planData.required_agents) ? (planData.required_agents as AgentId[]) : [],
  };

  const task = createTask(plan);
  savePlan(workspace, plan);
  saveTask(workspace, task);
  console.log('✓ Task created:', task.id);
  console.log('  Status:', task.status);
  console.log('  Objective:', plan.objective);
}

export function cmdTaskStatus(root: string, taskId: string): void {
  const workspace = getWorkspace(root);
  const task = loadTask(workspace, taskId);
  if (!task) {
    throw new Error(`Task not found: ${taskId}`);
  }

  console.log(`Task: ${task.id}`);
  console.log(`Status: ${task.status}`);
  console.log(`Objective: ${task.plan.objective}`);
  console.log(`Created: ${task.createdAt}`);
  console.log(`Updated: ${task.updatedAt}`);
  console.log(`Iteration: ${task.state.iteration_count}`);

  if (task.history.length > 0) {
    console.log('\nHistory:');
    for (const entry of task.history) {
      const from = entry.fromStatus ?? '(initial)';
      console.log(`  ${from} → ${entry.toStatus}  (${entry.timestamp})`);
      if (entry.reason) {
        console.log(`    Reason: ${entry.reason}`);
      }
    }
  }
}

export function cmdTaskList(root: string, statusFilter?: string): void {
  const workspace = getWorkspace(root);
  const status = statusFilter ? asTaskStatus(statusFilter) : undefined;
  const taskIds = listTasks(workspace, status);

  if (taskIds.length === 0) {
    console.log(status ? `No tasks with status ${status}.` : 'No tasks found.');
    return;
  }

  const label = status ? `Tasks (${status})` : 'Tasks';
  console.log(`${label} (${taskIds.length}):\n`);

  for (const id of taskIds) {
    const task = loadTask(workspace, id);
    if (task) {
      console.log(`  ${task.id}  [${task.status}]  ${task.plan.objective}`);
    } else {
      console.log(`  ${id}  (load error)`);
    }
  }
}

export function cmdTaskTransition(root: string, taskId: string, to: string, reason: string): void {
  const workspace = getWorkspace(root);
  const toStatus = asTaskStatus(to);
  const task = loadTask(workspace, taskId);
  if (!task) {
    throw new Error(`Task not found: ${taskId}`);
  }

  const updated = transitionTask(task, toStatus, reason);
  saveTask(workspace, updated);
  console.log(`✓ Task ${taskId} transitioned: ${task.status} → ${toStatus}`);
  if (reason) {
    console.log(`  Reason: ${reason}`);
  }
}

export function cmdMessageSend(root: string, from: string, to: string, type: string): void {
  const workspace = getWorkspace(root);
  const fromAgent = asAgentId(from);
  const toAgent = asAgentId(to);
  const msgType = asMessageType(type);

  const msg = createMessage({
    from: fromAgent,
    to: toAgent,
    type: msgType,
    task_id: 'manual',
    priority: 'MEDIUM',
    payload: {},
  });

  sendMessage(workspace, msg);
  console.log(`✓ Message sent: ${fromAgent} → ${toAgent} [${msgType}]`);
  console.log(`  Message ID: ${msg.message_id}`);
}

export function cmdMessageInbox(root: string, agent: string): void {
  const workspace = getWorkspace(root);
  const agentId = asAgentId(agent);
  const messages = readInbox(workspace, agentId);

  if (messages.length === 0) {
    console.log(`No messages for ${agentId}.`);
    return;
  }

  console.log(`Inbox for ${agentId} (${messages.length}):\n`);
  for (const msg of messages) {
    console.log(`  [${msg.type}] from ${msg.from}  (${msg.timestamp})`);
    console.log(`    Message ID: ${msg.message_id}`);
    if (Object.keys(msg.payload).length > 0) {
      console.log(`    Payload: ${JSON.stringify(msg.payload)}`);
    }
    console.log('');
  }
}

export function cmdAgents(): void {
  const agents = listAgents();
  if (agents.length === 0) {
    console.log('No agents registered. Run "odin init" first.');
    return;
  }

  console.log(`Registered agents (${agents.length}):\n`);
  for (const agent of agents) {
    console.log(`  ${agent.id}  [${agent.layer}]  ${agent.mission}`);
    console.log(`    Capabilities: ${agent.capabilities.join(', ')}`);
  }
}

export function cmdDiscover(root: string, keyword: string): void {
  const matches = discoverCapability(keyword);
  if (matches.length === 0) {
    console.log(`No agents with capability matching "${keyword}".`);
    return;
  }

  console.log(`Agents with capability "${keyword}" (${matches.length}):\n`);
  for (const agent of matches) {
    console.log(`  ${agent.id}  [${agent.layer}]  ${agent.mission}`);
  }
}

export async function cmdProcess(root: string, watch: boolean): Promise<void> {
  const workspace = getWorkspace(root);
  const run = async (): Promise<void> => {
    const report = await processAll(workspace);
    const watchdogReport = runWatchdog(workspace);
    console.log('✓ Processing cycle complete');
    console.log(`  Tasks processed: ${report.totalProcessed}`);
    console.log(`  Pipeline errors: ${report.totalErrors}`);
    console.log(`  Started: ${report.startedAt}`);
    console.log(`  Completed: ${report.completedAt}`);
    if (watchdogReport.tasksStuck.length > 0) {
      console.log(`  Stuck tasks: ${watchdogReport.tasksStuck.join(', ')}`);
    }
    if (watchdogReport.tasksAutoRetried.length > 0) {
      console.log(`  Auto-retried: ${watchdogReport.tasksAutoRetried.join(', ')}`);
    }
    if (watchdogReport.tasksTimedOut.length > 0) {
      console.log(`  Timed out: ${watchdogReport.tasksTimedOut.join(', ')}`);
    }
  };

  await run();

  if (watch) {
    console.log('\nWatching... (press Ctrl+C to stop)');
    setInterval(() => {
      run();
    }, 10_000);
  }
}

export function cmdTaskApprove(root: string, taskId: string): void {
  const workspace = getWorkspace(root);
  const task = approveTask(workspace, taskId);
  console.log(`✓ Task ${taskId} approved`);
  console.log(`  Status: ${task.status}`);
  console.log(`  Plan status: ${task.plan.status}`);
}

export function cmdTaskReject(root: string, taskId: string, reason: string): void {
  const workspace = getWorkspace(root);
  const task = rejectTask(workspace, taskId, reason);
  console.log(`✗ Task ${taskId} rejected`);
  console.log(`  Status: ${task.status}`);
  console.log(`  Plan status: ${task.plan.status}`);
  console.log(`  Reason: ${reason}`);
}

export function cmdStats(root: string): void {
  const workspace = getWorkspace(root);
  const metrics = collectMetrics(workspace);
  console.log('System Metrics:');
  console.log(`  Total tasks: ${metrics.totalTasks}`);
  console.log(`  Tasks by status:`);
  for (const [status, count] of Object.entries(metrics.tasksByStatus)) {
    console.log(`    ${status}: ${count}`);
  }
  console.log(`  Created today: ${metrics.tasksCreatedToday}`);
  console.log(`  Archived today: ${metrics.tasksArchivedToday}`);
  console.log(`  Failed today: ${metrics.tasksFailedToday}`);
  console.log(`  Messages sent: ${metrics.totalMessagesSent}`);
  console.log(`  Total events: ${metrics.totalEvents}`);
  console.log(`  Error rate: ${metrics.errorRate.toFixed(1)}%`);
}

export function cmdHealth(root: string): void {
  const workspace = getWorkspace(root);
  const health = checkHealth(workspace);
  const status = health.healthy ? '✓ Healthy' : '✗ Issues detected';
  console.log(`Workspace Health: ${status}`);
  console.log(`  Workspace exists: ${health.workspaceExists}`);
  console.log(`  Registry complete: ${health.registryComplete}`);
  console.log(`  Task files valid: ${health.taskFilesValid}`);
  console.log(`  Event queue files: ${health.eventQueueFiles}`);
  console.log(`  Lock stale: ${health.lockStale}`);
  if (health.corruptedFiles.length > 0) {
    console.log(`  Corrupted files: ${health.corruptedFiles.join(', ')}`);
  }
  if (health.issues.length > 0) {
    console.log(`  Issues (${health.issues.length}):`);
    for (const issue of health.issues) {
      console.log(`    [${issue.severity}] ${issue.message}`);
    }
  }
}

export function cmdEvents(root: string, taskId: string): void {
  const workspace = getWorkspace(root);
  const events = getTaskEvents(workspace, taskId);
  if (events.length === 0) {
    console.log(`No events found for task ${taskId}.`);
    return;
  }
  console.log(`Events for task ${taskId} (${events.length}):`);
  for (const event of events) {
    console.log(`  ${event}`);
  }
}

export function cmdHelp(): void {
  console.log(`
ODIN CLI — SEAP Coordinator

Usage: odin <command> [args...]

Commands:
  init                                    Initialize .SEAP/ workspace + agent registry

  plan create <objective>                 Create a new plan (PlanObject)
  plan list                               List all plans

  task create '<json>'                    Create new task from JSON plan string
  task status <id>                        Show task status and full history
  task list [status]                      List tasks, optional status filter
  task transition <id> <to> [reason]      Manually transition a task status
  task approve <id>                       Approve a WAITING_FOR_APPROVAL task
  task reject <id> <reason>               Reject a task, send back to PLANNING

  message send <from> <to> <type>         Send message between agents
  message inbox <agent>                   Read inbox for an agent

  process [--watch]                       Run one processing cycle (lock → runtime → pipeline → watchdog → unlock)
  stats                                   Show system metrics
  health                                  Show workspace health status
  events <task-id>                        Show events for a task

  codegraph scan                          Run full codegraph pipeline (scan + deps + callgraph + refs)
  codegraph find <query> [--kind <kind>]  Search symbols by name
  codegraph deps <file-path>              Show dependencies for a file
  codegraph callers <function-name>       Show who calls a function
  codegraph refs <symbol-name>            Show where a symbol is referenced
  codegraph impact <file-path>            Show impact analysis for a file

  agents                                  List registered agents
  discover <keyword>                      Discover agents by capability

  help                                    Show this help message

Options:
  --workspace <path>                      Set workspace root (default: cwd)

Valid agents:    Odin, Heimdall, Cerberus, Daedalus, Cyclops, Talos, Griffin
Message types:   coding-task, review-task, analysis-task, approval-request, notification
Task statuses:   CREATED, INDEXING, PLANNING, WAITING_FOR_APPROVAL, EXECUTING, ARCHIVED, FAILED, CANCELLED
  `);
}
