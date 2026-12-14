# Mock API resilience

Existing four-field routes remain valid. Append `,DESCRIPTION` after a complete JSON body, e.g. `GET,/items,200,{},List items`, or `DELETE,/items,204,,Delete items`. Descriptions are optional single-line text (240 characters), editable in each row and visible in the owner endpoint list; JSON import/export uses `description`. Descriptions are stored with the session, count toward its configuration envelope, and are not returned in HTTP response bodies or AI Help context. Each endpoint can optionally set
`format` (json, text, html), `delay` (0–30,000 integer milliseconds), `headers`
(up to eight validated response headers), and `mode` (static, sequential, intermittent).
JSON bodies are JSON values; raw bodies are literal strings. HTTP 204 always has no body.
Content-Type supports non-executable text, JSON, XML and octet-stream types; HTML/XML are
served as attachments with the existing sandbox CSP. Cookies, caching, CORS, security
and reserved infrastructure headers cannot be overridden.

Open API Explorer before creation to preview validated draft routes, or after creation for the actual base URL. Routes are grouped by their first path segment and searchable by method, path, description or status. Expand a route to inspect configured response variants, JSON/raw text or tables (top-level arrays, objects and scalar values). Tables distinguish missing fields from null and show up to 100 rows and 40 columns; JSON preserves the full fixture. Python (HTTPX), JavaScript (fetch) and cURL examples use the selected method and URL; POST/PUT/PATCH use an empty JSON object, not an inferred request schema. Copy examples locally. Preview never sends requests or consumes quota. No relationship inference or OpenAPI generation.

Advanced configurations import/export as JSON arrays. Example:

```json
[
  {
    "method":"GET", "path":"/machines", "status":503,
    "body":{"error":"unavailable"}, "mode":"sequential",
    "sequence":[
      {"status":200,"body":"{broken","format":"text","headers":{"Content-Type":"application/json"}},
      {"status":200,"body":{"machines":[]},"delay":12000}
    ],
    "repeat":false
  }
]
```

The main response is step 1; add 1–5 more steps, each with independent status, body,
format, delay and headers. Omit repeat or set false to hold the final response.
Intermittent uses `probability` (integer 0–100) and `failure` (response object).
Use Failure Simulation or Copy AI prompt. Reset sequence uses an owner-authenticated
PATCH and one of the existing 50 edits. Unchanged routes retain position during edits;
changed responses restart; description-only edits preserve position. HEAD consumes a GET step; OPTIONS does not. History stores the
last 20 selections, not request bodies, headers or query strings, and expires with the
session. Refresh manually or wait for the existing 30-second poll.

Limits: 30 endpoints; 16 KiB aggregate serialized response bodies including all steps;
24 KiB request envelope; 100 requests per session. Three delayed admissions per session
with expiring leases and a one-second safety margin; overload is HTTP 429 and does not
advance a sequence. No new service, binding or migration. Existing TTL and creation
limits remain unchanged. Use synthetic data only. Actual HTTP errors, delays and malformed
data are supported, not simulated TCP/DNS failures.

Native HTTPX reports ReadTimeout for a delayed response before headers. Pyodide's bundled
browser transport can report ConnectTimeout for that same wait; both are TimeoutException.
The workbench does not rewrite these exceptions. For a 12-second delay compare timeout=5
and timeout=20. Use response.json() for malformed-JSON practice and raise_for_status()
for HTTP errors.

Run npm test and verify the browser workflow at desktop and phone widths. Deploy from
clean main using `npm run deploy -- mock mcp pages`, then `npm run verify`. MCP shares
the validator; its legacy private workbench JSON route interface remains supported.

## AI Help context

When embedded, the parent AI Help context can request only route count, methods, status codes and whether a session is active. Paths, URLs, session IDs, tokens, headers and payloads are not exported. No new backend access is added.
