# LittleTools

A small developer workbench at **https://tools.chriscyanya.com**, reached from the Tools key on link.chriscyanya.com. Seventeen tools, no accounts, nothing for visitors to configure, no tracking.

| Key | Tool | What it does | Runs on |
|---|---|---|---|
| 1 | Generate | Passwords with exact character counts, random integers, PINs, UUID v4 and OpenSSL-style tokens | Browser (Web Crypto) |
| 2 | Regex | Paste CSV or text for live matches, groups, replace preview and share links | Browser (Web Worker) |
| 3 | SQL | SQLite with a sample shop, schema cards (columns, types, keys, click to insert, per-column profile), paste spreadsheet cells (Excel, Google Sheets) or CSV, or import a CSV file, an automatic chart of each result, histograms included (SVG / PNG), CSV / Markdown export | Browser (sql.js WASM) |
| 4 | JSON | Format, minify, sort keys, escape, errors with hints, path queries, collapsible tree | Browser |
| 5 | Decode | JWTs, Base64/Base64URL, URLs, percent-encoding, timestamps | Browser |
| 6 | Mock API | Paste or edit up to 10 synthetic JSON routes and serve them at a temporary URL | `littletools-mock` Worker, embedded |
| 7 | Webhooks | Temporary URL, editable JSON samples and live captures with collapsible JSON | `littletools-live-webhook` Worker, embedded |
| 8 | Endpoint Lab | OpenAI-compatible model, REST and MCP diagnostics, gateway comparison; load check that ramps parallel requests and flags what breaks, from the browser or `node loadcheck.mjs` | Browser (direct requests); terminal |
| 9 | Transfer | Text (64 KiB) and/or one file (25 MiB), encrypted in the browser, picked up once with a six-digit code within 5 minutes | `littletools-paste` Worker, embedded |
| 0 | Calc | Notepad calculator: one sum per line, named values, `k`/`M` suffixes, money and percentages, running totals; totals a pasted column | Browser |
| V | VRAM | GPU memory to serve a model: weights, KV cache (GQA, MLA, sliding window), activations and overhead; max concurrent requests; presets or a pasted config.json | Browser |
| C | Cost | What a batch of LLM calls costs: text generation with prompt caching and the batch API, or embeddings with chunk overlap; tokens from a pasted document; budget at a percentile, per document and for the whole batch. An AI prompt fills in current prices as JSON | Browser |
| D | Devices | Keyboard (every key, how many held at once), webcam (resolution, fps, snapshot), mic (level, 10-second record and playback) and left/right speaker tones. Nothing is uploaded; streams stop when you switch tools | Browser |
| X | Convert | Images between PNG, JPG and WebP (reads HEIC, SVG, AVIF), images to one PDF, spreadsheets between XLSX, CSV, TSV and JSON, Markdown to HTML | Browser (SheetJS, marked, libheif WASM; vendored) |
| P | Prompts | Save each version of a prompt and diff any two: timeline of versions sized by tokens, word or line diff, ignore whitespace, the unsaved draft compared live, secret warning on save, JSON export and import. Kept in localStorage | Browser |
| M | Mock MCP | Temporary configurable synthetic MCP server, editable schemas and method responses, live traffic inspector and guided experiments | `littletools-mcp` Worker, embedded |
| H | HAR | Drop a browser network export: requests by status (click to filter), a timeline you drag to zoom, calls grouped by route with p50/p95, a plain-language likely cause per error (empty 401, expired token, CORS, blocked by an extension), decoded bearer claims and request IDs. Copy any request as curl, Python or a ticket block, and download a redacted HAR. Nothing is uploaded or saved | Browser |

How to use each tool: https://tools.chriscyanya.com/docs (source: `public/docs/`).

## Layout

```
public/                  Cloudflare Pages site (tools.chriscyanya.com)
  js/app.js              tab router; loads the three embedded tools on demand
  js/labs/*.js           one file per browser-side tool
  js/loadcheck.mjs       load check engine, shared by Endpoint Lab and the terminal command (node loadcheck.mjs --help)
workers/mock/            Mock API          → mock.chriscyanya.com   (Durable Objects: Registry, Mock)
workers/live-webhook/    Webhook Inspector → hooks.chriscyanya.com  (Durable Objects: Registry, Hook)
workers/paste/           Transfer          → paste.chriscyanya.com  (Durable Object: PasteStore)
workers/mcp/             Mock MCP          → mcp.chriscyanya.com (Durable Objects: Registry, Session)
workers/shared/          quota, bounded-read, token and Turnstile helpers
scripts/                 build (vendors SQL WASM and the Convert libraries, writes version.json), deploy, verify
tests/                   unit tests (npm test); tests/e2e/ real-browser tests (npm run e2e)
```

Tabs 6, 7, 9 and M are iframes of each Worker's `/embed/` page. Those are the only routes that may be framed, and only by `https://tools.chriscyanya.com`; the LittleTools CSP frames only those four routes. Frames can send the parent nothing but their height. Each Worker has its own origin, storage and secret, so a bug in one cannot read another's data.

## Deploying

Pushing to `main` deploys everything once Cloudflare's Git integration is connected for Pages and for each Worker (see below). Every service reports its commit, and the page footer shows the Pages one:

    npm run verify        # ok / MISMATCH for pages, paste, hooks, mock against origin/main

Manual deploy from a trusted terminal (Node 22+, `npx wrangler login` once):

    npm ci
    npm run deploy                  # tests, then paste, hooks, mock, then Pages, all at HEAD
    npm run deploy -- mock pages    # only some parts

The deploy refuses to run with uncommitted changes, so production always matches a commit.

### Cloudflare Git integration (one-time)

- **Pages** project `littletools`: production branch `main`, build `npm run build`, output `public`, `NODE_VERSION=22`.
- **Each Worker** (Settings → Build → connect `cyh002/littletools`, branch `main`):

| Worker | Deploy command | Build watch paths |
|---|---|---|
| littletools-paste | `npx wrangler deploy --config workers/paste/wrangler.toml --var BUILD_SHA:$WORKERS_CI_COMMIT_SHA` | `workers/paste/*`, `workers/shared/*` |
| littletools-live-webhook | `npx wrangler deploy --config workers/live-webhook/wrangler.toml --var BUILD_SHA:$WORKERS_CI_COMMIT_SHA` | `workers/live-webhook/*`, `workers/shared/*` |
| littletools-mock | `npx wrangler deploy --config workers/mock/wrangler.toml --var BUILD_SHA:$WORKERS_CI_COMMIT_SHA` | `workers/mock/*`, `workers/shared/*` |

Build command `npm ci`, root directory `/`.

### Switching a Worker on (owner only)

Every public Worker fails closed. It serves nothing but its page and `/config` until all three are set in its dashboard **Settings → Variables and Secrets**:

- `PUBLIC_ENABLED` = `true` (text)
- `TURNSTILE_SITE_KEY` = the widget's site key (text)
- `TURNSTILE_SECRET` = the widget's secret key (**secret**)

One Turnstile widget can cover `paste`, `hooks` and `mock.chriscyanya.com`; each Worker checks that the token was issued for its own hostname and action. `keep_vars = true` in every `wrangler.toml`, so deploys never overwrite these.

**Kill switch:** set `PUBLIC_ENABLED` to `false` (or delete it). New creations and mock calls stop at once. Open webhook WebSockets can last until their session expires; to cut those immediately, remove the Worker's custom domain.

### Mock MCP (new)

See [the Mock MCP learning guide](workers/mcp/README.md) for setup, safety limits and compatibility caveats. It remains disabled until its own Turnstile and PUBLIC_ENABLED settings are configured. Connect the MCP Worker to Git as a separate deployment; use the same root build command and `npx wrangler deploy --config workers/mcp/wrangler.toml --var BUILD_SHA:$WORKERS_CI_COMMIT_SHA`. Verify actual client compatibility before enabling.

## Limits and guarantees

| | Mock API | Webhooks | Transfer |
|---|---|---|---|
| Verification | Turnstile on create | Turnstile on create | Turnstile on send and receive |
| Lifetime | 1 hour | 1 hour | 5 minutes |
| Use per session | 100 calls, 50 edits | 50 requests | received once, then deleted |
| Size | 10 endpoints, 16 KiB of JSON in total | 8 KiB body, 16 KiB headers | 25 MiB file + 64 KiB text; 1 GiB active in total |
| What the server keeps | your mock responses, until expiry | session config only; incoming requests are never stored | ciphertext only, in 1 MiB chunks, until received or expired |
| Creations | 5 per IP per hour, 300 per day, 100 active | 10 per IP per hour, 300 per day, 100 active | 10 per IP per hour, 300 per day, 100 active; 5 wrong codes per IP per 5 minutes |
| Owner access | per-session token, only in the creator's tab | per-session listener token, only in the creator's tab | whoever has the code |

Also true for all three: no arbitrary proxying or forwarding, no executable HTML, no uploads other than Transfer's encrypted, size-capped bytes, no cross-project bindings, no admin credentials in the browser, observability logs off, IPs only as short-lived keyed hashes for quotas. Devices is the one tool allowed camera and microphone (`Permissions-Policy: camera=(self), microphone=(self)`, never for the embedded frames); the mic clip is decoded into memory and played with Web Audio, so CSP needs no `media-src`. Mock responses are JSON only with a sandboxed CSP and open CORS (no cookies). Webhook preview redaction is key-based and best effort; the Full values mode (for debugging) shows every header, query value and body unredacted, still only to the open tab and never stored. The sender IP (cf-connecting-ip and similar) is never shown. Transfer encrypts with AES-256-GCM under a key derived (PBKDF2, 200k rounds) from the six-digit code, so stored bytes are unreadable without it; but a six-digit code is guessable offline by anyone holding the ciphertext, and the server sees the code when it is redeemed. It is not end-to-end secret: non-sensitive data only. If a download fails after the code is redeemed, send again.

Application limits reduce abuse but cannot stop someone burning Cloudflare free-tier request quotas with junk traffic. Add WAF rate-limiting rules for `POST /api/create` (mock), `POST /create` and `/w/*` (hooks) and `/api/paste/*` (paste). Never upgrade plans without review. No security audit is claimed.

SQL: 1 MB per import, 100 columns, 10,000 rows, 20 statements, 1,000 result rows, 10-second timeout; in-memory only. Regex: 1-second timeout. Convert: 50 images of 50 MB each, 25 MB spreadsheets, 5 MB for Decode's file → Base64; all in memory, nothing uploaded. Endpoint Lab: direct browser requests only (CORS applies), no cookies, no redirects, 25-second timeout, 128 KiB responses; explicit confirmation for tool calls and mutations.

## Testing

    npm test         # unit tests: helpers, every Worker with faked Durable Objects
    npm run e2e      # real Chrome against a local replica of all four services

`npm run e2e` serves Pages and the three Workers on their real hostnames over HTTPS on `127.0.0.1:443` (Miniflare), with Turnstile's widget stubbed and its server check answered locally. It drives the Mock API, a live webhook over WebSocket, and a two-browser Transfer (text + 5 MiB file) with download and single-use check, then checks for console/CSP errors and phone-width overflow. It needs Chrome and Playwright, and port 443. Still worth a manual check after a real deploy: actual Turnstile, a Transfer between your phone and computer, and mobile clipboard.

## Maintenance contract

Keep tools independent: no shared databases or credentials, no sensitive data, no paid dependencies without review. Never silently loosen CSP, framing, auth, limits or retention. Consolidate before adding features; verify production (`npm run verify`), not just CI.
