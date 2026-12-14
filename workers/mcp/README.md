# Mock MCP troubleshooting lab

This is a synthetic, legacy (2025 Streamable HTTP) JSON-RPC fixture, not an SDK-backed conformant reference implementation. Modern clients may fall back to initialize, but verify against actual clients. No legacy standalone SSE transport, OAuth, server-initiated notifications, sampling or 2026 revision yet. Normal mode validates basic configuration shapes, not arbitrary JSON Schema instances. Experimental mode accepts intentionally invalid responses; never execute user JSON as code.

## Quick start

1. Open [Mock MCP](https://tools.chriscyanya.com/#mcp) or the [standalone lab](https://mcp.chriscyanya.com/).
2. Start with the default echo tool. Select authentication, JSON or single-event SSE, and optional latency. Complete Turnstile and click **Spin up**.
3. Copy the temporary endpoint. Keep the owner tab open. **Test tools/list** sends a probe; use a compatible client for the complete handshake and invocation.
4. Filter **Live traffic** by method or errors, expand a row for the color-coded request and response. Edit definitions and synthetic results under **Tools** or the complete config under **Raw JSON**.
5. Under **Faults**, choose Experimental mode for HTTP errors or method overrides. Click **Apply changes** to update the live server. Changing a draft does not change the live server. Reconnect clients that cache discovery.
6. **Spin down** when finished. Optional local saves and exports are deliberate browser actions.

| Auth mode | Header |
|---|---|
| None | No credential |
| Bearer token | `Authorization: Bearer <generated token>` |
| Custom header | `X-Lab-Token: <generated token>` |

The client and owner credentials are generated per session and separated. Copy the displayed auth header; never use production credentials. There is no permanent MCP API key to configure. A disconnected inspector prevents public calls.

## Optional study sequence

Expand **Examples & learning exercises** to choose from 12 templates; select **Load example** to replace the draft. Use **Reproduce in code** for curl, Python httpx, and illustrative SDK snippets.

1. Discovery: create an experiment, attach a gateway, identify initialize, tools/list and tools/call.
2. Schema: modify required fields, arrays and enums; observe actual argument payloads.
3. Structured output: compare content and structuredContent; see what the client preserves.
4. Errors: compare HTTP status, JSON-RPC error and tool isError. Apply faults after connecting.
5. Auth: use only generated disposable bearer or X-Lab-Token values. Missing/invalid auth returns 401.
6. Transport: compare JSON and a finite SSE response; distinguish it from original SSE transport.
7. Resources and prompts: use method overrides; trace discovery and calls. No real files.
8. Reproduce using curl or Python httpx, then write your own SDK server. SDK snippets are teaching examples, not exact config exporters.

## Owner setup
Connect a separate Worker named `littletools-mcp` to `cyh002/littletools`, branch `main`, root `/`.

| Setting | Value |
|---|---|
| Build command | `npm ci` |
| Deploy command | `npx wrangler deploy --config workers/mcp/wrangler.toml --var BUILD_SHA:$WORKERS_CI_COMMIT_SHA` |
| Watch paths | `workers/mcp/*`, `workers/shared/*`, `workers/mock/core.js`, `workers/mock/assets/endpoints.js`, `workers/live-webhook/core.js` |
| Custom domain | `mcp.chriscyanya.com` |

Wrangler defines the domain, the REGISTRY and SESSIONS Durable Objects and ASSETS. If the custom domain is missing after a successful deploy, attach it in Settings → Domains & Routes; leave workers.dev and previews disabled. Add the hostname to the Turnstile widget; the Worker verifies action `create_mcp`. Under runtime Variables and Secrets set `TURNSTILE_SITE_KEY` (text), `TURNSTILE_SECRET` (secret), and `PUBLIC_ENABLED=true` (text) only after review. No manual BUILD_SHA or client key is required. Add WAF rate limiting for `/api/create` and `/s/*` before enabling public use. DO quotas cannot prevent account-level request exhaustion. Never upgrade automatically.

Check [config](https://mcp.chriscyanya.com/config) for enabled status and [version](https://mcp.chriscyanya.com/version) for the deployed commit. For a manual deploy from the repository root use `npm run deploy -- mcp`. For all service versions use `npm run verify`.

30 active reservations, 100 creates/day, 5 per IP/hour, 24 hours, 100 calls, 30 edits, 32 KiB config, 8 KiB request body, two seconds artificial delay. Reservations naturally expire even after deletion. Config persists in isolated DO until expiry/delete; incoming request bodies are never stored there. Live trace redaction is key-based best effort, and arbitrary strings may still contain secrets. Never use real customer payloads or tokens. Trace downloads and local configuration saves are deliberate browser actions. No proxy, code execution, paid external dependencies, or upstream inference. Stop deletes config and closes inspector. Disconnected sessions expire by alarm.

## Verification before enabling
Run npm test. The current browser replica does not include Mock MCP. Manually check a real Turnstile creation, WebSocket, Claude Code/Inspector/gateway discovery and tools/call, JSON and SSE, auth rejection, 429, live edits, delete/expiry, mobile layout and disabled state. No production deployment or conformance claim until checked.

## Private agent workbench (separate from Mock MCP)

The experimental owner-only endpoint is `https://mcp.chriscyanya.com/workbench` using stateless 2025 Streamable HTTP JSON responses and the legacy initialize handshake. It is disabled unless `WORKBENCH_ENABLED=true` and a 64-character lowercase hex `WORKBENCH_TOKEN` secret are set on **littletools-mcp**. No OAuth, public registration, standalone SSE, modern 2026 protocol or unrestricted proxy. The browser interface is under HTTP → Receive → MCP; its Turnstile flow is unchanged. Use a client that supports custom bearer headers and legacy negotiation. Do not put the owner key in prompts, URLs, git, browser storage or tool arguments. The short-lived mock/webhook owner tokens returned by tools are disposable, but can appear in agent traces.

### Owner setup and release gate

1. Deploy the existing mock and webhook Workers first, in the same account, with their existing public enablement and safety limits intact. The MCP Worker binds their existing Durable Objects by script name; no extra DO migrations or paid services.
2. Generate a random key privately (for example `openssl rand -hex 32`). Run `npx wrangler secret put WORKBENCH_TOKEN --config workers/mcp/wrangler.toml` and enter the value at the prompt. Do not commit it. Add WAF rate limiting for `/workbench` (owner-only traffic, e.g. 30/minute) before enabling; the existing lab creation and per-session limits still apply.
3. Deploy MCP via the usual pipeline; set runtime variable `WORKBENCH_ENABLED=true` only in a controlled owner test. Run `LITTLETOOLS_MCP_TOKEN` as an environment variable with `node scripts/workbench-smoke.mjs` (does not print tokens). Also connect the actual intended MCP client and repeat the mock and webhook workflow. Disable immediately on failure or if not in use. No compatibility or deployment claim until verified.
4. Configure the client's remote URL above, transport Streamable HTTP, and `Authorization: Bearer <owner key>` via its secure credential configuration. If the client requires OAuth or modern-only MCP, use the existing REST/browser tools instead.

### Tool workflow

- `mock_create` accepts up to 30 of the same literal routes as Mock API and returns an ID, disposable owner token, base URL and expiry. `mock_list_endpoints` inspects that owned session, `mock_update_response` replaces its full route list, and `mock_delete_endpoint` deletes the entire session. Routes may include an optional single-line `description` (up to 240 characters), visible to the owner but not in served responses. Mock responses are fixed, not a stateful database.
- `http_request` executes actual HTTPS calls only to the temporary mock and webhook route patterns on the two LittleTools hosts; no other URLs, custom credentials, arbitrary headers, redirects or private networking. JSON request body up to 8 KiB; response read capped at 24 KiB. HTTP errors remain visible as test results.
- `webhook_create` creates a synthetic session in shape or preview mode. `webhook_probe` temporarily connects a listener, sends a test POST and returns the event plus HTTP response. `webhook_wait` attaches for up to ten seconds for a single live event. A browser listener cannot be connected simultaneously; calls outside a listener window are rejected by the existing Worker. No polling history, no storage, no raw capture through MCP. Sessions expire after 24 hours; no webhook early-delete API is provided.
- `json_validate` parses JSON; `json_extract` uses JSON Pointer. Entire RPC input is capped at 32 KiB. SQL and other browser-only tools are intentionally not exposed.

All routes and payloads must be fictional. Mock/webhook public capability URLs remain accessible to anyone who knows them. The agent can provision sessions only while the corresponding public lab is enabled. Existing registry, hourly/daily/active and per-session quotas are reused; creation by MCP uses one owner bucket. The private endpoint is not a general-purpose enterprise integration service.

### Interview rehearsal

Ask an agent to create GET /customers/123 and GET /orders/456 plus POST /refunds with synthetic responses, request each route, replace the refund response with a 429, observe the status, then delete the mock session. Create a shape-mode webhook and probe it with a sample refund event. Explain that retries, idempotency and approval are application concerns, not implemented by a fixed mock. This is a diagnostic tool, not a production refund system.

### Scope decision

Friction-first estimate: utility 9/10, friction 8/10, configurability 9/10, simplicity 7/10, reproducibility 8/10; weighted 84/100 (judgment, not measured demand). The repeated use is provisioning and varying mock routes and observing failures from the agent itself, instead of manually copying between the existing HTTP panels or writing disposable scripts. No new browser tab, SDK dependency, public quota increase, persisted payloads or arbitrary HTTP proxy. Existing Endpoint Lab remains the browser interface for arbitrary authorized endpoints.

Trace request/response panels automatically colorize and fold JSON/XML output; Raw output shows the serialized trace text. Rendering is local, with bounded tree size and no active markup.

## AI Help context

When embedded, the parent AI Help context can request only tool/trace counts, HTTP status codes, mode and whether a session is active. No tool definitions, arguments, bodies, URLs, headers or tokens are exported. This does not add an MCP server for browser context. No new backend access is added.
