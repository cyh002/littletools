# LittleTools

A small developer workbench at **https://tools.chriscyanya.com**, reached from the Tools key on link.chriscyanya.com. Twenty-seven tool tabs, no accounts, nothing for visitors to configure, no tracking.

| Key | Tool | What it does | Runs on |
|---|---|---|---|
| 1 | Generate | Passwords with exact character counts, random integers, PINs, UUID v4, OpenSSL-style tokens, exact-length character strings | Browser (Web Crypto) |
| 2 | Regex | Paste CSV or text for live matches, groups, replace preview and share links | Browser (Web Worker) |
| 3 | SQL | SQLite with a sample shop, an Add table editor for generating queryable test data and exporting CSV or Excel, schema cards (columns, types, keys, click to insert, per-column profile), paste spreadsheet cells (Excel, Google Sheets) or CSV, or import a CSV file, an automatic chart of each result, histograms included (SVG / PNG), CSV / Markdown export | Browser (sql.js WASM) |
| 4 | JSON | Color-coded input and output; format, minify, sort, escape, errors, paths, collapsible tree and raw view | Browser |
| 5 | Decode | JWTs, Base64/Base64URL, URLs, percent-encoding, timestamps; URL builder with editable query parameters | Browser |
| 6 | Mock (API / MCP) | Paste or edit up to 10 synthetic JSON routes and serve them at a temporary URL; MCP mode provides tool schemas, fault injection and live traces | `littletools-mock` Worker, embedded |
| 7 | Webhooks | Temporary URL, editable JSON samples and live captures with collapsible JSON | `littletools-live-webhook` Worker, embedded |
| 8 | Endpoint Lab | OpenAI-compatible model, REST and MCP diagnostics, conditional authentication and request fields, color-coded JSON, gateway comparison; load check that ramps parallel requests and flags what breaks, from the browser or `node loadcheck.mjs` | Browser (direct requests); terminal |
| 9 | Transfer | Text (64 KiB) and/or one file (25 MiB), encrypted in the browser, picked up once with a six-digit code within 5 minutes | `littletools-paste` Worker, embedded |
| 0 | Calc | Notepad calculator: one sum per line, named values, `k`/`M` suffixes, money and percentages, running totals; totals a pasted column | Browser |
| V | VRAM | GPU memory to serve a model: weights, KV cache (GQA, MLA, sliding window), activations and overhead; max concurrent requests; presets, optional AI-assisted setup or a pasted config.json | Browser |
| C | Cost | What a batch of LLM calls costs: text generation with prompt caching and the batch API, or embeddings with chunk overlap; tokens from a pasted document; budget at a percentile, per document and for the whole batch. Optional AI-assisted setup fills in current prices as JSON | Browser |
| D | Devices | Keyboard (every key, how many held at once), webcam (resolution, fps, snapshot), mic (level, 10-second record and playback) and left/right speaker tones. Nothing is uploaded; streams stop when you switch tools | Browser |
| X | Convert | Images between PNG, JPG and WebP (reads HEIC, SVG, AVIF), images to one PDF, spreadsheets between XLSX, CSV, TSV and JSON, Markdown to HTML | Browser (SheetJS, marked, libheif WASM; vendored) |
| H | HAR | Drop a browser network export: requests by status (click to filter), a timeline you drag to zoom, calls grouped by route with p50/p95, a plain-language likely cause per error (empty 401, expired token, CORS, blocked by an extension), decoded bearer claims and request IDs. Copy any request as curl, Python or a ticket block, and download a redacted HAR. Third parties and known trackers contacted, with cookies they set. Nothing is uploaded or saved | Browser |
| F | Diff | Words, Lines and JSON comparison; Instagram relationship exports and Versions (saved prompt history with token timeline and diff) | Browser |
| N | Cron | Color-coded day/week/month cron planner, expression copy/import, presets and next ten runs in UTC and browser local time | Browser |
| B | Hash | SHA-256/384/512 or legacy SHA-1 for text and files, optional checksum verification | Browser (Web Crypto) |
| T | Data | CSV/TSV/JSON array preview, filtering, sorting, column selection, CSV/JSON export; Profile (missing values, types, quick stats, warnings, drop/fill) and hand-off via Scratchpad copy history | Browser |
| A | Algorithms | Interactive split/sample, weighted ranking, fuzzy matching, preference allocation, exact budget selection, balanced groups, binary classification threshold explorer, availability matching, proportional allocation, expense settlement, ranked voting, Monte Carlo, outlier detection and A/B testing with sample size planning; CSV/TSV/JSON input and CSV export | Browser |

| U | IP & Ports | See what any site learns from a visit (network, IP location, TLS and headers, browser fingerprint, refreshable VPN-off baseline comparison, network/timezone heuristics, WebRTC candidate test, rough uniqueness score), HTTPS latency/jitter with baseline comparison, DNS/PTR lookup via public Cloudflare resolver, port presets; then check up to six TCP ports on your own IP or a configured homelab IP | Isolated Worker ([configuration](workers/ip-ports/README.md)) + browser |
| L | Files | Local large file split/join, batch rename copies, duplicate fingerprint groups, CSV/JSONL split/merge, dummy files, PDF merge/extract/reorder, ZIP creation/extraction, file signature inspection and authenticated password encryption | Browser (PDF-lib, zip.js vendored) |
| K | Color | Dual light/dark semantic palettes, color picking and HEX/RGB/HSL conversion, live previews, contrast, harmonies, local image sampling, CSS/Tailwind/JSON/AI export and theme import | Browser |
| J | RAID | Interactive RAID/JBOD/ZFS layout, capacity and performance planner, drive failures, spares, resilver and expansion simulation, memory estimates | Browser |
| R | Git | Visual Git history, command previews and editable annotated project tree; public GitHub import, plain/Markdown and mkdir/touch copy, JSON save/restore | Browser (direct GitHub API) |
| — | Word Counter | Text cleanup with before/after previews, speech and frequency analysis, custom word groups, random sentences | Browser |
| S | Security | HIBP candidate password range check, public DNS/email records (MX, SPF, DMARC, CAA, DS, optional DKIM), OSV exact-version advisory lookup | Browser (direct keyless APIs) |

The standalone HTTP reference moved to [LittleDumps Explorables](https://dumps.chriscyanya.com/explorables/http-status.html). Endpoint Lab retains diagnostic guidance and links directly to status explanations. The old #http hash opens Endpoint Lab; no user data is sent to the reference.

How to use each tool: https://tools.chriscyanya.com/docs (source: `public/docs/`).

Experimental private MCP workbench: `https://mcp.chriscyanya.com/workbench` exposes the existing mock API, live webhook, restricted endpoint diagnostics and JSON tools to an authenticated owner agent. It is separate from Mock MCP, off by default, synthetic-only and reuses existing service quotas. See [owner setup and live smoke test](workers/mcp/README.md#private-agent-workbench-separate-from-mock-mcp). Do not enable before verification.

RAID (J): browser-only NAS lifecycle planner for TrueNAS SCALE and Unraid 7.2+ storage workflows, up to 60 simulated devices. Choose a platform (four free 4 TB drives by default), design the enclosure, then Simulate to commit a populated starting layout. Ctrl/Cmd-click or Shift-click drives, Ctrl/Cmd-click vdev headers, or double-tap a drive/vdev on touch to pin the selection; tap additional objects to toggle, double-tap again on a different object also adds it once. Multi-select is a single-tap alternative; tap Pinned or Clear to exit. Touch double-tap never dissolves a vdev: use Dissolve vdev in Design. Compatible actions are contextual. Color indicates pool/array membership; only ZFS vdevs have enclosing outlines. In Design double-click a vdev to dissolve it, combine matching staged single-vdev pools, or attach free disks. In Simulate, no arbitrary dissolve/merge/size edits of allocated drives; disconnect or fail disks, replace with same/larger devices, advance recovery or play accelerated. Permanent loss latches for the affected pool; Unraid native array preserves surviving data disks after parity is exceeded. TrueNAS supports ZFS stripe/mirror/RAIDZ1–3/dRAID1–3 (conservative 10-disk dRAID minimum), matching data vdevs, pool-scoped hot spares with auto-activation and return, L2ARC/SLOG/special/dedup roles. Unraid supports one native array (0–2 dedicated parity disks, max 28 data disks, parity size validated), ZFS stripe/mirror/RAIDZ1–3 and matching vdevs, Btrfs single/RAID 0/1/10/1C3/1C4 (conservative equal-size striped profiles). Unraid RAIDZ width expansion restricted to single-vdev pools. Record up to 160 semantic events with snapshots, replay read-only, branch or export JSON. Undo is an explicit simulation rewind. HDD/SSD speed presets and Advanced overrides estimate healthy uncached parallel read/write throughput; the network recommendation selects 1/2.5/5/10 GbE at 90% link efficiency, or flags above 10 GbE. The overview uses the fastest healthy pool, not simultaneous traffic from all pools. Native Unraid uses single-disk reads and approximate default parity writes. Numerical capacity, bandwidth, rebuild time, Btrfs failure tolerance and ZFS memory estimates are planning approximations; no filesystem blocks, actual data, real hardware, cache mover, licensing checks, arbitrary profile migration, or destructive storage operations. See guide for restrictions. No backend, persistence or dependencies.

Git Graph starts with a sample and imports up to four public branches (six recent commits each, default branch plus first 100 listed). Select or drag between commits or branch labels to preview merge, rebase, squash or cherry-pick (commit selections) and copy local Git commands; intermediate nodes may create a new local branch without moving the existing tip; no Git execution or push. Expand the graph when needed. If the common ancestor is outside the window, show commands without a predicted graph. Preview is structural only, not conflict detection. Tree can also copy shell-quoted mkdir/touch commands. Tree uses a fixed HTTPS GitHub API origin, public repositories only, no credentials or file contents. Select any component to annotate; descriptions move with subtree edits. Notes are single-line (500 characters each), and plain/Markdown copy can include or omit them. Versioned project JSON preserves notes and hierarchy, with explicit save/load and optional unencrypted browser localStorage; default is tab memory. Imports replace the project on success and ask before replacing annotations. GitHub rate limits apply; 1,000 entries, 30 nesting levels, 120,000 hierarchy characters, 720,000 encoded editor characters, 3 MB project JSON input, 2 MB API response and 12-second timeout. No new Worker or dependencies. Legacy #repotree links still open Tree. Explicit Tree copy actions enter Scratchpad History (20 entries, up to 20,000 characters per entry; oversized copies retain a stub). Clear History if project names or notes are private. Clipboard denial falls back to selecting exact output for manual copying.

Color (K) edits six semantic tokens per theme, previews both modes, checks selected WCAG AA contrast pairs and derives black/white on-accent text. The browser-only editor provides HEX, RGB/HSL conversions, hue/saturation/brightness sliders, linked accents, counterpart generation, harmonies, native screen picking when supported and local PNG/JPEG/WebP sampling (10 MiB input, preview at most 1024 pixels per side; only opaque pixels). Import matching HEX CSS or JSON (both themes, up to 20,000 characters); export CSS variables, Tailwind v4 CSS, JSON or AI prompt. All explicit clipboard copies use Scratchpad History; no uploads or persistence. Generated counterpart is a starting point, not a complete accessibility audit.

Security uses fixed HTTPS destinations only: api.pwnedpasswords.com (padded five-character hash prefix; no active credentials), dns.google (public domain and optional selector), and api.osv.dev (public package/version). Providers receive the visitor IP. No persistence, API keys, Workers or dependencies. Requests require a click, expire after 12 seconds and limit responses to 2 million characters; no automatic retries. Unknown or failed lookups are not safety claims. HIBP email checks link to the official site. Existing Hash, Decode, IP & Ports and HAR capabilities remain separate.

Files (L): raw split/join up to 1,000 parts; verified input ceilings are 2 GiB on desktop Firefox and 500 MiB on desktop Chromium, subject to OPFS capability and quota (128 MiB complete-output fallback for other browsers), numbered filenames encode the expected count; size/order validation is not cryptographic integrity verification. Individual downloads and ZIP bundles above 128 MiB use tested browser-local disk-backed storage (OPFS), with actual capability and quota checks; unsupported browsers reject oversized input before preparing outputs. Clear temporary files after the download finishes; abandoned files older than 24 hours are cleaned when Files is opened. Multi-output operations offer Download all as ZIP (stored, ZIP64 as needed, filename/size manifest, CRC-32) up to the browser-specific input ceiling, using the existing vendored zip.js. Extract large archives outside LittleTools; select only numbered parts to join. Batch rename downloads copies, 500 files, collision checks; duplicate detection uses fixed 4 MiB SHA-256 chunk fingerprints, up to 500 files / 2 GiB combined. CSV/JSONL split/merge supports UTF-8 up to 32 MiB total and 250,000 records, quoted CSV multiline fields and matching headers, normalizes record separators to LF and limits repeated-header overhead to 32 MiB. Dummy files up to the browser-specific limit with local disk backing or 128 MiB fallback. Actual file-download validation runs in Linux Firefox and Chromium; other OS/browser versions are not individually certified. No uploads; temporary large downloads remain on the device until cleared. PDF-lib, QPDF WASM and zip.js are pinned and loaded on demand for document/archive tasks. PDF: 32 MiB input, 500 pages, 64 MiB output (up to 100 separate pages), merge in displayed order or specify page ranges/reorder; not sanitization, unlock encrypted PDFs first, advanced PDF structures may be lost. Rotate/delete selected pages. PDF password protection, known-password unlocking, password change and lossless optimization run QPDF 12.2.0 WASM in a disposable local worker (32 MiB input / 64 MiB output, 60-second timeout). Standard AES-256, same user/owner password, no permission restrictions. No passwords persisted or uploaded. Compression may not reduce size. See public/vendor-notices/qpdf-LICENSE.txt. ZIP: 32 MiB input, 200 entries, 64 MiB expanded output; native compression streams, no password-protected ZIPs, path validation and flat extraction with collision rejection; size and CRC checks. File inspection reads at most 64 bytes plus browser metadata, not EXIF or malware analysis. Password-encrypted `.ltenc` files use AES-256-GCM with random salt/IV, PBKDF2-SHA-256 600,000 rounds, authenticated version header, encrypted original name and up to 32 MiB plaintext. No recovery, no interoperability beyond this format, no independent security audit.

Quick utilities are browser-only and do not persist inputs or require new services. Diff limits: 200,000 total input characters, 400,000 normalized JSON characters; bounded diff search. Cron uses UTC, five fields and an eight-year search horizon. Plan up to 50 jobs, rename or hide them, compare hourly/day execution counts and shared minutes, copy all expressions with descriptions, or import a replacement UTC schedule with undo. Optional unencrypted browser-local persistence; default tab memory. Planner never executes jobs. Hash files up to 50 MiB, text up to one million characters. Data Explorer accepts files up to 1 MiB, input up to one million characters, 10,000 rows, 100 columns and 200,000 cells; CSV exports escape formula-like cells. Data Profile uses the same limits on the filtered view: placeholder tokens are opt-out checkboxes, Fill uses median or most common value, the missing-value map samples up to 300 rows, and types are heuristic guesses the user can override. Every copyWithFeedback press is also recorded in Scratchpad › History (last 20, 20,000 characters each, tab memory only, never persisted even with Remember; Endpoint, Decode and HAR sections opt out with data-no-history, and Generate records UUIDs, integers and characters but never passwords, PINs or OpenSSL bytes). From Scratchpad in Data and Algorithms lists copied csv/tsv/json plus named fenced blocks in notes; Keep in note turns a history entry into a named block. Nothing leaves the tab. Any script or stylesheet change needs `npm run versions`, which bumps the changed files and everything that imports them (tests/fixtures/module-versions.json); the cache test fails otherwise. The URL builder never sends requests.

Instagram comparison accepts named followers/following JSON or HTML files from an extracted export, including numbered parts, or pasted usernames/profile URLs. Up to 100 files, 20 MiB combined, 100,000 unique accounts per list. No account access, scraping, uploads, persistent history or automatic unfollows. Use all parts from one all-time export; results reflect that snapshot, not unfollow history.

Algorithms uses the existing Data parser and CSV export, with no new dependencies or services. Inputs remain in tab memory. General Data limits apply; ranking and groups cap at 1,000 rows, fuzzy matching at 200 values per list (128 characters each and bounded comparison work), preferences at 100 people / 30 choices, budget at 24 items, classification is binary. Availability caps at 500 intervals and 100 people; proportional allocation at 200 recipients; expenses at 100 people; voting at 1,000 ballots / 30 candidates; simulation at 50 components / 4,000 samples; A/B at two variants. See the public guide for algorithms and assumptions.

The global Scratchpad is a non-modal notes/checklist overlay outside the tab router. It keeps content while switching tools, uses tab memory by default, and optionally persists to localStorage only after explicit opt-in. No uploads or sync; saved text is not encrypted. The panel resizes diagonally from a top-left grip (pointer, arrow keys, double-click to reset), clamped to the window; the size is kept only with Remember. Up to ten renameable note tabs, 20,000 characters per note, and 100 tasks of 300 characters each. Markdown preview supports highlighted fenced code; Beautify explicitly formats closed top-level fences for JSON, YAML, SQL (dialect labels supported), Python, JavaScript, TypeScript, HTML, CSS/SCSS and Markdown. Unsupported/invalid blocks remain unchanged. Highlight.js, Prettier, SQL Formatter and Ruff WASM are pinned, locally vendored and loaded on demand; no code is executed. Existing single notes migrate automatically. Random characters support 1–1,000 characters per result; quantity up to 100. No LLM or external corpus.

## Consolidated navigation

Diff has Words, Lines, JSON, Instagram and Versions in one selector. Instagram compares followers and following; Versions retains the existing local prompt library, timeline, import/export and draft comparison. Mock has API and MCP mode buttons; the existing isolated Workers and their lifetimes, authentication and limits are unchanged. Switching modes does not reset inputs or reload existing frames. Legacy #instagram (I), #prompts (P), #mcp (M) links and shortcuts remain; F and 6 open Diff and Mock.

Smoke test: switch every Diff mode, check JSON Example, save and compare two prompt versions, load Instagram Example, return to text without losing input, check old links and shortcuts. Switch Mock API/MCP and back without losing the frame, check selected navigation and phone/desktop layout.

## Layout

```
public/                  Cloudflare Pages site (tools.chriscyanya.com)
  js/app.js              tab router; loads the four embedded tools on demand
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

RAID deployment smoke test: open `/#raid` (J); select TrueNAS, verify four 4 TB disks, switch HDD/SSD, edit read/write under Advanced, verify network recommendation and 5 GbE cap, check valid layouts only, double-click dissolve, Ctrl-click staged vdevs to combine, assign hot spare, start Record then Simulate, fail a disk and see separate degraded/spare activation events, advance 25%, fail another and verify irreversible pool loss, replay read-only, export JSON and branch to complete resilver and return spare. Check RAIDZ expansion and sequential larger replacements; switch Unraid, verify mixed-size parity selection, partial loss with surviving files, parity sync and data clearing, Btrfs balance, multi-vdev RAIDZ expansion restriction. Check actual touch double-tap pinning, mixed drive/vdev selection, unpin/clear, contextual dissolve, keyboard/mouse modifiers and 60-device limit; no real storage access.

Git deployment smoke test: open `/#git` (R), inspect sample commits, add/remove sample tips, connect branches by tap/drag, switch merge/rebase/squash, copy commands, import public branches and verify omitted parent edges. Switch to Tree and copy mkdir/touch. Tree deployment smoke test: open `/#tree` (R) and legacy `/#repotree`; select root/file/folder, edit descriptions, rename, add, delete, indent/outdent, drag and move subtrees. Check notes follow entries; toggle notes and copy plain/Markdown. Download JSON, independently inspect bytes, clear then load it, verify notes and hierarchy; test local remember and removal, invalid file recovery, limits and mobile keyboard navigation. Import a real public repository with default and explicit branch, confirm errors preserve the project. Verify desktop Chromium and Firefox; mocked API calls do not count as live import verification.

Pushing to `main` deploys everything once Cloudflare's Git integration is connected for Pages and for each Worker (see below). Every service reports its commit, and the page footer shows the Pages one:

    npm run verify        # ok / MISMATCH for pages, paste, hooks, mock, mcp against origin/main

Manual deploy from a trusted terminal (Node 22+, `npx wrangler login` once):

    npm ci
    npm run deploy                  # tests, then paste, hooks, mock, mcp, then Pages, all at HEAD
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
| littletools-mcp | `npx wrangler deploy --config workers/mcp/wrangler.toml --var BUILD_SHA:$WORKERS_CI_COMMIT_SHA` | `workers/mcp/*`, `workers/shared/*`, `workers/mock/core.js`, `workers/mock/assets/endpoints.js`, `workers/live-webhook/core.js` |

Build command `npm ci`, root directory `/`.

### Switching a Worker on (owner only)

Every public Worker fails closed. Its UI and status endpoints remain available, but public session operations are disabled until all three are set in its dashboard **Settings → Variables and Secrets**:

- `PUBLIC_ENABLED` = `true` (text)
- `TURNSTILE_SITE_KEY` = the widget's site key (text)
- `TURNSTILE_SECRET` = the widget's secret key (**secret**)

One Turnstile widget can cover `paste.chriscyanya.com`, `hooks.chriscyanya.com`, `mock.chriscyanya.com` and `mcp.chriscyanya.com`; each Worker checks that the token was issued for its own hostname and action. `keep_vars = true` in every `wrangler.toml`, so deploys never overwrite these.

**Kill switch:** set `PUBLIC_ENABLED` to `false` (or delete it). New creations and public requests are blocked once the disabled configuration is deployed. Open WebSocket connections can last until their session expires; to cut those immediately, remove the Worker's custom domain.

### Mock MCP

See [the Mock MCP guide](workers/mcp/README.md) for setup, auth, safety and compatibility. Connect the Worker independently using the table above. Confirm the custom domain, add its hostname to Turnstile, configure the three runtime values and verify `/config` and `/version`. `REGISTRY` and `SESSIONS` bindings and static assets are defined in Wrangler. No permanent MCP API key is needed: session credentials are generated automatically. Verify actual client compatibility before enabling public use.

## Limits and guarantees

| | Mock API | Webhooks | Transfer | Mock MCP |
|---|---|---|---|---|
| Verification | Turnstile on create | Turnstile on create | Turnstile on send and receive | Turnstile on create |
| Lifetime | 1 hour | 1 hour | 5 minutes | 1 hour |
| Use per session | 100 calls, 50 edits | 50 requests | received once, then deleted | 100 requests, 30 edits |
| Size | 10 endpoints, 16 KiB of JSON in total | 8 KiB body, 16 KiB headers | 25 MiB file + 64 KiB text; 1 GiB active in total | 20 tools, 32 KiB config, 8 KiB request, max 2 s delay |
| What the server keeps | your mock responses, until expiry | session config only; incoming requests are never stored | ciphertext only, in 1 MiB chunks, until received or expired | session config and credential hashes; no stored request traffic |
| Creations | 5 per IP per hour, 300 per day, 100 active | 10 per IP per hour, 300 per day, 100 active | 10 per IP per hour, 300 per day, 100 active; 5 wrong codes per IP per 5 minutes | 5 per IP per hour, 100 per day, 30 active reservations |
| Owner access | per-session token, only in the creator's tab | per-session listener token, only in the creator's tab | whoever has the code | separate temporary owner and client tokens; live owner inspector required |

Also true for all four: no arbitrary proxying or forwarding, no executable HTML, no uploads other than Transfer's encrypted, size-capped bytes, no cross-project bindings, no admin credentials in the browser, observability logs off, IPs only as short-lived keyed hashes for quotas. Devices is the one tool allowed camera and microphone (`Permissions-Policy: camera=(self), microphone=(self)`, never for the embedded frames); the mic clip is decoded into memory and played with Web Audio, so CSP needs no `media-src`. Mock responses are JSON only with a sandboxed CSP and open CORS (no cookies). Webhook preview redaction is key-based and best effort; the Full values mode (for debugging) shows every header, query value and body unredacted, still only to the open tab and never stored. The sender IP (cf-connecting-ip and similar) is never shown. Transfer encrypts with AES-256-GCM under a key derived (PBKDF2, 200k rounds) from the six-digit code, so stored bytes are unreadable without it; but a six-digit code is guessable offline by anyone holding the ciphertext, and the server sees the code when it is redeemed. It is not end-to-end secret: non-sensitive data only. If a download fails after the code is redeemed, send again.

Application limits reduce abuse but cannot stop someone burning Cloudflare free-tier request quotas with junk traffic. Add WAF rate-limiting rules for `POST /api/create` (mock), `POST /create` and `/w/*` (hooks) `/api/paste/*` (paste), and `/api/create` and `/s/*` (MCP). Never upgrade plans without review. No security audit is claimed.

SQL → Add table accepts column definitions or a simple CREATE TABLE. Choose sample values and a row count, preview the data, then copy CSV, download CSV/XLSX or open the same rows in the query editor. Generation supports up to 10,000 rows, 32 columns and 1 MB of CSV.

SQL: 1 MB per import, 100 columns, 10,000 rows, 20 statements, 1,000 result rows, 10-second timeout; in-memory only. Regex: 1-second timeout. Convert: 50 images of 50 MB each, 25 MB spreadsheets, 5 MB for Decode's file → Base64; all in memory, nothing uploaded. Endpoint Lab: direct browser requests only (CORS applies), no cookies, no redirects, 25-second timeout, 128 KiB responses; explicit confirmation for tool calls and mutations.

## Testing

    npm test         # unit tests: helpers, every Worker with faked Durable Objects
    npm run e2e      # real Chrome against Pages, Mock API, Webhooks and Transfer

`npm run e2e` serves Pages and the three Workers on their real hostnames over HTTPS on `127.0.0.1:443` (Miniflare), with Turnstile's widget stubbed and its server check answered locally. It drives the Mock API, a live webhook over WebSocket, and a two-browser Transfer (text + 5 MiB file) with download and single-use check, then checks for console/CSP errors and phone-width overflow. It needs Chrome and Playwright, and port 443. Still worth a manual check after a real deploy: actual Turnstile, a Transfer between your phone and computer, and mobile clipboard. Mock MCP has unit coverage but is not part of this browser replica; manually verify its Turnstile, live WebSocket, discovery, invocation, auth, faults, edits and expiry using synthetic data. The private workbench requires the separate authenticated live smoke test (`node scripts/workbench-smoke.mjs`, with `LITTLETOOLS_MCP_TOKEN` set privately), real MCP client verification and the owner release gate in the Worker README. Its independent kill switch is `WORKBENCH_ENABLED=false`.

## Maintenance contract

Keep tools independent: no shared databases or credentials, no sensitive data, no paid dependencies without review. Never silently loosen CSP, framing, auth, limits or retention. Follow [DESIGN.md](DESIGN.md), and update this README and the public `/docs/` for any changed workflow, capability, limit or deployment step in the same PR. Consolidate before adding features; verify production (`npm run verify`), not just CI.

### Word Counter

Browser-local text editor with Cleanup, Speech, Frequency and Generate text scratchpads. Cleanup cards show color-coded before/after examples and support undo. Frequency uses matching colors in the text and clickable ranked horizontal bars for content words, all words, repeated phrases and writing expressions, with optional custom word groups. Speech highlights potential fillers. Generate text uses local grammar templates (1–10,000 words per result, up to 100,000 per batch), punctuation and optional test characters; generate directly into the editor (replace by default, optional append, undoable) within the 50,000 UTF-16-unit limit; oversized batches leave the editor unchanged and offer copy/download. No transcript persistence or upload; custom filler dictionary stored locally. Candidate phrases are not AI detection. Reading time assumes 220 words/minute.

JSON and HAR share the JSON navigation tab; choose either view using the mode buttons. Open/drop a JSON or HAR file in JSON mode, or paste a complete HAR capture to open network analysis automatically. HAR remains excluded from Scratchpad History; both views retain their own inputs on switching. Legacy #har and H still open HAR. Deployment smoke test: format JSON, import a synthetic HAR from JSON and check the waterfall, switch back and check the original JSON, paste a capture, copy a redacted request and verify History is unchanged, check both modes at phone and desktop widths.
