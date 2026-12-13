import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { validateTikTokUrl, assertTrustedMediaUrl, ValidationError } from './validator.js';
import { getVideoInfo, trustedCdnSuffixes } from './tiktok.js';
import { saveMedia, getMedia } from './store.js';
import { proxyStream, safeFilename } from './download.js';

const router = Router();

const infoLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.max,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a moment and try again.' },
});

const downloadLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.max * 2,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many downloads. Please slow down.' },
});

router.get('/health', (_req, res) => {
  res.json({ ok: true, provider: config.provider, uptime: Math.round(process.uptime()) });
});

router.post('/info', infoLimiter, async (req, res, next) => {
  try {
    const cleanUrl = validateTikTokUrl(req.body?.url);
    const media = await getVideoInfo(cleanUrl);

    const base = `tiktok_${media.author.uniqueId}_${media.id || 'media'}`;

    const variants = media.variants.map((v) => {
      const filename = safeFilename(`${base}_${v.type}_${v.quality}`, v.type === 'image' ? 'jpg' : 'mp4');
      const token = saveMedia({ url: v.url, filename, kind: v.type === 'image' ? 'image' : 'video' });
      return { token, type: v.type, quality: v.quality, label: v.label };
    });

    res.json({
      video: {
        id: media.id,
        title: media.title,
        type: media.type,
        cover: media.cover,
        duration: media.duration,
        durationText: media.durationText,
        author: media.author,
        stats: media.stats,
      },
      variants,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/download/:token', downloadLimiter, async (req, res, next) => {
  try {
    const media = getMedia(req.params.token);
    if (!media) {
      throw new ValidationError('This download link has expired. Please fetch the video again.', 410);
    }
    const trustedUrl = assertTrustedMediaUrl(media.url, trustedCdnSuffixes);
    await proxyStream(res, trustedUrl, media.filename, {
      kind: media.kind,
      allowedSuffixes: trustedCdnSuffixes,
    });
  } catch (err) {
    if (res.destroyed || res.headersSent) {
      if (!res.destroyed) res.destroy();
      return;
    }
    next(err);
  }
});

router.get('/stream/:token', downloadLimiter, async (req, res, next) => {
  try {
    const media = getMedia(req.params.token);
    if (!media) {
      throw new ValidationError('This preview has expired. Please fetch the video again.', 410);
    }
    const trustedUrl = assertTrustedMediaUrl(media.url, trustedCdnSuffixes);
    await proxyStream(res, trustedUrl, media.filename, {
      inline: true,
      kind: media.kind,
      allowedSuffixes: trustedCdnSuffixes,
    });
  } catch (err) {
    if (res.destroyed || res.headersSent) {
      if (!res.destroyed) res.destroy();
      return;
    }
    next(err);
  }
});

export default router;
