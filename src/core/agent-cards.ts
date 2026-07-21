import type { AgentCard } from './agent-registry.js';

/**
 * Template data for the 7 primary agents in the SEAP Pantheon.
 * This array is the canonical source — initRegistry() writes each entry
 * as a JSON card file and builds the registry index from it.
 */
export const PRIMARY_AGENTS: AgentCard[] = [
  {
    id: 'Odin',
    name: 'Odin',
    layer: 'Governance',
    mission: 'Understand, decide, and command.',
    capabilities: [
      'Task Planning',
      'Workflow Management',
      'Agent Routing',
      'Human Approval',
      'Session Management',
      'Parallel Coordination',
      'Resource Allocation',
    ],
    activation: 'primary',
    cardPath: 'agent-cards/odin.card.json',
  },
  {
    id: 'Heimdall',
    name: 'Heimdall',
    layer: 'Intelligence',
    mission: 'See and understand the entire codebase.',
    capabilities: [
      'CodeGraph Engine',
      'Symbol Indexing',
      'Dependency Mapping',
      'Call Graph',
      'Reference Graph',
      'Semantic Search',
      'Impact Analysis',
      'Repository Intelligence',
    ],
    activation: 'primary',
    cardPath: 'agent-cards/heimdall.card.json',
  },
  {
    id: 'Cerberus',
    name: 'Cerberus',
    layer: 'Analysis',
    mission: 'Investigate every failure.',
    capabilities: [
      'Root Cause Analysis',
      'Log Analysis',
      'Bug Classification',
    ],
    activation: 'primary',
    cardPath: 'agent-cards/cerberus.card.json',
  },
  {
    id: 'Daedalus',
    name: 'Daedalus',
    layer: 'Analysis',
    mission: 'Understand how the system is built.',
    capabilities: [
      'Architecture Analysis',
      'Domain Mapping',
      'Dependency Analysis',
    ],
    activation: 'primary',
    cardPath: 'agent-cards/daedalus.card.json',
  },
  {
    id: 'Cyclops',
    name: 'Cyclops',
    layer: 'Execution',
    mission: 'Build and modify software.',
    capabilities: [
      'Feature Implementation',
      'Code Modification',
      'Refactoring',
      'Bug Fixes',
    ],
    activation: 'primary',
    cardPath: 'agent-cards/cyclops.card.json',
  },
  {
    id: 'Talos',
    name: 'Talos',
    layer: 'Execution',
    mission: 'Verify everything.',
    capabilities: [
      'Unit Tests',
      'Integration Tests',
      'Regression Tests',
      'Edge Cases',
    ],
    activation: 'primary',
    cardPath: 'agent-cards/talos.card.json',
  },
  {
    id: 'Griffin',
    name: 'Griffin',
    layer: 'Execution',
    mission: 'Protect quality and safety.',
    capabilities: [
      'Code Review',
      'Security Review',
      'Complexity Analysis',
      'Performance Review',
    ],
    activation: 'primary',
    cardPath: 'agent-cards/griffin.card.json',
  },
];
