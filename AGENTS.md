# AGENTS.md — Heavy World JS

Heavy World JS is an empirical JavaScript runtime and tooling laboratory. It applies the Heavy World method to the JavaScript ecosystem: measure what work is eliminated, moved or added by architectural and runtime choices, without assuming that one runtime or framework should win.

## Method

- Separate measured facts from upstream claims, extrapolations and interpretations.
- Keep canonical output or externally visible behavior equivalent across compared cells. Equivalent output does not by itself prove identical internal guarantees.
- Record structural counters first; treat timings, memory and throughput as environment-dependent measurements.
- Pin the tool versions used for published results. Raw JSON artifacts, dependency revisions, runtime versions, platform and probe profile are part of the evidence.
- Preserve negative controls, counterexamples and inconclusive results.
- State the validity perimeter of every conclusion: workload, input shape, dependency set, build mode, runtime version and platform.
- Do not design artificial scenarios to make a particular runtime, bundler or framework win.
- Prefer small executable probes with explicit hypotheses over broad exploratory benchmark matrices.
- Do not introduce upstream APIs or dependency policies merely to make an experiment easier.
- Write public documentation, commits and PRs in English.

## Current scope

The first probe is deliberately narrow: compare the same small workloads under Node.js, Bun running the same JavaScript bundle, and a Bun 1.5 AOT executable. It studies cold start, warm throughput, CPU and memory cost, build cost, artifact size and output equivalence. It does not yet evaluate Bun-native HTTP APIs, framework migration, `bun test`, dynamic dependencies or production deployment packaging.
