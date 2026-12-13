import 'dotenv/config';

const num = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const list = (value) =>
  String(value || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

export function parseTrustProxy(value) {
  if (value === undefined || value.trim() === '') return 0;

  const hops = Number(value);
  if (!Number.isSafeInteger(hops) || hops < 0) {
    throw new Error('TRUST_PROXY must be a non-negative integer hop count.');
  }
  return hops;
}

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: num(process.env.PORT, 3000),
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),

  provider: (process.env.PROVIDER || 'tikwm').toLowerCase(),
  tikwmBase: (process.env.TIKWM_BASE || 'https://www.tikwm.com').replace(/\/+$/, ''),

  rapidApi: {
    base: (process.env.RAPIDAPI_BASE || 'https://tiktok-scraper7.p.rapidapi.com').replace(/\/+$/, ''),
    host: process.env.RAPIDAPI_HOST || 'tiktok-scraper7.p.rapidapi.com',
    key: process.env.RAPIDAPI_KEY || '',
  },

  requestTimeoutMs: num(process.env.REQUEST_TIMEOUT_MS, 15000),
  transcodeTimeoutMs: num(process.env.TRANSCODE_TIMEOUT_MS, 120000),
  maxDownloadBytes: num(process.env.MAX_DOWNLOAD_MB, 250) * 1024 * 1024,

  extraCdnHosts: list(process.env.EXTRA_CDN_HOSTS),

  rateLimit: {
    windowMs: num(process.env.RATE_LIMIT_WINDOW_MS, 60000),
    max: num(process.env.RATE_LIMIT_MAX, 30),
  },
};
