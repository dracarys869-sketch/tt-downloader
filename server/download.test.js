import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import ffmpegPath from 'ffmpeg-static';
import { proxyStream } from './download.js';

test('rejects media redirects to untrusted hosts', async (t) => {
  const originalFetch = globalThis.fetch;
  let requests = 0;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () => {
    requests += 1;
    return new Response(null, {
      status: 302,
      headers: { location: 'https://evil.example/redirect' },
    });
  };

  await assert.rejects(
    proxyStream({}, 'https://p16.tiktokcdn.com/video.mp4', 'test.mp4', {
      allowedSuffixes: ['tiktokcdn.com'],
    }),
    /Media host is not on the trusted allowlist/
  );
  assert.equal(requests, 1);
});

test('downloads are converted to H.264/AAC MP4', async (t) => {
  const tempDir = await mkdtemp(path.join(tmpdir(), 'tikload-test-'));
  const sourcePath = path.join(tempDir, 'source.mp4');
  const downloadedPath = path.join(tempDir, 'download.mp4');
  const server = createServer((_, res) => {
    res.writeHead(200, {
      'Content-Type': 'video/mp4',
      'Content-Length': String(sourceSize),
    });
    createReadStream(sourcePath).pipe(res);
  });
  let sourceSize = 0;
  t.after(async () => {
    if (server.listening) {
      await new Promise((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
    await rm(tempDir, { recursive: true, force: true });
  });

  const generated = spawnSync(
    ffmpegPath,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=blue:s=64x64:r=10:d=1',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=1000:sample_rate=44100:duration=1',
      '-c:v',
      'libx265',
      '-preset',
      'ultrafast',
      '-x265-params',
      'pools=none:frame-threads=1:log-level=error',
      '-c:a',
      'aac',
      '-shortest',
      '-tag:v',
      'hvc1',
      sourcePath,
    ],
    { encoding: 'utf8', timeout: 30000 }
  );
  assert.equal(generated.status, 0, generated.stderr);
  sourceSize = (await stat(sourcePath)).size;

  server.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const response = new PassThrough();
  const headers = {};
  const chunks = [];
  response.status = (status) => {
    response.statusCode = status;
    return response;
  };
  response.setHeader = (name, value) => {
    headers[name.toLowerCase()] = value;
  };
  response.on('data', (chunk) => chunks.push(chunk));

  await proxyStream(
    response,
    `http://127.0.0.1:${server.address().port}/source.mp4`,
    'test.mp4'
  );
  await writeFile(downloadedPath, Buffer.concat(chunks));

  const probed = spawnSync(
    ffmpegPath,
    ['-hide_banner', '-i', downloadedPath, '-f', 'null', '-'],
    { encoding: 'utf8', timeout: 30000 }
  );
  assert.equal(probed.status, 0, probed.stderr);
  assert.match(probed.stderr, /Video: h264/);
  assert.match(probed.stderr, /Audio: aac/);
  assert.equal(response.statusCode, 200);
  assert.equal(headers['content-type'], 'video/mp4');
});
