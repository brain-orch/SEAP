import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  HookManager,
  hookManager,
  BEFORE_TASK_TRANSITION,
  AFTER_TASK_TRANSITION,
  BEFORE_AGENT_DISPATCH,
  AFTER_AGENT_DISPATCH,
  ON_MESSAGE_RECEIVED,
  ON_ERROR,
  ON_SESSION_START,
  ON_SESSION_END,
} from '../hooks.js';
import type {
  TaskTransitionPayload,
  AgentDispatchPayload,
  MessageReceivedPayload,
  ErrorPayload,
  SessionStartPayload,
  SessionEndPayload,
  HookEvent,
} from '../hooks.js';

describe('HookManager', () => {
  let manager: HookManager;

  beforeEach(() => {
    manager = new HookManager();
  });

  it('should create a new HookManager instance', () => {
    expect(manager).toBeInstanceOf(HookManager);
  });

  it('should register a listener with on()', () => {
    const handler = vi.fn();
    manager.on(BEFORE_TASK_TRANSITION, handler);
    expect(manager.listenerCount(BEFORE_TASK_TRANSITION)).toBe(1);
  });

  it('should register multiple listeners for the same event', () => {
    const handler1 = vi.fn();
    const handler2 = vi.fn();
    manager.on(BEFORE_TASK_TRANSITION, handler1);
    manager.on(BEFORE_TASK_TRANSITION, handler2);
    expect(manager.listenerCount(BEFORE_TASK_TRANSITION)).toBe(2);
  });

  it('should call all registered handlers when emit is called', async () => {
    const handler1 = vi.fn();
    const handler2 = vi.fn();
    manager.on(BEFORE_TASK_TRANSITION, handler1);
    manager.on(BEFORE_TASK_TRANSITION, handler2);

    const payload: TaskTransitionPayload = {
      taskId: 'task-1',
      from: 'CREATED',
      to: 'INDEXING',
    };

    await manager.emit(BEFORE_TASK_TRANSITION, payload);

    expect(handler1).toHaveBeenCalledWith(payload);
    expect(handler2).toHaveBeenCalledWith(payload);
  });

  it('should not throw when emit is called with no listeners', async () => {
    const payload: TaskTransitionPayload = {
      taskId: 'task-1',
      from: 'CREATED',
      to: 'INDEXING',
    };

    await expect(
      manager.emit(BEFORE_TASK_TRANSITION, payload),
    ).resolves.toBeUndefined();
  });

  it('should remove a specific handler with off()', async () => {
    const handler1 = vi.fn();
    const handler2 = vi.fn();
    manager.on(BEFORE_TASK_TRANSITION, handler1);
    manager.on(BEFORE_TASK_TRANSITION, handler2);

    manager.off(BEFORE_TASK_TRANSITION, handler1);

    const payload: TaskTransitionPayload = {
      taskId: 'task-1',
      from: 'CREATED',
      to: 'INDEXING',
    };

    await manager.emit(BEFORE_TASK_TRANSITION, payload);

    expect(handler1).not.toHaveBeenCalled();
    expect(handler2).toHaveBeenCalledWith(payload);
  });

  it('should remove all handlers with clear()', async () => {
    const handler1 = vi.fn();
    const handler2 = vi.fn();
    manager.on(BEFORE_TASK_TRANSITION, handler1);
    manager.on(AFTER_TASK_TRANSITION, handler2);

    manager.clear();

    expect(manager.listenerCount(BEFORE_TASK_TRANSITION)).toBe(0);
    expect(manager.listenerCount(AFTER_TASK_TRANSITION)).toBe(0);

    await manager.emit(BEFORE_TASK_TRANSITION, {
      taskId: 'task-1',
      from: 'CREATED',
      to: 'INDEXING',
    });

    expect(handler1).not.toHaveBeenCalled();
  });

  it('should return correct listenerCount', () => {
    expect(manager.listenerCount(BEFORE_TASK_TRANSITION)).toBe(0);

    manager.on(BEFORE_TASK_TRANSITION, vi.fn());
    expect(manager.listenerCount(BEFORE_TASK_TRANSITION)).toBe(1);

    manager.on(BEFORE_TASK_TRANSITION, vi.fn());
    expect(manager.listenerCount(BEFORE_TASK_TRANSITION)).toBe(2);
  });

  it('should return 0 listenerCount for unregistered events', () => {
    expect(manager.listenerCount(ON_SESSION_START)).toBe(0);
  });

  it('should support async handlers and await them', async () => {
    const order: number[] = [];
    const asyncHandler = async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      order.push(1);
    };
    const syncHandler = () => {
      order.push(2);
    };

    manager.on(BEFORE_TASK_TRANSITION, asyncHandler);
    manager.on(BEFORE_TASK_TRANSITION, syncHandler);

    await manager.emit(BEFORE_TASK_TRANSITION, {
      taskId: 'task-1',
      from: 'CREATED',
      to: 'INDEXING',
    });

    expect(order).toEqual([1, 2]);
  });

  it('should handle errors in handlers gracefully', async () => {
    const failingHandler = async () => {
      throw new Error('Handler error');
    };
    const successHandler = vi.fn();

    manager.on(BEFORE_TASK_TRANSITION, failingHandler);
    manager.on(BEFORE_TASK_TRANSITION, successHandler);

    await expect(
      manager.emit(BEFORE_TASK_TRANSITION, {
        taskId: 'task-1',
        from: 'CREATED',
        to: 'INDEXING',
      }),
    ).rejects.toThrow('Handler error');
  });

  it('should work with beforeAgentDispatch event', async () => {
    const handler = vi.fn();
    manager.on(BEFORE_AGENT_DISPATCH, handler);

    const payload: AgentDispatchPayload = {
      agentId: 'Cyclops',
      taskId: 'task-1',
      messageType: 'coding-task',
    };

    await manager.emit(BEFORE_AGENT_DISPATCH, payload);

    expect(handler).toHaveBeenCalledWith(payload);
  });

  it('should work with afterAgentDispatch event', async () => {
    const handler = vi.fn();
    manager.on(AFTER_AGENT_DISPATCH, handler);

    const payload: AgentDispatchPayload = {
      agentId: 'Cyclops',
      taskId: 'task-1',
      messageType: 'coding-task',
      success: true,
    };

    await manager.emit(AFTER_AGENT_DISPATCH, payload);

    expect(handler).toHaveBeenCalledWith(payload);
  });

  it('should work with onMessageReceived event', async () => {
    const handler = vi.fn();
    manager.on(ON_MESSAGE_RECEIVED, handler);

    const payload: MessageReceivedPayload = {
      messageId: 'MSG-001',
      taskId: 'task-1',
      from: 'Odin',
      to: 'Cyclops',
      messageType: 'coding-task',
    };

    await manager.emit(ON_MESSAGE_RECEIVED, payload);

    expect(handler).toHaveBeenCalledWith(payload);
  });

  it('should work with onError event', async () => {
    const handler = vi.fn();
    manager.on(ON_ERROR, handler);

    const payload: ErrorPayload = {
      message: 'Something failed',
      name: 'TestError',
      source: 'pipeline',
    };

    await manager.emit(ON_ERROR, payload);

    expect(handler).toHaveBeenCalledWith(payload);
  });

  it('should work with onSessionStart event', async () => {
    const handler = vi.fn();
    manager.on(ON_SESSION_START, handler);

    const payload: SessionStartPayload = {
      sessionId: 'ses-001',
      startedAt: new Date().toISOString(),
    };

    await manager.emit(ON_SESSION_START, payload);

    expect(handler).toHaveBeenCalledWith(payload);
  });

  it('should work with onSessionEnd event', async () => {
    const handler = vi.fn();
    manager.on(ON_SESSION_END, handler);

    const payload: SessionEndPayload = {
      sessionId: 'ses-001',
      endedAt: new Date().toISOString(),
      summary: 'Session completed successfully',
    };

    await manager.emit(ON_SESSION_END, payload);

    expect(handler).toHaveBeenCalledWith(payload);
  });

  it('should not affect other events when removing a handler', async () => {
    const handler = vi.fn();
    manager.on(BEFORE_TASK_TRANSITION, handler);
    manager.on(AFTER_TASK_TRANSITION, handler);

    manager.off(BEFORE_TASK_TRANSITION, handler);

    expect(manager.listenerCount(BEFORE_TASK_TRANSITION)).toBe(0);
    expect(manager.listenerCount(AFTER_TASK_TRANSITION)).toBe(1);
  });

  it('should handle off() for non-existent event gracefully', () => {
    const handler = vi.fn();
    expect(() => {
      manager.off(BEFORE_TASK_TRANSITION, handler);
    }).not.toThrow();
  });

  it('should handle off() for non-existent handler gracefully', () => {
    const handler1 = vi.fn();
    const handler2 = vi.fn();
    manager.on(BEFORE_TASK_TRANSITION, handler1);

    expect(() => {
      manager.off(BEFORE_TASK_TRANSITION, handler2);
    }).not.toThrow();

    expect(manager.listenerCount(BEFORE_TASK_TRANSITION)).toBe(1);
  });

  it('should allow re-registering the same handler (dedup via Set)', async () => {
    const handler = vi.fn();
    manager.on(BEFORE_TASK_TRANSITION, handler);
    manager.on(BEFORE_TASK_TRANSITION, handler);

    expect(manager.listenerCount(BEFORE_TASK_TRANSITION)).toBe(1);

    await manager.emit(BEFORE_TASK_TRANSITION, {
      taskId: 'task-1',
      from: 'CREATED',
      to: 'INDEXING',
    });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('should export all 8 hook event constants', () => {
    expect(BEFORE_TASK_TRANSITION).toBe('beforeTaskTransition');
    expect(AFTER_TASK_TRANSITION).toBe('afterTaskTransition');
    expect(BEFORE_AGENT_DISPATCH).toBe('beforeAgentDispatch');
    expect(AFTER_AGENT_DISPATCH).toBe('afterAgentDispatch');
    expect(ON_MESSAGE_RECEIVED).toBe('onMessageReceived');
    expect(ON_ERROR).toBe('onError');
    expect(ON_SESSION_START).toBe('onSessionStart');
    expect(ON_SESSION_END).toBe('onSessionEnd');
  });

  it('should export a singleton hookManager instance', () => {
    expect(hookManager).toBeInstanceOf(HookManager);
  });

  it('should clear only the target event with clear()', async () => {
    const handler1 = vi.fn();
    const handler2 = vi.fn();
    manager.on(BEFORE_TASK_TRANSITION, handler1);
    manager.on(ON_SESSION_START, handler2);

    manager.clear();

    expect(manager.listenerCount(BEFORE_TASK_TRANSITION)).toBe(0);
    expect(manager.listenerCount(ON_SESSION_START)).toBe(0);
  });

  it('should support multiple different event types simultaneously', async () => {
    const transitionHandler = vi.fn();
    const dispatchHandler = vi.fn();
    const messageHandler = vi.fn();

    manager.on(BEFORE_TASK_TRANSITION, transitionHandler);
    manager.on(BEFORE_AGENT_DISPATCH, dispatchHandler);
    manager.on(ON_MESSAGE_RECEIVED, messageHandler);

    await manager.emit(BEFORE_TASK_TRANSITION, {
      taskId: 'task-1',
      from: 'CREATED',
      to: 'INDEXING',
    });

    await manager.emit(BEFORE_AGENT_DISPATCH, {
      agentId: 'Cyclops',
      taskId: 'task-1',
      messageType: 'coding-task',
    });

    await manager.emit(ON_MESSAGE_RECEIVED, {
      messageId: 'MSG-001',
      taskId: 'task-1',
      from: 'Odin',
      to: 'Cyclops',
      messageType: 'coding-task',
    });

    expect(transitionHandler).toHaveBeenCalledTimes(1);
    expect(dispatchHandler).toHaveBeenCalledTimes(1);
    expect(messageHandler).toHaveBeenCalledTimes(1);
  });

  it('should execute handlers in registration order', async () => {
    const order: number[] = [];
    manager.on(BEFORE_TASK_TRANSITION, () => { order.push(1); });
    manager.on(BEFORE_TASK_TRANSITION, () => { order.push(2); });
    manager.on(BEFORE_TASK_TRANSITION, () => { order.push(3); });

    await manager.emit(BEFORE_TASK_TRANSITION, {
      taskId: 'task-1',
      from: 'CREATED',
      to: 'INDEXING',
    });

    expect(order).toEqual([1, 2, 3]);
  });
});
