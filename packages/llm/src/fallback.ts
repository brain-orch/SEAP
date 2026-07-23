import { getModelById, type ModelCapability } from './registry.js';

export interface FallbackResult {
  success: boolean;
  modelUsed: string | null;
  attempts: FallbackAttempt[];
}

export interface FallbackAttempt {
  modelId: string;
  status: 'success' | 'failed' | 'skipped';
  error?: string;
}

export function executeWithFallback(
  models: string[],
  dispatchFn: (modelId: string) => Promise<{ content: string; finishReason: 'stop' | 'length' | 'error' }>,
): Promise<FallbackResult> {
  return innerFallback(models, dispatchFn, 0, []);
}

async function innerFallback(
  models: string[],
  dispatchFn: (modelId: string) => Promise<{ content: string; finishReason: 'stop' | 'length' | 'error' }>,
  index: number,
  attempts: FallbackAttempt[],
): Promise<FallbackResult> {
  if (index >= models.length) {
    return { success: false, modelUsed: null, attempts };
  }

  const modelId = models[index];
  const modelInfo = getModelById(modelId);
  attempts.push({ modelId, status: 'failed' });

  try {
    const result = await dispatchFn(modelId);
    if (result.finishReason === 'error') {
      attempts[attempts.length - 1] = { modelId, status: 'failed', error: result.content };
      return innerFallback(models, dispatchFn, index + 1, attempts);
    }
    attempts[attempts.length - 1] = { modelId, status: 'success' };
    return { success: true, modelUsed: modelId, attempts };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    attempts[attempts.length - 1] = { modelId, status: 'failed', error: errorMsg };
    return innerFallback(models, dispatchFn, index + 1, attempts);
  }
}

export function buildFallbackChain(primary: string, fallbacks: string[] = []): string[] {
  const seen = new Set<string>();
  const chain: string[] = [];
  for (const model of [primary, ...fallbacks]) {
    if (!seen.has(model) && model) {
      seen.add(model);
      chain.push(model);
    }
  }
  return chain;
}
