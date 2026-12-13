import { randomUUID } from 'node:crypto';

const TTL_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 5000;
const store = new Map();

function sweep() {
  const now = Date.now();
  for (const [key, value] of store) {
    if (value.expiresAt <= now) store.delete(key);
  }
  while (store.size > MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    store.delete(oldest);
  }
}

const sweeper = setInterval(sweep, 60 * 1000);
if (sweeper.unref) sweeper.unref();

export function saveMedia(media) {
  sweep();
  const token = randomUUID();
  store.set(token, { media, expiresAt: Date.now() + TTL_MS });
  return token;
}

export function getMedia(token) {
  if (typeof token !== 'string') return null;
  const entry = store.get(token);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    store.delete(token);
    return null;
  }
  return entry.media;
}
