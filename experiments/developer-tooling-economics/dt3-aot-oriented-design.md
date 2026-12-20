# Developer Tooling Economics — DT3 AOT-oriented Design

This probe asks the narrower DT3 question: **at genuinely equivalent algorithm and output, what difference remains between TypeScript designed for Bun AOT and an equivalent Rust implementation?**

The concrete subject is a small hand-written CSS structural analyzer. It scans the pinned Actual CSS corpus, builds a simplified rule/declaration tree, counts structural properties and emits one canonical JSON summary. It is intentionally not a complete CSS parser and not a Stylelint replacement.

## Measurement contract

Four implementations preserve the same parsing state machine, node shape, counting rules, error counters and output field order:

| implementation | representation |
|---|---|
| JavaScript idiomatic | UTF-16 string scanner, chunk slicing, ordinary object graph |
| TypeScript typed | same string scanner with explicit structural types |
| TypeScript compiler-guided | byte-oriented `Uint8Array` scanner plus numeric conversion changes informed by `bun compile --explain` |
| Rust idiomatic release | byte-slice scanner, `String`/`Vec` object graph, `rustc -O` |

The compared workloads are:

| operation | input | purpose |
|---|---|---|
| `version` | `--version` | CLI admission/startup |
| `small-file` | one 321-byte component file | interactive analysis |
| `corpus` | deterministic 563,009-byte concatenation of the 124 copied Actual CSS files | realistic parsing workload |
| `malformed-edge` | generated 102-byte input with unterminated comment/string and invalid UTF-8 | equivalence under lossy decode and parse-error accounting |
| `corpus-x4` | four repetitions of the concatenated corpus, 2,252,036 bytes | parsing/allocation-dominated scaling |

For every analysis workload, all eight cells must exit 0 and produce **byte-identical stdout**. That contract holds in the committed artifact. The corpus structural hash is `ede5864d`; the malformed edge input produces two parse errors and structural hash `12a59202` in every implementation. Exact output equality is evidence for this workload only, not a general CSS conformance proof.

Values below are medians from the committed full artifact: 11 interleaved repetitions per cell and operation on one shared Linux x86_64 machine. Wall time is developer-visible CLI latency; total CPU is `user + system` for the whole short-lived process and can exceed wall time when runtimes use background compilation, GC or other threads. Ranges are sometimes wide; paired differences are used where the implementation comparison is easily obscured by machine noise.

## Results

### Minimal startup and small input

| cell | `--version` wall ms | small file wall ms | small file max RSS |
|---|---:|---:|---:|
| Node JavaScript idiomatic | 24.9 | 27.3 | 47.0 MiB |
| Bun JIT JavaScript idiomatic | 5.7 | 12.0 | 20.0 MiB |
| Bun JIT TypeScript typed | 5.4 | 12.3 | 20.0 MiB |
| Bun JIT TypeScript optimized | 5.6 | 11.4 | 19.6 MiB |
| Bun AOT JavaScript idiomatic | 4.2 | 5.0 | 19.1 MiB |
| Bun AOT TypeScript typed | 4.4 | 5.2 | 19.0 MiB |
| Bun AOT TypeScript optimized | 4.1 | 4.8 | 19.0 MiB |
| Rust release | 0.8 | 0.9 | 1.9 MiB |

Startup remains a separate axis. Bun AOT reduces the small-file median from 27.3 ms under Node to about 4.8 ms, while the Rust control is 0.9 ms. The AOT binary is therefore close enough for many interactive uses, but the native executable still has a much smaller startup and resident footprint.

### Parsing workload scaling

| cell | corpus wall ms | corpus total CPU ms | corpus-x4 wall ms | corpus-x4 total CPU ms | corpus-x4 max RSS |
|---|---:|---:|---:|---:|---:|
| Node JavaScript idiomatic | 75.9 | 108.7 | 187.0 | 288.9 | 89.5 MiB |
| Bun JIT JavaScript idiomatic | 37.7 | 88.5 | 103.2 | 214.6 | 79.0 MiB |
| Bun JIT TypeScript typed | 36.5 | 89.6 | 102.2 | 214.3 | 80.5 MiB |
| Bun JIT TypeScript optimized | 34.6 | 84.0 | 87.6 | 177.2 | 65.4 MiB |
| Bun AOT JavaScript idiomatic | 14.6 | 14.3 | 40.3 | 45.7 | 45.8 MiB |
| Bun AOT TypeScript typed | 14.5 | 14.4 | 41.1 | 46.4 | 46.4 MiB |
| Bun AOT TypeScript optimized | 14.0 | 13.9 | 44.9 | 49.7 | 40.8 MiB |
| Rust release | 7.5 | 7.4 | 25.9 | 25.8 | 9.6 MiB |

The median AOT-optimized/Rust wall ratio is 1.87× on the half-megabyte corpus and 1.74× on the 2.25 MiB repeated corpus. This is much smaller than the runtime-substitution gap observed in DT1 for a large dependency-heavy tool, but it is not equality.

The optimized TypeScript implementation matters most under JIT. On `corpus-x4`, the median paired per-repetition wall saving over typed TypeScript is 14.6 ms and the paired CPU saving is 31.6 ms. Under AOT, the medians do not show a consistent wall-time winner: the paired wall median is -3.3 ms in favor of the typed baseline, while paired CPU is only 0.2 ms in favor of the optimized variant. Individual samples overlap widely. The reliable AOT difference in this artifact is memory rather than wall speed: maximum RSS falls from 46.4 to 40.8 MiB on `corpus-x4`.

This is an important negative/mixed result: writing byte-oriented TypeScript does not automatically make the AOT executable faster. It can reduce allocation pressure and JIT cost while leaving the already-compiled hot path essentially unchanged, or slightly noisier, for this workload.

### Compiler evidence

`bun compile --explain` identifies the same concrete problem in both string baselines: the structural hash mixing loop uses `hash ^ byte` in a way the compiler cannot statically type, and `encoder.encode(text)` has an uncertain result type. Both reports say that all measured property accesses run at full speed but retain one loop warning.

The compiler-guided implementation removes that warning and reaches 100% full-speed measured property accesses with no warnings. It does not become statically simple in every other dimension:

| implementation | explain status | potentially failing type guards | allocation entries classified `unknown` |
|---|---|---:|---:|
| JavaScript idiomatic | 1 loop warning | 22 | 29 |
| TypeScript typed | 1 loop warning | 24 | 29 |
| TypeScript compiler-guided | no warnings | 39 | 34 |

The increased guard/unknown counts are not a contradiction. The byte-oriented design introduces more typed-array, array-buffer and dynamic-index operations whose values flow across helper boundaries. TypeScript annotations do not become a blanket proof that runtime guards disappear; Bun reports the remaining checks explicitly. The allocation report classifies many analyzer allocations as `unknown` because escape analysis does not track them, while a minority of short-lived objects are removed. This compiler evidence is structural visibility, not a direct explanation of every measured millisecond.

### Build and artifact cost

| artifact | build wall ms | output size |
|---|---:|---:|
| Rust release executable | 462.8 | 365.0 KiB |
| Bun AOT JavaScript idiomatic | 304.9 | 68.3 MiB |
| Bun AOT TypeScript typed | 342.4 | 68.3 MiB |
| Bun AOT TypeScript optimized | 321.6 | 68.3 MiB |

The Bun executable embeds the runtime; the Rust executable does not. In this tiny dependency-free probe the optimized Bun artifact is about 191.6× larger than the Rust executable. That is a distribution and installation cost, separate from execution speed. It does not invalidate AOT, but it prevents “close enough latency” from becoming “equivalent tool economics”.

## Interpretation

### AOT-oriented design is real, but its effect is workload- and runtime-mode-specific

The byte-oriented scanner reduces cost most clearly under Bun JIT, where input representation and allocation pressure still interact with runtime compilation. Under AOT, the typed and optimized implementations are already close; the main consistent gain is lower memory, not a dramatic latency improvement.

### Rust still leaves a measurable margin at equivalent algorithm

At the largest measured input, optimized Bun AOT remains about 1.74× slower in median wall time and uses about 4.2× the maximum RSS of the Rust release implementation. The gap is now small enough to be a legitimate engineering trade-off for some tools, especially when ecosystem reuse matters. It is not evidence that TypeScript AOT erases the cross-language implementation difference.

### TypeScript types are not a magic AOT specialization contract

Typed and idiomatic string implementations have nearly identical performance. Bun's compiler reports expose guards and uncertain builtin results even in statically typed source. Designing for AOT requires attention to representations and values crossing function boundaries, not merely adding interfaces.

### Startup and algorithm work must not be conflated

For `--version` and very small input, startup dominates and Bun AOT is the principal improvement. At `corpus-x4`, parsing and allocation dominate; AOT remains valuable compared with JIT but the implementation representation and Rust control become more important.

## Validity perimeter and limits

- Linux x86_64, 8 logical CPUs, Bun 1.5.0, Node.js v24.11.1 and the installed pinned Rust toolchain in the artifact.
- One dependency-free, hand-written analyzer; no real CSS parser conformance suite, sourcemap support or recovery semantics.
- The corpus is realistic CSS input, but the concatenated and repeated forms are derived measurement workloads.
- Exact stdout equality covers the measured inputs. It does not prove equivalence on every malformed byte sequence.
- The JavaScript/TypeScript/Rust implementations are hand-ported with the same state machine; small implementation mistakes are controlled by output equality but not formally ruled out.
- Wall-time measurements on this shared machine are noisy, especially below 50 ms. Raw samples are committed; paired differences are reported only where relevant.
- Rust uses only the standard library. Dependency acquisition, incremental compilation and developer ergonomics are outside this probe.
- No parallelism is used in any implementation. This isolates implementation economics but excludes a real tool's scheduler design.

## Reproduction

```sh
make bench-aot-oriented-ci  # smaller CI probe plus assertions
make bench-aot-oriented     # full probe plus assertions
```

The committed full artifact is `benchmarks/results/aot-oriented-design.json`; build/compiler evidence is embedded there and also written to `benchmarks/results/aot-oriented-design-build.json`. CI artifacts are intentionally uncommitted.
