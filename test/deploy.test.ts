import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('deploy/nginx: headers the CDN and the browser rely on', () => {
  const conf = read('deploy/nginx/nginx.conf');
  const block = (loc: string) => {
    const start = conf.indexOf(`location ${loc} {`);
    expect(start, `location ${loc}`).toBeGreaterThan(-1);
    return conf.slice(start, conf.indexOf('}', start));
  };

  it('marks HTML no-transform, so the CDN injects nothing, and makes it revalidate', () => {
    expect(block('/')).toMatch(/Cache-Control "no-cache, no-transform"/);
  });

  it('caches hashed assets for a year and never falls back to HTML for a missing one', () => {
    const assets = block('/assets/');
    expect(assets).toMatch(/max-age=31536000, immutable";/); // no `always`: a 404 is not cached for a year
    expect(assets).toMatch(/try_files \$uri =404;/);
  });

  it('includes the shared headers in every location that adds its own (add_header drops inherited ones)', () => {
    const locations = conf.match(/location [^{]+\{[^}]*\}/g) ?? [];
    expect(locations.length).toBeGreaterThan(0);
    for (const l of locations.filter((x) => x.includes('add_header'))) expect(l).toContain('include /etc/nginx/headers.conf;');
  });
});

describe('demo video: served from a read-only host folder, uncompressed, with byte ranges (decision 0014)', () => {
  const video = (JSON.parse(read('config/app.json')) as { video: { path: string; bytes: number; sha256: string; cacheSeconds: number } }).video;
  const conf = read('deploy/nginx/nginx.conf');
  const loc = conf.slice(conf.indexOf(`location = ${video.path} {`), conf.indexOf('}', conf.indexOf(`location = ${video.path} {`)));
  const name = video.path.split('/').pop() as string;

  it('records the route, size, hash and cache time in config', () => {
    expect(video.path).toMatch(/^\/video\/[\w.-]+\.mp4$/);
    expect(Number.isInteger(video.bytes) && video.bytes > 0).toBe(true);
    expect(video.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(Number.isInteger(video.cacheSeconds) && video.cacheSeconds > 0).toBe(true);
  });

  it('nginx serves the route from the mount as video/mp4, uncompressed, cached for video.cacheSeconds', () => {
    expect(loc, `location = ${video.path}`).not.toBe('');
    expect(loc).toContain(`alias /srv/video/${name};`);
    expect(loc).toContain('default_type video/mp4;'); // mime.types maps .mp4 to video/mp4 as well
    expect(loc).toContain('gzip off;');
    expect(loc).toContain(`max-age=${video.cacheSeconds}"`);
    expect(loc).not.toContain('try_files'); // a missing file must be a 404, not the page
  });

  it('compose mounts SISIR_VIDEO_DIR read-only at the folder nginx reads', () => {
    expect(read('deploy/compose.yaml')).toMatch(/\$\{SISIR_VIDEO_DIR:\?[^}]*\}:\/srv\/video:ro/);
  });

  it('the proxy never compresses video (compression drops the length and the byte ranges)', () => {
    expect(read('deploy/traefik.yaml.tmpl')).toMatch(/excludedContentTypes: \[[^\]]*video\/mp4/);
  });

  describe('deploy.sh video_check', () => {
    let dir: string;
    afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));
    const fn = read('deploy/deploy.sh').match(/^video_check\(\) \{[\s\S]*?^\}$/m)?.[0] ?? '';
    // Runs only the function, against a fake config and a fake video folder: no repository data, no network.
    const check = (content: string | null, mode = 0o644) => {
      dir = mkdtempSync(join(tmpdir(), 'sisir-video-'));
      mkdirSync(join(dir, 'config'));
      mkdirSync(join(dir, 'deploy'));
      mkdirSync(join(dir, 'video'));
      const body = 'fake mp4 bytes';
      const sha = execFileSync('sha256sum', { input: body }).toString().split(' ')[0];
      writeFileSync(join(dir, 'config/app.json'), JSON.stringify({ video: { path: '/video/demo.mp4', bytes: body.length, sha256: sha } }));
      if (content !== null) {
        writeFileSync(join(dir, 'video/demo.mp4'), content);
        chmodSync(join(dir, 'video/demo.mp4'), mode);
      }
      try {
        return { code: 0, out: execFileSync('bash', ['-c', `${fn}\nvideo_check`], { cwd: join(dir, 'deploy'), env: { PATH: process.env.PATH ?? '/usr/bin:/bin', SISIR_VIDEO_DIR: join(dir, 'video') } }).toString() };
      } catch (e) {
        const err = e as { status: number; stdout: Buffer };
        return { code: err.status, out: err.stdout.toString() };
      }
    };

    it('passes the right file', () => {
      expect(fn).not.toBe('');
      expect(check('fake mp4 bytes')).toEqual({ code: 0, out: 'video demo.mp4: size and sha256 ok\n' });
    });
    it('refuses a missing file', () => expect(check(null)).toMatchObject({ code: 1, out: expect.stringMatching(/^video missing/) }));
    it('refuses a file of another size', () => expect(check('short')).toMatchObject({ code: 1, out: expect.stringMatching(/not video.bytes/) }));
    it('refuses a file of the same size and another hash', () =>
      expect(check('fake mp4 bytez')).toMatchObject({ code: 1, out: expect.stringMatching(/does not match video.sha256/) }));
    it('refuses a file the container user cannot read', () =>
      expect(check('fake mp4 bytes', 0o600)).toMatchObject({ code: 1, out: expect.stringMatching(/chmod 0644/) }));
  });
});

describe('build context: nothing private reaches the image', () => {
  const ignore = read('.dockerignore').split('\n').map((l) => l.trim());
  it.each(['.env', 'state/', 'keystore/', 'dalaman/', 'deploy/hos.env', '.git', '**/node_modules'])('excludes %s', (entry) => {
    expect(ignore).toContain(entry);
  });
});

describe('deploy/uptime.sh: two failures in a row send one alert, recovery sends one line', () => {
  let dir: string;
  let server: Server;
  let up = true;
  let url = '';

  beforeAll(async () => {
    server = createServer((_req, res) => {
      res.statusCode = up ? 200 : 503;
      res.end('ok');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  // Async on purpose: a synchronous spawn would block the event loop and the test server could not answer.
  const run = async (snapshot = 'true') => {
    const notify = join(dir, 'alert');
    if (!existsSync(notify)) {
      writeFileSync(notify, `#!/bin/sh\nprintf '%s|%s\\n' "$2" "$1" >> "${join(dir, 'sent')}"\n`);
      chmodSync(notify, 0o755);
    }
    const child = spawn('bash', [join(root, 'deploy/uptime.sh')], {
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', UPTIME_URL: url, UPTIME_STATE: join(dir, 'state'), UPTIME_NOTIFY: notify, UPTIME_SNAPSHOT: snapshot },
      stdio: 'ignore',
    });
    const code = await new Promise<number | null>((resolve) => child.on('close', resolve));
    expect(code).toBe(0);
  };
  const sent = () => (existsSync(join(dir, 'sent')) ? readFileSync(join(dir, 'sent'), 'utf8').trim().split('\n') : []);

  it('stays quiet after one failure, warns once after two, and reports the recovery once', async () => {
    dir = mkdtempSync(join(tmpdir(), 'sisir-uptime-'));
    up = false;
    await run();
    expect(sent()).toEqual([]);
    await run();
    await run();
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatch(/^warn\|Sisir playground .* failed 2 health checks in a row: \/=503 \/healthz=503/);
    up = true;
    await run();
    await run();
    expect(sent()).toHaveLength(2);
    expect(sent()[1]).toMatch(/^info\|Sisir playground .* is back/);
  });

  it('counts a failed chain read as a failed check and says the panels show the saved copy (decision 0019)', async () => {
    dir = mkdtempSync(join(tmpdir(), 'sisir-uptime-'));
    up = true;
    await run('false');
    await run('false');
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatch(/^warn\|.* chain-read=failed .*the panels show the last saved copy/);
    await run('true');
    expect(sent()[1]).toMatch(/^info\|.* is back/);
  });
});
