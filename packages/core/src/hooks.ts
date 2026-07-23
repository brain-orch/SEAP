/**
 * SEAP Lifecycle Hook System
 *
 * EventEmitter-based lifecycle hooks for the SEAP agent pipeline.
 * Provides typed events for task transitions, agent dispatches,
 * message bus events, errors, and session lifecycle.
 *
 * Usage:
 *   import { hookManager } from './hooks.js';
 *   hookManager.on('beforeTaskTransition', (payload) => { ... });
 *   await hookManager.emit('beforeTaskTransition', { taskId, from, to });
 */

// ── Event Constants ──────────────────────────────────────────────────────

/** All lifecycle hook event names. */
export const BEFORE_TASK_TRANSITION = 'beforeTaskTransition' as const;
export const AFTER_TASK_TRANSITION = 'afterTaskTransition' as const;
export const BEFORE_AGENT_DISPATCH = 'beforeAgentDispatch' as const;
export const AFTER_AGENT_DISPATCH = 'afterAgentDispatch' as const;
export const ON_MESSAGE_RECEIVED = 'onMessageReceived' as const;
export const ON_ERROR = 'onError' as const;
export const ON_SESSION_START = 'onSessionStart' as const;
export const ON_SESSION_END = 'onSessionEnd' as const;

// ── Union Type ───────────────────────────────────────────────────────────

/** Union type of all hook event name strings. */
export type HookEvent =
  | typeof BEFORE_TASK_TRANSITION
  | typeof AFTER_TASK_TRANSITION
  | typeof BEFORE_AGENT_DISPATCH
  | typeof AFTER_AGENT_DISPATCH
  | typeof ON_MESSAGE_RECEIVED
  | typeof ON_ERROR
  | typeof ON_SESSION_START
  | typeof ON_SESSION_END;

// ── Payload Types ────────────────────────────────────────────────────────

/** Payload for beforeTaskTransition / afterTaskTransition. */
export interface TaskTransitionPayload {
  /** The task ID being transitioned. */
  taskId: string;
  /** The task status before transition. */
  from: string;
  /** The task status after transition. */
  to: string;
  /** Optional human-readable reason for the transition. */
  reason?: string;
}

/** Payload for beforeAgentDispatch / afterAgentDispatch. */
export interface AgentDispatchPayload {
  /** The agent ID being dispatched. */
  agentId: string;
  /** The task ID being dispatched. */
  taskId: string;
  /** The message type triggering the dispatch. */
  messageType: string;
  /** Whether the dispatch succeeded (only in afterAgentDispatch). */
  success?: boolean;
  /** Error message if dispatch failed (only in afterAgentDispatch). */
  error?: string;
}

/** Payload for onMessageReceived. */
export interface MessageReceivedPayload {
  /** The unique message ID. */
  messageId: string;
  /** The task ID the message is for. */
  taskId: string;
  /** The sender agent ID. */
  from: string;
  /** The receiver agent ID. */
  to: string;
  /** The message type. */
  messageType: string;
}

/** Payload for onError. */
export interface ErrorPayload {
  /** The error message. */
  message: string;
  /** The error name (e.g., 'TypeError'). */
  name?: string;
  /** The source module or component that produced the error. */
  source?: string;
  /** The original error object, if available. */
  cause?: unknown;
}

/** Payload for onSessionStart. */
export interface SessionStartPayload {
  /** The session identifier. */
  sessionId: string;
  /** ISO timestamp when the session started. */
  startedAt: string;
}

/** Payload for onSessionEnd. */
export interface SessionEndPayload {
  /** The session identifier. */
  sessionId: string;
  /** ISO timestamp when the session ended. */
  endedAt: string;
  /** Summary of what happened during the session. */
  summary?: string;
}

// ── Event-to-Payload Map ─────────────────────────────────────────────────

/** Maps each hook event name to its payload type. */
export interface HookPayloadMap {
  [BEFORE_TASK_TRANSITION]: TaskTransitionPayload;
  [AFTER_TASK_TRANSITION]: TaskTransitionPayload;
  [BEFORE_AGENT_DISPATCH]: AgentDispatchPayload;
  [AFTER_AGENT_DISPATCH]: AgentDispatchPayload;
  [ON_MESSAGE_RECEIVED]: MessageReceivedPayload;
  [ON_ERROR]: ErrorPayload;
  [ON_SESSION_START]: SessionStartPayload;
  [ON_SESSION_END]: SessionEndPayload;
}

// ── Listener Interface ───────────────────────────────────────────────────

/** A typed hook listener binding. */
export interface HookListener<T> {
  event: HookEvent;
  handler: (payload: T) => void | Promise<void>;
}

// ── HookManager ──────────────────────────────────────────────────────────

/**
 * Manages lifecycle hook registration and emission.
 *
 * - `on(event, handler)` — register a listener
 * - `off(event, handler)` — unregister a specific listener
 * - `emit(event, payload)` — call all registered listeners (awaits async)
 * - `clear()` — remove all listeners
 *
 * If no listeners are registered for an event, `emit` is a no-op.
 */
export class HookManager {
  private listeners = new Map<HookEvent, Set<(payload: never) => void | Promise<void>>>();

  /**
   * Register a listener for a hook event.
   *
   * @param event — The hook event name.
   * @param handler — The handler function to call when the event is emitted.
   */
  on<K extends HookEvent>(
    event: K,
    handler: (payload: HookPayloadMap[K]) => void | Promise<void>,
  ): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(handler as (payload: never) => void | Promise<void>);
  }

  /**
   * Unregister a specific listener for a hook event.
   *
   * @param event — The hook event name.
   * @param handler — The handler function to remove.
   */
  off<K extends HookEvent>(
    event: K,
    handler: (payload: HookPayloadMap[K]) => void | Promise<void>,
  ): void {
    const handlers = this.listeners.get(event);
    if (handlers) {
      handlers.delete(handler as (payload: never) => void | Promise<void>);
    }
  }

  /**
   * Emit a hook event, calling all registered listeners.
   * If a handler returns a Promise, it is awaited.
   *
   * @param event — The hook event name.
   * @param payload — The event payload.
   * @returns Promise that resolves when all handlers have been called.
   */
  async emit<K extends HookEvent>(
    event: K,
    payload: HookPayloadMap[K],
  ): Promise<void> {
    const handlers = this.listeners.get(event);
    if (!handlers || handlers.size === 0) {
      return;
    }

    for (const handler of handlers) {
      await handler(payload as never);
    }
  }

  /**
   * Remove all registered listeners for all events.
   */
  clear(): void {
    this.listeners.clear();
  }

  /**
   * Get the number of listeners registered for a specific event.
   *
   * @param event — The hook event name.
   * @returns The number of listeners for the event.
   */
  listenerCount(event: HookEvent): number {
    return this.listeners.get(event)?.size ?? 0;
  }
}

// ── Singleton Instance ───────────────────────────────────────────────────

/**
 * Singleton HookManager instance for the SEAP lifecycle.
 * Import this to register or emit hooks.
 */
export const hookManager = new HookManager();
