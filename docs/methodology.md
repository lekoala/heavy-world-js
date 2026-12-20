# Methodology

Heavy World JS measures the economics of software architecture: where work happens, how often it repeats, what it guarantees and what it costs to develop or distribute. The laboratory does not assume that a runtime, compiler mode, framework or language should win.

## Evidence maturity

Maturity describes how much uncertainty has been removed, not how attractive a result is.

| Status | Meaning | Required caution |
|---|---|---|
| Feasibility | The protocol is executable and produces observations. | Causal isolation, repetition or representativeness may still be weak. |
| Controlled evidence | The main variables are isolated under an explicit correctness contract. | Do not transfer the result beyond the stated workload and environment. |
| Transfer evidence | The result is confronted with representative runtime or framework boundaries. | Do not assume every framework, dependency graph or application preserves it. |
| Application evidence | The result remains decision-relevant in a realistic application shape. | Still read the application contract, deployment environment and dependency set. |

Controlled evidence often corresponds to isolation-level research. Transfer evidence corresponds to cross-runtime or cross-framework research. Application evidence is stronger for decisions, but not automatically more important: a controlled negative result can rule out a bad hypothesis earlier and more cheaply.

## Publication contract for experiment pages

Each research page should make these sections explicit:

1. **Research question** — what uncertainty motivates the measurement.
2. **Concrete subject** — the technologies and versions actually measured.
3. **Experimental design** — how the phenomenon is isolated.
4. **Correctness contract** — what must remain equivalent before costs are compared.
5. **Evidence** — measured results, with raw artifact links.
6. **Findings** — what the evidence supports inside its perimeter.
7. **Validity perimeter** — environment, workload shape, versions and excluded transfer.
8. **Counterexamples** — results that nuance or contradict the simple hypothesis.
9. **Reproduction** — commands and artifact identity.
10. **Next questions** — uncertainties that remain open.

## Editorial rule

**Generalize the questions, particularize the evidence.**

Every experiment page should distinguish:

| Element | Editorial role |
|---|---|
| Title | The general phenomenon under study. |
| Subtitle | The concrete technologies actually measured. |
| Introduction | The problem those technologies attempt to solve. |
| Results | What was measured in this exact toolchain and environment. |
| Conclusion | What may be transferable, and what remains specific to the measured versions and perimeter. |

Independence does not require anonymity. Naming and linking the measured projects makes the evidence more precise, easier to audit and easier for upstream maintainers to discuss.

## Measurement rules

- Canonical correctness verdicts are checked outside performance aggregation; guarantee work needed to produce comparable evidence must be explicitly included or attributed.
- Structural evidence and timing evidence are distinct.
- Compiler explanations, static structure, runtime profiles and measured cost are distinct evidence dimensions.
- Compiler diagnostics are not performance budgets.
- A median is not a distribution; allocation, compilation and GC tails must remain visible when relevant.
- Cache size, network-transfer size, disk blocks and logical file bytes are not interchangeable.
- A feasibility result is not proof of official upstream support, supply-chain trust or portability.
- A finding that existing frameworks already handle a problem adequately is a successful outcome.
- Human productivity claims require a controlled human protocol; patch size and machine loop time are not developer-time measurements.

## Artifact-backed publication

Generated research pages are produced from committed JSON artifacts by `scripts/build-public-pages.mjs`. Editorial synthesis may interpret those artifacts, but new numbers must not be copied manually without an artifact source. Generated pages must remain reproducible with:

```sh
make docs
make check-public-pages
```
