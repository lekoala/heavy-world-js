# Runtime shift transfer — native Bun, Hono and Elysia

Status: level 2 transfer evidence — cross-framework transfer in a controlled synthetic application — measured on one Linux x86_64 VM. This is not a framework benchmark, not a real-application measurement and not a framework design document.

## Question

Does the runtime-shift phenomenon isolated in the first probe survive transfer to native Bun HTTP execution and representative framework implementations when the same endpoint behavior is packaged as direct TypeScript, a bundle or an AOT executable?

A secondary question is whether the small framework implementations add enough measurable cost to matter in this controlled contract. A finding that existing frameworks already handle this problem adequately is a successful outcome.

## Compared contract

The compared application contract is deliberately narrow:

- `GET /empty` returns `{"kind":"empty-v1"}\n`;
- `GET /summary` recomputes the same deterministic order-summary JSON body as the first probe on every request.

Other methods, unknown paths, response headers beyond status/body correctness, framework-specific features and deployment conveniences are outside the compared contract. All implementations return equivalent `Response` objects and are hosted through `Bun.serve`; Hono and Elysia are therefore measured as framework dispatch layers, not through their own server adapters.

Pinned versions: Bun 1.5.0 (`1.5.0+9749a871a`), Hono 4.13.24, Elysia 1.4.32. Hono uses the established 4.x line rather than the very recent 5.x major; this is a controlled transfer target, not a latest-framework-version comparison.

## Cells and packaging modes

Each implementation is measured in three packaging modes:

- `direct-ts`: Bun executes the TypeScript source and resolves dependencies from `node_modules`;
- `bundle`: Bun executes the minified bundled JavaScript artifact;
- `aot`: the standalone executable produced by `bun compile --production`.

This creates nine cells: native Bun, Hono and Elysia crossed with the three packaging modes. Direct TypeScript and bundling are both JIT execution modes, but they differ in where dependency/module preparation happens.

The full profile uses 10 items for cold first-response measurements and 1,000 items per warm `/summary` response. Servers run with `NODE_ENV=production`. Cold results are medians over 7 rotating executions. Warm results are medians over 5 fresh-server repetitions. Each measured window uses 25,000 `/empty` requests or 5,000 `/summary` requests after endpoint-specific warmup, with 32 concurrent raw TCP keep-alive clients split across 4 Node.js client processes.

Raw evidence: [probe artifact](../../benchmarks/results/transfer-probe.json), [build artifact](../../benchmarks/results/transfer-build.json), and compiler explanation JSONL files under `benchmarks/results/`.

## Correctness controls

Measured facts:

- exactly one canonical cold `/summary` digest across all nine cells;
- exactly one canonical warm digest per endpoint in every cell;
- every digest matched the independently recomputed expected payload in `tests/assert-transfer-probe.mjs`;
- no transport errors, non-200 responses or within-cell response mismatches in the measured windows.

Equivalent output does not prove equivalent internal guarantees. In particular, this probe does not compare validation behavior, framework error semantics or dependency supply-chain guarantees.

## Build cost and artifact size

Build measurements are medians over 3 repeated local builds, with AOT build order rotated across repetitions. They are repeated warm-filesystem builds on one machine, not clean CI provisioning measurements. The compile phase timings are Bun's own report; wall time is measured externally. Raw per-repetition samples are in the build artifact.

| Build | external wall | Bun bundle/check/compile | output |
|---|---:|---:|---:|
| all three shared bundles | 25.4 ms | not reported separately | 1.4 KiB native, 21.7 KiB Hono, 374.0 KiB Elysia |
| native AOT | 357.2 ms | 90 / 107 / 159 ms | 68.2 MiB |
| Hono AOT | 555.8 ms | 57 / 78 / 403 ms | 72.6 MiB |
| Elysia AOT | 1187.4 ms | 87 / 299 / 770 ms | 78.9 MiB |

Measured interpretation: framework transfer increased artifact size and compiler analysis surface. Median external AOT wall time rose from 0.36 s native to 0.56 s for Hono and 1.19 s for Elysia; Elysia produced the largest executable. These are warm-filesystem build medians, not clean-checkout build guarantees.

The compiler explanation output is consistent with that dependency-surface interpretation, but it is not itself a runtime-performance proof:

- native: 6 reported causes and no dependency accesses;
- Hono: 263 causes, with 393 by-name dependency accesses in the summary counters;
- Elysia: 3,402 causes, with 6,501 by-name dependency accesses in the summary counters;

The Elysia explanation output begins with a TypeScript warning that optional dependency `supports-color` could not be resolved from `debug`. The compile still succeeded; the warning is preserved as evidence about the dependency surface rather than hidden.

## Cold HTTP execution

Median time from immediately before process spawn to the first complete `/summary` response over a fresh raw TCP connection. The cold workload uses only 10 items so process startup dominates.

| Cell | median first response | range | median RSS after first response |
|---|---:|---:|---:|
| native direct TS | 14.9 ms | 14.2–19.9 ms | 22.8 MiB |
| native bundle | 13.3 ms | 12.7–14.2 ms | 21.6 MiB |
| native AOT | 6.6 ms | 6.3–15.9 ms | 20.3 MiB |
| Hono direct TS | 19.0 ms | 18.3–26.1 ms | 27.0 MiB |
| Hono bundle | 17.6 ms | 15.5–21.3 ms | 22.9 MiB |
| Hono AOT | 8.6 ms | 8.2–9.6 ms | 24.6 MiB |
| Elysia direct TS | 47.7 ms | 42.7–55.2 ms | 35.1 MiB |
| Elysia bundle | 31.1 ms | 29.1–66.8 ms | 27.1 MiB |
| Elysia AOT | 11.0 ms | 10.6–11.9 ms | 31.1 MiB |

Measured facts:

- AOT reduced cold startup time within every implementation in this run.
- Bundling had little measured cold-start effect for the tiny native application, a modest effect for Hono and a clearer effect for Elysia.
- Framework dependency surface remained visible in cold memory and startup cost even after AOT compilation.

## Warm HTTP execution

Median throughput, median per-request latency, median server CPU per request and median peak RSS. Server utilization was around or above one core for many windows. The four-process client harness consumed multiple cores, especially for `/empty`; throughput is therefore a comparative harness-inclusive measurement, not a standalone framework-capacity measurement. Server CPU per request is the more direct cost measure here, while still excluding kernel/network work accounted to the clients.

| Implementation | Packaging | endpoint | throughput | latency | server CPU/request | peak RSS |
|---|---|---|---:|---:|---:|---:|
| native | direct TS | empty | 94,108 req/s | 0.219 ms | 0.0100 ms | 37.7 MiB |
| native | bundle | empty | 96,176 req/s | 0.225 ms | 0.0096 ms | 36.6 MiB |
| native | AOT | empty | 94,445 req/s | 0.232 ms | 0.0096 ms | 29.6 MiB |
| Hono | direct TS | empty | 85,901 req/s | 0.259 ms | 0.0116 ms | 45.5 MiB |
| Hono | bundle | empty | 88,786 req/s | 0.246 ms | 0.0112 ms | 42.7 MiB |
| Hono | AOT | empty | 89,617 req/s | 0.233 ms | 0.0100 ms | 33.7 MiB |
| Elysia | direct TS | empty | 89,888 req/s | 0.248 ms | 0.0116 ms | 51.2 MiB |
| Elysia | bundle | empty | 89,768 req/s | 0.263 ms | 0.0108 ms | 45.4 MiB |
| Elysia | AOT | empty | 78,909 req/s | 0.286 ms | 0.0120 ms | 40.0 MiB |
| native | direct TS | summary | 19,756 req/s | 1.401 ms | 0.0600 ms | 47.7 MiB |
| native | bundle | summary | 19,085 req/s | 1.472 ms | 0.0620 ms | 46.8 MiB |
| native | AOT | summary | 28,158 req/s | 0.961 ms | 0.0340 ms | 35.7 MiB |
| Hono | direct TS | summary | 18,001 req/s | 1.533 ms | 0.0680 ms | 53.3 MiB |
| Hono | bundle | summary | 18,360 req/s | 1.488 ms | 0.0660 ms | 50.0 MiB |
| Hono | AOT | summary | 26,139 req/s | 1.074 ms | 0.0380 ms | 40.2 MiB |
| Elysia | direct TS | summary | 16,670 req/s | 1.599 ms | 0.0720 ms | 58.8 MiB |
| Elysia | bundle | summary | 18,439 req/s | 1.569 ms | 0.0680 ms | 53.2 MiB |
| Elysia | AOT | summary | 24,326 req/s | 1.141 ms | 0.0380 ms | 44.9 MiB |

Measured facts:

- `/empty` throughput was broadly similar across implementations and packaging modes; median server CPU/request stayed in the 0.0096–0.012 ms range. This small controlled contract does not show a dramatic framework dispatch tax.
- `/summary` direct-TypeScript and bundled JIT results were close within each implementation. Packaging as a bundle did not materially change post-warmup execution cost here.
- In medians, `/summary` AOT had lower server CPU/request and higher throughput than both JIT modes within every implementation. Most individual repetitions point in the same direction, but native AOT has one repetition overlapping the JIT range; the medians are stronger evidence than any single repetition.
- `/empty` did not show the same consistent AOT throughput advantage. AOT should not be treated as universally faster once the per-request application work disappears.
- Hono and Elysia did not impose a dramatic additional cost in this narrow contract, although their measurable overhead was not zero. In several `/empty` cases their routing was as cheap as the small hand-written native dispatcher. This is evidence against designing a replacement router for performance reasons on this contract alone.

## Interpretation within the validity perimeter

1. **The startup runtime-shift result transfers.** AOT reduced cold startup within all three implementations, including framework implementations. This is now level 2 evidence for controlled native Bun/Hono/Elysia transfer, not merely an isolated `node:http` phenomenon.
2. **Warm execution remains workload-dependent.** AOT helped the allocation-heavy `/summary` workload across implementations, but did not consistently help `/empty`. Startup and steady-state behavior remain separate questions.
3. **Packaging cost moves earlier and grows with dependency/compiler surface.** Larger compiler-explanation counts and executables are structural facts; framework AOT builds also cost more in these repeated local builds. Whether that cost is acceptable depends on how often build cost is amortized over deployments, process starts and requests; this probe does not establish a break-even point.
4. **Direct TypeScript versus bundling is mostly a startup/deployment distinction here.** The two JIT modes were close in warm execution. This does not generalize to large dependency graphs or file-system-constrained deployments.
5. **Existing frameworks can already be adequate.** Hono and Elysia handled this narrow routing/response contract without a dramatic measured tax. That is a successful research outcome and argues against replacing them for performance on this evidence alone.

## Limitations and non-goals

- one Linux x86_64 VM, 8 vCPUs, kernel 6.8.0-1060-aws; all timings and throughput values are environment-dependent;
- Bun 1.5 AOT is experimental;
- the application contract is intentionally tiny and synthetic; it is not a real application module graph;
- only `GET /empty` and `GET /summary` are compared; headers, unknown paths, methods, validation, middleware, error behavior and framework features are outside the contract;
- all implementations are hosted through `Bun.serve`; Hono's Node adapter, Elysia's `.listen()` convenience path and runtime-specific server tuning are not measured;
- direct TypeScript resolves dependencies from `node_modules`, while bundle/AOT artifacts inline them; this is part of the packaging distinction but not a controlled dependency-installation comparison;
- throughput is harness-inclusive loopback behavior. The client harness consumes multiple cores for `/empty`; server CPU utilization near one core does not prove standalone server saturation;
- warmup is fixed and finite; post-warmup measurements do not prove that every JIT has reached an asymptotic optimization plateau;
- server CPU is whole-process CPU across all threads, so it can include runtime/JIT background work rather than only handler execution; it excludes kernel/network work accounted to client processes. `/proc` clock-tick granularity quantizes it to about 0.002 ms/request in 5,000-request `/summary` windows and 0.0004 ms/request in 25,000-request `/empty` windows;
- latency medians are approximate aggregates of per-client summaries, not exact merged latency distributions;
- build measurements are three-repetition warm-filesystem medians, not clean-checkout provisioning measurements;
- no conclusion is drawn for Express, Fastify, Hono or Elysia feature-rich applications, Node.js execution of the frameworks, production deployment packaging or framework API design.

## Smallest justified follow-ups

1. guarantee propagation under repeated downstream consumption, to investigate whether normalization costs can be amortized;
2. wrong-runtime-type fallback behavior, separated from explicit validation failure;
3. real application transfer, with `compose-panel` as one possible candidate rather than a privileged target;
4. Rendering Economics feasibility as a separate experiment: composition, escaping, materialization and streaming.

The evidence does not justify building another router or framework abstraction.
