import { describe, it, expect } from 'vitest';
import { PRIMARY_AGENTS } from '../core/agent-cards.js';
import type { AgentId } from '../types/index.js';

describe('Agent Cards', () => {
  it('exports 19 agents (7 primary + 12 secondary)', () => {
    expect(PRIMARY_AGENTS).toHaveLength(19);
  });

  it('has 7 primary agents', () => {
    const primary = PRIMARY_AGENTS.filter((c) => c.activation === 'primary');
    expect(primary).toHaveLength(7);
  });

  it('has 12 secondary agents', () => {
    const secondary = PRIMARY_AGENTS.filter((c) => c.activation === 'secondary');
    expect(secondary).toHaveLength(12);
  });

  it('every card has required fields', () => {
    for (const card of PRIMARY_AGENTS) {
      expect(typeof card.id).toBe('string');
      expect(card.id.length).toBeGreaterThan(0);
      expect(typeof card.name).toBe('string');
      expect(card.name.length).toBeGreaterThan(0);
      expect(typeof card.layer).toBe('string');
      expect(typeof card.mission).toBe('string');
      expect(Array.isArray(card.capabilities)).toBe(true);
      expect(card.capabilities.length).toBeGreaterThan(0);
      expect(card.activation).toMatch(/^primary|secondary$/);
      expect(typeof card.cardPath).toBe('string');
      expect(card.cardPath).toMatch(/^agent-cards\/.+\.card\.json$/);
    }
  });

  it('has no duplicate IDs', () => {
    const ids = PRIMARY_AGENTS.map((c) => c.id);
    const unique = new Set(ids);
    expect(unique.size).toBe(ids.length);
  });

  it('all IDs are valid AgentId values', () => {
    const validAgentIds: AgentId[] = [
      'Odin', 'Heimdall', 'Cerberus', 'Daedalus',
      'Cyclops', 'Talos', 'Griffin',
      'Janus', 'Mimir', 'Echo', 'Hermes',
      'Hecate', 'Apollo', 'Morpheus', 'Nemesis',
      'Vulcan', 'Phoenix', 'Iris', 'Themis',
      'Tyr', 'Merlin', 'Chronos', 'Selene',
    ];
    const cardIds = PRIMARY_AGENTS.map((c) => c.id);
    for (const id of cardIds) {
      expect(validAgentIds).toContain(id);
    }
  });

  it('layers are one of Governance, Intelligence, Analysis, Execution, Platform, Knowledge', () => {
    const validLayers = ['Governance', 'Intelligence', 'Analysis', 'Execution', 'Platform', 'Knowledge'];
    for (const card of PRIMARY_AGENTS) {
      expect(validLayers).toContain(card.layer);
    }
  });

  it('primary agents are in correct layers', () => {
    const primary = PRIMARY_AGENTS.filter((c) => c.activation === 'primary');
    // Governance: Odin
    expect(primary.find((c) => c.id === 'Odin')?.layer).toBe('Governance');
    // Intelligence: Heimdall
    expect(primary.find((c) => c.id === 'Heimdall')?.layer).toBe('Intelligence');
    // Analysis: Cerberus, Daedalus
    expect(primary.find((c) => c.id === 'Cerberus')?.layer).toBe('Analysis');
    expect(primary.find((c) => c.id === 'Daedalus')?.layer).toBe('Analysis');
    // Execution: Cyclops, Talos, Griffin
    expect(primary.find((c) => c.id === 'Cyclops')?.layer).toBe('Execution');
    expect(primary.find((c) => c.id === 'Talos')?.layer).toBe('Execution');
    expect(primary.find((c) => c.id === 'Griffin')?.layer).toBe('Execution');
  });

  it('Chronos card has correct platform capabilities', () => {
    const chronos = PRIMARY_AGENTS.find((c) => c.id === 'Chronos')!;
    expect(chronos.mission).toContain('schedule');
    expect(chronos.layer).toBe('Platform');
    expect(chronos.capabilities).toContain('Scheduling');
    expect(chronos.capabilities).toContain('Queue Management');
    expect(chronos.capabilities).toContain('Timer/Cron');
  });

  it('every cardPath uses consistent naming', () => {
    for (const card of PRIMARY_AGENTS) {
      expect(card.cardPath).toBe(`agent-cards/${card.id.toLowerCase()}.card.json`);
    }
  });
});
