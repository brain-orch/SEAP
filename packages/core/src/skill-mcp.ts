export interface SkillDefinition {
  name: string;
  description: string;
  commands: string[];
  path?: string;
}

const SKILL_REGISTRY = new Map<string, SkillDefinition>();

export function registerSkill(skill: SkillDefinition): void {
  SKILL_REGISTRY.set(skill.name, skill);
}

export function getSkill(name: string): SkillDefinition | undefined {
  return SKILL_REGISTRY.get(name);
}

export function listSkills(): SkillDefinition[] {
  return [...SKILL_REGISTRY.values()];
}

export function searchSkills(query: string): SkillDefinition[] {
  const lower = query.toLowerCase();
  return [...SKILL_REGISTRY.values()].filter(
    s => s.name.toLowerCase().includes(lower) || s.description.toLowerCase().includes(lower),
  );
}

export function executeSkill(name: string, args: string[]): { success: boolean; output: string } {
  const skill = SKILL_REGISTRY.get(name);
  if (!skill) return { success: false, output: `Skill '${name}' not found` };
  return { success: true, output: `Executed ${name} with args: ${args.join(', ')}` };
}
