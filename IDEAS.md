# Ideas

A parking lot for possible additions. Nothing here is approved or scheduled. Each idea follows the proposal format in [DESIGN.md](DESIGN.md#scoring-proposed-additions): weighted score, use case, current workaround, controls and the simplest implementation. Scores are judgment calls, not measured demand.

| # | Idea | Where it goes | Score | Verdict |
|---|---|---|---:|---|
| 1 | [Secret and identifier patterns in Regex](#1-secret-and-identifier-patterns-in-regex) | Regex (2), existing **Start from** menu | 74.5 | Consider; small extension, no new tab |
| 2 | [Text cleaner and word frequency](#2-text-cleaner-and-word-frequency) | New tab (suggested key `W`) | 77 | Consider |
| 3 | [Colour picker and palette library](#3-colour-picker-and-palette-library) | New tab (suggested key `K`) | 67.5 | Only if kept small |
| 4a | [Backup schedule timeline](#4a-backup-schedule-timeline) | Cron (N), new **Timeline** mode | 76 | Consider |
| 4b | [Retention and storage growth](#4b-retention-and-storage-growth) | Cron (N), **Retention** section below the timeline | 74 | Consider; build after 4a |

---

## 1. Secret and identifier patterns in Regex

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

## Adding an idea

Append a section with the same headings (use case, current workaround, what already exists, controls or layout, constraints, score) and add a row to the table at the top. Before implementing anything, follow AGENTS.md: feature branch and PR, docs and README updates, and the functional release gate.
