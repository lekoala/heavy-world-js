# Heavy World JS overview

Heavy World JS is an empirical JavaScript research laboratory. Its central question is not whether Bun, Node.js, Hono, Elysia or a validator library is universally best. It is:

**Where, when, how often and under which guarantees should work be performed?**

The laboratory studies what happens when JavaScript work moves between provisioning, build time, startup, first use and steady-state execution. A cost can be removed, repeated, displaced, hidden inside a toolchain or merely moved to a different consumer. Heavy World JS tries to make that movement explicit.

## Research posture

- Measure before designing abstractions.
- Preserve negative controls and counterexamples.
- Separate correctness, lifecycle placement, throughput, memory, provisioning and distribution costs.
- Treat framework adequacy as a successful research outcome.
- Do not use the laboratory as a vehicle for kaly-js or any other framework.

## Current axes

| Axis | Current question | Evidence status |
|---|---|---|
| [AOT Runtime Shift](research/aot-runtime-shift.html) | Where does execution work move under Bun AOT? | Level 1 feasibility |
| [Runtime Shift Transfer](research/runtime-shift-transfer.html) | Does the effect survive framework boundaries? | Level 2 transfer |
| [Type & Validation Economics](research/type-validation-economics.html) | What do runtime validation guarantees cost? | Level 1 measured |
| [Compiler Provisioning Tax](research/compiler-provisioning-tax.html) | What does toolchain manufacturing cost? | Level 1 probe |
| [Rendering Economics](research/rendering-economics.html) | Where should representation work happen? | Level 1 feasibility |
| [Developer Tooling Economics](research/developer-tooling-economics.html) | When do runtime substitution and implementation design change CLI cost? | Level 1 measured |

## Relationship to Heavy World Experiment

[Heavy World Experiment](https://lekoala.github.io/heavy-world-experiment/) studies the same underlying question in PHP through fixtures, transactions, representation, coordination, guarantees and validation. Heavy World JS reuses the research discipline, not the PHP implementation. The interesting convergence is architectural rather than a PHP-versus-JavaScript comparison.
