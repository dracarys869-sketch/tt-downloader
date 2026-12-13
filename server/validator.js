const TIKTOK_HOSTS = new Set([
  'tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com',
  'www.vm.tiktok.com',
  'www.vt.tiktok.com',
]);

const FULL_PATH = /^\/@[^/]+\/video\/\d+\/?$/;
const PHOTO_PATH = /^\/@[^/]+\/photo\/\d+\/?$/;
const SHORT_PATH = /^\/[A-Za-z0-9]{6,20}\/?$/;
const T_PATH = /^\/t\/[A-Za-z0-9]+\/?$/;

export class ValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'ValidationError';
    this.status = status;
  }
}

function isTikTokHost(hostname) {
  const host = hostname.toLowerCase();
  if (TIKTOK_HOSTS.has(host)) return true;
  return host.endsWith('.tiktok.com');
}

export function validateTikTokUrl(input) {
  if (typeof input !== 'string' || !input.trim()) {
    throw new ValidationError('Please paste a TikTok video URL.');
  }

  const raw = input.trim();
  if (raw.length > 2048) {
    throw new ValidationError('That URL is too long.');
  }

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new ValidationError('That does not look like a valid URL.');
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ValidationError('Only http(s) links are supported.');
  }

  if (url.username || url.password) {
    throw new ValidationError('URLs with credentials are not allowed.');
  }

  if (!isTikTokHost(url.hostname)) {
    throw new ValidationError('Only TikTok links are supported (tiktok.com).');
  }

  if (!FULL_PATH.test(url.pathname) && !PHOTO_PATH.test(url.pathname) && !SHORT_PATH.test(url.pathname) && !T_PATH.test(url.pathname)) {
    throw new ValidationError('This does not look like a valid TikTok video or photo link.');
  }

  url.protocol = 'https:';
  url.hash = '';
  url.search = '';
  return url.toString();
}

export function assertTrustedMediaUrl(rawUrl, allowedSuffixes) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new ValidationError('The provider returned an invalid media URL.', 502);
  }

  if (url.protocol !== 'https:') {
    throw new ValidationError('Media URL must use HTTPS.', 502);
  }

  if (url.username || url.password) {
    throw new ValidationError('Media URLs with credentials are not allowed.', 502);
  }

  const host = url.hostname.toLowerCase();
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || host === 'localhost';
  if (isIp) {
    throw new ValidationError('Refusing to fetch media from a raw address.', 502);
  }

  const allowed = allowedSuffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
  if (!allowed) {
    throw new ValidationError('Media host is not on the trusted allowlist.', 502);
  }

  return url.toString();
}
