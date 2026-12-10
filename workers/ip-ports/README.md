# IP & Ports

Deploy the Worker before Pages with `npm run deploy -- ports pages`. The route on tools.chriscyanya.com handles only /api/ip-ports/*. Confirm the version using `npm run verify` and open /#ip-ports.

The target defaults to the Cloudflare-observed client IP. To enable additional owned machines, configure HOMELAB_IPS as a comma-separated list of public IP literals in the Worker environment. Visitors can check those configured addresses. Submit up to six TCP ports per request, six requests per minute per client IP per Cloudflare location. Connections time out after 3.5 seconds. Cloudflare socket restrictions apply. The Worker sends no application data and stores no results.
