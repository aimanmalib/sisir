import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// config/repo.json is the GitHub About box; scripts/repo-about.sh compares it with GitHub or writes it (--apply).
// The shape tests keep it inside GitHub's limits and on the same site and repo the app links to. The script tests
// run against a fake config and a fake `gh` on PATH, so they need no network and no GitHub login.
const root = join(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const repo = JSON.parse(read('config/repo.json'));
const app = JSON.parse(read('config/app.json'));

describe('config/repo.json', () => {
  // GitHub allows 350 characters; the house style (gilap) allows one sentence of at most 170, so it fits in search results.
  it('has a one-sentence description short enough for GitHub search results', () => {
    expect(typeof repo.description).toBe('string');
    expect(repo.description.length).toBeGreaterThan(0);
    expect(repo.description.length).toBeLessThanOrEqual(170);
    expect(repo.description.trim().split(/[.?]\s+/).length).toBe(1);
    expect(repo.description).not.toMatch(/[—–!]/);
  });

  it('uses the site the app links to as the homepage', () => {
    expect(repo.homepage).toBe(app.site.url);
  });

  it('names the repo the app links to', () => {
    expect(app.links.repo).toBe(`https://github.com/${repo.repo}`);
  });

  it("has unique topics in GitHub's format", () => {
    expect(Array.isArray(repo.topics)).toBe(true);
    expect(repo.topics.length).toBeGreaterThan(0);
    expect(repo.topics.length).toBeLessThanOrEqual(20);
    expect(new Set(repo.topics).size).toBe(repo.topics.length);
    for (const t of repo.topics) expect(t).toMatch(/^[a-z0-9][a-z0-9-]{0,49}$/);
  });
});

describe('scripts/repo-about.sh', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

  // A fake `gh`: `gh api repos/x --jq …` prints the stored About box; PATCH and PUT record their arguments and update it.
  function setup(github: { description: string; homepage: string; topics: string[] }) {
    const dir = mkdtempSync(join(tmpdir(), 'repo-about-'));
    dirs.push(dir);
    const config = { repo: 'owner/name', description: 'Lints things. Built for a test.', homepage: 'https://example.test', topics: ['zeta', 'alpha'] };
    writeFileSync(join(dir, 'repo.json'), JSON.stringify(config));
    writeFileSync(join(dir, 'state'), [github.description, github.homepage, ...[...github.topics].sort()].join('\n') + '\n');
    writeFileSync(join(dir, 'gh'), `#!/usr/bin/env bash
echo "$*" >> "${dir}/calls"
case "$*" in
  "api -X PATCH repos/owner/name "*) { printf '%s\\n' "\${6#description=}" "\${8#homepage=}"; tail -n +3 "${dir}/state"; } > "${dir}/s2"; mv "${dir}/s2" "${dir}/state" ;;
  "api -X PUT repos/owner/name/topics "*) { head -2 "${dir}/state"; shift 4; while [ $# -gt 0 ]; do echo "\${2#names[]=}"; shift 2; done | sort; } > "${dir}/s2"; mv "${dir}/s2" "${dir}/state" ;;
  "api repos/owner/name --jq "*) cat "${dir}/state" ;;
  *) echo "unexpected gh call: $*" >&2; exit 2 ;;
esac
`);
    chmodSync(join(dir, 'gh'), 0o755);
    const run = (...args: string[]) => spawnSync('bash', [join(root, 'scripts/repo-about.sh'), ...args], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, REPO_ABOUT_CONFIG: join(dir, 'repo.json') },
    });
    const calls = () => { try { return readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n'); } catch { return []; } };
    return { run, calls };
  }

  it('reports a match without writing anything', () => {
    const { run, calls } = setup({ description: 'Lints things. Built for a test.', homepage: 'https://example.test', topics: ['alpha', 'zeta'] });
    const r = run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('GitHub matches');
    expect(calls().length).toBeGreaterThan(0);
    expect(calls().every((c) => !c.includes('-X'))).toBe(true);
  });

  it('exits 1 and shows the difference when GitHub drifts', () => {
    const { run } = setup({ description: '', homepage: '', topics: [] });
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('GitHub differs');
    expect(r.stdout).toContain('< Lints things. Built for a test.');
  });

  it('--apply writes the description, homepage and topics, then matches', () => {
    const { run, calls } = setup({ description: '', homepage: '', topics: ['old'] });
    const r = run('--apply');
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('GitHub matches');
    expect(calls()).toContain('api -X PUT repos/owner/name/topics -f names[]=alpha -f names[]=zeta');
    expect(calls().some((c) => c.includes('visibility') || c.includes('license'))).toBe(false);
  });
});
