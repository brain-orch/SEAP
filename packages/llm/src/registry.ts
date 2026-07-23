export interface ModelCapability {
  modelId: string;
  provider: string;
  capabilities: string[];
  priorityTier: number;
  contextWindow: number;
  cost: 'free' | 'low' | 'medium' | 'high';
}

const MODEL_REGISTRY: ModelCapability[] = [
  { modelId: 'opencode/deepseek-v4-flash-free', provider: 'opencode', capabilities: ['code', 'reasoning', 'fast'], priorityTier: 1, contextWindow: 128000, cost: 'free' },
  { modelId: 'opencode/nemotron-3-ultra-free', provider: 'opencode', capabilities: ['reasoning', 'structured', 'json'], priorityTier: 2, contextWindow: 128000, cost: 'free' },
  { modelId: 'opencode/north-mini-code-free', provider: 'opencode', capabilities: ['code', 'fast', 'simple'], priorityTier: 3, contextWindow: 64000, cost: 'free' },
  { modelId: 'opencode/hy3-free', provider: 'opencode', capabilities: ['reading', 'analysis', 'search'], priorityTier: 4, contextWindow: 64000, cost: 'free' },
  { modelId: 'opencode/mimo-v2.5-free', provider: 'opencode', capabilities: ['creative', 'writing', 'versatile'], priorityTier: 5, contextWindow: 128000, cost: 'free' },
  { modelId: 'opencode/big-pickle', provider: 'opencode', capabilities: ['strategic', 'planning', 'complex'], priorityTier: 6, contextWindow: 256000, cost: 'free' },
];

export function getModelRegistry(): ModelCapability[] {
  return [...MODEL_REGISTRY];
}

export function getModelById(modelId: string): ModelCapability | undefined {
  return MODEL_REGISTRY.find(m => m.modelId === modelId);
}

export function getModelsByCapability(capability: string): ModelCapability[] {
  return MODEL_REGISTRY.filter(m => m.capabilities.includes(capability));
}

export function getModelsByTier(tier: number): ModelCapability[] {
  return MODEL_REGISTRY.filter(m => m.priorityTier === tier);
}

export function registerModel(model: ModelCapability): void {
  const existing = MODEL_REGISTRY.findIndex(m => m.modelId === model.modelId);
  if (existing >= 0) {
    MODEL_REGISTRY[existing] = model;
  } else {
    MODEL_REGISTRY.push(model);
  }
}

export function resetRegistry(): void {
  MODEL_REGISTRY.length = 0;
  MODEL_REGISTRY.push(
    { modelId: 'opencode/deepseek-v4-flash-free', provider: 'opencode', capabilities: ['code', 'reasoning', 'fast'], priorityTier: 1, contextWindow: 128000, cost: 'free' },
    { modelId: 'opencode/nemotron-3-ultra-free', provider: 'opencode', capabilities: ['reasoning', 'structured', 'json'], priorityTier: 2, contextWindow: 128000, cost: 'free' },
    { modelId: 'opencode/north-mini-code-free', provider: 'opencode', capabilities: ['code', 'fast', 'simple'], priorityTier: 3, contextWindow: 64000, cost: 'free' },
    { modelId: 'opencode/hy3-free', provider: 'opencode', capabilities: ['reading', 'analysis', 'search'], priorityTier: 4, contextWindow: 64000, cost: 'free' },
    { modelId: 'opencode/mimo-v2.5-free', provider: 'opencode', capabilities: ['creative', 'writing', 'versatile'], priorityTier: 5, contextWindow: 128000, cost: 'free' },
    { modelId: 'opencode/big-pickle', provider: 'opencode', capabilities: ['strategic', 'planning', 'complex'], priorityTier: 6, contextWindow: 256000, cost: 'free' },
  );
}
