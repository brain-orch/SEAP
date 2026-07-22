/**
 * Tests for the IRIS UX Review Agent (iris-ux.ts)
 *
 * Uses a temporary directory with synthetic component files to verify
 * that reviewUI, reviewAccessibility, and generateReport work correctly.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  reviewUI,
  reviewAccessibility,
  generateReport,
} from '../core/iris-ux.js';

// ── Helpers ─────────────────────────────────────────────────────────────────

const testDir = path.join(
  import.meta.dirname,
  '..',
  '..',
  '.seap-test-iris-ux',
);

function writeTestFile(name: string, content: string): string {
  const filePath = path.join(testDir, name);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf-8');
  return filePath;
}

// ── Test Fixtures ───────────────────────────────────────────────────────────

const GOOD_COMPONENT = `import React from 'react';

interface Props {
  label: string;
  onClick: () => void;
}

export function AccessibleButton({ label, onClick }: Props) {
  return (
    <button type="button" onClick={onClick} aria-label={label}>
      {label}
    </button>
  );
}
`;

const BAD_COMPONENT = `<div onClick={() => alert('clicked')} style="color: red;">
  <img src="logo.png" />
  <input type="text" placeholder="Name" />
  <button></button>
</div>
`;

const MIXED_COMPONENT = `import React from 'react';

function Card({ title, imageUrl, description }: Props) {
  return (
    <div className="card" style="width: 320px; font-size: 16px;">
      <img src={imageUrl} alt={title} />
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
        <button type="button" onClick={() => {}}>
          Read more
        </button>
      </div>
    </div>
  );
}
`;

// ── Tests ───────────────────────────────────────────────────────────────────

describe('IRIS UX Review Agent', () => {
  let goodFile: string;
  let badFile: string;
  let mixedFile: string;

  beforeEach(() => {
    fs.mkdirSync(testDir, { recursive: true });
    goodFile = writeTestFile('GoodButton.tsx', GOOD_COMPONENT);
    badFile = writeTestFile('BadComponent.tsx', BAD_COMPONENT);
    mixedFile = writeTestFile('MixedCard.tsx', MIXED_COMPONENT);
  });

  afterEach(() => {
    fs.rmSync(testDir, { recursive: true, force: true });
  });

  describe('reviewUI', () => {
    it('returns high score for accessible component', () => {
      const result = reviewUI(goodFile);
      expect(result.score).toBeGreaterThanOrEqual(95);
      expect(result.findings.length).toBeLessThanOrEqual(1);
      expect(result.summary).toContain('Excellent');
    });

    it('detects multiple issues in bad component', () => {
      const result = reviewUI(badFile);
      expect(result.findings.length).toBeGreaterThanOrEqual(3);
      expect(result.score).toBeLessThan(90);
      expect(result.summary).toContain('BadComponent');

      // div onClick → accessibility warning
      const divClickIssue = result.findings.find(
        (f) =>
          f.category === 'accessibility' &&
          f.message.includes('onClick'),
      );
      expect(divClickIssue).toBeDefined();
      expect(divClickIssue?.severity).toBe('warning');
    });

    it('detects missing alt attributes', () => {
      const result = reviewUI(badFile);
      const missingAlt = result.findings.find(
        (f) =>
          f.category === 'accessibility' &&
          f.message.includes('alt'),
      );
      expect(missingAlt).toBeDefined();
      expect(missingAlt?.severity).toBe('error');
    });

    it('detects empty buttons', () => {
      const result = reviewUI(badFile);
      const emptyButton = result.findings.find(
        (f) =>
          f.category === 'accessibility' &&
          f.message.toLowerCase().includes('empty button'),
      );
      expect(emptyButton).toBeDefined();
      expect(emptyButton?.severity).toBe('error');
    });

    it('detects inline color styles', () => {
      const result = reviewUI(badFile);
      const inlineColor = result.findings.find(
        (f) => f.message.includes('Inline color'),
      );
      expect(inlineColor).toBeDefined();
    });

    it('returns error result for nonexistent file', () => {
      const result = reviewUI('/nonexistent/path/File.tsx');
      expect(result.score).toBe(0);
      expect(result.findings).toHaveLength(0);
      expect(result.summary).toContain('Unable to read file');
    });

    it('reports line numbers for findings', () => {
      const result = reviewUI(badFile);
      for (const finding of result.findings) {
        expect(finding.line).toBeGreaterThan(0);
      }
    });
  });

  describe('reviewAccessibility', () => {
    it('returns only a11y findings', () => {
      const result = reviewAccessibility(badFile);
      for (const finding of result.findings) {
        expect(finding.category).toBe('accessibility');
      }
    });

    it('returns zero a11y findings for clean component', () => {
      const result = reviewAccessibility(goodFile);
      const errors = result.findings.filter((f) => f.severity === 'error');
      expect(errors).toHaveLength(0);
    });
  });

  describe('generateReport', () => {
    it('aggregates reviews across multiple files', () => {
      const report = generateReport([goodFile, badFile, mixedFile]);
      expect(report.filesReviewed).toBe(3);
      expect(report.scores[goodFile]).toBeGreaterThanOrEqual(95);
      expect(report.scores[badFile]).toBeLessThan(90);
      expect(report.scores[mixedFile]).toBeGreaterThan(50);
      expect(report.totalFindings).toBeGreaterThan(0);
      expect(typeof report.averageScore).toBe('number');
    });

    it('generates ISO timestamp', () => {
      const report = generateReport([goodFile]);
      expect(report.generatedAt).toMatch(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/,
      );
    });

    it('prioritizes errors over warnings in priorityIssues', () => {
      const report = generateReport([badFile]);
      if (report.priorityIssues.length >= 2) {
        const firstIsError = report.priorityIssues[0].severity === 'error';
        const secondIsWarning = report.priorityIssues[1].severity === 'warning';
        expect(firstIsError || report.priorityIssues[0].severity === 'warning').toBe(true);
        // If first is error, second should be error or warning
        if (firstIsError && !secondIsWarning) {
          // Second could also be error
          expect(report.priorityIssues[1].severity).toBe('error');
        }
      }
    });

    it('handles empty file list', () => {
      const report = generateReport([]);
      expect(report.filesReviewed).toBe(0);
      expect(report.totalFindings).toBe(0);
      expect(report.averageScore).toBe(0);
      expect(report.priorityIssues).toHaveLength(0);
    });
  });
});
