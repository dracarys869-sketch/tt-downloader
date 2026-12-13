import { config } from './config.js';
import { ValidationError } from './validator.js';

const DEFAULT_CDN_SUFFIXES = [
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokcdn-eu.com',
  'tiktokv.com',
  'tikwm.com',
  'ibyteimg.com',
  'byteimg.com',
];

export const trustedCdnSuffixes = [...new Set([...DEFAULT_CDN_SUFFIXES, ...config.extraCdnHosts])];

async function fetchJson(url, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.requestTimeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'TikLoad/1.0', ...headers },
      signal: controller.signal,
      redirect: 'follow',
    });
    if (!res.ok) {
      throw new ValidationError(`Video service responded with ${res.status}.`, 502);
    }
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new ValidationError('Video service returned an unreadable response.', 502);
    }
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    if (err.name === 'AbortError') {
      throw new ValidationError('The video service timed out. Please try again.', 504);
    }
    throw new ValidationError('Could not reach the video service.', 502);
  } finally {
    clearTimeout(timer);
  }
}

function resolveUrl(value, base) {
  if (!value || typeof value !== 'string') return null;
  try {
    return new URL(value, base).toString();
  } catch {
    return null;
  }
}

function dedupeVariants(variants) {
  const seen = new Set();
  const out = [];
  for (const v of variants) {
    if (!v || !v.url) continue;
    const key = v.url;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}

function imageUrl(value, providerBase) {
  if (typeof value === 'string') return resolveUrl(value, providerBase);
  if (!value || typeof value !== 'object') return null;

  const candidates = [
    value.url,
    value.url_list?.[0],
    value.urlList?.[0],
    value.display_image?.url_list?.[0],
    value.display_image?.urlList?.[0],
  ];
  for (const candidate of candidates) {
    const resolved = resolveUrl(candidate, providerBase);
    if (resolved) return resolved;
  }
  return null;
}

function extractImageUrls(data, providerBase) {
  const containers = [
    data?.images,
    data?.image_post_info?.images,
    data?.imagePost?.images,
    data?.aweme_detail?.image_post_info?.images,
  ];
  const urls = [];
  for (const container of containers) {
    if (!Array.isArray(container)) continue;
    for (const item of container) {
      const url = imageUrl(item, providerBase);
      if (url) urls.push(url);
    }
  }
  return dedupeVariants(urls.map((url, index) => ({
    type: 'image',
    quality: 'original',
    label: `Photo ${index + 1}`,
    url,
  })));
}

export function normalize(data, providerBase) {
  if (!data || typeof data !== 'object') {
    throw new ValidationError('No video information was returned for that link.', 404);
  }

  const hdNoWm = resolveUrl(data.hdplay, providerBase);
  const sdNoWm = resolveUrl(data.play, providerBase);
  const withWm = resolveUrl(data.wmplay, providerBase);
  const imageVariants = extractImageUrls(data, providerBase);

  const variants = dedupeVariants([
    hdNoWm && { type: 'nowm', quality: 'hd', label: 'HD · No watermark', url: hdNoWm },
    sdNoWm && { type: 'nowm', quality: 'sd', label: 'Standard · No watermark', url: sdNoWm },
    withWm && { type: 'wm', quality: 'sd', label: 'With watermark', url: withWm },
    ...imageVariants,
  ]);

  if (!variants.length) {
    throw new ValidationError('No downloadable video or photo was found for that link.', 404);
  }

  const author = data.author || {};
  const duration = Number(data.duration) || 0;

  return {
    id: String(data.id || ''),
    title: String(data.title || (imageVariants.length ? 'TikTok photo post' : 'TikTok video')).slice(0, 500),
    type: imageVariants.length ? 'image' : 'video',
    cover: resolveUrl(data.cover || data.origin_cover || data.originCover, providerBase) || '',
    duration,
    durationText: formatDuration(duration),
    author: {
      uniqueId: String(author.unique_id || author.uniqueId || 'unknown'),
      nickname: String(author.nickname || 'TikTok creator'),
      avatar: resolveUrl(author.avatar, providerBase) || '',
    },
    stats: {
      plays: Number(data.play_count ?? data.playCount ?? 0) || 0,
      likes: Number(data.digg_count ?? data.diggCount ?? 0) || 0,
    },
    variants,
  };
}

function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

async function lookupTikwm(url) {
  const endpoint = `${config.tikwmBase}/api/?url=${encodeURIComponent(url)}&hd=1`;
  const json = await fetchJson(endpoint);
  if (json && json.code !== 0) {
    throw new ValidationError(json.msg || 'The video could not be processed.', 404);
  }
  return normalize(json.data, config.tikwmBase);
}

async function lookupRapidApi(url) {
  if (!config.rapidApi.key) {
    throw new ValidationError('Video service is not configured (missing RAPIDAPI_KEY).', 500);
  }
  const endpoint = `${config.rapidApi.base}/?url=${encodeURIComponent(url)}&hd=1`;
  const json = await fetchJson(endpoint, {
    'X-RapidAPI-Key': config.rapidApi.key,
    'X-RapidAPI-Host': config.rapidApi.host,
  });
  if (json && json.code !== 0) {
    throw new ValidationError(json.msg || 'The video could not be processed.', 404);
  }
  return normalize(json.data, config.rapidApi.base);
}

export async function getVideoInfo(url) {
  if (config.provider === 'rapidapi') {
    return lookupRapidApi(url);
  }
  return lookupTikwm(url);
}
