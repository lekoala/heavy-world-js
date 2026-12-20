# Heavy World JS overview

Heavy World JS is an empirical research project investigating the economics of JavaScript software architecture: runtime, representation, guarantees, development and distribution.

Its central question is not whether Bun, Node.js, Hono, Elysia, Rust or a validator library is universally best. It is:

**Where, when, how often and under which guarantees should work be performed?**

The laboratory studies what happens when work moves between provisioning, build time, startup, first use, steady-state execution, development feedback and distribution. A cost can be removed, repeated, displaced, hidden inside a toolchain or merely moved to a different consumer.

## What the project has learned so far

The strongest cross-cutting observations are consolidated in the [findings index](findings.md):

1. Costs move across lifecycle phases.
2. Representation can matter more than compiler-guided rewrites.
3. Guarantees are workload, not free annotations.
4. Distribution and provisioning are part of architecture.
5. Development feedback and production execution can have different optima.
6. Compiler guidance is evidence to test, not a performance budget.
7. Dependencies have adoption boundaries rather than automatic profitability.

These are observations with explicit perimeters, not universal laws.

## Research programmes

| Programme | Concrete subjects | Current maturity |
|---|---|---|
| [AOT Runtime Shift](research/aot-runtime-shift.html) | Node.js 24, Bun 1.5 bundles and standalone executables | Controlled evidence · isolation |
| [Runtime Shift Transfer](research/runtime-shift-transfer.html) | Native `Bun.serve`, Hono and Elysia under direct, bundled and AOT execution | Transfer evidence · framework boundary |
| [Type & Validation Economics](research/type-validation-economics.html) | TypeBox, Zod, Valibot, ArkType, Typia and TypeScript controls | Controlled evidence · contract lifecycle |
| [Compiler Provisioning Tax](research/compiler-provisioning-tax.html) | Typia, `ttsc`, TypeScript-Go and isolated cache layers | Feasibility |
| [Rendering Economics](research/rendering-economics.html) | String, array, tagged-template and generator rendering under Node.js and Bun | Controlled evidence · isolated mechanics |
| [Developer Tooling Economics](research/developer-tooling-economics.html) | Stylelint, Biome, TypeScript, Rust, Bun JIT/AOT and the pinned Actual CSS corpus | Controlled evidence |
| [Development Loop Economics](research/development-loop-economics.html) | Equivalent analyzer evolution in TypeScript/Bun and release Rust | Feasibility |
| [Dependency Economics](research/dependency-economics.html) | The same order-management Decision Workload across framework composition, isolated marginal dependencies, controlled evolutions and validation scaling | Controlled evidence · application-shaped contract |

## Research posture

- Measure before designing abstractions.
- Preserve negative controls and counterexamples.
- Separate correctness, lifecycle placement, throughput, memory, provisioning, feedback-loop and distribution costs.
- Treat framework adequacy as a successful research outcome.
- Do not use the laboratory as a vehicle for `kaly-js` or any other framework.

## Current direction

D4 has started Dependency Scaling Economics with validation: compact schema declarations scale better than competent manual validation, while valid-input cost, diagnostic cost, cold initialization and dependency footprint pull in different directions. The next major research direction is to extend the same scaling method to routing, rendering and persistence, followed by cumulative evolution and composed dependency interaction. The second phase of Development Loop Economics remains relevant but is not the immediate priority.

## Relationship to Heavy World Experiment

[Heavy World Experiment](https://lekoala.github.io/heavy-world-experiment/) studies related architectural costs in PHP through fixtures, transactions, representation, coordination, guarantees and validation. Heavy World JS reuses the research discipline, not the PHP implementation. The long-term goal is a shared scientific vocabulary for architectural cost, independent of language.
