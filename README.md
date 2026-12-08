# LittleTools

A small developer workbench for tools.chriscyanya.com, reached from the Tools key on link.chriscyanya.com. Eight labs, no shared databases, no accounts, no telemetry, no production or customer data.

| Key | Lab | What it does | Runs in |
|---|---|---|---|
| 1 | Regex | Live matches, capture and named groups table, replace preview, cheatsheet, share links (state in the URL hash) | Browser Web Worker |
| 2 | SQL | SQLite with a sample shop (customers, orders), example queries, CSV import with number detection, drag and drop, Ctrl+Enter, CSV / Markdown export | Local sql.js WASM worker |
| 3 | JSON | Format, minify, sort keys, escape as a string, line/column errors with plain-English hints, path queries like `items[*].sku` | Browser |
| 4 | Decode | Auto-detects JWTs (claims, expiry in SGT), Base64/Base64URL, URLs and query params, percent-encoding, Unix timestamps and dates; encodes back | Browser |
| 5 | Mock API | Publish, edit, test and delete synthetic JSON endpoints; copy curl | Dedicated Worker + D1 |
| 6 | Webhooks | Random endpoints, live view, metadata-only default, optional redacted JSON | Separate Worker + D1 |
| 7 | Endpoint Lab | OpenAI-compatible model diagnostics, REST, MCP Streamable HTTP, gateway comparison, cURL templates and metadata export | Browser (direct HTTP) |
| 8 | Five-minute Paste | Share encrypted synthetic text with a link, expires after five minutes | Separate Worker + SQLite Durable Objects |

How to use each lab, with try-it links and expected results: https://tools.chriscyanya.com/docs (source: `public/docs/`).

Number keys 1–8 switch labs. Code layout: `public/js/app.js` (tab router), `public/js/ui.js` (shared helpers), one file per lab in `public/js/labs/`, workers in `public/js/*-worker.js` / `sql-engine.js`.

## Deploy

Node 22+ and a Cloudflare free-tier account. In a trusted terminal:

    npm install
    npm run build
    npm test

Commit the generated package-lock.json after successful installation; use npm ci thereafter. The build vendors SQL WASM locally; no runtime CDN.

Cloudflare Pages: connect this repository, use main, build command npm run build, output directory public, NODE_VERSION=22. Add tools.chriscyanya.com under Custom domains. Regex and SQL require no backend. SQL is SQLite, not PostgreSQL, and the in-memory database is discarded on reload/reset/timeout. CSV imports are text columns.

For the backend labs:

    npx wrangler login
    npx wrangler d1 create littletools-mock
    npx wrangler d1 create littletools-webhook

Replace each database_id placeholder in its own workers/<kind>/wrangler.toml. Set FRONTEND_ORIGIN to the exact Pages/custom domain origin with no trailing slash. Then:

    npx wrangler d1 execute littletools-mock --remote --file workers/mock/schema.sql --config workers/mock/wrangler.toml
    npx wrangler d1 execute littletools-webhook --remote --file workers/webhook/schema.sql --config workers/webhook/wrangler.toml
    npm run deploy:mock
    npm run deploy:webhook

Generate two separate random tokens (openssl rand -hex 32 twice), keep in a password manager, and set using interactive prompts:

    npx wrangler secret put ADMIN_TOKEN --config workers/mock/wrangler.toml
    npx wrangler secret put ADMIN_TOKEN --config workers/webhook/wrangler.toml

Never commit tokens or put them in URLs. Enter verified Worker base URLs and matching tokens in the UI; tokens are not saved by application code. The Worker base URL (not secret) is remembered in localStorage. Admin operations fail closed before a valid secret is configured.

## Security and blast radius

- Separate Workers, databases, secrets and deployment permissions; no bindings to other projects. Account-wide compromise remains a risk.
- Public mocks: JSON only, no custom headers/HTML/proxying, maximum 30 endpoints and 16 KiB response each.
- Webhook: 10 owner-created endpoints, 50 newest requests per endpoint, 8 KiB payload, 120 accepted requests per endpoint per fixed hour. Request records hidden after 24 hours and removed by hourly cleanup. Platform backups/logs can have separate retention.
- No header values, IP, raw URLs, queries or cookies stored by application code. Capture defaults to metadata only. Optional JSON redaction is key-based, best effort; secrets in arbitrary strings can remain. Never use real traffic.
- No localStorage tokens (only the non-secret Worker URL is remembered); frontend compromise or malicious browser extensions can still steal inputs. Use synthetic data only, verify Worker URLs, keep secrets scoped. No third-party analytics.
- Free quotas can be exhausted by public requests, even invalid ones. Per-endpoint limits do not cap all platform requests. Use edge rate limiting where available and disable Workers if abused. No paid upgrades without owner review.
- SQL has 1 MB CSV cap, 100 columns, 10,000 rows, 20 statements, 1,000 result rows and a 10-second worker timeout. Results can be truncated; no durable data. Regex has a 1-second worker timeout.
- Git is the recovery mechanism for code; test databases are disposable.

## Endpoint Lab

Direct browser requests only; no proxy, storage, new dependency or CSP change. Use scoped test credentials and synthetic inputs. CORS, private-network policy and browser restrictions can prevent requests; failures without HTTP evidence are inconclusive. Requests omit cookies, reject redirects, timeout after 25 seconds and cap responses at 128 KiB. MCP discovery is first-page only; OAuth, stdio and deprecated HTTP+SSE are not implemented. Explicit confirmation required for tool calls, inference suite and non-GET/HEAD REST requests. Export only metadata; inspect cURL placeholders and URL paths before sharing. Baseline comparisons are single-run observations, not statistical benchmarks.


## Public live Webhook Inspector (optional, disabled by default)

The existing private Worker + D1 remains unchanged. The new standalone inspector at **https://hooks.chriscyanya.com/** has its own Worker and two SQLite-backed Durable Object namespaces, with no D1 binding or shared credentials. A link in the Webhooks lab opens it. The standalone origin keeps Turnstile and anonymous traffic separate from the workbench.

- No accounts or admin token for visitors. A public receiving URL and separate 256-bit listener credential are generated per session. The listener token is passed in the WebSocket subprotocol, not the URL; only its digest is stored. One observer per session.
- Default capture is shape-only: JSON and URL-encoded form keys/types, header names and query names. Preview opt-in reveals a bounded text or redacted JSON preview, selected safe header values and non-sensitive query values. Redaction is best effort, cannot detect all secrets, and key names can themselves contain data. Never send production or customer traffic. Structured shape samples the first array element and caps depth/key count; not formal JSON Schema.
- Incoming payloads are never written to application storage. Browser memory holds up to 50 events; no replay, reconnect history, request forwarding or file uploads. Session config (including optional synthetic custom JSON response), count, expiry and token digest are stored for up to one hour, then deleted by an alarm. The global registry stores active session IDs and short-lived keyed IP hashes/counters. Cloudflare infrastructure may process or retain traffic metadata outside the app; review account logging settings and backups before launch.
- Limits: one hour, 50 accepted requests, 8 KiB body, 16 KiB headers, 4 KiB query, 1 KiB response, 100 concurrent reserved sessions, three creations per IP per UTC hour, 300 creations per UTC day. Ended sessions still reserve a slot until expiry. Turnstile server-side validation checks action and hostname. Limits do not prevent Worker/DO request-quota exhaustion by invalid URLs, challenges, or repeated calls. Configure edge rate limiting before enabling.
- The Worker is deployed with PUBLIC_ENABLED=false, no site key or secret, and observability disabled. Emergency stop: set PUBLIC_ENABLED=false and redeploy; existing WebSocket connections may remain until expiry but new HTTP captures and new connections are blocked. To stop existing connections immediately, disable/remove the Worker route and verify connection termination. No paid plan change is required or authorized.

### Deploy and enable (owner only)

1. Verify you control the hooks.chriscyanya.com hostname in Cloudflare and it is unused. Confirm the Workers Free plan and SQLite Durable Objects availability. Create a Turnstile managed widget restricted to hooks.chriscyanya.com; keep its secret out of Git.
2. From an authenticated terminal run `npm install`, `npm test`, then `npx wrangler deploy --config workers/live-webhook/wrangler.toml`. This creates the separate Worker and namespaces with public creation disabled. Custom-domain route creation may require zone permissions.
3. Run `npx wrangler secret put TURNSTILE_SECRET --config workers/live-webhook/wrangler.toml` and enter the secret interactively. Configure an edge rate limit / WAF rules for the new host, especially POST /create and /w/*, and confirm observability/logging is off. Do not expose Worker preview URLs.
4. Test on a controlled deployment with a real widget. Use `npx wrangler deploy --config workers/live-webhook/wrangler.toml --var PUBLIC_ENABLED:true --var TURNSTILE_SITE_KEY:YOUR_PUBLIC_SITE_KEY` only when ready. Keep the public site key in deployment settings or use these flags on each intentional deployment; the checked-in config always defaults to disabled. Secret remains a separate binding.
5. Verify two independent sessions cannot read each other, invalid listener token fails, sample request is displayed, preview redacts known keys, response status/body is correct, oversized request rejected, expiry and quota behavior, no payload rows/logs, and mobile/browser behavior. A successful HTTP send is not proof of delivery if the listener disconnects. Test before announcing public availability.
6. Rollback: redeploy checked-in disabled config, remove the public link if desired, and leave the existing private webhook Worker untouched.

Unit tests exercise the pure helpers and mocked Durable Object state; real Cloudflare WebSocket, Turnstile, alarm, and concurrency behavior need deployment smoke tests. No security audit is claimed.

## Five-minute Pastebin (optional, disabled by default)

Standalone `https://paste.chriscyanya.com/`, linked from tab 8. Default Send/Receive mode gives a random six-digit code, redeemable once within five minutes. It is NOT end-to-end encrypted: the Worker receives text and encrypts it at rest with an AES-GCM key derived via HKDF from its Turnstile secret. Only use non-sensitive synthetic text. Anyone who guesses a valid code can consume it. Both directions require Turnstile; redemption is limited to five attempts per IP and 100 globally per fixed five-minute window. Codes are reserved until expiry even after redemption. A lost response can consume a code. Rotating the secret invalidates outstanding quick transfers. The optional encrypted-link mode is unchanged. Every link-mode paste has its own random 128-bit ID and browser-generated AES-256-GCM key with a 96-bit IV. The key is in the URL fragment and is not included in the HTTP request. The server stores only ciphertext, IV, version, expiry and retrieval count. There is no public list, search, HTML execution or uploads. Reader pages have no third-party scripts. The creator uses Turnstile, so its script is part of the trusted frontend. Browser extensions, malicious deployment changes, shared full URLs and copied content remain risks; this is not a secret manager.

Expiry is five minutes **per paste**, not a global wipe. Reads are rejected immediately once the server's expiry time is reached, even if the deletion alarm is delayed. Alarms remove active ciphertext storage; Cloudflare may retain encrypted data in point-in-time recovery/backups and traffic metadata. No claim of secure erasure. Browser display is cleared at expiry but local copies and screenshots cannot be revoked. Only synthetic data.

Limits: 8 KiB UTF-8 plaintext, 30 ciphertext retrievals per paste, 100 active reservations, 3 creations per IP per UTC hour, 300/day. Global quotas can still be exhausted with invalid requests; configure edge rate limits on create and read routes (the existing /api/paste/ prefix includes POST /api/paste/receive). Rate registry stores short-lived keyed IP hashes/counters, no raw IPs in app storage. No additional database or cross-project bindings.

Deploy only after testing: create a Turnstile widget restricted to paste.chriscyanya.com, verify domain availability, then run `npm test` and `npx wrangler deploy --config workers/paste/wrangler.toml`. Set TURNSTILE_SECRET using `npx wrangler secret put TURNSTILE_SECRET --config workers/paste/wrangler.toml`. Configure WAF/rate limits and check logging settings, then deliberately enable with `npx wrangler deploy --config workers/paste/wrangler.toml --var PUBLIC_ENABLED:true --var TURNSTILE_SITE_KEY:YOUR_PUBLIC_SITE_KEY`. New deployments without the required variables fail closed. keep_vars preserves existing dashboard-managed PUBLIC_ENABLED and TURNSTILE_SITE_KEY; disable explicitly in the dashboard or deploy with --var PUBLIC_ENABLED:false to roll back; this blocks reads and creates while scheduled deletion continues. Do not commit secrets or change plans.

Test two browsers with a real widget: round trip, wrong/missing key, expiration and deletion, size and quota limits, no plaintext in network payloads, no script execution from pasted HTML, no third-party reader scripts, and no platform payload logging. Unit tests use Node Web Crypto and mocked DO storage, not a live Cloudflare deployment.

## Verification

Run npm test (Node 22 built-in SQLite with D1 adapter, plus the JSON/Decode helpers), then npm run build and test the browser SQL sample and CSV import. Verify admin APIs return 401 without credentials, mock CRUD works, webhook metadata-only mode and redaction work, and hourly cleanup runs in Cloudflare. v0.2: twelve unit tests pass; the UI was exercised in Chromium under the production CSP, including both API labs against `wrangler dev --local`. Live Cloudflare D1 was not exercised. No security audit is claimed.

## Maintenance contract

Keep labs independent, no cross-project database bindings or credentials, no sensitive data, no paid dependencies without review. Never silently loosen CSP, auth, request limits or retention. Test changes and keep them reversible.

## Direct file / text transfer

`https://paste.chriscyanya.com/direct` uses the existing Paste Worker and registry for bounded WebRTC offer/answer signaling only. Both devices must remain online. One optional file up to 100 MiB, optional plain text up to 8 KiB, or both; a five-minute pairing window, up to 15 minutes after acceptance, and a five-minute local result display. Random six-digit pairing code, Turnstile for creation and joining, separate direct creation quota (12 per IP/hour, text remains 3 per IP/hour), shared global creation and guessing quotas, single receiver, separate 256-bit session tokens (only SHA-256 digests retained), and at most 80 sender polls. Sender and receiver must compare the same 48-bit DTLS fingerprint verification code on their intended devices, then sender approves and receiver accepts the manifest. Do not approve unexpected peers. No file or text payload is sent to our API in this mode; signaling includes SDP and network metadata, deleted after answer pickup or expiry. WebRTC DTLS encrypts the data channel; public Cloudflare STUN may observe network IPs and peers may see each other's IP. No TURN, uploads, file scanning, auto-opening, third-party package, or paid relay configuration. Browser holds received files in memory and downloads only on explicit action. Some networks cannot connect; try same Wi-Fi. Existing text code and encrypted link modes unchanged. Existing `/api/paste/*` rate rule covers signaling. Deploy the same Worker with `npx wrangler deploy --config workers/paste/wrangler.toml`. Test two actual browsers on same Wi-Fi and different networks; CI exercises protocol and registry logic, not real peer connectivity. No security audit claimed.

## Inline Transfer UI

Tab 8 now embeds the text and live file/text transfer interface, with internal mode tabs and no top-level navigation. The only new Pages CSP permission is `frame-src https://paste.chriscyanya.com/embed/`; other sites cannot frame LittleTools. Only `/embed/` and `/embed/direct` permit `https://tools.chriscyanya.com` as a frame ancestor; original pages, reader and API retain frame denial. The sandbox permits scripts, same-origin, forms and explicit downloads, not top navigation. Parent messages carry height only and are checked by origin and source. No CORS or API auth changes. Existing share URLs remain valid. Deploy the Paste Worker before Pages where possible; test embedded Turnstile, clipboard and file downloads on actual browsers. No new service or storage.

### Single transfer interface

The public root, `/direct`, `/embed/` and `/embed/direct` all show the same peer-to-peer Send/Receive interface. Text is optional alongside a file; the old asynchronous paste creation UI is retired. Legacy API routes and existing encrypted reader links remain compatible until expiry. Both devices must be online. Deploy the same Worker and Pages.
