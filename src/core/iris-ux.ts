/**
 * IRIS UX Review Agent
 *
 * Provides file-based UX and accessibility analysis for frontend components.
 * IRIS reads source files directly (no browser required) and checks for
 * common UI/UX patterns, accessibility issues, and generates structured reports.
 *
 * @module
 */

import * as fs from 'node:fs';

// ── Types ───────────────────────────────────────────────────────────────────

export interface UXFinding {
  severity: 'error' | 'warning' | 'info';
  category: 'accessibility' | 'semantics' | 'responsive' | 'interaction' | 'consistency';
  message: string;
  line?: number;
  column?: number;
  suggestion?: string;
}

export interface UXReviewResult {
  filePath: string;
  findings: UXFinding[];
  score: number; // 0-100
  summary: string;
}

export interface UXReport {
  generatedAt: string;
  filesReviewed: number;
  totalFindings: number;
  scores: Record<string, number>;
  averageScore: number;
  reviews: UXReviewResult[];
  priorityIssues: UXFinding[];
}

// ── Regex patterns for analysis ─────────────────────────────────────────────

const A11Y_PATTERNS = [
  {
    pattern: /<(div|span)[^>]*\bonClick\b[^>]*>/gi,
    severity: 'warning' as const,
    category: 'accessibility' as const,
    message: 'Interactive element uses non-semantic tag with onClick. Use <button> instead.',
    suggestion: 'Replace <div onClick={...}> with <button type="button" onClick={...}> for keyboard accessibility.',
  },
  {
    pattern: /<img[^>]*(?!\salt=)[^>]*\/?>/gi,
    severity: 'error' as const,
    category: 'accessibility' as const,
    message: 'Image missing alt attribute.',
    suggestion: 'Add alt="descriptive text" to <img> tag for screen reader support.',
  },
  {
    pattern: /<input[^>]*type="(text|email|password|search|tel|url)"[^>]*(?!\saria-label=)[^>]*>/gi,
    severity: 'warning' as const,
    category: 'accessibility' as const,
    message: 'Form input missing aria-label or associated <label>.',
    suggestion: 'Add aria-label attribute or wrap with a <label> element.',
  },
  {
    pattern: /role="(button|link|menuitem|tab)"[^>]*\btabIndex\s*=\s*0\b[^>]*>/gi,
    severity: 'info' as const,
    category: 'accessibility' as const,
    message: 'Element has role and tabIndex=0 — verify keyboard handling is implemented.',
    suggestion: 'Ensure onKeyDown handlers are present for Enter/Space keys.',
  },
  {
    pattern: /style\s*=\s*["'][^"']*color\s*:/gi,
    severity: 'warning' as const,
    category: 'accessibility' as const,
    message: 'Inline color style detected. Ensure color contrast meets WCAG AA (4.5:1 ratio).',
    suggestion: 'Use theme tokens instead of inline colors, or verify contrast ratio >= 4.5:1.',
  },
  {
    pattern: /<button[^>]*>\s*<\/button>/gi,
    severity: 'error' as const,
    category: 'accessibility' as const,
    message: 'Empty button element — no accessible name.',
    suggestion: 'Add text content or aria-label to the button.',
  },
  {
    pattern: /onMouseEnter|onMouseLeave/gi,
    severity: 'info' as const,
    category: 'interaction' as const,
    message: 'Hover-only interaction detected. Ensure functionality is available via keyboard.',
    suggestion: 'Add onFocus/onBlur handlers alongside onMouseEnter/onMouseLeave.',
  },
];

const UI_PATTERNS = [
  {
    pattern: /<div[^>]*>\s*<button|<button[^>]*>\s*<div/gi,
    severity: 'info' as const,
    category: 'semantics' as const,
    message: 'Nested div/button pattern — consider simplifying DOM structure.',
    suggestion: 'Use Button as a standalone element rather than wrapping in a div.',
  },
  {
    pattern: /width\s*:\s*\d+px|height\s*:\s*\d+px/gi,
    severity: 'warning' as const,
    category: 'responsive' as const,
    message: 'Hardcoded pixel dimension detected — may not scale across viewports.',
    suggestion: 'Use relative units (rem, %, vw) or CSS Grid/flexbox instead of fixed px values.',
  },
  {
    pattern: /@media\s*\(/gi,
    severity: 'info' as const,
    category: 'responsive' as const,
    message: 'Media query detected — verify mobile breakpoint coverage.',
    suggestion: 'Ensure breakpoints cover mobile (320px-480px), tablet (768px-1024px), and desktop (>1024px).',
  },
  {
    pattern: /(var\(--|theme\.)/gi,
    severity: 'info' as const,
    category: 'consistency' as const,
    message: 'CSS variable or theme token usage detected — good for consistency.',
    suggestion: 'Prefer theme tokens over hardcoded values wherever possible.',
  },
  {
    pattern: /<div[^>]*>\s*<img[^>]*>\s*<div[^>]*>\s*<[hp]/gi,
    severity: 'info' as const,
    category: 'semantics' as const,
    message: 'Consider using <figure> and <figcaption> for image + caption patterns.',
    suggestion: 'Replace nested <div> with semantic <figure>/<figcaption> elements.',
  },
  {
    pattern: /font-size\s*:\s*\d+px/gi,
    severity: 'info' as const,
    category: 'responsive' as const,
    message: 'Fixed px font size — consider using rem for better accessibility.',
    suggestion: 'Use rem units so font size respects user browser settings.',
  },
];

// ── Core Functions ──────────────────────────────────────────────────────────

/**
 * Analyze a single file for UX and accessibility issues.
 *
 * @param filePath — Absolute path to the source file to review.
 * @returns A UXReviewResult with findings, score, and summary.
 */
export function reviewUI(filePath: string): UXReviewResult {
  let content: string;
  try {
    content = fs.readFileSync(filePath, 'utf-8');
  } catch {
    return {
      filePath,
      findings: [],
      score: 0,
      summary: `Unable to read file: ${filePath}. File may not exist or is not accessible.`,
    };
  }

  const findings: UXFinding[] = [];
  const lines = content.split('\n');

  // Run accessibility pattern checks
  for (const rule of A11Y_PATTERNS) {
    const regex = rule.pattern;
    let match: RegExpExecArray | null;
    // Reset lastIndex since we reuse the pattern reference
    regex.lastIndex = 0;
    // biome-ignore lint/suspicious/noMisleadingCharacterClass: regex patterns are valid
    while ((match = regex.exec(content)) !== null) {
      // Find the line number for this match
      const lineNumber = findLineNumber(lines, match.index);
      findings.push({
        severity: rule.severity,
        category: rule.category,
        message: rule.message,
        line: lineNumber,
        suggestion: rule.suggestion,
      });
    }
  }

  // Run UI pattern checks
  for (const rule of UI_PATTERNS) {
    const regex = rule.pattern;
    let match: RegExpExecArray | null;
    regex.lastIndex = 0;
    // biome-ignore lint/suspicious/noMisleadingCharacterClass: regex patterns are valid
    while ((match = regex.exec(content)) !== null) {
      const lineNumber = findLineNumber(lines, match.index);
      findings.push({
        severity: rule.severity,
        category: rule.category,
        message: rule.message,
        line: lineNumber,
        suggestion: rule.suggestion,
      });
    }
  }

  // Calculate score: start at 100, deduct per finding
  const errorPenalty = 15;
  const warningPenalty = 5;
  const infoPenalty = 1;

  let totalPenalty = 0;
  for (const f of findings) {
    if (f.severity === 'error') totalPenalty += errorPenalty;
    else if (f.severity === 'warning') totalPenalty += warningPenalty;
    else totalPenalty += infoPenalty;
  }

  const score = Math.max(0, Math.min(100, 100 - totalPenalty));

  // Generate summary
  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const infoCount = findings.filter((f) => f.severity === 'info').length;

  const summary = buildSummary(filePath, score, errorCount, warningCount, infoCount);

  return { filePath, findings, score, summary };
}

/**
 * Review a single file specifically for accessibility issues.
 *
 * @param filePath — Absolute path to the source file.
 * @returns A UXReviewResult filtered to accessibility-related findings only.
 */
export function reviewAccessibility(filePath: string): UXReviewResult {
  const fullReview = reviewUI(filePath);
  const a11yFindings = fullReview.findings.filter(
    (f) => f.category === 'accessibility',
  );

  // Recalculate score based on a11y findings only
  let penalty = 0;
  for (const f of a11yFindings) {
    if (f.severity === 'error') penalty += 15;
    else if (f.severity === 'warning') penalty += 5;
    else penalty += 1;
  }
  const a11yScore = Math.max(0, Math.min(100, 100 - penalty));

  const errorCount = a11yFindings.filter((f) => f.severity === 'error').length;
  const warningCount = a11yFindings.filter((f) => f.severity === 'warning').length;

  const summary = `[Accessibility Review] ${fullReview.filePath} — Score: ${a11yScore}/100. ` +
    `${errorCount} error(s), ${warningCount} warning(s) found.`;

  return {
    filePath,
    findings: a11yFindings,
    score: a11yScore,
    summary,
  };
}

/**
 * Generate a comprehensive UX report for one or more files.
 *
 * @param files — Array of absolute file paths to review.
 * @returns A UXReport aggregating all findings across files.
 */
export function generateReport(files: string[]): UXReport {
  const reviews = files.map((f) => reviewUI(f));
  const scores: Record<string, number> = {};

  for (const review of reviews) {
    scores[review.filePath] = review.score;
  }

  const totalFindings = reviews.reduce((acc, r) => acc + r.findings.length, 0);
  const averageScore =
    reviews.length > 0
      ? Math.round(reviews.reduce((acc, r) => acc + r.score, 0) / reviews.length)
      : 0;

  // Collect all findings sorted by severity
  const allFindings = reviews.flatMap((r) => r.findings);
  const priorityIssues = allFindings
    .filter((f) => f.severity === 'error' || f.severity === 'warning')
    .sort((a, b) => {
      const order = { error: 0, warning: 1, info: 2 };
      return order[a.severity] - order[b.severity];
    });

  return {
    generatedAt: new Date().toISOString(),
    filesReviewed: files.length,
    totalFindings,
    scores,
    averageScore,
    reviews,
    priorityIssues,
  };
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Find the 1-based line number for a character index in the content.
 */
function findLineNumber(lines: string[], charIndex: number): number {
  let accumulatedLength = 0;
  for (let i = 0; i < lines.length; i++) {
    // +1 for the newline character
    accumulatedLength += lines[i].length + 1;
    if (accumulatedLength > charIndex) {
      return i + 1;
    }
  }
  return lines.length;
}

/**
 * Build a human-readable summary string for a review result.
 */
function buildSummary(
  filePath: string,
  score: number,
  errors: number,
  warnings: number,
  infos: number,
): string {
  const grade = score >= 90 ? 'Excellent' : score >= 70 ? 'Good' : score >= 50 ? 'Needs improvement' : 'Poor';
  const parts = [`[UX Review] ${filePath} — ${grade} (${score}/100).`];
  if (errors > 0) parts.push(`${errors} error(s).`);
  if (warnings > 0) parts.push(`${warnings} warning(s).`);
  if (infos > 0) parts.push(`${infos} suggestion(s).`);
  return parts.join(' ');
}
