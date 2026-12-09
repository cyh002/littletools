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
| Watch paths | `workers/mcp/*`, `workers/shared/*` |
| Custom domain | `mcp.chriscyanya.com` |

Wrangler defines the domain, the REGISTRY and SESSIONS Durable Objects and ASSETS. If the custom domain is missing after a successful deploy, attach it in Settings → Domains & Routes; leave workers.dev and previews disabled. Add the hostname to the Turnstile widget; the Worker verifies action `create_mcp`. Under runtime Variables and Secrets set `TURNSTILE_SITE_KEY` (text), `TURNSTILE_SECRET` (secret), and `PUBLIC_ENABLED=true` (text) only after review. No manual BUILD_SHA or client key is required. Add WAF rate limiting for `/api/create` and `/s/*` before enabling public use. DO quotas cannot prevent account-level request exhaustion. Never upgrade automatically.

Check [config](https://mcp.chriscyanya.com/config) for enabled status and [version](https://mcp.chriscyanya.com/version) for the deployed commit. For a manual deploy from the repository root use `npm run deploy -- mcp`. For all service versions use `npm run verify`.

30 active reservations, 100 creates/day, 5 per IP/hour, one hour, 100 calls, 30 edits, 32 KiB config, 8 KiB request body, two seconds artificial delay. Reservations naturally expire even after deletion. Config persists in isolated DO until expiry/delete; incoming request bodies are never stored there. Live trace redaction is key-based best effort, and arbitrary strings may still contain secrets. Never use real customer payloads or tokens. Trace downloads and local configuration saves are deliberate browser actions. No proxy, code execution, paid external dependencies, or upstream inference. Stop deletes config and closes inspector. Disconnected sessions expire by alarm.

## Verification before enabling
Run npm test. The current browser replica does not include Mock MCP. Manually check a real Turnstile creation, WebSocket, Claude Code/Inspector/gateway discovery and tools/call, JSON and SSE, auth rejection, 429, live edits, delete/expiry, mobile layout and disabled state. No production deployment or conformance claim until checked.
