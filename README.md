# LittleTools

A small developer workbench for tools.chriscyanya.com, reached from the Tools key on link.chriscyanya.com. Seven labs, no shared databases, no accounts, no telemetry, no production or customer data.

| Key | Lab | What it does | Runs in |
|---|---|---|---|
| 1 | Regex | Live matches, capture and named groups table, replace preview, cheatsheet, share links (state in the URL hash) | Browser Web Worker |
| 2 | SQL | SQLite with a sample shop (customers, orders), example queries, CSV import with number detection, drag and drop, Ctrl+Enter, CSV / Markdown export | Local sql.js WASM worker |
| 3 | JSON | Format, minify, sort keys, escape as a string, line/column errors with plain-English hints, path queries like `items[*].sku` | Browser |
| 4 | Decode | Auto-detects JWTs (claims, expiry in SGT), Base64/Base64URL, URLs and query params, percent-encoding, Unix timestamps and dates; encodes back | Browser |
| 5 | Mock API | Publish, edit, test and delete synthetic JSON endpoints; copy curl | Dedicated Worker + D1 |
| 6 | Webhooks | Random endpoints, live view, metadata-only default, optional redacted JSON | Separate Worker + D1 |
| 7 | Endpoint Lab | OpenAI-compatible model diagnostics, REST, MCP Streamable HTTP, gateway comparison, cURL templates and metadata export | Browser (direct HTTP) |

How to use each lab, with try-it links and expected results: https://tools.chriscyanya.com/docs (source: `public/docs/`).

Number keys 1–7 switch labs. Code layout: `public/js/app.js` (tab router), `public/js/ui.js` (shared helpers), one file per lab in `public/js/labs/`, workers in `public/js/*-worker.js` / `sql-engine.js`.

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

## Verification

Run npm test (Node 22 built-in SQLite with D1 adapter, plus the JSON/Decode helpers), then npm run build and test the browser SQL sample and CSV import. Verify admin APIs return 401 without credentials, mock CRUD works, webhook metadata-only mode and redaction work, and hourly cleanup runs in Cloudflare. v0.2: twelve unit tests pass; the UI was exercised in Chromium under the production CSP, including both API labs against `wrangler dev --local`. Live Cloudflare D1 was not exercised. No security audit is claimed.

## Maintenance contract

Keep labs independent, no cross-project database bindings or credentials, no sensitive data, no paid dependencies without review. Never silently loosen CSP, auth, request limits or retention. Test changes and keep them reversible.
