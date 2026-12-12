# Design philosophy: purposeful minimalism

Maximize utility while minimizing the user's cognitive effort. The interface should guide the user through the task in the order they naturally think about it. Prefer showing and doing over reading instructions.

## Core principles

- **Enrich the representation before expanding the interface.** Optimize total human perceptual and operational effort, not the number of visible elements or actions. Encode meaningful distinctions into existing surfaces (color, weight, spatial grouping, direct interaction) so important information is difficult to overlook. Every persistent control must earn its place through a distinct recurring user need; prefer useful defaults, contextual actions and progressive disclosure. Preserve accessibility, raw data fidelity and legibility; color alone must never carry essential meaning. Visual density is welcome when it reduces cognitive friction, not when it merely adds decoration.

- **Tools do; Dumps teach.** Keep standalone educational references and animated conceptual explainers in LittleDumps. LittleTools retains actionable diagnostic feedback and contextual links to those explanations, not separate reference-only tabs.

- **Convenience over comprehensiveness.** Optimize for time to useful result, like a disposable troubleshooting utility rather than a full professional suite. No install, registration or setup where avoidable; keep common paths short, preserve safety gates, and favor sensible limits over unnecessary complexity.

- **Purpose before presence.** Every visible element must help the user act, understand, orient, recover, or enjoy the experience. Remove redundant controls, repeated explanations and decorative chrome without a purpose. Preserve deliberate personality and delight.
- **Discovery before vocabulary.** When users may not know which capability solves their problem, show recognizable input-to-output examples and human goals before technical names. A longer, searchable visual directory can reduce cognitive effort more than a dense menu. Open a dedicated workspace with working sample data and preserve edits when returning to discovery.
- **Visual over verbal.** When a diagram, preview, color-coded representation, state indicator, interactive demonstration or direct manipulation communicates more clearly than prose, use it. Do not visualize merely for decoration. Keep necessary labels and meaningful units.
- **Interaction over instruction.** Design affordances so the next action is apparent. Prefer working controls, sensible defaults and live previews over paragraphs explaining what to do. Use short contextual help only when it adds value.
- **Progressive disclosure.** Start with the common workflow. Reveal advanced options, raw configuration, examples and explanations on demand. Do not force users through a tutorial or expose every capability simultaneously. Experts must still have a short path to advanced controls.
- **Follow the user's mental model.** Group and sequence controls by the user's goal and decision order, not internal implementation. Keep relevant inputs and their output together. Avoid making the user translate between screens.
- **One concept, one source of truth.** Reuse controls and data where appropriate. When offering both visual and raw editors, keep them synchronized and make draft versus applied state explicit. Do not repeat information unless repetition helps orientation or safety.
- **Consistent, legible technical UI.** Use the same patterns for copy, reset, edit, expand, save and errors across tools. Render JSON with syntax highlighting (including editable JSON, schemas, requests and responses), formatting and collapsible structures where useful. Preserve raw text, selection, copy and keyboard access.
- **Immediate, meaningful feedback.** Show progress, success, errors, empty states, pending changes and active selections at the point of interaction. Do not silently discard invalid input. Make actions reversible where practical; confirm destructive or irreversible changes, not every ordinary action.
- **Tactility and character where appropriate.** Apparatus and playful interfaces should feel physical and intentional: restrained motion, mechanical feedback, sound or haptics when useful. These are optional enhancements, not prerequisites. Diagnostic interfaces should prioritize precision, legibility and speed.
- **Accessible and responsive.** Use semantic controls, clear focus, keyboard navigation, adequate contrast, text or symbols alongside meaningful colors, touch-friendly targets and reduced-motion support. Do not hide essential functionality behind gestures, hover or unexplained icons.
- **Minimal complexity behind the UI as well.** Prefer simple, modular, dependable implementations with low maintenance and idle cost. Do not introduce dependencies, accounts or paid infrastructure without a clear need. Preserve existing security, privacy, limits and deployment boundaries.
- **Teach when asked, not by default.** Make real mechanics inspectable. Provide optional examples, raw protocol views, reproducible code and explanations for learning. The normal workflow should remain usable without reading a course.

## Friction-first utility design

LittleTools exists to make useful computational tasks worth doing when they otherwise would not be. Its primary competitor is the decision to not bother because effort exceeds perceived benefit, not merely Python, Excel, professional software or AI. Optimize for the shortest path from a problem to a usable result.

AI can generate and execute code for one-off tasks. LittleTools should win on immediate, on-the-fly configurability: change a ratio, seed, threshold, weight, capacity or constraint without another prompt or rebuilding the input. Prefer direct manipulation, visible results and easy export. Meaningful interactivity is an admission requirement for new computational tools: the user should be able to obtain a result and explore five meaningful variations faster than prompting AI. A static input-to-output calculator needs a separate compelling friction-reduction justification. Reliability, correctness, accessibility and security are mandatory regardless of their score. Prefer live visual feedback that communicates the effect of a control; every element must earn its place. Guide users with examples, contextual controls and sensible defaults rather than walls of instructions.

### Scoring proposed additions

Rate each criterion 0–10 (10 is best), multiply by its weight, and divide by 10 to obtain a score out of 100.

| Criterion | Weight | What to assess |
|---|---:|---|
| Practical utility and frequency | 20% | Concrete recurring technical or everyday problems, not novelty |
| Existing friction and abandonment | 25% | How often the task is skipped or done poorly because alternatives are inconvenient |
| On-the-fly configurability advantage | 35% | How much direct controls, live feedback and repeated use improve on AI prompting or scripts |
| Implementation simplicity and maintainability | 15% | Low coupling, few dependencies, bounded computation, low ongoing cost |
| Reliability and reproducibility | 5% | Validatable outputs, transparent assumptions, deterministic results or explicit seeds |

85–100: strong candidate; 75–84: consider; 65–74: only if trivial or complementary; below 65: generally avoid. Scores are judgment-based, not measured demand; state assumptions and concrete use cases. Compare against existing LittleTools capabilities before proposing a new tab. Recommend consolidation when it reduces friction.

### Hard scope limits

- Existing SQL, Endpoint Lab and VRAM tools establish the maximum acceptable interaction and implementation complexity; a high score cannot override this ceiling or security requirements.
- Prefer one screen: paste/import → configure → results → copy/export. Use roughly three to five primary controls where practical, with advanced options collapsed.
- Accept common structured formats where meaningful (CSV, TSV, JSON, spreadsheet clipboard, plain text); detect headers and types, allow column mapping, and surface invalid inputs rather than silently discarding them.
- Recalculate live for inexpensive operations; bound expensive computation and provide explicit run/cancel controls when needed. Distinguish exact, approximate and predictive results.
- Prefer browser-only, isolated modules, no new backend, accounts, paid services or persistence for data/algorithm utilities. Reuse existing parsers and export helpers where sensible; do not build a generalized workflow engine.
- Cover everyday decisions as well as technical data/ML tasks. Examples: reproducible 70/30 splits and sampling, weighted ranking, preference allocation, balanced groups, fuzzy matching, budget optimization and lightweight prediction/evaluation. These are candidates, not an approved implementation backlog.
- LittleTools executes useful operations; LittleDumps teaches their underlying concepts.

Before suggesting additions, provide the weighted score, a real use case, the current workaround (including doing nothing), the configurable controls, and the simplest implementation. Reject proposals that cannot meet the scope ceiling, regardless of score.

## Before shipping a UI change

1. Identify the user's primary task and shortest successful path.
2. Ask what each visible element does; remove or combine unnecessary duplication without deleting existing capabilities.
3. Put the most relevant controls and feedback together; collapse secondary material.
4. Replace avoidable prose with a clearer interaction or visualization, but retain essential safety and accessibility information.
5. Check the actual workflow, including mobile, keyboard, empty/loading/error/success states, invalid input and recovery. Verify color coding and raw-data fidelity when relevant.
6. Review dependencies and maintenance burden. Preserve existing polished interactions unless the requested change requires modifying them.

These are design rules, not permission to weaken security, accessibility or content policies. The goal is not the fewest possible words or buttons; it is the least effort needed to understand and accomplish the task.

## Evidence before claims

A tool is only useful if its actual result is usable. Accepted input limits must match the complete export path, including browser-specific capability and quota checks before processing. A simulated sink, test fixture or theoretical library maximum does not validate real downloads. Verify the advertised boundary and representative real files in the browsers claimed; verify contents independently, not just a success message. Narrow limits or disable unsupported paths rather than display a control that fails on normal use. Treat ROI scores as hypotheses, never proof of functionality.
