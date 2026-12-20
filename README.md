# Heavy World JS

*Software is more than its execution time.*

Heavy World JS is an empirical research project investigating the economics of JavaScript software architecture: runtime, representation, guarantees, development and distribution.

The project does not try to prove that Bun is better than Node.js, TypeScript better than Rust, or one framework better than another. It studies where work happens, how often it repeats, what it guarantees and what it costs to change or distribute.

**Research website:** [Explore the findings](https://lekoala.github.io/heavy-world-js/)

## Key findings

Cross-cutting observations supported so far:

| Observation | Short conclusion | Evidence |
|---|---|---|
| Costs move across lifecycle phases | Runtime savings can introduce preparation, provisioning and distribution costs; earlier work must be amortized. | [Findings](https://lekoala.github.io/heavy-world-js/findings.html#costs-move-across-lifecycle-phases) |
| Representation matters | Data layout can matter more than compiler-guided rewrites, especially for memory. | [Findings](https://lekoala.github.io/heavy-world-js/findings.html#representation-matters) |
| Guarantees are not free | Validation, escaping and equivalence checking shape the workload itself. | [Findings](https://lekoala.github.io/heavy-world-js/findings.html#guarantees-are-not-free) |
| Distribution is part of the design | A fast executable can still be expensive to provision, compile, install or distribute. | [Findings](https://lekoala.github.io/heavy-world-js/findings.html#distribution-is-part-of-the-design) |
| Development and production have different optima | The fastest feedback loop and the fastest execution lane can be different choices. | [Findings](https://lekoala.github.io/heavy-world-js/findings.html#development-and-production-have-different-optima) |
| Compiler guidance is not a performance budget | Compiler diagnostics identify opportunities to test, not guaranteed savings. | [Findings](https://lekoala.github.io/heavy-world-js/findings.html#compiler-guidance-is-not-a-performance-budget) |
| Dependencies have adoption boundaries | A dedicated dependency is not automatically profitable at small fixed application scale. | [Findings](https://lekoala.github.io/heavy-world-js/findings.html#dependencies-have-adoption-boundaries) |

These are observations inside explicit validity perimeters, not universal laws.

## Research programmes

| Programme | Concrete subjects | Current maturity |
|---|---|---|
| [AOT Runtime Shift](experiments/aot-runtime-shift/README.md) | Node.js 24, Bun 1.5 bundles and standalone executables | Controlled evidence · isolation |
| [Runtime Shift Transfer](experiments/runtime-shift-transfer/README.md) | Native `Bun.serve`, Hono and Elysia under direct, bundled and AOT execution | Transfer evidence · framework boundary |
| [Type & Validation Economics](experiments/type-validation-economics/README.md) | TypeBox, Zod, Valibot, ArkType, Typia and TypeScript controls | Controlled evidence · contract lifecycle |
| [Compiler Provisioning Tax](experiments/compiler-provisioning-tax/README.md) | Typia, `ttsc`, TypeScript-Go and isolated cache layers | Feasibility |
| [Rendering Economics](experiments/rendering-economics/README.md) | String, array, tagged-template and generator rendering under Node.js and Bun | Controlled evidence · isolated mechanics |
| [Development Loop Economics](experiments/development-loop-economics/README.md) | Equivalent analyzer evolution in TypeScript/Bun and release Rust | Feasibility |
| [Dependency Economics](experiments/decision-workload/README.md) | The same order-management contract across framework composition, isolated marginal dependencies, controlled evolutions and validation scaling | Controlled evidence · application-shaped contract |

## Research principles

- **Equivalent contracts before comparison.** Performance is compared only after externally visible behavior and guarantee differences are explicit.
- **Reproducible measurements.** Runtime versions, dependency revisions, workload shape, platform and raw artifacts are part of the evidence.
- **Explicit limitations.** Validity perimeters are part of the result; a conclusion is not transferable by default.
- **Negative results matter.** Failed admission, unstable optimization, inconclusive interactions and missing transfer are preserved.
- **No framework advocacy.** Heavy World JS is independent research and is not intended to drive `kaly-js` or any other framework. Framework adequacy is a successful outcome.

## Evidence maturity

| Status | Meaning |
|---|---|
| Feasibility | The protocol is executable and produces observations. |
| Controlled evidence | The main variables are isolated under an explicit correctness contract. |
| Transfer evidence | The result is confronted with representative runtime or framework boundaries. |
| Application evidence | The result remains decision-relevant in a realistic application shape. |

A negative result can be mature. A spectacular number can remain exploratory.

## Reproduce the experiments

Requirements: Linux, Node.js 24+, Bun 1.5+, a C compiler and `rustc` for the Rust references.

```sh
bun install
make check
make ci
```

Useful documentation:

- [Public research overview](docs/overview.md)
- [Evidence methodology](docs/methodology.md)
- [Findings synthesis](docs/findings.md)
- [Detailed reproduction commands](docs/reproduction.md)

Raw artifacts live under `benchmarks/results/`; detailed reports live under `experiments/`; generated public pages live under `docs/`.

## Status

The repository contains controlled isolation evidence, some framework-transfer evidence and feasibility probes. It does not yet contain evidence from production-real applications for these conclusions. D3 has produced first Evolution Economics evidence with independent controlled patches. D4 has started dependency scaling with validation economics; the next major direction is routing, rendering and persistence scaling, followed by cumulative evolution and composed dependency interaction.
