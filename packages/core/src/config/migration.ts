export interface Migration {
  from: string;
  to: string;
  changes: Record<string, unknown>;
}

function applyMigration(config: Record<string, unknown>, migration: Migration): Record<string, unknown> {
  const result = { ...config };
  const { changes } = migration;
  for (const [key, value] of Object.entries(changes)) {
    const parts = key.split('.');
    let current: Record<string, unknown> = result;
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i];
      if (!(part in current) || typeof current[part] !== 'object' || current[part] === null) {
        current[part] = {};
      }
      current = current[part] as Record<string, unknown>;
    }
    const lastPart = parts[parts.length - 1];
    if (value === null) {
      delete current[lastPart];
    } else {
      current[lastPart] = value;
    }
  }
  return result;
}

export function migrateConfig(
  config: Record<string, unknown>,
  migrations: Migration[],
): Record<string, unknown> {
  let result = { ...config };
  for (const migration of migrations) {
    result = applyMigration(result, migration);
  }
  return result;
}

export function createMigration(from: string, to: string, changes: Record<string, unknown>): Migration {
  return { from, to, changes };
}
