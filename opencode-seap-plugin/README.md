# OpenCode SEAP Plugin

MCP (Model Context Protocol) server exposing SEAP core tools for AI agent integration.

## Overview

This plugin provides a standardized MCP interface to the SEAP (Self-Evolving Agent Plugin) workspace. AI agents can use these tools to:

- Initialize and manage SEAP workspaces
- Create, track, approve, and reject tasks
- Run codegraph analysis (symbol search, dependencies, impact analysis)
- Monitor workspace health and metrics

## Installation

### Prerequisites

- Node.js >= 18
- SEAP project with initialized workspace (`.SEAP/` directory)

### Setup

```bash
# Navigate to the plugin directory
cd opencode-seap-plugin

# Install dependencies
npm install

# Build the plugin
npm run build
```

## Configuration for OpenCode

Add this plugin to your OpenCode configuration (`~/.config/opencode/opencode.json`):

```json
{
  "mcp": {
    "servers": {
      "seap": {
        "command": "tsx",
        "args": ["src/index.ts"],
        "cwd": "D:\\PRIBADI\\SEAP\\opencode-seap-plugin",
        "env": {}
      }
    }
  }
}
```

Or use the compiled version:

```json
{
  "mcp": {
    "servers": {
      "seap": {
        "command": "node",
        "args": ["dist/index.js"],
        "cwd": "D:\\PRIBADI\\SEAP\\opencode-seap-plugin",
        "env": {}
      }
    }
  }
}
```

## Available Tools

### Workspace Management

| Tool | Description |
|------|-------------|
| `seap_init` | Initialize a .SEAP workspace in the specified directory |

### Task Lifecycle

| Tool | Description |
|------|-------------|
| `seap_task_create` | Create a new task from a plan object |
| `seap_task_status` | Check task status and history |
| `seap_task_approve` | Approve a pending task (WAITING_FOR_APPROVAL → EXECUTING) |
| `seap_task_reject` | Reject a task with reason (WAITING_FOR_APPROVAL → PLANNING) |

### CodeGraph Analysis

| Tool | Description |
|------|-------------|
| `seap_codegraph_scan` | Run full codegraph pipeline (symbols, deps, callgraph, refs) |
| `seap_codegraph_find` | Search symbols by name with optional filters |
| `seap_codegraph_deps` | Show import/export dependencies for a file |
| `seap_codegraph_impact` | Analyze impact of modifying a file |

### Monitoring

| Tool | Description |
|------|-------------|
| `seap_health` | Check workspace health status |
| `seap_stats` | Get system metrics and error rates |

## Tool Examples

### Initialize Workspace

```json
{
  "tool": "seap_init",
  "arguments": {
    "path": "/path/to/project"
  }
}
```

### Create Task

```json
{
  "tool": "seap_task_create",
  "arguments": {
    "objective": "Implement user authentication",
    "target_files": ["src/auth.ts", "src/routes/login.ts"],
    "required_agents": ["Cyclops", "Talos"]
  }
}
```

### Search Symbols

```json
{
  "tool": "seap_codegraph_find",
  "arguments": {
    "query": "initWorkspace",
    "kind": "function",
    "exported_only": true
  }
}
```

### Impact Analysis

```json
{
  "tool": "seap_codegraph_impact",
  "arguments": {
    "file_path": "src/core/workspace.ts"
  }
}
```

## Development

```bash
# Type-check
npx tsc --noEmit

# Run tests
npm test

# Watch mode
npm run dev
```

## Architecture

The plugin dynamically imports SEAP core modules from the parent project:

```
SEAP/
├── src/core/           # SEAP core modules (imported by plugin)
│   ├── workspace.ts
│   ├── task-lifecycle.ts
│   ├── hitl-gate.ts
│   ├── selene.ts
│   └── codegraph-*.ts
└── opencode-seap-plugin/  # This MCP server
    ├── src/index.ts
    └── package.json
```

## Error Handling

All tools return structured JSON responses:

- **Success**: `{ success: true, ...data }`
- **Error**: `{ isError: true, content: [{ type: "text", text: "error message" }] }`

## License

ISC
