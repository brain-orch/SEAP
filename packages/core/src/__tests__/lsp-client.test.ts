import { describe, it, expect } from 'vitest';
import { LSPClient } from '../lsp-client.js';

describe('LSPClient', () => {
  it('connects and disconnects', () => {
    const client = new LSPClient({ serverPath: '/mock/ts-server', language: 'typescript' });
    client.connect();
    expect(client.isConnected()).toBe(true);
    client.disconnect();
    expect(client.isConnected()).toBe(false);
  });

  it('returns diagnostics for content with any', () => {
    const client = new LSPClient({ serverPath: '/mock/ts-server', language: 'typescript' });
    client.connect();
    const diag = client.getDiagnostics('test.ts', 'const x: any = 1;');
    expect(diag.length).toBeGreaterThanOrEqual(1);
    expect(diag[0].severity).toBe('warning');
  });

  it('returns empty diagnostics when disconnected', () => {
    const client = new LSPClient({ serverPath: '/mock/ts-server', language: 'typescript' });
    const diag = client.getDiagnostics('test.ts', '');
    expect(diag).toEqual([]);
  });

  it('returns definition position', () => {
    const client = new LSPClient({ serverPath: '/mock/ts-server', language: 'typescript' });
    client.connect();
    const def = client.getDefinition('test.ts', 5, 10);
    expect(def).not.toBeNull();
    expect(def!.line).toBe(5);
  });
});
