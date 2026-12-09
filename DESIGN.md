# Design philosophy: purposeful minimalism

Maximize utility while minimizing the user's cognitive effort. The interface should guide the user through the task in the order they naturally think about it. Prefer showing and doing over reading instructions.

## Core principles

- **Tools do; Dumps teach.** Keep standalone educational references and animated conceptual explainers in LittleDumps. LittleTools retains actionable diagnostic feedback and contextual links to those explanations, not separate reference-only tabs.

- **Convenience over comprehensiveness.** Optimize for time to useful result, like a disposable troubleshooting utility rather than a full professional suite. No install, registration or setup where avoidable; keep common paths short, preserve safety gates, and favor sensible limits over unnecessary complexity.

- **Purpose before presence.** Every visible element must help the user act, understand, orient, recover, or enjoy the experience. Remove redundant controls, repeated explanations and decorative chrome without a purpose. Preserve deliberate personality and delight.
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

## Before shipping a UI change

1. Identify the user's primary task and shortest successful path.
2. Ask what each visible element does; remove or combine unnecessary duplication without deleting existing capabilities.
3. Put the most relevant controls and feedback together; collapse secondary material.
4. Replace avoidable prose with a clearer interaction or visualization, but retain essential safety and accessibility information.
5. Check the actual workflow, including mobile, keyboard, empty/loading/error/success states, invalid input and recovery. Verify color coding and raw-data fidelity when relevant.
6. Review dependencies and maintenance burden. Preserve existing polished interactions unless the requested change requires modifying them.

These are design rules, not permission to weaken security, accessibility or content policies. The goal is not the fewest possible words or buttons; it is the least effort needed to understand and accomplish the task.
