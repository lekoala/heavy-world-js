# Developer Tooling Economics — DT3 AOT-oriented Design

This probe asks the narrower DT3 question: **at genuinely equivalent algorithm and output, what difference remains between TypeScript designed for Bun AOT and an equivalent Rust implementation?**

The concrete subject is a small hand-written CSS structural analyzer. It scans the pinned Actual CSS corpus, builds a simplified rule/declaration tree, counts structural properties and emits one canonical JSON summary. It is intentionally not a complete CSS parser and not a Stylelint replacement.

## Measurement contract

Four implementations preserve the same parsing state machine, node shape, counting rules, error counters and output field order. They do **not** use identical runtime representations or instructions; each uses a realistic representation for its environment:

| implementation | representation |
|---|---|
| JavaScript idiomatic | UTF-16 string scanner, chunk slicing, ordinary object graph |
| TypeScript typed | same string scanner with explicit structural types |
| TypeScript compiler-guided | byte-oriented `Uint8Array` scanner plus numeric conversion changes informed by `bun compile --explain` |
| Rust idiomatic release | byte-slice scanner, `String`/`Vec` object graph, `rustc -O` |

The comparison therefore isolates implementations of one algorithmic contract much better than DT1, but it does not isolate an intrinsic language cost independent of representation.

The compared workloads are:

| operation | input | purpose |
|---|---|---|
| `version` | `--version` | CLI admission/startup |
| `small-file` | one 321-byte component file | interactive analysis |
| `corpus` | deterministic 563,009-byte concatenation of the 124 copied Actual CSS files | realistic parsing workload |
| `edge-unterminated-comment` | generated 35-byte input ending inside an unterminated comment | malformed-comment error accounting |
| `edge-unterminated-string` | generated 39-byte input ending inside an unterminated string | malformed-string error accounting |
| `edge-invalid-utf8` | generated 28-byte input with one invalid UTF-8 byte in a declaration value | lossy decoding equivalence |
| `corpus-x4` | four repetitions of the concatenated corpus, 2,252,036 bytes | parsing/allocation-dominated scaling |

For every analysis workload, all eight cells must exit 0 and produce **byte-identical stdout**. That contract holds in the committed artifact. The corpus structural hash is `ede5864d`. The malformed cases produce distinct stable hashes and the expected parse-error counts in every implementation. Exact output equality is evidence for these workloads only, not a general CSS conformance proof.

Values below are medians from the committed full artifact: 11 interleaved repetitions per cell and operation on one shared Linux x86_64 machine. Wall time is developer-visible CLI latency; total CPU is `user + system` for the whole short-lived process and can exceed wall time when runtimes use background compilation, GC or other threads. Ranges are often wide at this scale; paired differences are reported where useful, but they too remain noisy and must not be read as stable universal ratios.

## Results

### Minimal startup and small input

| cell | `--version` wall ms | small file wall ms | small file max RSS |
|---|---:|---:|---:|
| Node JavaScript idiomatic | 40.7 | 26.6 | 47.0 MiB |
| Bun JIT JavaScript idiomatic | 9.4 | 12.1 | 20.6 MiB |
| Bun JIT TypeScript typed | 7.0 | 12.1 | 20.5 MiB |
| Bun JIT TypeScript optimized | 6.9 | 11.0 | 20.0 MiB |
| Bun AOT JavaScript idiomatic | 6.0 | 4.9 | 19.9 MiB |
| Bun AOT TypeScript typed | 5.4 | 4.8 | 19.8 MiB |
| Bun AOT TypeScript optimized | 7.3 | 5.0 | 19.8 MiB |
| Rust release | 1.0 | 0.9 | 1.9 MiB |

Startup remains a separate axis. Bun AOT reduces the small-file median from 26.6 ms under Node to about 5 ms, while the Rust control is 0.9 ms. The AOT binary is therefore close enough for many interactive uses, but the native executable still has a much smaller startup and resident footprint. The `--version` medians are small enough that machine noise visibly reorders adjacent Bun cells; they should be read as a range, not as a precise ranking within Bun.

### Parsing workload scaling

| cell | corpus wall ms | corpus total CPU ms | corpus-x4 wall ms | corpus-x4 total CPU ms | corpus-x4 max RSS |
|---|---:|---:|---:|---:|---:|
| Node JavaScript idiomatic | 83.1 | 118.6 | 187.2 | 285.3 | 92.4 MiB |
| Bun JIT JavaScript idiomatic | 40.3 | 91.4 | 98.5 | 219.1 | 80.1 MiB |
| Bun JIT TypeScript typed | 39.6 | 101.0 | 90.4 | 190.7 | 80.8 MiB |
| Bun JIT TypeScript optimized | 36.4 | 82.6 | 91.8 | 180.9 | 63.9 MiB |
| Bun AOT JavaScript idiomatic | 14.4 | 14.2 | 41.5 | 46.8 | 46.4 MiB |
| Bun AOT TypeScript typed | 14.7 | 14.5 | 42.5 | 48.7 | 46.8 MiB |
| Bun AOT TypeScript optimized | 15.1 | 15.0 | 40.0 | 43.9 | 41.2 MiB |
| Rust release | 7.2 | 7.1 | 25.7 | 25.5 | 9.6 MiB |

The median AOT-optimized/Rust wall ratio is 2.10× on the half-megabyte corpus and 1.56× on the 2.25 MiB repeated corpus. The optimized AOT maximum RSS is 4.3× the Rust control on `corpus-x4`. This is much smaller than the runtime-substitution gap observed in DT1 for a large dependency-heavy tool, but it is not equality.

The compiler-guided implementation does not have a stable wall-time victory in this artifact. On `corpus-x4`, the median paired wall difference is -1.3 ms under JIT and +2.8 ms under AOT, with both signs present in individual repetitions. CPU and memory are clearer: the optimized implementation lowers median JIT total CPU from 190.7 to 180.9 ms, median AOT total CPU from 48.7 to 43.9 ms and AOT maximum RSS from 46.8 to 41.2 MiB. On the smaller corpus the corresponding paired medians are positive more consistently, but still noisy.

This is an important negative/mixed result: removing the compiler warning and moving to byte-oriented input does not automatically make the CLI faster in wall time. It can reduce CPU and allocation pressure while leaving user-visible latency dominated by the remaining parsing/object materialization work and machine noise.

### Compiler evidence

`bun compile --explain` identifies the same concrete problem in both string baselines: the structural hash mixing loop uses `hash ^ byte` in a way the compiler cannot statically type, and `encoder.encode(text)` has an uncertain result type. Both reports say that all measured property accesses run at full speed but retain one loop warning.

The compiler-guided implementation removes that warning and reaches 100% full-speed measured property accesses with no warnings. It does not become statically simple in every other dimension:

| implementation | explain status | potentially failing type guards | allocation entries classified `unknown` |
|---|---|---:|---:|
| JavaScript idiomatic | 1 loop warning | 23 | 29 |
| TypeScript typed | 1 loop warning | 25 | 29 |
| TypeScript compiler-guided | no warnings | 40 | 34 |

The increased guard/unknown counts are not a contradiction. The byte-oriented design introduces more typed-array, array-buffer and dynamic-index operations whose values flow across helper boundaries. TypeScript annotations do not become a blanket proof that runtime guards disappear; Bun reports the remaining checks explicitly. The allocation report classifies many analyzer allocations as `unknown` because escape analysis does not track them, while a minority of short-lived objects are removed. This compiler evidence is structural visibility, not a direct explanation of every measured millisecond.

### Build and artifact cost

Build wall times below are single observations in the committed build artifact, not medians; they are useful for magnitude only in this small dependency-free probe.

| artifact | single build wall ms | output size |
|---|---:|---:|
| Rust release executable | 579.9 | 365.0 KiB |
| Bun AOT JavaScript idiomatic | 695.1 | 68.9 MiB |
| Bun AOT TypeScript typed | 354.6 | 68.9 MiB |
| Bun AOT TypeScript optimized | 386.4 | 68.9 MiB |

The Bun executable embeds the runtime; the Rust executable does not. In this tiny dependency-free probe the optimized Bun artifact is about 193.3× larger than the Rust executable. That is a distribution and installation cost, separate from execution speed. It does not invalidate AOT, but it prevents “close enough latency” from becoming “equivalent tool economics”.

## Interpretation

### AOT-oriented design is real, but compiler warnings are not a performance budget

The byte-oriented scanner and numeric conversions reduce CPU and memory in several workload/runtime combinations. They do not produce a reliable wall-time victory once the baseline is already compiled. `bun compile --explain` is useful for identifying specialization opportunities; it does not assign a measured cost to each warning.

### Rust still leaves a measurable margin at equivalent output

At the largest measured input, optimized Bun AOT is about 1.56× slower in median wall time and uses about 4.3× the maximum RSS of the Rust release implementation. The gap is small enough to be a legitimate engineering trade-off for some tools, especially when ecosystem reuse matters. It is not evidence that TypeScript AOT erases the cross-language implementation difference.

### TypeScript types are not a magic AOT specialization contract

Typed and idiomatic string implementations have nearly identical performance. Bun's compiler reports expose guards and uncertain builtin results even in statically typed source. Designing for AOT requires attention to representations and values crossing function boundaries, not merely adding interfaces.

### Startup and algorithm work must not be conflated

For `--version` and very small input, startup dominates and Bun AOT is the principal improvement. At `corpus-x4`, parsing and allocation dominate; AOT remains valuable compared with JIT but implementation representation, memory and the Rust control become more important.

## Follow-up hypothesis

The current optimized variant combines two transformations: fixing the hash-loop warning and changing scanner representation. A small factorial follow-up could separate them as string+optimized hash, bytes+original hash and bytes+optimized hash. That would distinguish a local compiler-suggested optimization from an architectural representation change. It is intentionally outside this PR's scope because the present result already answers the limited DT3 question and warns against assuming either transformation has a universal wall-time effect.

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
