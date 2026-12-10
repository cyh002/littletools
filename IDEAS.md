# Ideas

A parking lot for possible additions. Nothing here is approved or scheduled. Each idea follows the proposal format in [DESIGN.md](DESIGN.md#scoring-proposed-additions): weighted score, use case, current workaround, controls and the simplest implementation. Scores are judgment calls, not measured demand.

| # | Idea | Where it goes | Score | Verdict |
|---|---|---|---:|---|
| 1 | [Secret and identifier patterns in Regex](#1-secret-and-identifier-patterns-in-regex) | Regex (2), existing **Start from** menu | 74.5 | Consider; small extension, no new tab |
| 2 | [Text cleaner and word frequency](#2-text-cleaner-and-word-frequency) | New tab (suggested key `W`) | 77 | Consider |
| 3 | [Colour picker and palette library](#3-colour-picker-and-palette-library) | New tab (suggested key `K`) | 67.5 | Only if kept small |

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

**Current workaround.** wordcounter.net or convertcase.net (ad-heavy, one transform at a time), find-and-replace in an editor, or asking an AI and checking whether it changed other words too. Filler-word review is usually not done at all.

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

## Adding an idea

Append a section with the same headings (use case, current workaround, what already exists, controls or layout, constraints, score) and add a row to the table at the top. Before implementing anything, follow AGENTS.md: feature branch and PR, docs and README updates, and the functional release gate.
