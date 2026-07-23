import { z } from 'zod';

export interface SeapConfigSchemaType {
  agents: {
    maxConcurrency: number;
    defaultTimeout: number;
  };
  hooks: {
    enabled: boolean;
  };
  llm: {
    provider: string;
    model: string;
    fallbacks: string[];
  };
  squads: {
    maxMembers: number;
    defaultStrategy: string;
  };
  telemetry: {
    enabled: boolean;
    level: string;
  };
  plugins: {
    allowedSources: string[];
  };
  workspace?: string;
  version?: string;
}

export function SeapConfigSchema() {
  return z.object({
    agents: z.object({
      maxConcurrency: z.number().min(1).max(100).default(5),
      defaultTimeout: z.number().min(1000).max(300000).default(30000),
    }).default({} as never),
    hooks: z.object({
      enabled: z.boolean().default(true),
    }).default({} as never),
    llm: z.object({
      provider: z.string().default('opencode'),
      model: z.string().default('default'),
      fallbacks: z.array(z.string()).default([]),
    }).default({} as never),
    squads: z.object({
      maxMembers: z.number().min(1).max(100).default(10),
      defaultStrategy: z.enum(['fan-out', 'stakeholder', 'debate']).default('fan-out'),
    }).default({} as never),
    telemetry: z.object({
      enabled: z.boolean().default(false),
      level: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    }).default({} as never),
    plugins: z.object({
      allowedSources: z.array(z.string()).default(['local']),
    }).default({} as never),
  }).passthrough();
}
