import * as fs from 'node:fs';
import * as path from 'node:path';
import { SeapConfigSchema, type SeapConfigSchemaType } from './schema.js';
import { migrateConfig, type Migration } from './migration.js';

function stripJsoncComments(text: string): string {
  let result = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '/' && next === '/') {
      i = text.indexOf('\n', i);
      if (i === -1) break;
      continue;
    }
    if (ch === '/' && next === '*') {
      i = text.indexOf('*/', i + 2);
      if (i === -1) break;
      i += 2;
      continue;
    }
    if (ch === '"') {
      const close = text.indexOf('"', i + 1);
      if (close === -1) { result += text.slice(i); break; }
      result += text.slice(i, close + 1);
      i = close + 1;
      continue;
    }
    if (ch === '\'' && next === '\'') {
      i += 2;
      continue;
    }
    result += ch;
    i++;
  }
  return result;
}

function stripTrailingCommas(text: string): string {
  return text.replaceAll(/,(\s*[}\]])/g, '$1');
}

export function parseJsonc(text: string): unknown {
  const stripped = stripJsoncComments(text);
  const cleaned = stripTrailingCommas(stripped);
  return JSON.parse(cleaned);
}

export function readJsoncFile(filePath: string): unknown {
  const text = fs.readFileSync(filePath, 'utf-8');
  return parseJsonc(text);
}

export interface ConfigLayer {
  name: string;
  priority: number;
  data: Record<string, unknown>;
}

function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = { ...target };
  for (const [key, value] of Object.entries(source)) {
    if (
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      typeof result[key] === 'object' &&
      result[key] !== null &&
      !Array.isArray(result[key])
    ) {
      result[key] = deepMerge(result[key] as Record<string, unknown>, value as Record<string, unknown>);
    } else {
      result[key] = value;
    }
    if (value === undefined) delete result[key];
  }
  return result;
}

export interface SeapConfig {
  agents?: Record<string, unknown>;
  hooks?: Record<string, unknown>;
  llm?: Record<string, unknown>;
  squads?: Record<string, unknown>;
  telemetry?: Record<string, unknown>;
  plugins?: Record<string, unknown>;
  workspace?: string;
  version?: string;
}

function configDir(): string {
  const cwd = process.cwd();
  const seapDir = path.join(cwd, '.SEAP', 'config');
  if (!fs.existsSync(seapDir)) {
    fs.mkdirSync(seapDir, { recursive: true });
  }
  return seapDir;
}

function tryReadConfig(dir: string, fileName: string): Record<string, unknown> | null {
  const filePath = path.join(dir, fileName);
  if (!fs.existsSync(filePath)) return null;
  try {
    return readJsoncFile(filePath) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function loadConfig(options?: { dir?: string; envPrefix?: string }): SeapConfig {
  const envPrefix = options?.envPrefix ?? 'SEAP_';
  const baseDir = options?.dir ?? configDir();

  const layers: ConfigLayer[] = [];
  const version = '1.0.0';

  const defaults: Record<string, unknown> = {
    agents: { maxConcurrency: 5, defaultTimeout: 30000 },
    hooks: { enabled: true },
    llm: { provider: 'opencode', model: 'default', fallbacks: [] },
    squads: { maxMembers: 10, defaultStrategy: 'fan-out' },
    telemetry: { enabled: false, level: 'info' },
    plugins: { allowedSources: ['local'] },
    version,
  };
  layers.push({ name: 'defaults', priority: 0, data: defaults });

  const defaultConfig = tryReadConfig(baseDir, 'default.json');
  if (defaultConfig) {
    layers.push({ name: 'default.json', priority: 1, data: defaultConfig as Record<string, unknown> });
  }

  const projectConfig = tryReadConfig(baseDir, 'project.json');
  if (projectConfig) {
    layers.push({ name: 'project.json', priority: 2, data: projectConfig as Record<string, unknown> });
  }

  const envConfig: Record<string, unknown> = {};
  const prefixLen = envPrefix.length;
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith(envPrefix)) {
      const configKey = key.slice(prefixLen).toLowerCase().replace(/_/g, '.');
      envConfig[configKey] = value;
    }
  }
  if (Object.keys(envConfig).length > 0) {
    layers.push({ name: 'env', priority: 3, data: envConfig });
  }

  layers.sort((a, b) => a.priority - b.priority);
  let merged: Record<string, unknown> = {};
  for (const layer of layers) {
    merged = deepMerge(merged, layer.data);
  }

  const migrations = loadMigrations(baseDir);
  let migrated = merged;
  if (migrations.length > 0) {
    migrated = migrateConfig(merged, migrations) as Record<string, unknown>;
  }

  const schema = SeapConfigSchema();
  const parsed = schema.parse(migrated);
  return parsed;
}

function loadMigrations(dir: string): Migration[] {
  const migrationsDir = path.join(dir, 'migrations');
  if (!fs.existsSync(migrationsDir)) return [];
  const files = fs.readdirSync(migrationsDir).filter(f => f.endsWith('.json'));
  const migrations: Migration[] = [];
  for (const file of files) {
    try {
      const data = readJsoncFile(path.join(migrationsDir, file)) as { from?: string; to?: string; changes?: Record<string, unknown> };
      if (data.from && data.to) {
        migrations.push({ from: data.from, to: data.to, changes: data.changes ?? {} });
      }
    } catch {
      continue;
    }
  }
  return migrations.sort((a, b) => a.from.localeCompare(b.from));
}
