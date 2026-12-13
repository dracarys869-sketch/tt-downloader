Set-Location "C:\Users\gian carlo saad\OneDrive\Desktop\TT DL"
npm install
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm start# TikLoad — TikTok Video Downloader

A modern, fast, and secure TikTok video downloader. Paste a public TikTok link, preview the
video, and download it in HD — with or without a watermark **where the source supports it and
where legally permitted**.

> TikLoad is not affiliated with TikTok. Only download content you own or have permission to use.
> Private accounts and access controls are never bypassed.

---

## Features

- Paste a public TikTok URL and auto-validate it (client **and** server side).
- Retrieves real video metadata (title, author, cover, duration, stats, qualities) through a
  compliant third-party video-processing service.
- HD download, standard download, and watermark-free options where available.
- In-page video preview (streamed through the server, not a hotlink).
- Dark / light theme with a smooth toggle (persisted).
- Fully responsive, mobile-first UI built on **Bootstrap 5** + custom premium CSS.
- Loading states, inline errors, and toast notifications.
- Server-side protections: strict URL allowlist, SSRF-safe media fetching, rate limiting,
  download size cap, and timeouts. Downloaded videos are temporarily converted to H.264 for
  Windows compatibility; temporary files are removed after the request.
- No database required. No user accounts.

---

## Tech stack

| Layer     | Choice                                                        |
|-----------|---------------------------------------------------------------|
| Frontend  | HTML5, CSS3, vanilla JS, Bootstrap 5.3 (CDN)                  |
| Backend   | Node.js 22+ / Express 4, ESM                                  |
| Providers | `tikwm` (no key) or `rapidapi` (TikTok Scraper) — configurable |
| Storage   | In-memory token cache (10-min TTL); temporary conversion files are removed after downloads |
| Security  | Helmet CSP, express-rate-limit, URL allowlist, size/time caps |

---

## Project structure

```
TT DL/
├─ package.json
├─ .env.example
├─ README.md
├─ server/
│  ├─ index.js        # Express app, security headers, static + error handling
│  ├─ config.js       # Environment configuration
│  ├─ routes.js       # /api/health, /api/info, /api/download, /api/stream
│  ├─ validator.js    # TikTok URL validation + trusted media URL check (SSRF guard)
│  ├─ tiktok.js       # Provider integration + response normalization
│  ├─ download.js     # SSRF-safe streaming proxy with size/time limits
│  └─ store.js        # In-memory token store with TTL cleanup
└─ public/
   ├─ index.html      # Landing page
   ├─ 404.html
   ├─ favicon.svg
   ├─ css/styles.css  # Design system (dark/light, animations, components)
   └─ js/app.js       # UI logic, validation, fetch, preview, downloads
```

---

## Quick start

```bash
# 1. Install dependencies
npm install

# 2. Create your environment file
copy .env.example .env        # Windows
# cp .env.example .env        # macOS / Linux

# 3. Run
npm start
# or, with auto-reload during development:
npm run dev
```

Open <http://localhost:3000>.

---

## Configuration

All settings live in `.env` (see `.env.example`).

| Variable               | Default                              | Description                                              |
|------------------------|--------------------------------------|----------------------------------------------------------|
| `PORT`                 | `3000`                               | HTTP port                                                |
| `NODE_ENV`             | `development`                        | `production` hides internal error details                |
| `TRUST_PROXY`          | `0`                                  | Trusted proxy hop count (`1` for one reverse proxy)      |
| `PROVIDER`             | `tikwm`                              | `tikwm` (no key) or `rapidapi`                           |
| `TIKWM_BASE`           | `https://www.tikwm.com`              | tikwm provider base URL                                  |
| `RAPIDAPI_BASE`        | `https://tiktok-scraper7.p.rapidapi.com` | RapidAPI provider base URL                          |
| `RAPIDAPI_HOST`        | `tiktok-scraper7.p.rapidapi.com`     | RapidAPI host header                                     |
| `RAPIDAPI_KEY`         | —                                    | Required only when `PROVIDER=rapidapi`                   |
| `REQUEST_TIMEOUT_MS`   | `15000`                              | Upstream request timeout                                 |
| `TRANSCODE_TIMEOUT_MS` | `120000`                             | Maximum video conversion time                            |
| `MAX_DOWNLOAD_MB`      | `250`                                | Maximum video size                                       |
| `EXTRA_CDN_HOSTS`      | —                                    | Extra comma-separated trusted media host suffixes        |
| `RATE_LIMIT_WINDOW_MS` | `60000`                              | Rate-limit window                                        |
| `RATE_LIMIT_MAX`       | `30`                                 | Max info requests per window per IP                      |

### Choosing a provider

**Default — `tikwm` (no API key):** works out of the box. Uses the public tikwm JSON API as a
compliant video-processing service.

**RapidAPI (recommended for scale/uptime):**

1. Subscribe to a TikTok scraper API on RapidAPI (e.g. `tiktok-scraper7`).
2. Set `PROVIDER=rapidapi` and `RAPIDAPI_KEY=...` in `.env`.
3. Restart the server.

The provider abstraction lives in `server/tiktok.js` (`lookupTikwm` / `lookupRapidApi` +
`normalize`), so you can add your own provider by following the same shape.

---

## API

### `GET /api/health`
```json
{ "ok": true, "provider": "tikwm", "uptime": 42 }
```

### `POST /api/info`
Request:
```json
{ "url": "https://www.tiktok.com/@creator/video/1234567890" }
```
Response:
```json
{
  "video": {
    "id": "1234567890",
    "title": "Video caption",
    "cover": "https://...",
    "duration": 15,
    "durationText": "0:15",
    "author": { "uniqueId": "creator", "nickname": "Creator", "avatar": "https://..." },
    "stats": { "plays": 120000, "likes": 3400 }
  },
  "variants": [
    { "token": "uuid", "type": "nowm", "quality": "hd", "label": "HD · No watermark" },
    { "token": "uuid", "type": "nowm", "quality": "sd", "label": "Standard · No watermark" },
    { "token": "uuid", "type": "wm", "quality": "sd", "label": "With watermark" }
  ]
}
```

### `GET /api/download/:token`
Streams the selected video as an attachment. Tokens expire after 10 minutes.

### `GET /api/stream/:token`
Streams the selected video inline (used for in-page preview).

> The download/stream endpoints accept **only opaque tokens**, never raw URLs from the client.
> The server maps each token to a provider URL and re-validates its host against the trusted CDN
> allowlist before fetching — this is the core SSRF defense.

---

## How it works (download workflow)

1. User pastes a public TikTok URL.
2. Frontend validates the shape; backend independently validates protocol/host/path.
3. Backend asks the provider for video metadata and normalizes the response.
4. Each available variant gets an opaque token stored in memory (10-min TTL).
5. Frontend renders the preview and download options.
6. Selecting a variant calls `/api/download/:token`.
7. Backend resolves the token, verifies the media host is trusted, converts the source to
   H.264/AAC MP4, and sends the compatible video to the browser. Temporary conversion files are
   removed after the request.

---

## Security notes

- **SSRF:** user input is never fetched. Only provider-returned URLs are fetched, and only from
  an allowlisted set of media host suffixes (`server/tiktok.js`). IP literals and `localhost`
  are rejected, and media must be HTTPS.
- **No arbitrary downloads:** downloads are keyed by server-generated tokens, not client URLs.
- **Rate limiting** on both info and download endpoints.
- **Size & timeout caps** prevent resource exhaustion.
- **Temporary media handling:** downloads are converted in temporary files that are removed
  after the request; preview media is streamed. The token cache self-expires and is swept periodically.
- **CSP / Helmet** headers restrict scripts, styles, frames, and connections.
- **No credentials in URLs**, no private content, no access-control bypass.

Additional hardening for production:
- Run behind a reverse proxy with HTTPS (see below).
- Set `TRUST_PROXY` correctly so rate limiting keys on the real client IP.
- Optionally add provider caching or a WAF/CDN in front.
- Keep dependencies patched (`npm audit`).

---

## Deployment

### Render / Railway / Fly.io / a VPS

1. Push the project to a Git repo.
2. Use Node.js 22 or newer and run `npm ci --omit=dev && npm start`.
3. Add environment variables from `.env.example` (at minimum set `NODE_ENV=production`).
4. Expose the `PORT` and route HTTPS traffic to it.

Set `TRUST_PROXY` to the number of trusted proxies in front of the app. Keep it `0` when
accessing the app directly, or set it to `1` when exactly one reverse proxy is in front.
The media-token cache is in memory, so use a single app instance unless you add shared storage
or session affinity.

### Behind Nginx (example)

```nginx
server {
  listen 443 ssl http2;
  server_name tikload.example.com;

  ssl_certificate     /etc/letsencrypt/live/tikload.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/tikload.example.com/privkey.pem;

  client_max_body_size 1m;

  location / {
    proxy_pass         http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header   Host $host;
    proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto $scheme;
    proxy_read_timeout 120s;
  }
}
```

Set `TRUST_PROXY=1` when running behind this single Nginx proxy.

### Docker

```bash
docker build -t tikload .
docker run -p 3000:3000 --env-file .env tikload
```

The included `Dockerfile` uses Node.js 24 LTS and runs as an unprivileged user. `.dockerignore`
keeps local dependencies and `.env` files out of the image; pass runtime secrets with your
deployment platform's secret manager or `--env-file`.

---

## Legal & responsible use

TikLoad is a technical demonstration of safe media retrieval. You are responsible for how you
use it. Only download videos you own or have explicit permission to use. Respect copyright,
creator rights, privacy, and TikTok's Terms of Service. TikLoad does not bypass private-account
restrictions, logins, DRM, or any access controls, and it stores no downloaded media.

---

## License

Provided as-is for educational and personal use. Add a license of your choice before public
distribution.
