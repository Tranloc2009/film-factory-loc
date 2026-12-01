import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {parseServerOptions} from '../src/server-config.ts';
import {HTML_API_ERROR_MESSAGE, isHtmlPayload, parseApiResponseText} from '../src/components/types.ts';

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForReady(baseUrl: string, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // still booting
    }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for dev server at ${baseUrl}`);
}

test('parseServerOptions --dev defaults to 0.0.0.0:3000 while local default stays 127.0.0.1:4177', () => {
  const devOpts = parseServerOptions(['--dev'], {});
  assert.equal(devOpts.devMode, true);
  assert.equal(devOpts.port, 3000);
  assert.equal(devOpts.host, '0.0.0.0');
  assert.equal(devOpts.loopbackOnly, false);

  const devWithPlatformPort = parseServerOptions(['--dev'], {PORT: '3123'});
  assert.equal(devWithPlatformPort.port, 3123);
  assert.equal(devWithPlatformPort.host, '0.0.0.0');

  const localWin = parseServerOptions([], {});
  assert.equal(localWin.devMode, false);
  assert.equal(localWin.port, 4177);
  assert.equal(localWin.host, '127.0.0.1');
  assert.equal(localWin.loopbackOnly, true);
});

test('frontend parseApiResponseText detects HTML payloads and reports clear Vietnamese error with endpoint & status', () => {
  assert.equal(isHtmlPayload('text/html; charset=utf-8', '<html><head></head></html>'), true);
  assert.equal(isHtmlPayload('application/json', '<html><head><title>502</title></head></html>'), true);
  assert.equal(isHtmlPayload('application/json', '{"ok":true}'), false);

  assert.throws(
    () => parseApiResponseText('/api/state', 200, 'OK', 'text/html; charset=utf-8', '<html><head></head><body>SPA</body></html>'),
    (err: unknown) => {
      assert(err instanceof Error);
      assert(err.message.includes(HTML_API_ERROR_MESSAGE));
      assert(err.message.includes('/api/state'));
      assert(err.message.includes('HTTP 200'));
      return true;
    },
  );

  assert.throws(
    () => parseApiResponseText('/api/jobs', 502, 'Bad Gateway', 'text/html', '<html><head><title>502</title></head></html>'),
    (err: unknown) => {
      assert(err instanceof Error);
      assert(err.message.includes(HTML_API_ERROR_MESSAGE));
      assert(err.message.includes('/api/jobs'));
      assert(err.message.includes('HTTP 502'));
      return true;
    },
  );

  assert.throws(
    () => parseApiResponseText('/api/jobs', 400, 'Bad Request', 'application/json', '{"error":"Kịch bản thiếu cảnh."}'),
    (err: unknown) => {
      assert(err instanceof Error);
      assert(err.message.includes('Kịch bản thiếu cảnh.'));
      assert(err.message.includes('/api/jobs'));
      assert(err.message.includes('HTTP 400'));
      return true;
    },
  );

  const ok = parseApiResponseText<{ok: boolean}>('/api/health', 200, 'OK', 'application/json; charset=utf-8', '{"ok":true}');
  assert.deepEqual(ok, {ok: true});
});

test('API routing regression: --dev server serves same-origin Vite SPA + JSON API, never HTML for /api/*', async () => {
  const port = await getFreePort();
  const tempDataDir = await mkdtemp(join(tmpdir(), 'twist-api-test-'));
  const baseUrl = `http://127.0.0.1:${port}`;

  const child = spawn(
    process.execPath,
    ['--experimental-strip-types', 'src/server.ts', '--dev', '--port', String(port)],
    {
      cwd: process.cwd(),
      env: {...process.env, TWIST_DATA_DIR: tempDataDir},
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  let stderr = '';
  child.stderr.on('data', chunk => { stderr += String(chunk); });

  try {
    await waitForReady(baseUrl);

    // 1. Frontend SPA served through Vite middleware on same origin
    const htmlRes = await fetch(`${baseUrl}/`, {redirect: 'manual'});
    assert.equal(htmlRes.status, 200, `Expected 200 for /, stderr=${stderr}`);
    assert.match(htmlRes.headers.get('content-type') ?? '', /text\/html/i);
    const htmlBody = await htmlRes.text();
    assert(htmlBody.includes('<div id="root">'), 'Frontend HTML should include root mount');

    // 2. GET /api/state returns JSON (never HTML, no redirects)
    const stateRes = await fetch(`${baseUrl}/api/state`, {redirect: 'manual'});
    assert.equal(stateRes.status, 200);
    assert.match(stateRes.headers.get('content-type') ?? '', /application\/json/i);
    const stateText = await stateRes.text();
    assert.equal(isHtmlPayload(stateRes.headers.get('content-type') ?? '', stateText), false);
    const stateJson = JSON.parse(stateText) as {jobs: unknown[]; health: {offlineOnly: boolean}};
    assert(Array.isArray(stateJson.jobs));
    assert.equal(stateJson.health.offlineOnly, true);

    // 3. GET /api/backups returns JSON array
    const backupsRes = await fetch(`${baseUrl}/api/backups`, {redirect: 'manual'});
    assert.equal(backupsRes.status, 200);
    assert.match(backupsRes.headers.get('content-type') ?? '', /application\/json/i);
    assert(Array.isArray(await backupsRes.json()));

    // 4. Unknown API routes NEVER return index.html — always JSON 404
    for (const unknownPath of ['/api/nonexistent-endpoint', '/api/story/generate', '/api']) {
      const res = await fetch(`${baseUrl}${unknownPath}`, {redirect: 'manual'});
      assert.equal(res.status, 404, `Expected JSON 404 for ${unknownPath}`);
      assert.match(res.headers.get('content-type') ?? '', /application\/json/i);
      const bodyText = await res.text();
      assert.equal(isHtmlPayload(res.headers.get('content-type') ?? '', bodyText), false);
      const parsed = JSON.parse(bodyText) as {error?: string};
      assert(typeof parsed.error === 'string' && parsed.error.length > 0);
    }

    // 5. Pause queue first (so test job does not trigger video rendering), using hosted proxy headers
    const proxyHeaders = {
      'Content-Type': 'application/json',
      'X-Forwarded-Host': 'ais-dev-preview.run.app',
      'Origin': 'https://ais-dev-preview.run.app',
      'Sec-Fetch-Site': 'same-origin',
    };
    const pauseRes = await fetch(`${baseUrl}/api/pause`, {
      method: 'POST',
      headers: proxyHeaders,
      body: JSON.stringify({paused: true}),
      redirect: 'manual',
    });
    assert.equal(pauseRes.status, 200, 'Proxied POST /api/pause must not fail with 403');
    assert.match(pauseRes.headers.get('content-type') ?? '', /application\/json/i);

    // 6. POST /api/jobs with valid manual-import sample request (no Gemini API / no API key)
    const sampleScript = `# TITLE: Tín hiệu tầng 7
LANGUAGE: Vietnamese
GENRE: Mystery

## SCENE 01 — HALLWAY — NIGHT
SHOT: close
MOVE: slow-zoom
NARRATION: Nửa đêm, Minh nhận tin nhắn từ chính số điện thoại của mình: Đừng mở cửa.

## SCENE 02 — APARTMENT — NIGHT
SHOT: medium
MOVE: dolly-in
TWIST: Chính Minh đã hẹn giờ gửi tin nhắn trước khi đổi khóa.
NARRATION: Cậu chợt nhớ chính mình đã hẹn giờ gửi tin nhắn đó từ tối hôm qua.`;

    const jobRes = await fetch(`${baseUrl}/api/jobs`, {
      method: 'POST',
      headers: proxyHeaders,
      body: JSON.stringify({
        mode: 'import',
        language: 'vi',
        genre: 'Mystery',
        style: 'cinematic',
        seconds: 30,
        subtitleStyle: 'cinematic',
        voice: 'narrator',
        preview: true,
        script: sampleScript,
      }),
      redirect: 'manual',
    });
    assert.equal(jobRes.status, 201, `Expected 201 from POST /api/jobs`);
    assert.match(jobRes.headers.get('content-type') ?? '', /application\/json/i);
    const jobText = await jobRes.text();
    assert.equal(isHtmlPayload(jobRes.headers.get('content-type') ?? '', jobText), false);
    const jobJson = JSON.parse(jobText) as {ids?: string[]};
    assert(Array.isArray(jobJson.ids) && jobJson.ids.length === 1);

    // 7. Malformed JSON body returns JSON 400 error (never HTML)
    const badJsonRes = await fetch(`${baseUrl}/api/import/inspect`, {
      method: 'POST',
      headers: proxyHeaders,
      body: '{invalid-json',
      redirect: 'manual',
    });
    assert.equal(badJsonRes.status, 400);
    assert.match(badJsonRes.headers.get('content-type') ?? '', /application\/json/i);
    const badJson = await badJsonRes.json() as {error?: string};
    assert(typeof badJson.error === 'string' && badJson.error.length > 0);
  } finally {
    child.kill('SIGTERM');
    await new Promise<void>(resolve => {
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 3000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
    });
    await rm(tempDataDir, {recursive: true, force: true}).catch(() => {});
  }
});
