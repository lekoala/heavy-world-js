# AOT runtime shift — feasibility probe

Status: level 1 feasibility evidence — fundamental phenomenon isolation — measured on one Linux x86_64 VM. This is not a general Bun versus Node.js benchmark and not a design document for a JavaScript framework.

## Question

What work does Bun 1.5 AOT compilation move or eliminate, what work remains at runtime, and how does that depend on the shape of the data crossing the application boundary?

The probe also tests a narrower guarantee-propagation question: once JSON input has been validated, does copying it into typed objects change the cost enough to justify that additional representation work?

## Compared cells

- `node-bundle`: Node.js 24.11.1 executes the shared minified bundle.
- `bun-jit-bundle`: Bun 1.5.0 (`1.5.0+9749a871a`) executes the same shared minified bundle.
- `bun-aot`: standalone executables produced by `bun compile --production` from the TypeScript entrypoints.

The shared bundle is built with `bun build --target node --minify`. All HTTP cells use the same `node:http` server. `Bun.serve()` is intentionally outside this probe.

This classification matters: the probe can generate generalizable hypotheses about native Bun, framework and application transfer, but it does not demonstrate that transferability. Cross-runtime/framework transfer would be level 2 evidence; production-shaped application transfer would be level 3 evidence.

## Workloads and guarantees

| Workload | Input position | Runtime guarantee tested |
|---|---|---|
| `typed` | trusted internal producer | type-stable object construction and integer aggregation; no external-input guarantee |
| `dynamic` | serialized JSON boundary | validates fields, then aggregates through unknown/record object shapes |
| `normalized` | serialized JSON boundary | performs the same validation, copies items into typed objects, then aggregates typed objects |

All three produce the same summary for valid input, but canonical equality does not mean that the implementations provide the same guarantee. The typed workload is a trusted-producer best case; it is not a safe external-input implementation.

The full profile uses 100,000 items for CLI processes, 10 items for cold HTTP first-response measurements, and 20,000 items per warm HTTP response. Warm HTTP results are medians over 5 fresh-server repetitions of 600 measured requests after 150 warmup requests, with 12 concurrent loopback clients. CLI results are medians over 9 alternating executions. Cold HTTP results are medians over 7 alternating executions.

Raw evidence: [probe artifact](../../benchmarks/results/aot-probe.json), [build artifact](../../benchmarks/results/aot-build.json), and AOT explanation JSONL files under `benchmarks/results/`.

## Correctness controls

Measured facts:

- exactly one canonical CLI digest per workload across all runtimes;
- exactly one canonical cold/warm HTTP digest per endpoint across all runtimes;
- every digest matched the independently recomputed expected payload in `tests/assert-aot-probe.mjs`;
- no warm HTTP errors or within-cell response mismatches;
- the corrupted-input negative control exited nonzero in both boundary workloads in all three runtimes.

The negative control changes the first `quantity` field to a string. It demonstrates rejection of that invalid input; it does not measure the cost of semantically tolerated wrong runtime types.

## Build cost and artifact size

Build measurements are a single local build run, not a median. The compile phase timings are Bun's own report; wall time is measured externally.

| Build | external wall | Bun bundle/check/compile | Main output |
|---|---:|---:|---:|
| shared JS bundle | 12.2 ms | not reported separately | 2.4–3.3 KiB per entry |
| CLI typed AOT | 297.2 ms | 57 / 88 / 144 ms | 68.2 MiB |
| CLI dynamic AOT | 301.8 ms | 69 / 83 / 130 ms | 68.2 MiB |
| CLI normalized AOT | 284.9 ms | 55 / 89 / 133 ms | 68.2 MiB |
| server AOT | 587.7 ms | 56 / 115 / 405 ms | 71.1 MiB |

The bundle sizes exclude the runtime. For local context only, the measured executables were 115.5 MiB for Node.js and 151.8 MiB for Bun. This is not a complete deployment-size comparison: system dependencies, installation layout and application assets are not accounted for.

## Cold execution

### CLI processes

Median wall / median total CPU / median peak RSS. Total CPU includes all child threads as reported by `wait4` and can exceed wall time.

| Cell | typed | dynamic | normalized |
|---|---:|---:|---:|
| Node bundle | 61.7 ms / 87.4 ms / 74.4 MiB | 125.7 ms / 153.6 ms / 93.2 MiB | 151.8 ms / 190.9 ms / 109.0 MiB |
| Bun JIT bundle | 24.5 ms / 40.0 ms / 36.8 MiB | 65.9 ms / 92.3 ms / 59.8 MiB | 60.8 ms / 92.4 ms / 60.1 MiB |
| Bun AOT | 13.3 ms / 15.7 ms / 28.4 MiB | 38.2 ms / 43.5 ms / 50.4 MiB | 41.8 ms / 46.5 ms / 54.1 MiB |

### HTTP time to first response

Cold HTTP uses only 10 items so process startup dominates over application work.

| Cell | median first response | range | median RSS after first response |
|---|---:|---:|---:|
| Node bundle | 59.8 ms | 56.0–88.1 ms | 56.9 MiB |
| Bun JIT bundle | 26.6 ms | 24.7–44.7 ms | 26.8 MiB |
| Bun AOT | 11.4 ms | 10.3–17.2 ms | 26.2 MiB |

Measured interpretation: in this probe, AOT clearly reduced startup cost. Bun JIT already started much faster than Node.js; AOT's cold memory advantage over Bun JIT was small.

## Warm HTTP execution

Median throughput, median per-request latency, median server CPU per request and median peak RSS. The server CPU includes all threads of the server process. Server utilization was at least about one CPU core in the measured windows; harness CPU is retained in the raw artifact.

| Cell | Endpoint | throughput | latency | server CPU/request | peak RSS |
|---|---|---:|---:|---:|---:|
| Node bundle | typed | 884.3 req/s | 10.8 ms | 1.18 ms | 148.0 MiB |
| Node bundle | dynamic | 153.6 req/s | 62.5 ms | 6.60 ms | 147.7 MiB |
| Node bundle | normalized | 153.5 req/s | 65.7 ms | 6.73 ms | 229.8 MiB |
| Bun JIT bundle | typed | 839.6 req/s | 11.5 ms | 2.13 ms | 74.1 MiB |
| Bun JIT bundle | dynamic | 348.7 req/s | 26.4 ms | 3.25 ms | 72.5 MiB |
| Bun JIT bundle | normalized | 318.0 req/s | 30.0 ms | 4.12 ms | 88.1 MiB |
| Bun AOT | typed | 1217.3 req/s | 7.4 ms | 0.95 ms | 57.2 MiB |
| Bun AOT | dynamic | 829.9 req/s | 11.8 ms | 1.22 ms | 53.0 MiB |
| Bun AOT | normalized | 633.8 req/s | 15.1 ms | 1.63 ms | 63.3 MiB |

Measured facts:

- AOT had the highest warm throughput and lowest CPU/request in every workload in this run.
- Node.js had a slightly higher typed-workload median throughput than Bun JIT, but repetition ranges overlapped. The stronger measured difference was CPU cost: Node used 1.18 ms/request against 2.13 ms/request for Bun JIT. Startup cost and steady-state cost must not be conflated.
- The normalized representation was slower than guarded dynamic consumption in every warm HTTP cell. In this workload, the copy cost was larger than the benefit of downstream typed aggregation.
- Peak RSS differences were large, especially for the normalized workload, but they are specific to this allocation-heavy representation.

## What the AOT compiler itself reports

The `--explain=json` output independently supports the boundary interpretation:

- for the typed CLI, remaining unknown operations are once-only environment/stdout accesses;
- for the dynamic boundary, `JSON.parse()` is reported as an in-loop unknown object because the compiler cannot know what it returns;
- the normalized implementation still contains the same JSON boundary uncertainty, even though downstream aggregation receives copied typed objects;
- the server also has per-call unknown objects at the `node:http` request/response boundary.

This is direct evidence that TypeScript types and runtime proof are different things. Validation can establish a runtime contract, but the compiler only benefits where that guarantee is represented in a form it can use. In this small workload, the extra copy did not pay for itself.

## Interpretation within the validity perimeter

1. **AOT moves real work out of startup.** The cold-start results are large enough and consistent enough to support that narrow conclusion here.
2. **Warm throughput is a separate question.** Bun JIT's startup advantage did not translate into a decisive typed warm-throughput advantage over Node.js, and it cost more server CPU per request. AOT was fastest warm here, but this must not be generalized beyond the measured type-stable/allocation-heavy workload.
3. **Boundary-shaped data retains boundary cost.** AOT did not make JSON validation or unknown object access free. The dynamic/normalized distinction is measurable and can invert naive expectations.
4. **Guarantee representation has a cost.** Copying validated data into typed objects can help a compiler when downstream consumers read the guarantee repeatedly, but the copy itself is work. In this single-pass aggregation it did not pay for itself.
5. **Artifact cost is explicit.** AOT moved work into a 68–71 MiB executable and hundreds of milliseconds of build time for a tiny application. Lifecycle amortization is a useful analytical concept here: work moved to build time may be amortized across process starts, requests or repeated consumption. These measurements do not establish a universal break-even point.

## Limitations and non-goals

- one Linux x86_64 VM, 8 vCPUs, kernel 6.8.0-1060-aws; timings are environment-dependent even when medians are used;
- Bun 1.5 AOT is experimental;
- no framework, npm dependency graph, database, file watching, worker threads or real application module graph;
- no `Bun.serve()` comparison;
- the HTTP client is the Node.js loopback harness; harness CPU is recorded but the probe is not a kernel/network benchmark;
- the aggregation reads each field once, so the normalized copy is deliberately a single-pass negative control; it does not refute typed reification for repeated multi-consumer access;
- the dynamic HTTP fixture is generated once per server and reused, while parsing/validation happens on every measured request;
- the dynamic CLI includes fixture construction and serialization because it is a one-shot process;
- wrong-type inputs that remain semantically tolerated are not yet measured; only explicit rejection of one corrupted field is controlled;
- build measurements are single-run values;
- no conclusion is drawn for Hono, Fastify, Express, `Bun.serve()` or any framework API design.

## Smallest justified follow-ups

The probe justifies measuring, without expanding this feasibility matrix:

1. native Bun HTTP execution, separating direct TypeScript execution, bundling and AOT compilation;
2. guarantee propagation under repeated downstream consumption, to investigate whether normalization costs can be amortized;
3. wrong-runtime-type fallback behavior, separated from explicit validation failure;
4. cross-runtime and cross-framework transfer through representative implementations such as Hono and Elysia, with equivalent application behavior and explicitly documented guarantees;
5. real application transfer, with `compose-panel` as one possible candidate rather than a privileged target.

The evidence does not yet justify a framework, a routing API, a template API or a dependency policy. Finding that existing frameworks already handle these problems adequately would be a successful research outcome.
