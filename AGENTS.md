# AGENTS.md — Heavy World JS

Heavy World JS is an independent empirical JavaScript runtime and tooling laboratory. It applies the Heavy World method to the JavaScript ecosystem: measure what work is eliminated, moved or added by architectural and runtime choices, without assuming that one runtime or framework should win.

Its objective is to discover transferable architectural principles across modern JavaScript runtimes and frameworks, including native Bun, Hono, Elysia and Node.js environments. It is not intended to drive the development of `kaly-js` or any other framework.

## Method

- Separate measured facts from upstream claims, extrapolations and interpretations.
- Keep canonical output or externally visible behavior equivalent across compared cells. Equivalent output does not by itself prove identical internal guarantees.
- Record structural counters first; treat timings, memory and throughput as environment-dependent measurements.
- Pin the tool versions used for published results. Raw JSON artifacts, dependency revisions, runtime versions, platform and probe profile are part of the evidence.
- Preserve negative controls, counterexamples and inconclusive results.
- State the validity perimeter of every conclusion: workload, input shape, dependency set, build mode, runtime version and platform.
- Do not design artificial scenarios to make a particular runtime, bundler or framework win.
- Classify evidence maturity as feasibility, controlled evidence, transfer evidence or application evidence. Maturity describes how much uncertainty has been removed, not the magnitude or attractiveness of a result; a negative result can be mature.
- Distinguish generalizable hypotheses from demonstrated transferability. Select transfer targets according to the phenomenon under investigation; do not require every experiment to cover every framework.
- Treat a finding that existing frameworks already handle a problem adequately as a successful research outcome.
- Prefer small executable probes with explicit hypotheses over broad exploratory benchmark matrices.
- Do not introduce upstream APIs or dependency policies merely to make an experiment easier.
- Write public documentation, commits and PRs in English.

## Current scope

The first probe is deliberately narrow level 1 evidence: compare the same small workloads under Node.js, Bun running the same JavaScript bundle, and a Bun 1.5 AOT executable. It studies cold start, warm throughput, CPU and memory cost, build cost, artifact size and output equivalence.

The transfer probe is level 2 evidence: compare equivalent native Bun, Hono and Elysia endpoints under Bun direct TypeScript execution, bundled execution and Bun AOT compilation. It keeps the compared contract intentionally small and does not evaluate framework-specific features, Node framework adapters, real application module graphs, `bun test`, dynamic dependencies or production deployment packaging.

Type & Validation Economics begins with T1 contract equivalence. Acceptance, returned values, object identity, mutation behavior and diagnostics must be documented before validator performance is compared. TypeScript annotations are a deliberately unsafe control, not runtime proof. T2 measures validation lifecycle costs while keeping semantic classes explicit. Validator precompilation, application bundling and Bun application AOT are distinct movements of work and must not be conflated. Static structure/call-graph evidence, compiler explanations and runtime CPU profiles are also distinct evidence dimensions; observation cost and visibility limits must be stated rather than assuming that a profiler or graph explains the measured cost.

Compiler Provisioning Tax is a separate Dependency Economics probe. Distinguish plugin/cache layers precisely: package installation, Go module download, Go intermediate object cache, reusable plugin executable and incremental validator generation. Cache transplantation may establish local admission feasibility, but must not be presented as an official, secure or portable distribution mechanism without separate evidence.

Rendering Economics must separate composition shape, escaping guarantees, materialization strategy and streaming lifecycle. Trusted/unescaped controls are never semantically equivalent when input requires escaping. Producer-side first-byte evidence must not be presented as HTTP time-to-first-byte, streaming throughput, memory superiority or real framework transfer without separate measurements.

Developer Tooling Economics must separate runtime substitution, cross-language implementation differences, AOT-oriented design, extensibility and distribution economics. A compiled artifact that builds but cannot execute the tool is a negative admission result, never a slow measurement cell. Cross-tool comparisons must not imply equivalent lint coverage, fixes or diagnostic quality unless that equivalence is separately contractualized; default CLI parallelism is part of tool economics but must not be described as isolated language performance.

Dependency Economics uses the Decision Workload to compare HTTP/application composition while sharing the application contract, domain behavior, rendering strategy and SQLite persistence. Canonical validation diagnostics and input-shape normalization are product-contract behavior when fixed by the workload; do not move them into whichever framework makes a variant look smaller. Hidden framework-supplied concepts, dependency closure, correctness glue, lifecycle placement and evolution/feedback costs must remain separate evidence dimensions. D1 is a dependency-boundary experiment, not a framework ranking.

Public research pages must distinguish editorial synthesis from generated artifact-backed evidence. Generalize the research questions, particularize the evidence: name the concrete technologies measured, link them when useful, and separate transferable hypotheses from version-specific results. Regenerate `docs/` with `make docs` after changing experiment artifacts or `scripts/build-public-pages.mjs`; do not duplicate new numeric results manually without an artifact source. Rendering or other active research must remain marked as in progress until its evidence and report are merged.
