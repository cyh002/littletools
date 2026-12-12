# Working on LittleTools

Read [README.md](README.md) for the maintenance contract, testing, deployment and security requirements. Read [DESIGN.md](DESIGN.md) before any UI or interaction change.

Troubleshooting first, learning examples on demand, raw protocol access available, color-coded JSON throughout. Preserve existing isolated Worker boundaries, quotas, privacy, CSP and credentials. Do not loosen safety constraints or upgrade plans without review. Start from current main, use a feature branch and PR, run relevant checks and verify deployment when possible.

For every changed user workflow, capability, limit or deployment step, update the relevant public guide in `public/docs/index.html`, the root README and Worker-specific documentation in the same PR. Check that every tool tab has a documentation section and deployment smoke-test entry. Keep the documented workflow consistent with the actual controls; put advanced explanations in expandable reference sections.

Enrich the representation before expanding the interface: make important information hard to overlook, use existing surfaces for meaningful visual encoding, and require every persistent control to earn its place. Optimize total human effort, not control count.

For any proposed tool or feature addition, apply the friction-first weighted scoring rubric and hard complexity ceiling in DESIGN.md. Compare existing tools first; include the score, concrete use case, current workaround or abandonment, interactive controls and minimal implementation. A high score does not authorize implementation or override security and maintenance constraints.

## Interaction design release gate

Before merging, inspect the actual primary workflow at phone and desktop widths, not merely whether it fits. Do not hide frequent actions inside long native dropdowns to make the screen look sparse. Prefer directly recognizable compact controls, examples as labels, and grouped actions; disclose genuinely secondary operations only. Compare the number of taps, scanning effort, and feedback visibility against the prior design. A control must earn its place, but hiding a needed control also has a cost.

## Functional release gate

Do not claim a capability, size, compatibility or ROI based on implementation alone. Exercise the entire visible workflow in real supported browsers with real inputs and verify downloaded bytes or independently opened artifacts. Test the maximum advertised size, actual browser downloads and error recovery; mocked destinations and unit tests are not evidence of end-to-end support. If a workflow cannot be verified, remove/disable it or narrow the claim before merge. Report exactly which browsers, sizes, operations and deployment were verified, and what remains untested. Never silently widen an existing limit or promise a theoretical maximum. For fixes, audit adjacent workflows sharing the same code. Do not ship new features ahead of broken core workflows.
