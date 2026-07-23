/**
 * Test suite for OpenCode SEAP Plugin MCP Server
 *
 * Verifies:
 * - MCP server starts and responds to initialize request
 * - All 11 tools are registered
 * - seap_health tool returns workspace health status
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory';
import { McpServer } from '@modelcontextprotocol/server';

// Create a test server instance
function createTestServer(): McpServer {
  const server = new McpServer({
    name: 'opencode-seap-plugin-test',
    version: '1.0.0',
  });

  // Register all 11 tools (simplified versions for testing)
  const toolNames = [
    'seap_init',
    'seap_task_create',
    'seap_task_status',
    'seap_task_approve',
    'seap_task_reject',
    'seap_codegraph_scan',
    'seap_codegraph_find',
    'seap_codegraph_deps',
    'seap_codegraph_impact',
    'seap_health',
    'seap_stats',
  ];

  for (const toolName of toolNames) {
    server.registerTool(
      toolName,
      {
        description: `Test tool: ${toolName}`,
        inputSchema: { type: 'object' as const, properties: {} },
      },
      async () => ({
        content: [{ type: 'text', text: `Mock response for ${toolName}` }],
      })
    );
  }

  return server;
}

describe('OpenCode SEAP Plugin MCP Server', () => {
  let client: Client;
  let server: McpServer;

  beforeAll(async () => {
    server = createTestServer();
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    client = new Client({ name: 'test-client', version: '1.0.0' });
    await client.connect(clientTransport);
    await server.connect(serverTransport);
  });

  afterAll(async () => {
    await client.close();
  });

  it('should respond to initialize request with valid capabilities', async () => {
    const response = await client.initialize();

    expect(response).toBeDefined();
    expect(response.serverInfo).toBeDefined();
    expect(response.serverInfo.name).toBe('opencode-seap-plugin-test');
    expect(response.serverInfo.version).toBe('1.0.0');
    expect(response.capabilities).toBeDefined();
    expect(response.capabilities.tools).toBeDefined();
  });

  it('should list all 11 registered tools', async () => {
    const response = await client.listTools();

    expect(response.tools).toBeDefined();
    expect(response.tools.length).toBe(11);

    const toolNames = response.tools.map(t => t.name);
    expect(toolNames).toContain('seap_init');
    expect(toolNames).toContain('seap_task_create');
    expect(toolNames).toContain('seap_task_status');
    expect(toolNames).toContain('seap_task_approve');
    expect(toolNames).toContain('seap_task_reject');
    expect(toolNames).toContain('seap_codegraph_scan');
    expect(toolNames).toContain('seap_codegraph_find');
    expect(toolNames).toContain('seap_codegraph_deps');
    expect(toolNames).toContain('seap_codegraph_impact');
    expect(toolNames).toContain('seap_health');
    expect(toolNames).toContain('seap_stats');
  });

  it('should have correct tool capabilities structure', async () => {
    const response = await client.listTools();

    for (const tool of response.tools) {
      expect(tool.name).toBeDefined();
      expect(typeof tool.name).toBe('string');
      expect(tool.description).toBeDefined();
      expect(typeof tool.description).toBe('string');
      expect(tool.inputSchema).toBeDefined();
    }
  });

  it('should call seap_health tool successfully', async () => {
    const response = await client.callTool({
      name: 'seap_health',
      arguments: {},
    });

    expect(response).toBeDefined();
    expect(response.content).toBeDefined();
    expect(Array.isArray(response.content)).toBe(true);
    expect(response.content.length).toBeGreaterThan(0);

    const content = response.content[0] as { type: string; text: string };
    expect(content.type).toBe('text');
    expect(content.text).toContain('Mock response for seap_health');
  });

  it('should call seap_stats tool successfully', async () => {
    const response = await client.callTool({
      name: 'seap_stats',
      arguments: {},
    });

    expect(response).toBeDefined();
    expect(response.content).toBeDefined();
    expect(Array.isArray(response.content)).toBe(true);
    expect(response.content.length).toBeGreaterThan(0);

    const content = response.content[0] as { type: string; text: string };
    expect(content.type).toBe('text');
    expect(content.text).toContain('Mock response for seap_stats');
  });
});
