# SEAP — Self-Evolving Agent Plugin

<!-- badge-placeholder: test-status -->
![Test Status](https://img.shields.io/badge/tests-passing-brightgreen)
<!-- badge-placeholder: version -->
![Version](https://img.shields.io/badge/version-1.0.0-blue)
<!-- badge-placeholder: license -->
![License](https://img.shields.io/badge/license-ISC-lightgrey)

**Multi-agent ecosystem for autonomous software development — with human oversight.**

SEAP orchestrates 7 specialized agents across 4 layers (Governance, Intelligence, Analysis, Execution) to understand codebases, plan solutions, write code, run tests, and perform reviews — all coordinated by the ODIN master orchestrator through a file-based message bus.

---

## Prerequisites

- **Node.js** >= 18
- **npm**

---

## Quick Start

```bash
# Install dependencies
npm install

# Initialize the SEAP workspace (.SEAP/ directory + agent registry)
npm run odin init

# Run the test suite
npm test
```

---

## Architecture

See the full architecture in [SEAP_Master_Blueprint_v1.0.md](./SEAP_Master_Blueprint_v1.0.md).

### Workspace Structure

```
.SEAP/
  agent-cards/        — Agent definition files (card per agent)
  inbox/              — Incoming messages (processed → inbox/processed/)
  outbox/             — Outgoing messages (atomic write)
  event-queue/        — Append-only event logs (JSONL per task)
  tasks/              — Task state files (JSON per task)
  plans/              — Plan objects (JSON per plan)
  evidence/           — Evidence artifacts (test results, reviews)
  codegraph/          — CodeGraph workspace root
  codegraph/symbols/  — Symbol index (functions, classes, types)
  codegraph/deps/     — Dependency graph data
  codegraph/callgraph/ — Call graph data (caller→callee edges)
  codegraph/refs/     — Cross-reference index
```

---

## Agent Registry

7 primary agents organized in 4 layers, totaling 23 capabilities:

| Layer | Agent | Mission | Capabilities |
|-------|-------|---------|--------------|
| **Governance** | **Odin** | Understand, decide, and command. | Task Planning, Workflow Management, Agent Routing, Human Approval, Session Management, Parallel Coordination, Resource Allocation |
| **Intelligence** | **Heimdall** | See and understand the entire codebase. | CodeGraph Engine, Symbol Indexing, Dependency Mapping, Call Graph, Reference Graph, Semantic Search, Impact Analysis, Repository Intelligence |
| **Analysis** | **Cerberus** | Investigate every failure. | Root Cause Analysis, Log Analysis, Bug Classification |
| **Analysis** | **Daedalus** | Understand how the system is built. | Architecture Analysis, Domain Mapping, Dependency Analysis |
| **Execution** | **Cyclops** | Build and modify software. | Feature Implementation, Code Modification, Refactoring, Bug Fixes |
| **Execution** | **Talos** | Verify everything. | Unit Tests, Integration Tests, Regression Tests, Edge Cases |
| **Execution** | **Griffin** | Protect quality and safety. | Code Review, Security Review, Complexity Analysis, Performance Review |

---

## Safety

- **Human-in-the-Loop (HITL):** Critical decisions require human approval before execution.
- **Agent Isolation:** Each agent operates in its own context; no shared mutable state.
- **Event-Driven:** All communication flows through the file-based message bus with append-only logs.
- **Persistent State:** Task state, plans, and evidence survive across sessions.

---

## Development

```bash
# Type-check without emitting
npx tsc --noEmit

# Run all tests
npm test

# Run a specific test file
npx vitest run src/test/workspace.test.ts

# Lint
npm run lint
```
