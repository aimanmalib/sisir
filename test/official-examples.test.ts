import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintSource, rules } from '../src/rules/index.js';

const DIR = join(import.meta.dirname, '..', 'fixtures', 'official');
const FILE = 'CrossVmCheckout.sol';
const source = readFileSync(join(DIR, FILE), 'utf8');

function lint(text: string) {
  const result = lintSource(text, { file: FILE, rules });
  expect(result.error, `${FILE} must parse`).toBeUndefined();
  return result.findings.map((f) => f.ruleId);
}

function cut(from: string, to: string) {
  expect(source, `${FILE} still contains: ${from}`).toContain(from);
  return source.replace(from, to);
}

describe('official workshop 3 cross-VM example (fixtures/official)', () => {
  it('keeps the file byte for byte as recorded in fixtures/official/README.md', () => {
    const sha = createHash('sha256').update(readFileSync(join(DIR, FILE))).digest('hex');
    expect(readFileSync(join(DIR, 'README.md'), 'utf8')).toContain(`| \`${FILE}\` | \`${sha}\` |`);
  });

  it('reports no findings on the official file', () => {
    expect(lint(source)).toEqual([]);
  });

  it('S006 reports once the note is no longer checked before it goes into the payload', () => {
    expect(lint(cut('_checkNote(bytes(note));', ''))).toEqual(['S006']);
  });

  it('S005 reports once the bridge is called with staticcall', () => {
    expect(lint(cut('BRIDGE.call(', 'BRIDGE.staticcall('))).toEqual(['S005']);
  });
});
