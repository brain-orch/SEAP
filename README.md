# SEAP — Self-Evolving Agent Plugin

<!-- badge-placeholder: test-status -->
![Test Status](https://img.shields.io/badge/tests-653%20passing-brightgreen)
<!-- badge-placeholder: version -->
![Version](https://img.shields.io/badge/version-1.0.0-blue)
<!-- badge-placeholder: license -->
![License](https://img.shields.io/badge/license-MIT-yellow)

**Multi-agent ecosystem for autonomous software development — with human oversight.**

SEAP orchestrates **23 specialized agents** across **7 layers** (Governance, Intelligence, Analysis, Execution, Platform, Knowledge, Core) to understand codebases, plan solutions, write code, run tests, schedule tasks, and perform reviews — all coordinated through a file-based message bus with full HITL safety gates.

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

# Run the test suite (557 tests)
npm test
```

---

## Architecture

Full architecture documented in `SEAP_Master_Blueprint_v1.0.md` (design artifact, not included in repository).

### Layer Structure

| Layer | Agents | Role |
|-------|--------|------|
| **Governance** | Odin, Themis, Tyr, Merlin | Decide, route, plan, monitor |
| **Intelligence** | Heimdall, Janus, Hecate, Apollo, Mimir | Search, index, research, predict |
| **Analysis** | Cerberus, Daedalus, Morpheus, Nemesis | Investigate failures, map architecture, detect conflicts, prioritize |
| **Execution** | Cyclops, Talos, Griffin, Vulcan | Build, test, review, deploy |
| **Platform** | Hermes, Chronos, Phoenix, Selene | Git ops, schedule, recover, lifecycle |
| **Knowledge** | Echo, Iris | Document, UX review |
| **Core** | Message Bus, Pipeline, Task Lifecycle, Watchdog, Process Cycle, HITL Gate, LLM Router | Infrastructure |

### Workspace Structure

```
.SEAP/
  agent-cards/        — Agent definition files (card per agent)
  inbox/              — Incoming messages (processed → inbox/processed/)
  outbox/             — Outgoing messages (atomic write)
  event-queue/        — Append-only event logs (JSONL per task)
  tasks/              — Task state files (JSON per task, 13-state lifecycle)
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

### Governance

| Agent | Mission | Capabilities |
|-------|---------|--------------|
| **Odin** | Understand, decide, and command. | Task Planning, Workflow Management, Agent Routing, Human Approval, Session Management, Parallel Coordination, Resource Allocation |
| **Themis** | Enforce rules, policies, and standards. | Policy Enforcement, Compliance Checking, Audit Logging |
| **Tyr** | Evaluate tradeoffs and make optimal decisions. | Decision Analysis, Cost-Benefit Analysis, Alternative Evaluation |
| **Merlin** | Plan and forecast project trajectories. | Roadmap Generation, Milestone Tracking, Dependency Forecasting |

### Intelligence

| Agent | Mission | Capabilities |
|-------|---------|--------------|
| **Heimdall** | See and understand the entire codebase. | CodeGraph Engine, Symbol Indexing, Dependency Mapping, Call Graph, Reference Graph, Semantic Search, Impact Analysis, Repository Intelligence |
| **Janus** | Bridge past and present decisions. | Decision Memory, Pattern Recognition, Context Retrieval |
| **Hecate** | Research, learn, and explore. | Web Research, Documentation Mining, API Discovery, Best Practices |
| **Apollo** | Predict and forecast trends. | Risk Prediction, Trend Forecasting, Impact Prediction |
| **Mimir** | Store and retrieve organizational knowledge. | Knowledge Base, Semantic Search, Context Assembly |

### Analysis

| Agent | Mission | Capabilities |
|-------|---------|--------------|
| **Cerberus** | Investigate every failure. | Root Cause Analysis, Log Analysis, Bug Classification |
| **Daedalus** | Understand how the system is built. | Architecture Analysis, Domain Mapping, Dependency Analysis |
| **Morpheus** | Analyze dependencies and detect conflicts. | Dependency Resolution, Conflict Detection, Compatibility Analysis |
| **Nemesis** | Prioritize and track issues. | Issue Ranking, Severity Classification, Remediation Tracking |

### Execution

| Agent | Mission | Capabilities |
|-------|---------|--------------|
| **Cyclops** | Build and modify software. | Feature Implementation, Code Modification, Refactoring, Bug Fixes |
| **Talos** | Verify everything. | Unit Tests, Integration Tests, Regression Tests, Edge Cases |
| **Griffin** | Protect quality and safety. | Code Review, Security Review, Complexity Analysis, Performance Review |
| **Vulcan** | Build, package, and deliver. | Build Automation, Artifact Management, Release Orchestration |

### Platform

| Agent | Mission | Capabilities |
|-------|---------|--------------|
| **Hermes** | Mediate communication with external systems. | Git Operations, Change Management, Sync Coordination |
| **Chronos** | Schedule and orchestrate timed operations. | Task Scheduling, Queue Management, Cron Jobs, Retry Policies |
| **Phoenix** | Recover from failures and restore health. | Failure Recovery, Auto-Retry with Backoff, State Restoration |
| **Selene** | Manage task and agent lifecycle. | Lifecycle Hooks, Cleanup, GC, Resource Tracking |

### Knowledge

| Agent | Mission | Capabilities |
|-------|---------|--------------|
| **Echo** | Document everything. | Documentation Generation, Changelog Creation, Report Generation |
| **Iris** | Evaluate and improve user experience. | UX Review, Accessibility Audit, Usability Recommendations |

---

## Key Subsystems

### Task Lifecycle
13-state finite state machine: `CREATED → ASSIGNED → IN_PROGRESS → REVIEW → ... → COMPLETED / FAILED / ARCHIVED`. Every transition is persisted atomically.

### Message Bus
File-based asynchronous messaging with atomic JSONL writes. Agents communicate by writing/reading messages in `inbox/` and `outbox/`. Processed messages are archived, never deleted.

### Chronos Scheduler
Cron-based scheduling engine with task queuing. Supports `scheduleTask()` for one-shot delays, `registerCron()` for recurring schedules, and `processQueue()` with concurrency limits.

### Process Pipeline
Lock-based concurrent processing cycle: scan inbox → dispatch tasks → execute agents → detect timeouts → recover failures. Integrated with Watchdog for stalled-task detection.

### HITL Gate
Human-in-the-Loop safety gate. Certain state transitions (e.g., `PLANNING → APPROVED`) require explicit human approval via `WAITING_FOR_APPROVAL` state.

### LLM Router
Real dispatch to OpenCode Zen API. Each agent receives a system prompt and instruction, with structured responses. Includes fallback for error handling.

---

## Safety

- **Human-in-the-Loop (HITL):** Critical decisions require human approval before execution.
- **Agent Isolation:** Each agent operates in its own context; no shared mutable state.
- **Event-Driven:** All communication flows through the file-based message bus with append-only logs.
- **Persistent State:** Task state, plans, and evidence survive across sessions.
- **Lock-Based Concurrency:** Process cycle uses file locks to prevent race conditions.

---

## Development

```bash
# Type-check without emitting (zero errors)
npx tsc --noEmit

# Run all tests (557 tests)
npm test

# Run a specific test file
npx vitest run src/test/chronos.test.ts

# Run integration tests only
npx vitest run src/test/integration.test.ts

# Run tests excluding LLM-dependent tests
npx vitest run --exclude src/test/llm-router.test.ts

# Build
npm run build

# Lint
npm run lint

# Initialize workspace
npm run odin init
```

---

## Project Stats

| Metric | Value |
|--------|-------|
| Core modules | 35 |
| Agents (real handlers) | 23 |
| Test files | 38 |
| Tests | 557 ✅ |
| TypeScript | `tsc --noEmit` — zero errors ✅ |
| Build | `npm run build` — clean ✅ |
| Lint | `npm run lint` — clean ✅ |
