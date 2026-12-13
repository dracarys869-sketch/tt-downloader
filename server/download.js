import { config } from './config.js';
import { ValidationError } from './validator.js';
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import ffmpegPath from 'ffmpeg-static';
import { assertTrustedMediaUrl } from './validator.js';

const VIDEO_TYPES = ['video/', 'application/octet-stream'];
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_MEDIA_REDIRECTS = 5;

async function fetchMedia(sourceUrl, controller, allowedSuffixes) {
  let currentUrl = sourceUrl;

  for (let redirects = 0; ; redirects += 1) {
    const response = await fetch(currentUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
        Referer: 'https://www.tiktok.com/',
        Accept: '*/*',
      },
      signal: controller.signal,
      redirect: 'manual',
    });

    if (response.status < 300 || response.status >= 400) return response;

    const location = response.headers.get('location');
    await response.body?.cancel();
    if (!location) {
      throw new ValidationError('The media server returned an invalid redirect.', 502);
    }
    if (redirects >= MAX_MEDIA_REDIRECTS) {
      throw new ValidationError('The media server redirected too many times.', 502);
    }

    let redirectUrl;
    try {
      redirectUrl = new URL(location, currentUrl).toString();
    } catch {
      throw new ValidationError('The media server returned an invalid redirect.', 502);
    }
    currentUrl = assertTrustedMediaUrl(redirectUrl, allowedSuffixes);
  }
}

export function safeFilename(base, extension = 'mp4') {
  const clean = String(base || 'tiktok-video')
    .replace(/[^\w.-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  const safeExtension = /^[a-z0-9]+$/i.test(extension) ? extension.toLowerCase() : 'mp4';
  return `${clean || 'tiktok-video'}.${safeExtension}`;
}

function convertToH264(inputPath, outputPath, onProcess) {
  if (!ffmpegPath) {
    throw new ValidationError('Video conversion is unavailable because FFmpeg is missing.', 500);
  }

  return new Promise((resolve, reject) => {
    const child = spawn(
      ffmpegPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        inputPath,
        '-map',
        '0:v:0',
        '-map',
        '0:a?',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '23',
        '-pix_fmt',
        'yuv420p',
        '-profile:v',
        'main',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-fs',
        String(config.maxDownloadBytes),
        '-movflags',
        '+faststart',
        outputPath,
      ],
      { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }
    );
    onProcess(child);

    let settled = false;
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      finish(new ValidationError('Video conversion timed out. Try a shorter video.', 504));
    }, config.transcodeTimeoutMs);

    child.stderr.on('data', (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-4000);
    });

    child.once('error', () => {
      finish(new ValidationError('Could not start video conversion.', 500));
    });

    child.once('close', (code) => {
      if (stderr.includes('File size limit reached')) {
        finish(
          new ValidationError('The converted video exceeds the maximum allowed size.', 413)
        );
      } else if (code === 0) {
        finish();
      } else {
        finish(new ValidationError('The video could not be converted to a compatible format.', 502));
      }
    });

    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      onProcess(null);
      if (error) reject(error);
      else resolve();
    }
  });
}

async function downloadCompatibleVideo(res, upstream, filename, controller, requestTimer) {
  let tempDir;
  let transcoder = null;
  const abortOnDisconnect = () => {
    if (res.writableEnded || res.destroyed) return;
    controller.abort();
    if (transcoder) transcoder.kill();
  };
  res.once('close', abortOnDisconnect);

  try {
    tempDir = await mkdtemp(path.join(tmpdir(), 'tikload-'));
    const inputPath = path.join(tempDir, 'source');
    const outputPath = path.join(tempDir, 'compatible.mp4');
    let received = 0;
    const sizeLimit = new Transform({
      transform(chunk, _encoding, callback) {
        received += chunk.length;
        if (received > config.maxDownloadBytes) {
          callback(new ValidationError('This video exceeds the maximum allowed size.', 413));
        } else {
          callback(null, chunk);
        }
      },
    });

    try {
      await pipeline(
        Readable.fromWeb(upstream.body),
        sizeLimit,
        createWriteStream(inputPath)
      );
    } catch (err) {
      if (err instanceof ValidationError) throw err;
      if (controller.signal.aborted) {
        if (res.destroyed) return;
        throw new ValidationError('The media server timed out.', 504);
      }
      throw new ValidationError('Could not download the media file.', 502);
    } finally {
      clearTimeout(requestTimer);
    }

    await convertToH264(inputPath, outputPath, (child) => {
      transcoder = child;
    });
    const output = await stat(outputPath);
    if (!output.size || output.size > config.maxDownloadBytes) {
      throw new ValidationError('The converted video exceeds the maximum allowed size.', 413);
    }

    res.status(200);
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(output.size));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    await pipeline(createReadStream(outputPath), res);
  } finally {
    clearTimeout(requestTimer);
    res.off('close', abortOnDisconnect);
    if (tempDir) await rm(tempDir, { recursive: true, force: true });
  }
}

export async function proxyStream(
  res,
  sourceUrl,
  filename,
  { inline = false, kind = 'video', allowedSuffixes = [] } = {}
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.requestTimeoutMs);

  let upstream;
  try {
    upstream = await fetchMedia(sourceUrl, controller, allowedSuffixes);
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof ValidationError) throw err;
    if (err.name === 'AbortError') {
      throw new ValidationError('The media server timed out.', 504);
    }
    throw new ValidationError('Could not fetch the media file.', 502);
  }

  if (!upstream.ok || !upstream.body) {
    clearTimeout(timer);
    throw new ValidationError(`Media server responded with ${upstream.status}.`, 502);
  }

  const contentType = upstream.headers.get('content-type') || (kind === 'image' ? 'image/jpeg' : 'video/mp4');
  const allowedTypes = kind === 'image' ? IMAGE_TYPES : VIDEO_TYPES;
  if (!allowedTypes.some((t) => contentType.toLowerCase().includes(t))) {
    clearTimeout(timer);
    throw new ValidationError(kind === 'image'
      ? 'The source did not return an image file.'
      : 'The source did not return a video file.', 502);
  }

  const declaredLength = Number(upstream.headers.get('content-length') || 0);
  if (declaredLength && declaredLength > config.maxDownloadBytes) {
    clearTimeout(timer);
    throw new ValidationError('This video exceeds the maximum allowed size.', 413);
  }

  if (!inline && kind !== 'image') {
    return downloadCompatibleVideo(res, upstream, filename, controller, timer);
  }

  res.status(200);
  res.setHeader('Content-Type', contentType);
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename="${filename}"`
  );
  if (declaredLength) res.setHeader('Content-Length', String(declaredLength));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const reader = upstream.body.getReader();
  let received = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > config.maxDownloadBytes) {
        controller.abort();
        res.destroy();
        return;
      }
      if (!res.write(Buffer.from(value))) {
        await new Promise((resolve) => res.once('drain', resolve));
      }
    }
    res.end();
  } catch {
    if (!res.destroyed) res.destroy();
  } finally {
    clearTimeout(timer);
  }
}
