import type { AgentHandler } from '../core/agent-runtime.js';
import type { ProcessResult } from '../core/pipeline.js';
import type { SEAPMessage } from '../core/message-bus.js';
import type { WorkspacePaths } from '../core/workspace.js';
import type { AgentId } from '../types/index.js';

/**
 * Create a stub handler that always returns success.
 * Used in tests to avoid making LLM dispatch calls.
 */
export function makeStubHandler(agentName: AgentId): AgentHandler {
  return async (message: SEAPMessage, _workspace: WorkspacePaths): Promise<ProcessResult> => {
    return {
      taskId: message.task_id,
      messageType: message.type,
      targetAgent: agentName,
      taskStatus: 'EXECUTING',
      success: true,
    };
  };
}
