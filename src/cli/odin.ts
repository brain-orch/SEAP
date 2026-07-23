/**
 * ODIN CLI — Command-line coordinator for the SEAP workspace.
 *
 * Provides manual argument parsing (no CLI library) and delegates
 * to core modules for workspace, registry, task lifecycle, and messaging.
 *
 * Usage:
 *   odin init                          # Init .SEAP/ workspace + agent registry
 *   odin plan create <objective>       # Create a new plan (PlanObject)
 *   odin plan list                     # List all plans
 *   odin task create <plan-json>       # Create new task from JSON plan string
 *   odin task status <id>              # Show task status and full history
 *   odin task list [status]            # List tasks, optional status filter
 *   odin task transition <id> <to> [reason]  # Manually transition a task
 *   odin message send <from> <to> <type>     # Send message between agents
 *   odin message inbox <agent>               # Read inbox for an agent
 *   odin git status                          # Git status
 *   odin git commit <taskId> <message>       # SEAP-aware commit
 *   odin git log [count]                     # Git log
 *   odin git push [remote] [branch]          # Git push
 *   odin git diff [target]                   # Git diff
 *   odin help                                # Show available commands
 */

import { resolveWorkspace, getWorkspace } from './odin-helpers.js';
import {
  cmdHelp,
  cmdInit,
  cmdPlanCreate,
  cmdPlanList,
  cmdTaskCreate,
  cmdTaskStatus,
  cmdTaskList,
  cmdTaskTransition,
  cmdTaskApprove,
  cmdTaskReject,
  cmdMessageSend,
  cmdMessageInbox,
  cmdAgents,
  cmdDiscover,
  cmdProcess,
  cmdStats,
  cmdHealth,
  cmdEvents,
} from './odin-core.js';
import { cmdCodegraphHelp, cmdCodegraphScan, cmdCodegraphFind, cmdCodegraphDeps, cmdCodegraphCallers, cmdCodegraphRefs, cmdCodegraphImpact } from './odin-codegraph.js';
import { gitStatus, gitPush, gitLog, gitDiff, seapCommit } from '../../packages/core/src/hermes-git.js';

// ── Main Entry Point ─────────────────────────────────────────────────────

/**
 * Main CLI entry point — parses args and dispatches to command handlers.
 *
 * @param args — Raw arguments (e.g. `process.argv.slice(2)`)
 */
export async function main(args: string[]): Promise<void> {
  const { root, filteredArgs } = resolveWorkspace(args);

  // Filter out any remaining flags
  const commandArgs = filteredArgs.filter((a) => !a.startsWith('--'));

  if (commandArgs.length === 0) {
    cmdHelp();
    return;
  }

  const command = commandArgs[0];
  const rest = commandArgs.slice(1);

  try {
    switch (command) {
      case 'init':
        cmdInit(root);
        break;

      case 'plan': {
        const sub = rest[0];
        if (sub === 'create') {
          const objective = rest.slice(1).join(' ');
          if (!objective) {
            throw new Error('Usage: odin plan create <objective>');
          }
          cmdPlanCreate(root, objective);
        } else if (sub === 'list') {
          cmdPlanList(root);
        } else {
          throw new Error(`Unknown plan subcommand "${sub ?? ''}". Use: create, list`);
        }
        break;
      }

      case 'task': {
        const sub = rest[0];
        if (sub === 'create') {
          const jsonStr = rest.slice(1).join(' ');
          if (!jsonStr) {
            throw new Error("Usage: odin task create '<json>'");
          }
          cmdTaskCreate(root, jsonStr);
        } else if (sub === 'status') {
          const taskId = rest[1];
          if (!taskId) {
            throw new Error('Usage: odin task status <id>');
          }
          cmdTaskStatus(root, taskId);
        } else if (sub === 'list') {
          const statusFilter = rest[1];
          cmdTaskList(root, statusFilter);
        } else if (sub === 'transition') {
          const taskId = rest[1];
          const to = rest[2];
          const reason = rest.slice(3).join(' ') || '';
          if (!taskId || !to) {
            throw new Error('Usage: odin task transition <id> <to> [reason]');
          }
          cmdTaskTransition(root, taskId, to, reason);
        } else if (sub === 'approve') {
          const taskId = rest[1];
          if (!taskId) {
            throw new Error('Usage: odin task approve <id>');
          }
          cmdTaskApprove(root, taskId);
        } else if (sub === 'reject') {
          const taskId = rest[1];
          const reason = rest.slice(2).join(' ');
          if (!taskId) {
            throw new Error('Usage: odin task reject <id> <reason>');
          }
          if (!reason) {
            throw new Error('Usage: odin task reject <id> <reason> — reason is required');
          }
          cmdTaskReject(root, taskId, reason);
        } else {
          throw new Error(`Unknown task subcommand "${sub ?? ''}". Use: create, status, list, transition, approve, reject`);
        }
        break;
      }

      case 'message': {
        const sub = rest[0];
        if (sub === 'send') {
          const [, from, to, type] = rest;
          if (!from || !to || !type) {
            throw new Error('Usage: odin message send <from> <to> <type>');
          }
          cmdMessageSend(root, from, to, type);
        } else if (sub === 'inbox') {
          const agent = rest[1];
          if (!agent) {
            throw new Error('Usage: odin message inbox <agent>');
          }
          cmdMessageInbox(root, agent);
        } else {
          throw new Error(`Unknown message subcommand "${sub ?? ''}". Use: send, inbox`);
        }
        break;
      }

      case 'agents':
        cmdAgents();
        break;

      case 'discover': {
        const keyword = rest[0];
        if (!keyword) {
          throw new Error('Usage: odin discover <keyword>');
        }
        cmdDiscover(root, keyword);
        break;
      }

      case 'process': {
        const hasWatch = args.includes('--watch');
        await cmdProcess(root, hasWatch);
        break;
      }

      case 'stats':
        cmdStats(root);
        break;

      case 'health':
        cmdHealth(root);
        break;

      case 'events': {
        const taskId = rest[0];
        if (!taskId) {
          throw new Error('Usage: odin events <task-id>');
        }
        cmdEvents(root, taskId);
        break;
      }

      case 'codegraph': {
        const sub = rest[0];
        if (sub === 'scan') {
          cmdCodegraphScan(root);
        } else if (sub === 'find') {
          const query = rest[1];
          if (!query) {
            throw new Error('Usage: odin codegraph find <query> [--kind <kind>]');
          }
          const kindIdx = rest.indexOf('--kind');
          const kindFilter = kindIdx !== -1 ? rest[kindIdx + 1] : undefined;
          cmdCodegraphFind(root, query, kindFilter);
        } else if (sub === 'deps') {
          const filePath = rest[1];
          if (!filePath) {
            throw new Error('Usage: odin codegraph deps <file-path>');
          }
          cmdCodegraphDeps(root, filePath);
        } else if (sub === 'callers') {
          const funcName = rest[1];
          if (!funcName) {
            throw new Error('Usage: odin codegraph callers <function-name>');
          }
          cmdCodegraphCallers(root, funcName);
        } else if (sub === 'refs') {
          const symbolName = rest[1];
          if (!symbolName) {
            throw new Error('Usage: odin codegraph refs <symbol-name>');
          }
          cmdCodegraphRefs(root, symbolName);
        } else if (sub === 'impact') {
          const filePath = rest[1];
          if (!filePath) {
            throw new Error('Usage: odin codegraph impact <file-path>');
          }
          cmdCodegraphImpact(root, filePath);
        } else {
          if (sub !== undefined) {
            throw new Error(`Unknown codegraph subcommand "${sub}". Run "odin codegraph" for available commands.`);
          }
          cmdCodegraphHelp();
        }
        break;
      }

      case 'git': {
        const sub = rest[0];
        if (sub === 'status') {
          const status = gitStatus();
          console.log(`Branch: ${status.branch}`);
          console.log(`Clean: ${status.clean}`);
          if (status.files.length > 0) {
            console.log('Changed files:');
            for (const f of status.files) {
              console.log(`  ${f}`);
            }
          }
        } else if (sub === 'commit') {
          const taskId = rest[1];
          const msg = rest.slice(2).join(' ');
          if (!taskId || !msg) {
            throw new Error('Usage: odin git commit <taskId> <message>');
          }
          const ws = getWorkspace(root);
          const hash = seapCommit(taskId, msg, ws);
          console.log(`Committed: ${hash}`);
        } else if (sub === 'log') {
          const count = rest[1] ? parseInt(rest[1], 10) : 10;
          const commits = gitLog(count);
          for (const c of commits) {
            console.log(`${c.hash.slice(0, 8)} ${c.author} ${c.date} ${c.message}`);
          }
        } else if (sub === 'push') {
          const remote = rest[1] || 'origin';
          const branch = rest[2] || 'main';
          const pushResult = gitPush(remote, branch);
          if (typeof pushResult === 'string') {
            console.log(pushResult);
          } else {
            console.log('Push successful');
          }
        } else if (sub === 'diff') {
          const target = rest[1] || 'HEAD';
          const diff = gitDiff(target);
          console.log(diff);
        } else {
          throw new Error(`Unknown git subcommand "${sub ?? ''}". Use: status, commit, log, push, diff`);
        }
        break;
      }

      case 'help':
        cmdHelp();
        break;

      default:
        throw new Error(`Unknown command "${command}". Run "odin help" for available commands.`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${message}`);
    process.exitCode = 1;
  }
}

// ── CLI Entry ────────────────────────────────────────────────────────────

// Only run when executed directly (not imported for testing)
if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((err: unknown) => {
    console.error('Fatal:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
