export interface ASTPattern {
  type: 'function' | 'class' | 'import' | 'call' | 'variable';
  name?: string;
}

export interface ASTMatch {
  file: string;
  line: number;
  column: number;
  text: string;
  pattern: ASTPattern;
}

export function findPattern(content: string, pattern: ASTPattern): ASTMatch[] {
  const matches: ASTMatch[] = [];
  const lines = content.split('\n');

  lines.forEach((line, i) => {
    switch (pattern.type) {
      case 'function':
        if (pattern.name) {
          const re = new RegExp(`function\\s+${pattern.name}\\s*\\(`);
          if (re.test(line)) matches.push({ file: '', line: i + 1, column: 1, text: line.trim(), pattern });
        }
        break;
      case 'class':
        if (pattern.name) {
          const re = new RegExp(`class\\s+${pattern.name}`);
          if (re.test(line)) matches.push({ file: '', line: i + 1, column: 1, text: line.trim(), pattern });
        }
        break;
      case 'import':
        if (line.includes('import ') && (!pattern.name || line.includes(pattern.name)))
          matches.push({ file: '', line: i + 1, column: 1, text: line.trim(), pattern });
        break;
    }
  });

  return matches;
}

export function replacePattern(
  content: string,
  pattern: ASTPattern,
  replaceFn: (match: ASTMatch) => string,
): string {
  const lines = content.split('\n');
  const matches = findPattern(content, pattern);

  for (const m of matches) {
    const idx = m.line - 1;
    lines[idx] = lines[idx].replace(m.text, replaceFn(m));
  }

  return lines.join('\n');
}
