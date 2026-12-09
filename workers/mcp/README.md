# Mock MCP learning lab

This is a synthetic, legacy (2025 Streamable HTTP) JSON-RPC fixture, not an SDK-backed conformant reference implementation. Modern clients may fall back to initialize, but verify against actual clients. No legacy standalone SSE transport, OAuth, server-initiated notifications, sampling or 2026 revision yet. Normal mode validates basic configuration shapes, not arbitrary JSON Schema instances. Experimental mode accepts intentionally invalid responses; never execute user JSON as code.

## Study sequence
1. Discovery: create an experiment, attach a gateway, identify initialize, tools/list and tools/call.
2. Schema: modify required fields, arrays and enums; observe actual argument payloads.
3. Structured output: compare content and structuredContent; see what the client preserves.
4. Errors: compare HTTP status, JSON-RPC error and tool isError. Apply faults after connecting.
5. Auth: use only generated disposable bearer or X-Lab-Token values. Missing/invalid auth returns 401.
6. Transport: compare JSON and a finite SSE response; distinguish it from original SSE transport.
7. Resources and prompts: use method overrides; trace discovery and calls. No real files.
8. Reproduce using curl or Python httpx, then write your own SDK server. SDK snippets are teaching examples, not exact config exporters.

## Owner setup
Deploy independently from repo root: npx wrangler deploy --config workers/mcp/wrangler.toml. Set PUBLIC_ENABLED=true, TURNSTILE_SITE_KEY, and TURNSTILE_SECRET only after reviewing. Turnstile widget must allow mcp.chriscyanya.com, action create_mcp. Git build command npm ci, deploy command as above plus --var BUILD_SHA:$WORKERS_CI_COMMIT_SHA, watch workers/mcp/* and workers/shared/*. Add WAF rate limiting for /api/create and /s/*; DO quotas cannot prevent account-level request exhaustion. Never upgrade automatically.

30 active reservations, 100 creates/day, 5 per IP/hour, one hour, 100 calls, 30 edits, 32 KiB config, 8 KiB request body, two seconds artificial delay. Reservations naturally expire even after deletion. Config persists in isolated DO until expiry/delete; incoming request bodies are never stored there. Live trace redaction is key-based best effort, and arbitrary strings may still contain secrets. Never use real customer payloads or tokens. Trace downloads and local configuration saves are deliberate browser actions. No proxy, code execution, paid external dependencies, or upstream inference. Stop deletes config and closes inspector. Disconnected sessions expire by alarm.

## Verification before enabling
Run npm test and existing browser suite. Manually check a real Turnstile creation, WebSocket, Claude Code/Inspector/gateway discovery and tools/call, JSON and SSE, auth rejection, 429, live edits, delete/expiry, mobile layout and disabled state. No production deployment or conformance claim until checked.
