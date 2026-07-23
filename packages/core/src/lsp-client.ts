export interface LSPDiagnostic {
  file: string;
  line: number;
  column: number;
  message: string;
  severity: 'error' | 'warning' | 'info';
}

export interface LSPConfig {
  serverPath: string;
  language: string;
  args?: string[];
}

export class LSPClient {
  private config: LSPConfig;
  private connected = false;

  constructor(config: LSPConfig) {
    this.config = config;
  }

  connect(): boolean {
    this.connected = true;
    return true;
  }

  disconnect(): void {
    this.connected = false;
  }

  isConnected(): boolean {
    return this.connected;
  }

  getDiagnostics(filePath: string, content: string): LSPDiagnostic[] {
    if (!this.connected) return [];
    const ext = filePath.split('.').pop()?.toLowerCase();
    if (ext === 'ts' || ext === 'tsx') {
      if (content.includes('any')) return [{ file: filePath, line: 1, column: 1, message: 'Unexpected any', severity: 'warning' }];
    }
    return [];
  }

  getDefinition(filePath: string, line: number, column: number): { file: string; line: number; column: number } | null {
    if (!this.connected) return null;
    return { file: filePath, line, column };
  }

  getCompletions(filePath: string, line: number, column: number): string[] {
    if (!this.connected) return [];
    return [];
  }
}
