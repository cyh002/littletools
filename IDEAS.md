# Ideas

A parking lot for possible additions. Nothing here is approved or scheduled. Each idea follows the proposal format in [DESIGN.md](DESIGN.md#scoring-proposed-additions): weighted score, use case, current workaround, controls and the simplest implementation. Scores are judgment calls, not measured demand.

| # | Idea | Where it goes | Score | Verdict |
|---|---|---|---:|---|
| 1 | [Secret and identifier patterns in Regex](#1-secret-and-identifier-patterns-in-regex) | Regex (2), existing **Start from** menu | 74.5 | Consider; small extension, no new tab |
| 2 | [Text cleaner and word frequency](#2-text-cleaner-and-word-frequency) | New tab (suggested key `W`) | 77 | Consider |
| 3 | [Colour picker and palette library](#3-colour-picker-and-palette-library) | New tab (suggested key `K`) | 67.5 | Only if kept small |
| 4a | [Backup schedule timeline](#4a-backup-schedule-timeline) | Cron (N), new **Timeline** mode | 76 | Consider |
| 4b | [Retention and storage growth](#4b-retention-and-storage-growth) | Cron (N), **Retention** section below the timeline | 74 | Consider; build after 4a |
| 5 | [Disk layout planner: Unraid vs ZFS vs RAID](#5-disk-layout-planner-unraid-vs-zfs-vs-raid) | New tab (suggested key `R`); recovery explainer to LittleDumps | 72.5 | Only if complementary; keep the planner small |
| 6 | [Emoji and Unicode symbol picker](#6-emoji-and-unicode-symbol-picker) | Compact mode in Text Workbench or Generate; no dedicated tab initially | 60 | Only if tiny; low-risk convenience |
| 7 | [ASCII art and terminal text](#7-ascii-art-and-terminal-text) | Text Workbench or Generate; share the picker if useful | 76 | Consider; prioritize terminal-friendly output |


## Status reconciliation — 2026-12-13

The proposals below are historical design records, not an implementation checklist. Main already contains Regex credential presets, Word Counter cleanup/frequency, Colors and seasonal palettes, RAID, and Characters (Unicode and ASCII art). The Cron planner already supports multiple color-coded UTC schedules; durations, dependencies, calendar-event syntax and retention/storage growth remain proposals. Verify current behavior against README and public guides before reopening any implemented idea. The remaining backup retention proposal is not approved for implementation by this document.

## Review — ChatGPT, 2026-12-10

Proposal-level review, not measured demand, implementation approval or functional validation. Original scores remain unchanged; these are separate subjective ROI judgments emphasizing convenience, differentiation, maintenance and verifiability.

| Priority | Idea | Review score / 100 | Recommendation |
|---:|---|---:|---|
| 1 | Secret and identifier patterns | 94 | Extend Regex and consolidate detection |
| 2 | Backup schedule timeline | 92 | Standout planner; narrow supported schedule semantics |
| 3 | Text cleaner and word frequency | 88 | High-frequency deterministic utility |
| 4 | Disk layout planner | 85 | Distinctive; capacity and failure domains first |
| 5 | Backup retention and storage growth | 79 | Exact retention first, storage estimates later |
| 6 | Colour picker and palette library | 62 | Keep minimal; defer extensive palettes |

Suggested delivery sequence: Regex → Text → Schedule → Disk → Retention → Colour (easy wins before complex planners).

**Cross-cutting review:** With 26 documented tabs, discoverability and maintenance are constraints. Group tools conceptually into Developer, AI Engineering, Data, Homelab, Security and General. Prefer extending existing tools where workflows fit. Preserve browser-first, no-account, no-extra-infrastructure design. Add explicit ongoing maintenance and functional verifiability criteria in future proposals, without silently changing the existing DESIGN.md rubric. Require complete end-to-end workflows at advertised limits, including real browser download tests where relevant, not just successful preparation. No implementation or production validation was performed for this review.

---

## 1. Secret and identifier patterns in Regex

**Review (ChatGPT): 94/100 — prioritize.** Reuse one tested, versioned detector catalog across Regex, HAR and Prompts without coupling their UI. Consider scan-all mode, counts by category, previewable redaction and pattern export. Keep scans local; never validate live credentials against vendors. Treat matches as hints, not proof of safety. Test synthetic positives, negatives, boundaries and overlapping patterns; avoid catastrophic backtracking. Maintenance: low, but vendor formats drift.

**Use case.** Paste a log, `.env`, HAR excerpt, transcript or config and check whether it contains an API key, private key, NRIC or card number before sharing it. Also a quick starting point when writing a redaction rule for a gateway or DLP policy.

**Current workaround.** Search for the vendor's token format, copy a pattern from a gist of unknown quality, then paste it into Regex. Often skipped.

**What already exists.** The Regex **Start from** menu has 12 presets (email, URL, ISO date, UUID, IPv4, SG phone, postal code and others). HAR (`public/js/labs/har-core.js`) and Prompts (`public/js/labs/prompts.js`) each keep their own secret-pattern list. Those two lists overlap and could move into one shared module that all three tools import, so a new token format is added once.

**Proposed presets**, grouped with `<optgroup>` so the menu stays scannable:

| Group | Preset | Starting pattern (verify against vendor docs before shipping) |
|---|---|---|
| API keys | GitHub token (classic) | `\bgh[pousr]_[A-Za-z0-9]{36}\b` |
| | GitHub fine-grained PAT | `\bgithub_pat_[A-Za-z0-9_]{82}\b` |
| | OpenAI key | `\bsk-(?:proj-\|svcacct-\|admin-)?[A-Za-z0-9_-]{20,}` |
| | Anthropic key | `\bsk-ant-(?:api\|admin)\d{2}-[A-Za-z0-9_-]{80,}` |
| | AWS access key ID | `\b(?:AKIA\|ASIA)[0-9A-Z]{16}\b` |
| | Google API key | `\bAIza[0-9A-Za-z_-]{35}\b` |
| | Slack token | `\bxox[abprs]-[A-Za-z0-9-]{10,}` |
| | Stripe secret key | `\b[rs]k_(?:live\|test)_[A-Za-z0-9]{20,}` |
| | JWT | `\beyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+` |
| | Bearer header | `\bBearer\s+[A-Za-z0-9._~+/=-]{16,}` |
| Keys and certs | Private key block (PEM / OpenSSH) | `-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----[\s\S]+?-----END (?:[A-Z]+ )?PRIVATE KEY-----` |
| | SSH public key | `\b(?:ssh-(?:ed25519\|rsa\|dss)\|ecdsa-sha2-nistp\d+) AAAA[0-9A-Za-z+/]+={0,3}` |
| | Certificate block | `-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----` |
| Network | IPv4 with CIDR | `\b(?:(?:25[0-5]\|2[0-4]\d\|1?\d?\d)\.){3}(?:25[0-5]\|2[0-4]\d\|1?\d?\d)(?:\/(?:3[0-2]\|[12]?\d))?\b` |
| | IPv6 (common forms) | needs a careful pattern; test compressed `::` forms |
| | MAC address | `\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b` |
| Singapore | NRIC / FIN | `\b[STFGM]\d{7}[A-Z]\b` (flag `i` optional) |
| | UEN | `\b(?:\d{8}[A-Z]\|\d{9}[A-Z]\|[TSR]\d{2}[A-Z]{2}\d{4}[A-Z])\b` |
| Payments | Card number (13–19 digits, spaces or dashes) | `\b(?:\d[ -]?){12,18}\d\b` |
| | IBAN | `\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b` |

**Controls.** Pick a preset, which loads the pattern, flags and a short note (what it catches, known false positives). Everything else is the existing Regex screen: live matches, groups, replace preview (for example replace with `[REDACTED]`).

**Optional second step.** A "valid checksum" badge per match for NRIC/FIN and Luhn (cards). A regex alone cannot check these, so the badge prevents "it matched, so it must be real". Keep it to those two.

**Constraints.**
- Example text must use obviously fake values. Realistic-looking tokens in the repo can trip GitHub push protection and secret scanners.
- Label the group as detection hints, not a DLP guarantee. Vendors change formats, so date each pattern note.

**Score.**

| Criterion | Weight | Rating |
|---|---:|---:|
| Practical utility and frequency | 20% | 8 |
| Existing friction and abandonment | 25% | 6 |
| On-the-fly configurability advantage | 35% | 7 |
| Implementation simplicity | 15% | 10 |
| Reliability and reproducibility | 5% | 8 |
| **Total** | | **74.5** |

---

## 2. Text cleaner and word frequency

**Review (ChatGPT): 88/100 — prioritize.** Frame as a deterministic Text Workbench rather than an AI humanizer. Add duplicate-line removal, sorting, whitespace normalization and invisible-character inspection if simple. Preview exact changes and preserve input; never silently delete filler words or alter punctuation. Test Unicode, line endings, counts and large-input responsiveness. Maintenance: very low to low.

**Use case.** (a) Paste AI-drafted text and strip the obvious tells, such as em dashes and curly quotes, before sending it. (b) Paste a meeting or call transcript and see which filler words come up most ("like", "basically", "um", "you know") to review how you speak. (c) Quick word, character, sentence and reading-time counts with a limit warning, for things like LinkedIn posts or form fields.

**Current workaround.** Succinter, wordcounter.net or convertcase.net (one transform at a time, often ad-heavy), find-and-replace in an editor, or asking an AI and checking whether it changed other words too. Filler-word review is usually not done at all.

**What already exists.** Diff compares two texts. Cost estimates tokens. Scratchpad holds notes. None of them clean, count or rank words.

**Layout (one screen).**
1. **Input** textarea, with live counts above it: words, characters (with and without spaces), sentences, paragraphs, reading and speaking time. Optional target limit with a remaining or over counter.
2. **Clean** with checkboxes, applied in a fixed displayed order, live output and Copy:
   - Em/en dashes → comma, hyphen or nothing (choose one)
   - Curly quotes and apostrophes → straight
   - Ellipsis character → `...`
   - Collapse repeated spaces and blank lines; trim lines
   - Remove zero-width and non-breaking spaces (show how many were found)
   - Case: unchanged / lower / UPPER / Sentence / Title
   - Optional: delete selected filler words
   - Show the change count per rule so it is clear what changed. Reuse Diff's word highlighting for a "show changes" view.
3. **Frequency.** A horizontal bar histogram of the top N words (N slider 10–100) with these controls:
   - Hide stop words on or off (built-in English list of connecting words: the, and, to, of, a, is, that…)
   - Filler-word mode: count only a built-in filler list, including multi-word phrases ("you know", "I mean", "kind of"). The list can be edited per session.
   - Bigram toggle for repeated two-word phrases
   - Minimum word length
   - Click a bar to highlight every occurrence in the input
   - Copy as CSV/TSV (`word,count,percent`) or copy the top words as a plain list

**Constraints.** Browser-only, no dependencies, no LLM. "Humanize" stays mechanical and rule-based and must not claim to beat AI detectors. Bound the input to around 1 MB and recount on input with a short debounce.

**Score.**

| Criterion | Weight | Rating |
|---|---:|---:|
| Practical utility and frequency | 20% | 8 |
| Existing friction and abandonment | 25% | 6 |
| On-the-fly configurability advantage | 35% | 8 |
| Implementation simplicity | 15% | 9 |
| Reliability and reproducibility | 5% | 9 |
| **Total** | | **77** |

---

## 3. Colour picker and palette library

**Review (ChatGPT): 62/100 — defer or ship a minimal core.** Colour conversion, contrast checking and palette export are enough initially. Extensive curated swatches add little differentiation. Test alpha compositing, out-of-gamut values and contrast calculations; do not imply a contrast score alone certifies accessibility. Maintenance: low for the core.

**Use case.** Pick or paste a colour and get every format ready to copy for CSS, Tailwind config, design tools or Python plots. Then browse a categorised library to find a mood quickly: Korean personal-colour seasons, retro, pastel and so on.

**Current workaround.** The browser DevTools picker, coolors.co, or a Google search for "muted autumn palette hex" that leads to Pinterest images whose colours have to be eyedropped.

**What already exists.** The Regex hex preset only matches hex strings. Nothing converts or browses colours.

**Layout.**
1. **Picker**: native `<input type="color">` plus a text box that accepts any CSS colour (`#hex`, `rgb()`, `hsl()`, `oklch()`, named colours).
2. **Formats**, each with its own Copy button: HEX, HEX with alpha, `rgb()`, `hsl()`, `oklch()`, CSS custom property (`--color-name: …`), Tailwind config entry, RGB 0–1 floats (matplotlib), the nearest CSS named colour, and WCAG contrast against white and black (AA/AAA badges).
3. **Optional tints and shades strip**: 50–950 steps generated in OKLCH and copyable as a Tailwind-style scale.
4. **Library**: collapsible `<details>` sections, not drag and drop. Clicking a swatch loads it into the picker. "Copy palette" exports the section as CSS variables or a JSON array.
   - **Korean personal colour (퍼스널 컬러)**: Spring Warm (Light / Bright), Summer Cool (Light / Mute), Autumn Warm (Mute / Deep), Winter Cool (Bright / Deep)
   - **Retro**: retro green, retro grey, 70s earth tones, 80s neon, CRT phosphor green and amber
   - **Muted and pastel**, **earth and neutrals**, **monochrome greys**, **brand-neutral UI** (success, warning, danger, info)
   - **CSS named colours**, all 148, grouped by hue

**Constraints.** Palettes are LittleTools' own curated hex values. Personal-colour seasons have no official hex standard, so say that in the section note. Static data in one JS module, with no API and no images. Keep the library to around 300 swatches. Colour maths in OKLCH needs only a small conversion function, not a dependency.

**Score.** The tool is useful but low-friction elsewhere, so it lands in "only if trivial or complementary". The picker and formats part is the trivial core. The library is the reason to build it at all.

| Criterion | Weight | Rating |
|---|---:|---:|
| Practical utility and frequency | 20% | 6 |
| Existing friction and abandonment | 25% | 5 |
| On-the-fly configurability advantage | 35% | 8 |
| Implementation simplicity | 15% | 7 |
| Reliability and reproducibility | 5% | 9 |
| **Total** | | **67.5** |

---

## 4. Backup schedules: timeline and retention

One homelab backup chain usually runs on three or four schedulers, and nothing shows them together. An example chain:

1. Proxmox VE backup job (vzdump) → Proxmox Backup Server datastore
2. PBS prune, garbage collection and verify jobs on that datastore
3. PBS sync job, or a second backup job, copying to another datastore or a TrueNAS share
4. TrueNAS periodic snapshots and scrubs on the pool
5. TrueNAS Cloud Sync or rclone pushing to OneDrive, then pruning old copies there

The two questions it should answer: **"Do these jobs collide, and does each one start after the one it depends on has finished?"** and **"With these keep rules, how many copies and how much storage will I have in a month or a year?"**

Two parts that share the Cron tab, because the schedule produces the copies and the retention rules decide how many survive. Build 4a first. 4b reuses its schedule parser.

### 4a. Backup schedule timeline

**Review (ChatGPT): 92/100 — standout idea.** Consider a generic Job Schedule Planner with homelab presets for ETL, maintenance windows and scheduled agents too. Start with explicit job formats, durations, shared-resource identifiers and dependencies. Test expressions against authoritative implementations, including timezone/DST boundaries, midnight crossings and overlapping occurrences. Reject unsupported syntax. A planned overlap is not a measured runtime conflict. Maintenance: medium.

**Use case.** Moving the TrueNAS cloud sync to 03:00 and checking that it no longer starts while the 02:00 PVE backup is still writing. Or making sure PBS garbage collection doesn't run during verify.

**Current workaround.** Each product has its own preview. PVE has a schedule simulator in its backup screen, PBS shows the next run per job, and TrueNAS shows each task's cron fields. You compare them in your head, and collisions only show up later as slow jobs or failed task logs.

**What already exists.** Cron (N) parses one five-field UTC expression and lists the next ten runs. It has no multiple jobs, durations, time zones or systemd-style calendar events.

**Format note.** Proxmox VE and PBS schedules are **not cron**. Both use systemd-style calendar events (`[WEEKDAY] [[YEARS-]MONTHS-DAYS] [HOURS:MINUTES]`, for example `mon..fri 02:30`, `sat *-1..7 15:00`, `*:0/15`) evaluated in the server's local time zone. TrueNAS tasks use five-field cron. The parser needs both, and each job needs a time zone. Support a documented subset of calendar events, and reject anything outside it with a clear message rather than guessing. Check results against `systemd-analyze calendar` or the PVE schedule simulator.

**Layout.**
1. **Jobs table**, one row per job: name, system (PVE / PBS / TrueNAS / other, which only sets the colour and default format), schedule, format (cron or calendar event, auto-detected), time zone, expected duration, and an optional "runs after" job.
2. **Timeline**: a 24-hour or 7-day swim-lane view with one lane per job and bars sized by duration. Zoom to 1 day / 1 week / 1 month.
3. **Flags** listed under the timeline, with a click jumping to the spot:
   - Overlap: two bars on the same lane group or storage target at the same time
   - Dependency broken: a job starts before the job it runs after is expected to finish (with a buffer slider)
   - Gap: a downstream copy can go more than N hours without a fresh upstream backup
   - Heavy-job pile-up: more than K jobs running at once
4. **Presets**: "PVE → PBS → TrueNAS → OneDrive" and "PBS maintenance (prune, GC, verify)", loaded with editable example times.
5. Share link (jobs encoded in the URL hash, like Regex) and JSON export and import.

**Constraints.** Browser-only. Durations are your estimates, not measured, so label the timeline as a plan. Bound the horizon (for example 31 days, at most 50 jobs) so expanding `*:0/5` schedules stays cheap. Calendar-event parsing is the risky part. Use table-driven tests against `systemd-analyze calendar` output, including ranges, steps, weekday lists and month-day ranges.

**Score.**

| Criterion | Weight | Rating |
|---|---:|---:|
| Practical utility and frequency | 20% | 7 |
| Existing friction and abandonment | 25% | 7 |
| On-the-fly configurability advantage | 35% | 9 |
| Implementation simplicity | 15% | 6 |
| Reliability and reproducibility | 5% | 8 |
| **Total** | | **76** |

### 4b. Retention and storage growth

**Review (ChatGPT): 79/100 — after 4a.** Validate exact retained-copy sets against the official PBS prune simulator before estimating capacity. Separate logical retained data from physical allocated storage and delayed garbage collection; show assumptions and ranges, not a guaranteed fill date. Drop complex charts if they obscure correctness. Maintenance: medium to high.

**Use case.** Choosing keep rules (for example last 4, hourly 24, daily 7, weekly 4, monthly 6) per tier, then seeing on a graph how many copies exist and how much space they take each day for the next year. Checking whether OneDrive's quota or the TrueNAS pool fills up, and when.

**Current workaround.** The official PBS prune simulator shows which backups a set of keep rules retains, but it covers one schedule, counts copies only, and has no storage size or multi-tier chain. People usually do the storage maths by hand or find out when a pool fills up.

**Layout.**
1. **Tiers**, one row each: name (PBS datastore, TrueNAS snapshots, OneDrive), source schedule (picked from 4a's jobs), and keep rules in PBS terms (`keep-last`, `keep-hourly`, `keep-daily`, `keep-weekly`, `keep-monthly`, `keep-yearly`) or a simple "keep for N days" for TrueNAS-style snapshot lifetimes.
2. **Data model**, per tier:
   - Source size and daily change rate (%)
   - Storage type: **full copies** (plain vzdump archives, files on OneDrive) where every copy costs its whole compressed size, or **incremental / deduplicated** (PBS chunks, ZFS snapshots) where each copy costs roughly the data that changed
   - Compression ratio
   - Optional capacity or quota line
3. **Charts** over a horizon slider (1 week to 2 years):
   - Copies retained over time, as a step chart per tier
   - Storage used over time, stacked by tier, with the capacity line and a "full on" date
   - A calendar strip showing which copies survive, colour-coded by the rule that kept each one (PBS semantics: a copy is kept if any rule keeps it)
4. **Summary**: steady-state copy count, peak storage, and the oldest restore point available per tier.

**Constraints.** Storage figures are estimates and must say so. Deduplication, compression and change rate vary a lot, and PBS frees space only after garbage collection, not at prune time. Show the formula in an expandable reference section. Match PBS prune semantics exactly for copy counts, and test against the official prune simulator for the same inputs. No connection to the user's servers. Everything is typed in.

**Score.**

| Criterion | Weight | Rating |
|---|---:|---:|
| Practical utility and frequency | 20% | 7 |
| Existing friction and abandonment | 25% | 6 |
| On-the-fly configurability advantage | 35% | 9 |
| Implementation simplicity | 15% | 7 |
| Reliability and reproducibility | 5% | 6 |
| **Total** | | **74** |

**Complexity check.** 4a and 4b together approach the ceiling set by SQL, Endpoint Lab and VRAM. Keep the controls collapsed by tier, ship 4a alone first, and drop the calendar strip in 4b if the tab gets crowded.

---

## 5. Disk layout planner: Unraid vs ZFS vs RAID

**Review (ChatGPT): 85/100 — strong portfolio feature.** First ship capacity comparisons and clickable failure states with explicit vdev topology and parity constraints. Distinguish nominal capacity from usable estimates and degraded/emulated states from loss; do not equate failed-disk capacity with actual lost bytes. Defer ARC/dedup predictions and recovery procedures. Test mixed sizes, multiple vdevs, parity-only failures and worst-case mirror failures. The educational explainer belongs in LittleDumps. Maintenance: medium.

**Use case.** Before buying disks or rebuilding the NAS: "I have 2×4 TB, 1×8 TB and 2×12 TB. What do I get as an Unraid array with one or two parity disks, as a ZFS mirror, striped mirrors (RAID 10), RAIDZ1/2/3, or RAID 0? If disk 3 dies, what happens, how long is the rebuild, and what is at risk while it runs? How much RAM will ZFS want next to my VMs?"

**Current workaround.** Online RAID/RAIDZ capacity calculators (capacity only, usually no Unraid, no failure view), forum threads, and asking AI. Each answer covers one layout, and nothing lets you click a disk to fail it.

**What already exists.** VRAM (V) is the closest pattern: a memory budget with live controls. Nothing covers disks. The step-by-step recovery walkthrough is teaching rather than doing, so per DESIGN.md it belongs in a LittleDumps explorable that this tab links to.

**Layout (one screen).**
1. **Disks**: add disks by size (mixed sizes allowed), optionally marked SSD or HDD, and used space.
2. **Layout picker**, shown side by side or one at a time:
   - RAID 0 / ZFS stripe
   - Mirror (RAID 1, ZFS mirror)
   - Striped mirrors (RAID 10, ZFS mirror vdevs)
   - RAIDZ1 / RAIDZ2 / RAIDZ3, with vdev width
   - Unraid array with 0, 1 or 2 parity disks (each data disk keeps its own file system)
   - Unraid ZFS pool (same rules as ZFS above)
3. **Results per layout**: usable capacity, capacity wasted by mismatched sizes (ZFS vdevs use the smallest disk; Unraid parity must be at least as large as the largest data disk), failures tolerated (best and worst case for striped mirrors), relative read and write behaviour, how to grow later, and bit-rot protection (ZFS checksums and self-heals; the Unraid array detects mismatches at parity check but does not know which side is right).
4. **Failure simulator**: click disks to fail them. Each disk shows healthy, degraded, emulated, rebuilding or lost. The key contrast:
   - **Unraid array:** within the parity count, failed disks are emulated from parity. Beyond it, only the failed data disks' files are lost, and the other disks stay readable on their own.
   - **ZFS / RAID:** beyond a vdev's tolerance, the whole pool is lost, not just one disk's share.
   - Also show the **rebuild estimate** from a throughput slider. ZFS resilver works on allocated data, so it scales with used space. Unraid and classic RAID rebuild the whole disk, so it scales with disk size. Show the risk window: what one more failure during the rebuild would cost.
5. **RAM budget bar**: OS + services + VMs/containers + ZFS ARC + free.
   - ARC is a cache. It grows into free RAM and gives memory back under pressure, so "ZFS uses a lot of RAM" is mostly cache, not a requirement.
   - The default ARC ceiling has changed over time: half of RAM on older Linux OpenZFS, raised in later releases and in TrueNAS SCALE. Show it as a slider with the source's default noted, not a hard rule.
   - A separate, opt-in **dedup** estimate. Dedup is where RAM really matters, so show the formula (blocks × bytes per entry) and mark it as approximate.

**Constraints.** Browser-only, no dependencies. Capacity maths must state its assumptions: TB vs TiB, ZFS slop space and metadata overhead, and RAIDZ padding at small record sizes shown as an approximation. Rebuild times are estimates from your slider, never measured. Link each claim to vendor docs (OpenZFS, Unraid, TrueNAS) in an expandable reference section, and date it, since defaults like the ARC ceiling and features like RAIDZ expansion change between releases.

**Score.** A one-off decision for most people, which caps frequency. The failure simulator and Unraid-vs-ZFS side by side are what calculators lack.

| Criterion | Weight | Rating |
|---|---:|---:|
| Practical utility and frequency | 20% | 6 |
| Existing friction and abandonment | 25% | 6 |
| On-the-fly configurability advantage | 35% | 9 |
| Implementation simplicity | 15% | 7 |
| Reliability and reproducibility | 5% | 7 |
| **Total** | | **72.5** |

**Split.** LittleTools gets the planner (disks → layout → capacity, failure clicks, RAM bar). LittleDumps gets the explorable "What happens when a disk dies": an animated resilver vs parity rebuild, plus the recommended recovery order for each layout (stop writes, check backups first, replace the disk, resilver or rebuild, scrub or parity check, then verify).

---

## 6. Emoji and Unicode symbol picker

**Use case.** One-click copy of emoji, arrows, status marks, mathematical symbols and Unicode box-drawing characters for documentation, AI prompts, terminal output and UI mockups.

**Current workaround.** OS emoji panel (Windows + . or macOS Control + Command + Space), search engines, Emojipedia or asking AI. Native pickers are already good for emoji; LittleTools earns its place only by making technical symbols and combined copy/paste easier.

**What already exists.** Generate produces random values; Scratchpad provides notes and copy history. Neither is a searchable symbol palette.

**Controls.** Search by name or keyword, category chips, compact glyph grid; click to copy immediately using the shared copy helper. Include a small technical-symbol category: ✓ ✗ ⚠ → ↳ • ─ │ ┌ ┐ └ ┘. Optional compose strip for a sequence only if it adds value. Use accessible labels and native system glyphs; preserve complete Unicode sequences, including variation selectors and joined emoji.

**Constraints.** Static, local, versioned data with appropriate attribution; no API, image assets, account, Worker or emoji rendering engine. No exhaustive Unicode browser or permanent favorites system. Use existing copy history rather than a new history. Glyph appearance depends on the destination font and platform.

**Score (subjective, existing DESIGN.md weights):** utility 7/10; friction 5/10; configurability 4/10; simplicity 10/10; reliability 9/10. **60/100.**

**Counterfactual.** Native pickers may be faster for everyday emoji. If a technical-symbol palette adds little value, skip it. Very low operational and assumption risk; main costs are discoverability, catalog maintenance and clutter. Exception to the normal score threshold only if a compact extension is demonstrably cheap to own.

---

## 7. ASCII art and terminal text

**Use case.** Generate terminal banners, README headers, status indicators, separators and simple architecture diagrams for CLI demos, scripts, Markdown, logs, and AI prompts without image attachments.

**Current workaround.** FIGlet/Toilet, online text-art generators or hand-aligning characters. Asking AI for ASCII often requires fixing line breaks or alignment.

**What already exists.** Generate creates random text; Scratchpad edits Markdown and code fences. No dedicated text-art generator.

**Controls.** One text input, live monospace preview, a few banner styles (e.g. block, outline, compact), width/wrap option, and Copy. Include a tiny set of ready-to-copy frames, arrows, dividers, progress bars and status labels. Keep ASCII-only output (portable 7-bit characters) distinct from Unicode box drawing/block art (prettier but font and terminal width dependent). Optional editable plain-text output for quick adjustments. Copy through the existing shared history path; preserve spaces and newlines.

**Example (ASCII-only):**

```text
+----------+     +---------+     +--------+
|  Client  | --> | Gateway | --> |  API   |
+----------+     +---------+     +--------+

[########------]  57%
[OK] Connected   [!] Retry   [X] Failed
```

**Constraints.** Browser-only, deterministic, bounded input/output. Prefer a few small, permissively licensed bundled FIGlet-style fonts or simple templates; no remote font service, AI generation, image-to-ASCII conversion, terminal escape sequences or full diagram editor in the initial scope. Preview in monospace; verify copied bytes, whitespace, line widths, unsupported characters and mobile scrolling. Unicode display width may vary; do not claim universal alignment.

**Score (subjective, existing DESIGN.md weights):** utility 7/10; friction 7/10; configurability 8/10; simplicity 8/10; reliability 9/10. **76/100.**

**Counterfactual.** Existing CLI generators are excellent, but a local live preview and one-click copy remove installation and lookup friction. Low maintenance and abuse risk, especially for ASCII-only output. Prefer a compact mode over a new tab; abandon elaborate art editors and font catalogs unless repeated use justifies them.

---

## Adding an idea

Append a section with the same headings (use case, current workaround, what already exists, controls or layout, constraints, score) and add a row to the table at the top. Before implementing anything, follow AGENTS.md: feature branch and PR, docs and README updates, and the functional release gate.
