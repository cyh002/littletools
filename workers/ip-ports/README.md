# IP & Ports

Deploy the Worker before Pages with `npm run deploy -- ports pages`. The route on tools.chriscyanya.com handles only /api/ip-ports/*. Confirm the version using `npm run verify` and open /#ip-ports.

The target defaults to the Cloudflare-observed client IP. To enable additional owned machines, configure HOMELAB_IPS as a comma-separated list of public IP literals in the Worker environment. Visitors can check those configured addresses. Submit up to six TCP ports per request, six requests per minute per client IP per Cloudflare location. Connections time out after 3.5 seconds. Cloudflare socket restrictions apply. The Worker sends no application data and stores no results.

## What the Worker reveals

`GET /api/ip-ports/connection` returns `ip`, `location` and `request`: what Cloudflare knows from the request alone. `request.network` (AS number and organization), `request.place` (city, region, postal code, country, continent, coordinates, time zone), `request.edge` (Cloudflare colo, TCP round trip, HTTP and TLS versions, cipher, TLS ClientHello hashes, and JA3/JA4 only if the zone has Bot Management) and `request.headers` (an allowlist: User-Agent, Accept*, client hints, DNT, Sec-GPC, Sec-Fetch-*, Priority, Save-Data). Cookies, Authorization and Cloudflare IP headers are never echoed. The response is `no-store` and nothing is logged or kept (observability stays off). Fields Cloudflare does not provide are omitted.

The browser half of the report (fingerprint, checks, uniqueness, WebRTC) runs in the page; see `public/js/labs/exposure*.js`. Port checks still accept only the visitor's own IP or `HOMELAB_IPS`.

The Pages UI can refresh the existing connection endpoint and compare with an explicitly saved in-tab VPN-off baseline. No new routes, logs or persistent storage; WebRTC remains on demand and old results are invalidated on refresh. Network-name and timezone signals are heuristic, not VPN verification.

Connection diagnostics reuse five bounded GET requests to the existing connection endpoint, with no new Worker routes. Port presets only fill the existing input and preserve target allowlist and six-port limit. DNS/PTR queries run directly in the browser against Cloudflare's public DoH resolver after user action; they do not use this Worker or test system DNS leaks.
