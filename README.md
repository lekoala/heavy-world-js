# Heavy World JS

Empirical JavaScript runtime and validation-cost laboratory inspired by [Heavy World](https://github.com/lekoala/heavy-world-experiment).

Heavy World JS is an independent research laboratory. Its objective is to discover transferable architectural principles across modern JavaScript runtimes and frameworks, including native Bun, Hono, Elysia and Node.js environments. It is not intended to drive the development of `kaly-js` or any other framework.

The laboratory does not try to prove that Bun is better than Node.js, or that ahead-of-time compilation is better than a JIT. It studies what changes when work moves between build time, startup time and steady-state execution.

## Evidence levels

The repository distinguishes three levels of evidence:

1. **Fundamental phenomenon isolation** — a small controlled probe establishes that a runtime or representation phenomenon exists inside a narrow validity perimeter.
2. **Cross-runtime and cross-framework transfer** — equivalent application behavior is measured across selected runtimes or frameworks to test whether the phenomenon survives implementation transfer.
3. **Real application transfer** — a production-shaped application measures whether the isolated phenomenon remains decision-relevant after module graphs, dependencies, framework behavior and application work are included.

A generalizable hypothesis is not demonstrated transferability. Transfer targets are selected according to the phenomenon under investigation; not every experiment needs to cover every framework. A finding that existing frameworks already handle a problem adequately is a successful research outcome.

## Experiments

### AOT runtime shift — level 1 feasibility

Bun 1.5 can compile TypeScript and JavaScript ahead of time into standalone executables. The upstream claims are plausible but not evidence for this repository: the probe compares the same workloads under:

- Node.js running a minified JavaScript bundle;
- Bun running the same minified JavaScript bundle;
- a Bun AOT standalone executable.

It measures:

- build time and artifact size;
- CLI process cold start, CPU and peak RSS;
- HTTP server time to first response and peak RSS;
- warm HTTP throughput, latency, CPU and peak RSS;
- exact output/response equivalence against independent expected results.

The probe uses three deliberately small workload shapes:

- a trusted type-stable producer;
- a guarded JSON boundary that validates fields but aggregates through unknown object shapes;
- a normalized JSON boundary that validates and copies items into typed objects before aggregation.

They produce the same summary, but they do not provide the same guarantees. That distinction is part of the experiment: TypeScript types and Bun AOT compilation can change runtime cost without making external input conform to the type contract.

The first implementation intentionally uses `node:http` in all runtimes. This is **level 1 evidence**: it isolates a fundamental runtime lifecycle effect more than a Bun-native server API would, but it does not demonstrate transfer to `Bun.serve()`, framework implementations or real applications. The probe is measurement infrastructure, not a proposal for another JavaScript framework.

### Runtime shift transfer — level 2 cross-framework evidence

The transfer probe compares equivalent `GET /empty` and `GET /summary` endpoints implemented with native `Bun.serve`, Hono and Elysia. Each implementation is measured under three Bun packaging modes:

- direct TypeScript execution;
- a minified bundled JavaScript artifact;
- a Bun AOT standalone executable.

All framework implementations are hosted through the same `Bun.serve` adapter and return the same `Response` bodies. This isolates framework dispatch and packaging transfer; it does not evaluate framework-specific features, Node adapters or production application shape.

### Type & Validation Economics T1 — level 1 contract evidence

The contract-equivalence probe establishes what several validation approaches actually guarantee before any performance comparison. It applies one strict order-payload contract to a 32-case positive/negative corpus and compares acceptance, returned values, input mutation, object-graph identity, freezing and diagnostics across:

- TypeScript annotations alone, as a deliberately unsafe control;
- TypeBox `Value.Check`;
- Zod strict schemas with exact optional keys;
- Valibot strict schemas with exact optional keys;
- ArkType schemas with undeclared-key rejection.

The probe deliberately performs no timing measurement. Cases are classified as JSON-representable or JavaScript-object-only because a divergence may be reachable at an internal object boundary but unreachable immediately after `JSON.parse()`. Its first result is semantic: similar acceptance behavior can hide different string-length semantics and copy-versus-original object-graph guarantees, and TypeScript types alone provide no runtime proof.

### Type & Validation Economics T2 — level 1 lifecycle evidence

The validation-lifecycle probe measures where validator work happens: schema preparation, typechecking, validator generation, bundling, process startup, first validation, warm validation, memory and artifact size. It compares representative TypeBox, Zod, Valibot, ArkType and Typia strategies under direct Bun TypeScript execution where supported, bundles and Bun application AOT compilation.

The probe explicitly separates validator precompilation from application AOT compilation. It also separates uninstrumented timing from sampled `bun:jsc` profiles and records Bun compiler-explain output as compiler-visible structure rather than a static call graph. Its central result is lifecycle-shaped: runtime compilation can amortize over repeated validations, while precompilation improves first-use/startup behavior and reduces compiler surface without guaranteeing faster warm execution.

### Compiler Provisioning Tax — level 1 tooling evidence

The compiler-provisioning probe examines the toolchain cost exposed by Typia's native `ttsc` transformer. It separates a truly cold dependency/module installation, reuse of a precompiled transformer plugin and incremental validator regeneration after a semantic interface edit.

The central question is not whether Typia is desirable; it is how much of the multi-gibibyte intermediate compiler cache is required in each environment, and which parts are construction or acceleration state rather than reusable artifacts. Manual cache transplantation is measured as cache-admission feasibility, not assumed to be a supported or secure distribution mechanism.


### Rendering Economics — level 1 feasibility evidence

The rendering probe isolates template composition, escaping, materialization and streaming without designing a rendering API. It compares byte-identical escaped HTML across concatenation, array joins, item partials, nested tagged templates and a lazy generator under Node.js and Bun, with a deliberately insecure trusted control.

Its central result is lifecycle-shaped: escaping cost is strongly input-shaped, concatenation is not universally worse than array joining, and streaming is primarily a first-byte/memory-lifetime trade rather than a throughput trick. The probe measures in-memory production only, not HTTP backpressure or real framework rendering.

### Developer Tooling Economics DT1 — runtime substitution evidence

The tooling probe compares the unmodified Stylelint CLI under Node.js, Bun JIT, a direct Bun bytecode executable and a Bun AOT executable on a pinned Actual CSS corpus, with the native Biome binary as a cross-language reference on a deliberately mapped rule subset.

Its central result is workload-shaped: Bun AOT removes most of the small-invocation startup cost and approaches interactive native-tool latency, but the native parallel implementation remains far ahead on project-scale workloads. The direct bytecode artifact is a negative admission result rather than a slower working cell, and external plugin loading changes both the performance and distribution boundary of the AOT executable.

DT3 then isolates implementation design with a same-algorithm CSS structural analyzer in idiomatic JavaScript, typed TypeScript, compiler-guided byte-oriented TypeScript and release Rust. Exact-output equality is contractualized before timing. The result is mixed: compiler-guided TypeScript reduces CPU or memory in several combinations but does not produce a stable wall-time victory; optimized Bun AOT remains behind the small Rust control in wall time, memory and executable size without becoming an order-of-magnitude comparison.

The DT3 factorial follow-up separates scanner representation from hash specialization across four TypeScript variants under Bun JIT and AOT. Its central result is methodological as well as performance-related: byte-oriented representation robustly reduces memory and is the clearest AOT representation effect, removing the hash-loop compiler warning has no stable cross-runtime wall-time win, and the structural hashing used to prove equivalence is itself a material share of the measured workload.

Development Loop Economics then changes scale: instead of asking which implementation is faster once built, it measures small functional evolutions of equivalent TypeScript and Rust analyzers. Its central result is lifecycle-shaped: direct TypeScript has the lowest measured edit-check-test wall time, Rust has the lowest runtime and memory cost, and Bun AOT is a distribution lane whose compile cost dominates a one-edit validation loop.

### Decision Workload — native baseline infrastructure

The decision workload establishes a small framework-independent order-management application as a common evidence support for dependency, architecture, development-loop, persistence and request-context experiments. The first implementation is a native Bun baseline using `Bun.serve`, `bun:sqlite`, manual validation, sessions, CSRF, HTML escaping and SQL transactions.

This is measurement infrastructure rather than a comparative result: it demonstrates local sufficiency of the native primitives for the narrow contract and records the structural/lifecycle baseline that later composed and framework variants must beat, match or legitimately reject.

### Public research pages

The `docs/` site is the public research surface for Heavy World JS. Generated experiment pages are produced from committed artifacts by `scripts/build-public-pages.mjs`; editorial overview, methodology and findings pages remain deliberately small. The site uses static HTML, CSS and Markdown only, with no server runtime or JavaScript framework.

```sh
make docs              # regenerate generated public research pages
make check-public-pages # verify freshness, required evidence and local links
```


## Commands

Requirements: Linux, Node.js 24+, Bun 1.5+, a C compiler for the small `wait4` measurement helper and `rustc` for the DT3 native reference.

```sh
bun install         # installs the pinned dependencies
make check          # type checks the TypeScript workload sources
make build          # builds the measurement helper, bundles and AOT executables
make bench-aot-ci   # small CI-sized probe plus structural assertions
make bench-aot      # larger local probe plus structural assertions
make bench-transfer-ci  # small CI-sized transfer probe plus assertions
make bench-transfer     # larger local transfer probe plus assertions
make bench-type-validation-t1  # semantic contract-equivalence probe plus assertions
make bench-type-validation-t2-ci # small CI-sized validation lifecycle probe
make bench-type-validation-t2  # full validation lifecycle probe
make bench-compiler-provisioning-ci # CI-sized compiler provisioning probe
make bench-compiler-provisioning  # full compiler provisioning probe, including cold install
make bench-rendering-ci     # CI-sized rendering economics probe
make bench-rendering        # full rendering economics probe
make bench-tooling-ci      # CI-sized developer tooling probe
make bench-tooling         # full developer tooling probe
make bench-aot-oriented-ci  # CI-sized DT3 AOT-oriented design probe
make bench-aot-oriented     # full DT3 AOT-oriented design probe
make bench-aot-factorial-ci # CI-sized DT3 factorial follow-up probe
make bench-aot-factorial    # full DT3 factorial follow-up probe
make bench-development-loop-ci # CI-sized development loop probe
make bench-development-loop    # full development loop probe
make test-decision-workload  # behavioral decision-workload contract
make bench-decision-workload-ci # CI-sized native decision-workload probe
make bench-decision-workload   # full native decision-workload probe
```

Raw probe artifacts are written under `benchmarks/results/`. The CI-sized artifact is intentionally not committed.

## Status

The repository currently contains level 1 feasibility/lifecycle evidence and level 2 cross-framework transfer evidence, not a complete JavaScript edition of Heavy World. See the current findings and validity perimeters for [AOT Runtime Shift](experiments/aot-runtime-shift/README.md), [Runtime Shift Transfer](experiments/runtime-shift-transfer/README.md), [Type & Validation Economics](experiments/type-validation-economics/README.md), [Compiler Provisioning Tax](experiments/compiler-provisioning-tax/README.md), [Rendering Economics](experiments/rendering-economics/README.md), [Developer Tooling Economics](experiments/developer-tooling-economics/README.md), [Development Loop Economics](experiments/development-loop-economics/README.md) and [Decision Workload](experiments/decision-workload/README.md).
