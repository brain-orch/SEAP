// packages/core/src/index.ts — Barrel exports
// Only exports what actually exists in each module

// ── Workspace ───
export type { WorkspacePaths } from './workspace.js';
export { SEAPError, initWorkspace } from './workspace.js';

// ── Task Lifecycle ───
export type { TaskStatus, PlanObject, StateObject, TaskHistoryEntry, Task } from './task-lifecycle.js';
export { generateTaskId, createTask, canTransition, transitionTask, saveTask, loadTask, listTasks } from './task-lifecycle.js';

// ── Agent Registry ───
export type { AgentCard, AgentRegistryIndex } from './agent-registry.js';
export { initRegistry, getAgent, listAgents, discoverCapability, resetRegistry } from './agent-registry.js';
export { PRIMARY_AGENTS } from './agent-cards.js';

// ── Message Bus ───
export type { MessagePriority, SEAPMessageType, SEAPMessage, TaskEvent } from './message-bus.js';
export { createMessage, sendMessage, readInbox, logEvent, getEvents } from './message-bus.js';

// ── HITL Gate ───
export type { ApprovalRequest, ApprovalResult } from './hitl-gate.js';
export { getPendingApprovals, approveTask, rejectTask } from './hitl-gate.js';

// ── Selene (Health & Metrics) ───
export { checkHealth, collectMetrics, getTaskEvents } from './selene.js';

// ── Process Cycle ───
export { runProcessCycle } from './process-cycle.js';

// ── Agent Runtime ───
export { createRuntime, registerHandler, getHandler, registerDefaultHandlers, runAgentHandler } from './agent-runtime.js';
export type { AgentHandler, ProcessReport } from './agent-runtime.js';

// ── CodeGraph Scanner ───
export { scanProject, scanFile } from './codegraph-scanner.js';
export type { CodegraphSymbols, SymbolEntry } from './codegraph-scanner.js';

// ── CodeGraph Search ───
export { searchSymbols, searchByKind } from './codegraph-search.js';
export type { SearchResult } from './codegraph-search.js';

// ── CodeGraph Deps ───
export { buildProjectDeps, buildFileDeps } from './codegraph-deps.js';
export type { FileDeps, ImportEntry, ExportEntry } from './codegraph-deps.js';

// ── CodeGraph Impact ───
export { analyzeFileImpact } from './codegraph-impact.js';
export type { FileImpactReport, SymbolImpactReport } from './codegraph-impact.js';

// ── CodeGraph Call Graph ───
export { buildProjectCallGraph, buildFileCallGraph } from './codegraph-callgraph.js';
export type { FileCalls } from './codegraph-callgraph.js';

// ── CodeGraph Refs ───
export { buildProjectRefs, buildFileRefs } from './codegraph-refs.js';
export type { FileRefs } from './codegraph-refs.js';

// ── CodeGraph Utils ───
export { SKIP_DIRS, stripExtension, sha256, readJsonFile, collectSourceFiles } from './codegraph-utils.js';

// ── CodeGraph (Unified API) ───
export { runFullScan } from './codegraph.js';

// ── Intent Gate ───
export { classifyIntent } from './intent-gate.js';
export type { IntentCategory, IntentResult } from './intent-gate.js';

// ── Background Manager ───
export { BackgroundManager } from './background-manager.js';
export type { BgTask, BgTaskStatus } from './background-manager.js';

// ── Memory System ───
export { MemorySystem } from './memory.js';
export type { MemoryEntry, MemoryType, MemoryScope } from './memory.js';

// ── Filter Pipeline ───
export { checkComments, checkRules, checkGoalAlignment } from './filter-pipeline.js';
export type { FilterRule, FilterResult, GoalTodo } from './filter-pipeline.js';

// ── LLM Router ───
export { getModelForAgent, getSystemPrompt, dispatch, loadOverrideMap, resetOverrideMap } from '../../llm/src/router.js';

// ── Mimir Knowledge ───
export { addKnowledge, searchKnowledge, getRelated, buildGraph, exportGraph, ingestFromCodegraph } from './mimir-knowledge.js';
export type { KnowledgeEntry, KnowledgeRelation, KnowledgeGraph } from './mimir-knowledge.js';

// ── Janus Memory ───
export { startSession, endSession, recordDecision, recordEvent, getRecentContext, findSimilarFailures, recordPattern } from './janus-memory.js';
export type { SessionRecord, DecisionRecord, PatternRecord, MemoryStore } from './janus-memory.js';

// ── Echo Docs ───
export { generateReadme, generateChangelog, generateDataDictionary, generateAgentDocs } from './echo-docs.js';
export type { DocConfig } from './echo-docs.js';

// ── Chronos Scheduler ───
export { scheduleTask, cancelSchedule, getDueSchedules, listSchedules, enqueueTask, dequeueNext, updateQueueItem, getQueueStatus, processQueue, registerCron, getDueCronEntries, markCronFired, parseCronExpression } from './chronos.js';
export type { ScheduledTask, QueueItem, ScheduleResult, QueueStatus, CronEntry } from './chronos.js';

// ── Hermes Git ───
export { gitStatus, gitAdd, gitCommit, gitPush, gitLog, gitDiff, seapCommit } from './hermes-git.js';
export type { GitStatus, GitCommit } from './hermes-git.js';

// ── Phoenix Recovery ───
export { calculateBackoff } from './phoenix.js';
export type { FailedTaskContext, RecoveryPlan, RecoveryStep, RetryResult, HealthRestoreResult } from './phoenix.js';

// ── Watchdog ───
export { isStuck, autoRetry, runWatchdog } from './watchdog.js';
export type { WatchdogConfig, WatchdogReport } from './watchdog.js';

// ── Pipeline ───
export { getPipelineConfig, MESSAGE_ROUTING, DEFAULT_PIPELINE } from './pipeline.js';
export type { PipelineStrategy, PipelineConfig, PipelineContext, ProcessResult, PipelineSummary } from './pipeline.js';

// ── Apollo (Types only — functions are internal) ───
export type { AnalysisData, PredictionReport, RiskScore, TrendForecast } from './apollo.js';

// ── Nemesis (Types only) ───
export type { RiskAssessment, RiskFinding, ComplianceReport, ComplianceViolation, SecurityAuditResult, Vulnerability } from './nemesis.js';

// ── Morpheus (Types only) ───
export type { SimulationScenario, Dependency, SimulationResult, ConflictReport, RegressionImpact } from './morpheus.js';

// ── Vulcan (Types only) ───
export type { PerfProfile, Bottleneck, BundleAnalysis, BundleModule, OptimizationSuggestion } from './vulcan.js';

// ── Tyr (Types only) ───
export type { TradeoffOption, TradeoffReport, CostBenefitAnalysis, Alternative } from './tyr.js';

// ── Merlin (Types only) ───
export type { RoadmapPhase, Roadmap, Milestone, MilestoneStatus, MilestonePlan, DependencyForecast, ProjectContext } from './merlin.js';

// ── Themis (Types only) ───
export type { StandardsReport, StandardsViolation, PolicyReport, PolicyCheck, ConventionReport, ConventionIssue } from './themis.js';

// ── Hecate Research ───
export { synthesizeFindings, extractKeywords } from './hecate-research.js';
export type { ResearchResult, ResearchSource, FetchResult, ResearchError } from './hecate-research.js';

// ── Iris UX ───
export { reviewUI, reviewAccessibility, generateReport } from './iris-ux.js';
export type { UXFinding, UXReviewResult, UXReport } from './iris-ux.js';

// ── Hooks ───
export { HookManager, hookManager } from './hooks.js';
export {
  BEFORE_TASK_TRANSITION, AFTER_TASK_TRANSITION,
  BEFORE_AGENT_DISPATCH, AFTER_AGENT_DISPATCH,
  ON_MESSAGE_RECEIVED, ON_ERROR,
  ON_SESSION_START, ON_SESSION_END,
} from './hooks.js';
export type {
  HookEvent, HookListener, HookPayloadMap,
  TaskTransitionPayload, AgentDispatchPayload, MessageReceivedPayload,
  ErrorPayload, SessionStartPayload, SessionEndPayload,
} from './hooks.js';

// ── Telemetry ───
export { Telemetry } from './telemetry.js';
export type { TelemetryEvent, TelemetryRecord } from './telemetry.js';

// ── Skill MCP ───
export { registerSkill, getSkill, listSkills, searchSkills, executeSkill } from './skill-mcp.js';
export type { SkillDefinition } from './skill-mcp.js';

// ── LSP Client ───
export { LSPClient } from './lsp-client.js';
export type { LSPDiagnostic, LSPConfig } from './lsp-client.js';

// ── AST-Grep ───
export { findPattern, replacePattern } from './ast-grep.js';
export type { ASTPattern, ASTMatch } from './ast-grep.js';
