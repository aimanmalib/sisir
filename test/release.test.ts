import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// scripts/release.sh keeps the GitHub release for the package.json version equal to its CHANGELOG.md section.
// The script tests run against a fake project folder and a fake `gh` on PATH: no network, no GitHub login.
const root = join(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('release inputs', () => {
  it('CHANGELOG.md has a section and a link for the package.json version', () => {
    const { version } = JSON.parse(read('package.json'));
    const log = read('CHANGELOG.md');
    expect(log).toContain(`\n## [${version}] - `);
    expect(log).toContain(`\n[${version}]: https://github.com/${JSON.parse(read('config/repo.json')).repo}/releases/tag/v${version}`);
  });

  it('each released section names each change type once', () => {
    const sections = read('CHANGELOG.md').split(/\n## /).slice(1);
    for (const s of sections) {
      const types = s.match(/^### .+$/gm) ?? [];
      expect(new Set(types).size, s.split('\n')[0]).toBe(types.length);
    }
  });

  it('config/repo.json releaseTitle carries the version', () => {
    expect(JSON.parse(read('config/repo.json')).releaseTitle).toContain('{version}');
  });
});

const CHANGELOG = `# Changelog

## [Unreleased]

- Later work.

## [2.0.0] - 2026-01-02

### Added

- A thing.

## [1.0.0] - 2026-01-01

- First.

[Unreleased]: https://example.test/compare/v2.0.0...HEAD
[2.0.0]: https://example.test/releases/tag/v2.0.0
`;
const NOTES = '### Added\n\n- A thing.';

describe('scripts/release.sh', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

  // The fake `gh` keeps one release in ${dir}/release (title line, then body); no file means no release yet.
  function setup(opts: { release?: string; version?: string } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'release-'));
    dirs.push(dir);
    mkdirSync(join(dir, 'config'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: opts.version ?? '2.0.0' }));
    writeFileSync(join(dir, 'config/repo.json'), JSON.stringify({ repo: 'owner/name', releaseTitle: 'Tool {version}' }));
    writeFileSync(join(dir, 'CHANGELOG.md'), CHANGELOG);
    if (opts.release !== undefined) writeFileSync(join(dir, 'release'), opts.release);
    writeFileSync(join(dir, 'gh'), `#!/usr/bin/env bash
echo "$*" >> "${dir}/calls"
r="${dir}/release"
title=; notes=
args=("$@"); for i in "\${!args[@]}"; do
  case "\${args[$i]}" in --title) title=\${args[$((i+1))]} ;; --notes-file) notes=\${args[$((i+1))]} ;; esac
done
case "$*" in
  "release view v"*" --repo owner/name --json tagName") [ -f "$r" ] ;;
  "release view v"*" --repo owner/name --json name,body --jq "*) [ -f "$r" ] && cat "$r" ;;
  "release create v"*" --repo owner/name --verify-tag --title "*|"release edit v"*" --repo owner/name --title "*)
    { echo "$title"; cat "$notes"; } > "$r" ;;
  *) echo "unexpected gh call: $*" >&2; exit 2 ;;
esac
`);
    chmodSync(join(dir, 'gh'), 0o755);
    const run = (...args: string[]) => spawnSync('bash', [join(root, 'scripts/release.sh'), ...args], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, RELEASE_ROOT: dir },
    });
    const calls = () => (existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') : []);
    const release = () => readFileSync(join(dir, 'release'), 'utf8');
    return { run, calls, release };
  }

  it('reports a match without writing anything', () => {
    const { run, calls } = setup({ release: `Tool 2.0.0\n${NOTES}\n` });
    const r = run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('GitHub v2.0.0 matches CHANGELOG.md');
    expect(calls().every((c) => !/release (create|edit)/.test(c))).toBe(true);
  });

  it('exits 1 when the release is missing', () => {
    const r = setup().run();
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('differs');
  });

  it('--apply creates the release on the existing tag with only that section, then matches', () => {
    const { run, calls, release } = setup();
    const r = run('--apply');
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('matches');
    expect(release()).toBe(`Tool 2.0.0\n${NOTES}\n`);
    expect(calls().some((c) => c.includes('release create v2.0.0') && c.includes('--verify-tag'))).toBe(true);
    expect(calls().some((c) => /tag (create|delete)|--target/.test(c))).toBe(false);
  });

  it('--apply rewrites drifted notes of an existing release', () => {
    const { run, calls, release } = setup({ release: 'Old title\nold notes\n' });
    const r = run('--apply');
    expect(r.status).toBe(0);
    expect(calls().some((c) => c.startsWith('release edit v2.0.0'))).toBe(true);
    expect(release()).toBe(`Tool 2.0.0\n${NOTES}\n`);
  });

  it('leaves out link definitions when the section is the last one', () => {
    const { run, release } = setup({ version: '1.0.0' });
    const r = run('--apply');
    expect(r.status).toBe(0);
    expect(release()).toBe('Tool 1.0.0\n- First.\n');
  });

  it('stops with exit 2 when the changelog has no section for the version', () => {
    const r = setup({ version: '9.9.9' }).run();
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('no section for [9.9.9]');
  });
});
