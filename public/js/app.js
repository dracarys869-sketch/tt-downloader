(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /* ---------- Theme ---------- */
  const root = document.documentElement;
  const themeToggle = $('#themeToggle');

  const applyTheme = (theme) => {
    root.setAttribute('data-bs-theme', theme);
    localStorage.setItem('tikload-theme', theme);
    if (themeToggle) themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
  };

  const savedTheme = localStorage.getItem('tikload-theme');
  if (savedTheme === 'light' || savedTheme === 'dark') {
    applyTheme(savedTheme);
  } else {
    const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches;
    applyTheme(prefersLight ? 'light' : 'dark');
  }

  themeToggle?.addEventListener('click', () => {
    applyTheme(root.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark');
  });

  /* ---------- Year ---------- */
  const yearEl = $('#year');
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  /* ---------- Toasts ---------- */
  const toastStack = $('#toastStack');
  const ICONS = {
    error:
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>',
    success:
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>',
  };

  function toast(message, type = 'error') {
    if (!toastStack) return;
    const el = document.createElement('div');
    el.className = `toast-msg is-${type}`;
    el.innerHTML = `<span class="t-icon">${ICONS[type] || ICONS.error}</span><span>${escapeHtml(
      message
    )}</span>`;
    toastStack.appendChild(el);
    setTimeout(() => {
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 320);
    }, 4200);
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  /* ---------- Inline alert ---------- */
  const inlineAlert = $('#inlineAlert');
  function showAlert(message, kind = 'error') {
    if (!inlineAlert) return;
    inlineAlert.hidden = false;
    inlineAlert.textContent = message;
    inlineAlert.classList.toggle('is-success', kind === 'success');
  }
  function hideAlert() {
    if (inlineAlert) inlineAlert.hidden = true;
  }

  /* ---------- Elements ---------- */
  const form = $('#downloadForm');
  const urlInput = $('#urlInput');
  const submitBtn = $('#submitBtn');
  const pasteBtn = $('#pasteBtn');

  const previewSection = $('#previewSection');
  const mediaFrame = $('#mediaFrame');
  const previewCover = $('#previewCover');
  const playBtn = $('#playBtn');
  const durationBadge = $('#durationBadge');
  const authorAvatar = $('#authorAvatar');
  const authorName = $('#authorName');
  const authorSub = $('#authorSub');
  const qualityPill = $('#qualityPill');
  const videoTitle = $('#videoTitle');
  const statDuration = $('#statDuration');
  const statPlays = $('#statPlays');
  const statLikes = $('#statLikes');
  const variantList = $('#variantList');

  const setLoading = (loading) => {
    submitBtn.classList.toggle('is-loading', loading);
    submitBtn.disabled = loading;
    urlInput.disabled = loading;
  };

  /* ---------- URL validation (mirrors server) ---------- */
  function looksLikeTikTokUrl(value) {
    try {
      const url = new URL(value.trim());
      if (!/^https?:$/.test(url.protocol)) return false;
      const host = url.hostname.toLowerCase();
      if (!(host === 'tiktok.com' || host.endsWith('.tiktok.com'))) return false;
      return /^\/@[^/]+\/video\/\d+\/?$/.test(url.pathname) ||
        /^\/@[^/]+\/photo\/\d+\/?$/.test(url.pathname) ||
        /^\/t\/[A-Za-z0-9]+\/?$/.test(url.pathname) ||
        /^\/[A-Za-z0-9]{6,20}\/?$/.test(url.pathname);
    } catch {
      return false;
    }
  }

  /* ---------- Paste ---------- */
  pasteBtn?.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        urlInput.value = text.trim();
        urlInput.focus();
      }
    } catch {
      urlInput.focus();
      toast('Clipboard access is blocked. Paste manually with Ctrl/Cmd + V.', 'error');
    }
  });

  /* ---------- Format helpers ---------- */
  const formatCount = (n) => {
    const num = Number(n) || 0;
    if (num >= 1e9) return `${(num / 1e9).toFixed(1)}B`;
    if (num >= 1e6) return `${(num / 1e6).toFixed(1)}M`;
    if (num >= 1e3) return `${(num / 1e3).toFixed(1)}K`;
    return String(num);
  };

  /* ---------- Render preview ---------- */
  let currentVideo = null;

  function renderPreview(data) {
    currentVideo = data.video;

    previewCover.src = data.video.cover || '';
    previewCover.alt = data.video.title || 'TikTok media thumbnail';
    previewCover.referrerPolicy = 'no-referrer';

    authorAvatar.src = data.video.author.avatar || '';
    authorAvatar.alt = data.video.author.nickname || '';
    authorAvatar.referrerPolicy = 'no-referrer';
    authorAvatar.style.display = data.video.author.avatar ? '' : 'none';

    authorName.textContent = `@${data.video.author.uniqueId}`;
    authorSub.textContent = data.video.author.nickname || 'TikTok creator';

    const hasHd = data.variants.some((v) => v.quality === 'hd');
    const isPhotoPost = data.video.type === 'image';
    qualityPill.textContent = isPhotoPost ? `${data.variants.length} PHOTOS` : (hasHd ? 'HD' : 'SD');
    playBtn.style.display = isPhotoPost ? 'none' : '';
    durationBadge.style.display = isPhotoPost ? 'none' : '';
    const previewNote = previewSection.querySelector('.preview-note');
    if (previewNote) {
      previewNote.textContent = isPhotoPost
        ? 'Photos are downloaded individually in their original available format.'
        : 'Downloads are converted to H.264 MP4 for wider compatibility. Temporary files are removed after processing.';
    }

    videoTitle.textContent = data.video.title || 'TikTok video';

    statDuration.textContent = isPhotoPost ? String(data.variants.length) : (data.video.durationText || '0:00');
    statDuration.nextElementSibling.textContent = isPhotoPost ? 'Photos' : 'Duration';
    statPlays.textContent = formatCount(data.video.stats?.plays);
    statLikes.textContent = formatCount(data.video.stats?.likes);
    durationBadge.textContent = data.video.durationText || '0:00';

    // Reset any playing preview
    const existingVideo = mediaFrame.querySelector('video');
    if (existingVideo) existingVideo.remove();
    playBtn.style.display = isPhotoPost ? 'none' : '';

    variantList.innerHTML = '';
    const best = data.variants.find((v) => v.quality === 'hd' && v.type === 'nowm') || data.variants[0];
    playBtn.dataset.stream = best ? `/api/stream/${best.token}` : '';

    data.variants.forEach((variant) => {
      const isWm = variant.type === 'wm';
      const isImage = variant.type === 'image';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.token = variant.token;
      btn.className = `variant-btn${isWm ? ' is-wm' : ''}`;
      btn.innerHTML = `
        <span class="v-icon">${
          isWm
            ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 6 9-3 9 3-9 3-9-3Z"/><path d="M3 6v12l9 3 9-3V6"/></svg>'
            : isImage
              ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>'
              : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>'
        }</span>
        <span class="v-text">
          <span class="v-title">${escapeHtml(variant.label)}</span>
          <span class="v-sub">${isImage ? 'JPEG image' : isWm ? 'Includes watermark · MP4' : 'Clean copy · MP4'}</span>
        </span>
        <span class="v-arrow">${'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>'}</span>
      `;
      btn.addEventListener('click', () => startDownload(variant));
      variantList.appendChild(btn);
    });

    previewSection.hidden = false;
    requestAnimationFrame(() => {
      previewSection.querySelector('.preview-card')?.classList.add('in');
      previewSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  async function startDownload(variant) {
    const button = variantList.querySelector(`[data-token="${variant.token}"]`);
    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
    }

    toast(`Preparing your ${variant.quality.toUpperCase()} download…`, 'success');

    try {
      const res = await fetch(`/api/download/${variant.token}`);
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || `Download failed (${res.status}).`);
      }

      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const filenameMatch = disposition.match(/filename="([^"]+)"/i);
      const filename = filenameMatch?.[1] || `tiktok_${variant.quality}.mp4`;
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (err) {
      const message = err.message || 'The download could not be prepared.';
      showAlert(message);
      toast(message, 'error');
    } finally {
      if (button) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
      }
    }
  }

  /* ---------- Preview playback ---------- */
  playBtn?.addEventListener('click', () => {
    const stream = playBtn.dataset.stream;
    if (!stream) return;

    const video = document.createElement('video');
    video.src = stream;
    video.controls = true;
    video.autoplay = true;
    video.playsInline = true;
    video.poster = previewCover.src;
    video.addEventListener('error', () => {
      video.remove();
      playBtn.style.display = '';
      toast('Preview could not be played. Try downloading instead.', 'error');
    });
    mediaFrame.appendChild(video);
    playBtn.style.display = 'none';
    video.play().catch(() => {});
  });

  /* ---------- Submit ---------- */
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert();

    const value = urlInput.value.trim();
    if (!value) {
      showAlert('Please paste a TikTok video link first.');
      urlInput.focus();
      return;
    }
    if (!looksLikeTikTokUrl(value)) {
      showAlert('That does not look like a valid public TikTok video link.');
      urlInput.focus();
      return;
    }

    setLoading(true);
    previewSection.hidden = true;

    try {
      const res = await fetch('/api/info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: value }),
      });

      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(payload.error || `Request failed (${res.status}).`);
      }

      renderPreview(payload);
      showAlert('Video found. Choose a format below to download.', 'success');
    } catch (err) {
      showAlert(err.message || 'Something went wrong. Please try again.');
      toast(err.message || 'Something went wrong. Please try again.', 'error');
    } finally {
      setLoading(false);
    }
  });

  /* ---------- Smooth nav collapse on mobile ---------- */
  $$('#mainNav .nav-link').forEach((link) => {
    link.addEventListener('click', () => {
      const nav = $('#mainNav');
      if (nav?.classList.contains('show')) {
        const collapse = window.bootstrap?.Collapse.getInstance(nav);
        collapse?.hide();
      }
    });
  });

  /* ---------- Enter key hint ---------- */
  urlInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      form?.requestSubmit();
    }
  });

  // expose for debugging
  window.__tikload = { current: () => currentVideo };
})();
