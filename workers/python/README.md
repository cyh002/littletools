# Python workspace

Static browser-only Python on the dedicated custom domain python.chriscyanya.com. No execution endpoint, server database, paid compute, API credentials or shared application state. The parent accepts its origin-checked resize message and, only from the focused Python frame, payload-free Alt + Shift + S (Scratchpad) and Alt + Shift + A (AI Help) toggle requests. A source- and origin-checked reply restores editor focus; no code, notes or other data cross origins through the shortcut. Sandbox permits scripts, same-origin access to the isolated origin, downloads and explicitly scoped clipboard write; not navigation, popups or forms. The embed uses locally bundled CodeMirror and Ruff WASM. The runner CSP allows the pinned Pyodide CDN path, PyPI distribution hosts, and the LittleTools synthetic request paths (mock /m/, webhook /w/, MCP /s/). It prevents nested workers. Arbitrary network access and management endpoints remain blocked. Only send synthetic data: scripts and installed packages can send data to these allowed destinations. Do not loosen CSP to fix incompatible packages.

## Workspace

Up to twelve open documents shared between scripts (.py), independent notebooks (.ipynb) and project text/configuration files. Desktop shows six tabs per row; narrower screens use fewer columns. Each document owns its source, packages, attached files, output and checkpoints. IndexedDB saves them locally. Browser storage can be evicted or cleared; export a workspace JSON backup (includes uploaded files, source, text/PNG cell outputs and checkpoints). No cross-device sync. Script undo/redo survives switching tabs in the current page. Automatic snapshots capture changed source/packages before runs; named checkpoints can be compared, restored without destroying later history, deleted or opened as copies. Generated downloads are temporary except bounded notebook PNG outputs; save other files separately. Close deletes a document after confirmation.

Script Run/Ctrl+Enter executes the entire script, Shift+Enter runs the selection (fresh worker each time). Notebook code cells use the same editor: syntax highlighting, line numbers, indentation, bracket pairing, search, comments, completion and Ruff formatting. Ctrl/Cmd+Enter or Shift+Enter executes the cell. Markdown cells have safe token-rendered previews; Run all executes nonempty code cells in order and stops on error. Variables and virtual files persist within the notebook's kernel, not across page reloads or restarts. File attachment changes restart the kernel. At most two simultaneous executions and two retained notebook kernels; opening a third notebook kernel releases the oldest idle kernel and reports it in that tab. Stop terminates the active kernel. Notebook .ipynb v4 import/export preserves code, Markdown, execution counts, bounded text and PNG output. Other rich MIME types, widgets, magics, metadata and arbitrary HTML are not supported; raw cells import as Markdown text. Matplotlib uses the noninteractive Agg backend and previews open figures as PNG.

Script and notebook outputs default to Console (unchanged terminal text). Select Formatted beside Console to view well-formed JSON objects/arrays and XML documents printed on their own lines or after a label as separate, numbered, syntax-colored cards. Expand/collapse branches, or Copy a single payload exactly as printed. The last selected view is remembered locally for new output views and across runs. Script Copy output and notebook export always use the original text. Streaming output, malformed or over-complex blocks and ordinary logs remain text. XML is parsed without DTDs and never rendered as active markup.

## Python project files

Create a script or use + File for editable .env, .json, .yaml, .yml, .csv, .txt, .md, .ini and .toml files. Double-click the tab (or focus it and press F2) to rename; script and text paths may contain relative directories, e.g. scripts/client.py or settings/config.yml. Empty segments, absolute paths, traversal, duplicate paths and file/directory collisions are rejected. Names are case-sensitive POSIX paths, up to 200 characters. Notebooks keep flat names and separate kernels. No folder explorer is needed.

Run or Shift+Enter takes a snapshot of all script/text tabs and the selected script's existing attachments and mounts it in a fresh browser Web Worker under /work. It sets __file__, sys.argv[0], and import search paths for /work and the selected script's directory. The working directory remains /work. For example, from scripts.client import FactoryClient works from main.py; config files can be opened relative to /work. Imports in the entry code retain existing automatic package loading; if a dependency is imported only by another module, declare the compatible package in the entry script's Packages and examples field. .env is ordinary text: use python-dotenv (declare it explicitly) or parse it yourself; no automatic injection. Only use synthetic secrets; local storage and backups are unencrypted.

No shared interpreter, hot reload or write-back. A script can modify its disposable files but cannot silently change the workspace. New regular files in /work continue to be downloadable with the existing output limits; generated subdirectories are not exported automatically. Notebooks do not receive project files and retain their own attachments, kernel state and existing behavior. An attachment colliding with a project path blocks script execution until resolved.

Import opens supported UTF-8 text files or .py/.ipynb as tabs. JSON with a workspace backup signature (or the reserved littletools-python-workspace.json name) is treated as a backup, with confirmation before replacing the workspace. Backups are version 2; version 1 backups and old IndexedDB workspaces are migrated, retaining content and assigning distinct names to legacy duplicate/invalid-extension documents. A backup exceeding the existing 100 MiB import cap is not downloaded as an unusable backup; export individual documents or reduce history/attachments. No new server storage or Worker; only existing Python assets and Pages documentation are deployed.

Browser smoke test: node tests/e2e/python-project-real.mjs and PYTHON_BROWSER=firefox node tests/e2e/python-project-real.mjs. Exercise legacy IndexedDB migration, nested imports, dotenv, config reads, disposable writes, generated download bytes, attachment conflicts, notebook isolation, twelve tabs with desktop/mobile layout, reload and backup restore.

## Pinned workspace controls

The Python frame is viewport-sized, with a fixed workspace header and a separately scrolling document pane. The document tabs, checkpoint/history/import/backup, Notebook/Source switch and script or notebook run controls remain accessible when reading long documents. History scrolls the document pane to the top when opened; switching documents or views returns to the top. Compact controls on narrow or short screens preserve reading space. The script editor auto-fits its content; long scripts scroll in the same document pane, with Run always available. The outer LittleTools page can still scroll to the Python frame; scrolling inside it does not move the header. Source-specific actions, packages and file attachments remain in the scrolling content pane.

Browser smoke test: scroll a long notebook and switch documents, open History, and switch to Source without returning to the top manually. Verify a long script grows, executes from the pinned toolbar and shrinks again after editing. Test both desktop and phone viewport sizes using `tests/e2e/python-source-real.mjs`.

## Notebook cell visibility and order

Notebook code editors and console outputs grow with their content. Double-click a cell header outside its action buttons, or use the prominent Hide cell / Show cell button, to toggle the entire cell including output, previews and downloads. Expand all and Collapse all control the whole notebook. The insertion row before, between and after cells offers + Code and + Markdown. Inserting creates a checkpoint, adds the cell at that exact boundary, and focuses its editor. Insertion is disabled during execution or at the existing 60-cell limit. Drag the six-dot grip to move a cell, or focus the grip and use Up/Down or Home/End. A drop indicator shows the destination; reordering is disabled while executing. Collapsed cells can still run, and their contents remain intact. Cell order and collapsed state persist in the local workspace and backup; notebook exports preserve order, not collapse state. Long notebooks scroll within the viewport-sized document pane. Long lines may scroll horizontally. The .py script editor grows and shrinks with the code, keeping a minimum editing area. The Source editor retains its existing sizing. Existing limits remain unchanged.

Browser smoke test: `node tests/e2e/python-source-real.mjs` and `PYTHON_BROWSER=firefox node tests/e2e/python-source-real.mjs` exercise long code/output, header double-click, whole-cell collapse, drag and keyboard reordering, insertion of both cell types, source conversion and downloads at desktop and phone widths.

## Notebook Source

Select **Source** in a notebook to edit its entire code/Markdown content with the same
Python syntax-highlighted editor. Copy all, Save .py, Open .py, and Copy AI prompt
support a local round trip without running code or installing Jupytext. The normal
workspace .py import still opens a script; use the notebook's Source import to split cells.

```python
# %% [markdown]
# # Factory integration
# %%
import httpx
# %%
print("Ready")
```

The supported percent-format subset uses column-zero `# %%` and
`# %% [markdown]` markers. Markdown lines are prefixed with `# `, including blank
lines. Unmarked Python becomes one code cell, and a single enclosing Python/text
fence is accepted. Line endings normalize to LF. Cell marker titles/metadata are
not retained; unsupported bracketed cell types are rejected. For literal marker
comments, LittleTools uses a reversible percent escape (one backslash before the
second percent sign). That rare extension is for LittleTools round trips, not a
promise of identical behavior in third-party Jupytext tools or direct Python execution
when such a marker occurs within a multiline string.

Drafts remain separate from applied cells and are stored with the local workspace
and backup. Apply validates the whole source, creates an automatic checkpoint if
changed, reuses identical cells and their historical text/PNG output, clears outputs
of changed cells, and restarts the kernel. Apply always replaces the current notebook;
switching views alone never modifies cells. Discard restores current applied source.
Source files do not include outputs, packages, execution state or arbitrary notebook
metadata. Save .ipynb for supported outputs and workspace backup for packages/files.

The existing 60-cell, 100,000 characters/cell and 500,000 source characters/notebook
limits apply. The source editor allows extra space for Markdown comment prefixes.
Clipboard copy requires browser permission; downloads and file import work without it.
Browser regression: `node tests/e2e/python-source-real.mjs` and
`PYTHON_BROWSER=firefox node tests/e2e/python-source-real.mjs` cover real notebook
execution, draft reload, invalid source recovery, .py/.ipynb bytes, historical output
retention, kernel restart, and a 500,000-character notebook. Clipboard API verification
is in Chromium only.

## Limits and safety

Twelve documents, 60 notebook cells, 100,000 source characters per cell/script/text file, 500,000 per notebook, 10 explicit package requirements, 20 attached files / 5 MiB per document, 20 new regular output files / 5 MiB per execution, 10 MiB retained generated files per document, 64,000 characters per console/cell. Up to 30 automatic versions and 30 named checkpoints (source-size budgets apply; named versions are not auto-pruned). Notebook PNG outputs are bounded to 1 MiB each and 7 MiB of base64 per notebook. Runtime/package loading timeout 120 s; execution timeout 30 s. Do not run untrusted code, upload secrets or rely on browser isolation to protect against malicious packages, data exfiltration to allowed hosts or resource exhaustion. YouTube transcripts and arbitrary networking are not supported. For HTTPX practice, use an active Mock API URL; webhook and MCP sessions require a connected listener and MCP auth if configured. Browser CORS still applies. Public Mock API error responses (including malformed session IDs) expose their actual HTTP status to browser clients; genuine network and browser security failures remain transport errors.

## Deployment and tests

Owner: npm ci, npm run deploy -- python (builds local assets and deploys isolated Worker), then npm run verify. Deploy Pages if the public guide changed. For the integration allowlist, also deploy hooks and mcp; mock already supports cross-origin requests. Direct Wrangler deploy requires npm run build:python first. Check actual production CSP and version; purge stale Cloudflare cache if necessary.
Browser regression: node tests/e2e/python-real.mjs (Chromium), PYTHON_BROWSER=firefox node tests/e2e/python-real.mjs. Both build editor assets, test real Python and package installation, file downloads, cancellation, network isolation, notebooks and persistence.

## AI Help context

When embedded in LittleTools, AI Help can request only the currently visible active script/notebook source and textual output via an origin-checked read-only browser message. Text/config tabs, other documents, collapsed notebook cells, attachments, files and checkpoints are excluded. Parent context filtering is best effort; use synthetic non-sensitive code and output. No new backend access is added.
