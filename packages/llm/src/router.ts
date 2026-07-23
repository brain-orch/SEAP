import { execSync } from 'node:child_process';

export type ModelRole = 'worker' | 'supervisor' | 'sub-agent' | 'reader' | 'interface' | 'strategist';

export interface DispatchOptions {
  agentType: string;
  prompt: string;
  systemPromptOverride?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface LLMResponse {
  content: string;
  model: string;
  role: ModelRole;
  finishReason: 'stop' | 'length' | 'error';
}

const MODEL_ROLE_MAP: Record<ModelRole, string> = {
  worker: 'opencode/deepseek-v4-flash-free',
  supervisor: 'opencode/nemotron-3-ultra-free',
  'sub-agent': 'opencode/north-mini-code-free',
  reader: 'opencode/hy3-free',
  interface: 'opencode/mimo-v2.5-free',
  strategist: 'opencode/big-pickle',
};

const AGENT_ROLE_MAP: Record<string, ModelRole> = {
  HEIMDALL: 'worker',
  CERBERUS: 'worker',
  CYCLOPS: 'worker',
  TALOS: 'worker',
  PHOENIX: 'worker',
  VULCAN: 'worker',
  ODIN: 'supervisor',
  THEMIS: 'supervisor',
  NEMESIS: 'supervisor',
  MORPHEUS: 'supervisor',
  JANUS: 'sub-agent',
  HERMES: 'sub-agent',
  CHRONOS: 'sub-agent',
  SELENE: 'sub-agent',
  MIMIR: 'reader',
  IRIS: 'reader',
  HECATE: 'interface',
  APOLLO: 'interface',
  ECHO: 'interface',
  DAEDALUS: 'strategist',
  GRIFFIN: 'strategist',
  TYR: 'strategist',
  MERLIN: 'strategist',
};

const SYSTEM_PROMPTS: Record<ModelRole, string> = {
  worker: 'expert TypeScript developer',
  supervisor: 'routing supervisor, output structured JSON',
  'sub-agent': 'single micro-task, concise',
  reader: 'analyze large documents',
  interface: 'natural conversational language',
  strategist: 'reason deeply about architecture',
};

let OVERRIDE_MAP: Record<ModelRole, string> | null = null;

function loadOverrideMap(): void {
  if (OVERRIDE_MAP !== null) return;
  if (typeof process !== 'undefined' && process.env && process.env.SEAP_MODEL_MAP) {
    try {
      const parsed = JSON.parse(process.env.SEAP_MODEL_MAP);
      if (typeof parsed === 'object' && parsed !== null) {
        OVERRIDE_MAP = parsed as Record<ModelRole, string>;
      }
    } catch (e) {
      console.error('[llm-router] Failed to parse SEAP_MODEL_MAP:', e);
    }
  }
}

function resetOverrideMap(): void {
  OVERRIDE_MAP = null;
}

function getModelForAgent(agentType: string): string {
  loadOverrideMap();
  const normalized = agentType.toUpperCase();
  const role = AGENT_ROLE_MAP[normalized];
  if (!role) return MODEL_ROLE_MAP.worker;
  if (OVERRIDE_MAP && OVERRIDE_MAP[role]) return OVERRIDE_MAP[role];
  return MODEL_ROLE_MAP[role];
}

function getSystemPrompt(agentType: string): string {
  const normalized = agentType.toUpperCase();
  const role = AGENT_ROLE_MAP[normalized];
  if (!role) return SYSTEM_PROMPTS.worker;
  return SYSTEM_PROMPTS[role] || SYSTEM_PROMPTS.worker;
}

/**
 * Parse a single JSON event line from opencode run --format json output.
 * Returns the text content if it's a "text" event, or the finish reason
 * if it's a "step_finish" event.
 */
function parseOpenCodeEvent(line: string): { text?: string; finishReason?: 'stop' | 'length' } | null {
  try {
    const parsed = JSON.parse(line);
    if (parsed.type === 'text' && typeof parsed.part?.text === 'string') {
      return { text: parsed.part.text };
    }
    if (parsed.type === 'step_finish' && (parsed.part?.reason === 'stop' || parsed.part?.reason === 'length')) {
      return { finishReason: parsed.part.reason };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Call the real OpenCode model via opencode CLI.
 *
 * Uses child_process.execSync to run `opencode run --format json --model <model> <prompt>`
 * and parses the JSON event stream to extract the response text.
 *
 * Falls back to a mock response if the opencode CLI is unavailable.
 */
function dispatch(opts: DispatchOptions): Promise<LLMResponse> {
  return new Promise((resolve) => {
    if (!opts.prompt || opts.prompt.trim() === '') {
      resolve({
        content: '[error] Empty prompt provided',
        model: getModelForAgent(opts.agentType),
        role: AGENT_ROLE_MAP[opts.agentType.toUpperCase()] || 'worker',
        finishReason: 'error',
      });
      return;
    }

    const model = getModelForAgent(opts.agentType);
    const role = AGENT_ROLE_MAP[opts.agentType.toUpperCase()] || 'worker';
    const systemPrompt = opts.systemPromptOverride || getSystemPrompt(opts.agentType);
    const fullPrompt = `[${systemPrompt}] ${opts.prompt}`;

    try {
      const timeout = (opts.maxTokens ?? (process.env.SEAP_DISPATCH_TIMEOUT ? Number(process.env.SEAP_DISPATCH_TIMEOUT) : 120)) * 1000;
      const stdout = execSync(
        `opencode run --model ${model} --format json ${JSON.stringify(fullPrompt)}`,
        {
          encoding: 'utf-8',
          timeout,
          maxBuffer: 10 * 1024 * 1024,
          windowsHide: true,
        },
      );

      let content = '';
      let finishReason: 'stop' | 'length' | 'error' = 'stop';

      for (const line of stdout.split('\n')) {
        const parsed = parseOpenCodeEvent(line);
        if (parsed?.text) content += parsed.text;
        if (parsed?.finishReason) finishReason = parsed.finishReason;
      }

      resolve({
        content: content || `[error] empty response from ${model}`,
        model,
        role,
        finishReason: content ? finishReason : 'error',
      });
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      resolve({
        content: `[mock] ${systemPrompt}: ${opts.prompt.substring(0, 100)}${opts.prompt.length > 100 ? '...' : ''} [opencode CLI unavailable: ${errorMsg}]`,
        model,
        role,
        finishReason: 'stop',
      });
    }
  });
}

export { getModelForAgent, getSystemPrompt, dispatch, loadOverrideMap, resetOverrideMap };