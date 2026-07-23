import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {
  parseJsonc,
  loadConfig,
} from '../config/loader.js';
import {
  SeapConfigSchema,
} from '../config/schema.js';
import {
  migrateConfig,
  createMigration,
} from '../config/migration.js';
import * as configIndex from '../config/index.js';

describe('Config Pipeline', () => {
  let tmpDir: string;
  let origCwd: () => string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seap-config-test-'));
    process.env.SEAP_TEST_KEY = 'env-value';
    origCwd = process.cwd.bind(process.cwd);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.SEAP_TEST_KEY;
    process.cwd = origCwd;
  });

  it('should parse JSONC with comments', () => {
    const result = parseJsonc('{ "key": "value" /* comment */ }');
    expect(result).toEqual({ key: 'value' });
  });

  it('should parse JSONC with trailing commas', () => {
    const result = parseJsonc('{ "a": 1, "b": 2, }');
    expect(result).toEqual({ a: 1, b: 2 });
  });

  it('should parse JSONC with single-line comments', () => {
    const result = parseJsonc('{ "key": "value" // comment\n}');
    expect(result).toEqual({ key: 'value' });
  });

  it('should parse JSONC with multi-line comments', () => {
    const result = parseJsonc('{ /* comment */ "key": "value" }');
    expect(result).toEqual({ key: 'value' });
  });

  it('should throw on invalid JSON', () => {
    expect(() => parseJsonc('{ invalid }')).toThrow();
  });

  it('should load defaults without any config files', () => {
    const config = loadConfig({ dir: tmpDir });
    expect(config.agents).toBeDefined();
    expect(config.agents?.maxConcurrency).toBe(5);
    expect(config.hooks?.enabled).toBe(true);
    expect(config.squads?.defaultStrategy).toBe('fan-out');
    expect(config.telemetry?.enabled).toBe(false);
  });

  it('should merge project config over defaults', () => {
    const seapConfigDir = path.join(tmpDir, '.SEAP', 'config');
    fs.mkdirSync(seapConfigDir, { recursive: true });
    fs.writeFileSync(path.join(seapConfigDir, 'default.json'), JSON.stringify({ telemetry: { enabled: true }, agents: { maxConcurrency: 8 } }));
    process.cwd = () => tmpDir;
    const config = loadConfig();
    expect(config.telemetry?.enabled).toBe(true);
    expect(config.agents?.maxConcurrency).toBe(8);
  });

  it('should provide Zod schema validation', () => {
    const schema = SeapConfigSchema();
    const valid = schema.parse({});
    expect(valid.agents).toBeDefined();
    expect(typeof schema.parse).toBe('function');
  });

  it('should reject invalid config values', () => {
    const schema = SeapConfigSchema();
    expect(() => schema.parse({ agents: { maxConcurrency: -1 } })).toThrow();
  });

  it('should validate squads strategy enum', () => {
    const schema = SeapConfigSchema();
    expect(() => schema.parse({ squads: { defaultStrategy: 'invalid' } })).toThrow();
    const valid = schema.parse({ squads: { defaultStrategy: 'debate' } });
    expect(valid.squads.defaultStrategy).toBe('debate');
  });

  it('should apply migrations', () => {
    const config = { oldKey: 'value' };
    const migration = createMigration('1.0.0', '1.1.0', { newKey: 'new-value' });
    const result = migrateConfig(config, [migration]);
    expect(result.oldKey).toBe('value');
    expect(result.newKey).toBe('new-value');
  });

  it('should handle migration with nested keys', () => {
    const config = { agents: { oldTimeout: 5000 } };
    const migration = createMigration('1.0.0', '1.1.0', { 'agents.defaultTimeout': 30000 });
    const result: Record<string, unknown> = migrateConfig(config, [migration]);
    expect((result.agents as Record<string, unknown>).oldTimeout).toBe(5000);
    expect((result.agents as Record<string, unknown>).defaultTimeout).toBe(30000);
  });

  it('should handle null values in migration (delete key)', () => {
    const config = { deprecatedKey: 'remove-me', keepKey: 'stay' };
    const migration = createMigration('1.0.0', '1.1.0', { deprecatedKey: null });
    const result = migrateConfig(config, [migration]);
    expect(result.deprecatedKey).toBeUndefined();
    expect(result.keepKey).toBe('stay');
  });

  it('should export createMigration function', () => {
    const migration = createMigration('1.0', '1.1', { key: 'val' });
    expect(migration.from).toBe('1.0');
    expect(migration.to).toBe('1.1');
    expect(migration.changes).toEqual({ key: 'val' });
  });

  it('should handle empty migrations array', () => {
    const config = { key: 'value' };
    const result = migrateConfig(config, []);
    expect(result).toEqual({ key: 'value' });
  });

  it('should expose config types from index', () => {
    expect(configIndex.loadConfig).toBeDefined();
    expect(configIndex.SeapConfigSchema).toBeDefined();
    expect(configIndex.migrateConfig).toBeDefined();
    expect(configIndex.createMigration).toBeDefined();
  });
});
