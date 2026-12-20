# Development Loop Economics — Feasibility Probe

**Question:** what does a small functional evolution cost in the validation loop of equivalent TypeScript and Rust command-line analyzer implementations?

This probe deliberately changes the question asked by DT3. DT3 compared runtime and implementation cost once the analyzer already existed. Development Loop Economics starts measuring the engineering loop required to evolve that analyzer: checking or compiling, running the behavioral contract, changing the implementation surface, detecting type errors and producing distributable artifacts.

It does **not** attempt to prove that TypeScript is more productive than Rust. Human implementation time is qualitative only: the variants were written without a controlled human-subject protocol.

## Concrete subject

The support is the dependency-free DT3 CSS structural analyzer:

- TypeScript baseline: `src/tooling-dt3/css-analyzer-factorial-d-byte-opt-hash.ts`, byte-oriented scanner with compiler-guided hash.
- Rust baseline: `src/tooling-dt3/css-analyzer-factorial.rs`, release-native external reference.
- Three independent evolutions are implemented in both languages:

| evolution | TypeScript patch | Rust patch | intent |
|---|---:|---:|---|
| `empty-rules` | +8/-1 lines, 1,849 patch bytes | +9/-2 lines, 2,059 patch bytes | additive diagnostic: count rules with no direct declaration child |
| `important-whitespace` | +6/-3 lines, 1,239 patch bytes | +10/-3 lines, 1,021 patch bytes | rule modification: accept whitespace between `!` and `important` |
| `text-output` | +44/-6 lines, 2,928 patch bytes | +67/-28 lines, 5,241 patch bytes | configuration: add `--format text` while preserving JSON default |

The patch-line counts are small implementation-surface evidence, not productivity measurements. They are especially sensitive to formatting and to each language's serialization facilities.

## Protocol

Three lifecycle lanes are compared:

| lane | preparation step | execution step |
|---|---|---|
| `typescript-jit` | `bun check --no-script` | Bun executes the TypeScript source directly |
| `typescript-aot` | `bun compile` | the compiled Bun executable runs |
| `rust-release` | `rustc -O -C strip=symbols` | the Rust executable runs |

The behavioral contract uses a small real CSS file, the two feature fixtures, an unterminated-comment input and an invalid-UTF-8 input. For the text-output evolution it also exercises `--format text` on the two feature fixtures, so that scenario has seven runtime invocations instead of five. Before any timing, stdout bytes and exit codes must be identical across the three lanes.

Measured operations:

1. `preparation`: only the check/compile step.
2. `contract`: only the runtime behavioral contract invocations, with output comparison excluded as a diagnostic.
3. `combinedLoop`: preparation followed by the runtime invocations and byte-for-byte golden-output comparisons in one measured shell sequence.

Lane order rotates by repetition. The committed full artifact contains 9 repetitions per scenario and lane, or 36 samples per lane when the four similar scenarios are aggregated. This is warm single-machine loop evidence; no incremental compiler cache, watch mode or remote CI cache is modeled.

## Aggregate measured results

Values below aggregate the four scenarios. Wall time is the developer-visible loop latency. Total CPU can exceed wall time because the toolchains use multiple threads. Contract memory is the median maximum RSS of the measured shell sequence and is dominated by the runtime processes.

| operation | lane | wall ms | total CPU ms | max RSS |
|---|---|---:|---:|---:|
| preparation | TypeScript JIT check | 55.1 | 235.9 | 106.6 MiB |
| preparation | TypeScript AOT compile | 483.3 | 1,778.3 | 186.8 MiB |
| preparation | Rust release compile | 432.3 | 745.1 | 143.2 MiB |
| contract | TypeScript JIT execution | 86.9 | 92.2 | 22.9 MiB |
| contract | TypeScript AOT execution | 32.6 | 32.4 | 19.9 MiB |
| contract | Rust execution | 5.3 | 5.2 | 2.0 MiB |
| combined loop | TypeScript JIT lane | 161.6 | 345.6 | 106.4 MiB |
| combined loop | TypeScript AOT lane | 623.3 | 1,870.0 | 186.4 MiB |
| combined loop | Rust release lane | 451.9 | 764.9 | 143.0 MiB |

The central trade-off is visible in one table: direct TypeScript has the cheapest edit-check-test wall loop, Rust has the cheapest execution and memory, and Bun AOT pays a substantial compile cost before gaining its runtime startup benefit.

## Per-scenario combined loops

| scenario | TypeScript JIT wall ms | TypeScript AOT wall ms | Rust wall ms |
|---|---:|---:|---:|
| base | 148.3 | 874.0 | 440.8 |
| empty-rules | 132.2 | 536.3 | 429.8 |
| important-whitespace | 137.3 | 477.4 | 437.6 |
| text-output | 229.6 | 648.6 | 565.0 |

Cross-scenario differences are descriptive rather than a controlled scaling law: the scenarios have different patch surfaces, and `text-output` legitimately adds two contract invocations. The consistent ordering inside each scenario is more important than the exact medians. Bun AOT compile samples are also bursty because each compilation writes an approximately 72 MiB executable; the raw artifact retains min/p90/max values, so exact ratios should not be over-read.

## Error-detection negative control

One deliberately invalid variant of the `empty-rules` change appends a string literal to the numeric counter in each language. These files live under `fixtures/tooling-dle/type-errors/` and are not part of the equivalent implementation set.

| lane | observed result | wall ms |
|---|---|---:|
| TypeScript check | `Type 'string' is not assignable to type 'number'` before execution | 55.7 |
| Rust compile | `cannot add-assign &str to usize` before producing an executable | 77.7 |

Both toolchains reject the error statically. The wall times are diagnostic-probe observations, not comparable full-compilation costs: failure can stop compilation earlier than success. The Rust diagnostic includes trait-resolution detail; the TypeScript diagnostic is a concise assignment error. This probe does not rank diagnostic quality.

## Distribution surface

| scenario | TypeScript source | Bun AOT executable | Rust executable |
|---|---:|---:|---:|
| base | 13,116 B, runtime required | 72,236,496 B | 374,848 B |
| empty-rules | 13,335 B, runtime required | 72,252,880 B | 374,960 B |
| important-whitespace | 13,319 B, runtime required | 72,236,496 B | 374,896 B |
| text-output | 14,510 B, runtime required | 72,236,496 B | 377,496 B |

Source distribution and self-contained executable distribution are different lifecycle choices. A TypeScript file is tiny when Bun is already provisioned, but it is not self-contained. Bun AOT is self-contained at roughly 72 MiB in this probe. The Rust executable is roughly 0.36–0.38 MiB. No evolution introduced an external runtime dependency or crate.

## Interpretation

### The fastest inner loop and the fastest execution are not the same lane

TypeScript direct execution wins the measured edit-check-test loop because it avoids producing a native artifact on every change. Rust wins the runtime-only contract by a large margin. This is a lifecycle trade-off, not a contradiction with DT3.

### Bun AOT is a distribution lane, not a free development loop

AOT compilation costs roughly half a second at the median in this small dependency-free probe and over 1.7 s of total CPU. It reduces subsequent process startup relative to Bun JIT, but that benefit does not amortize inside a one-edit validation loop. AOT belongs in release verification or distribution unless the binary is reused enough times.

### Small semantic changes have similar surface; interface/format changes may not

The additive diagnostic and rule modification patches are small in both languages. The configured text-output change is larger in both, and larger in Rust here because output construction and CLI parsing are explicit. This is weak, scenario-specific evidence; it must not be generalized into a language-expressiveness ranking.

### Type safety is present in both lanes, but the workflow differs

Both toolchains reject the injected type error before execution. TypeScript separates cheap checking from direct execution; Rust unifies checking and native code generation. That architectural difference is part of the measured loop cost.

## Validity perimeter and limits

- Linux x86_64, 8 logical CPUs, Bun 1.5.0 and the Rust toolchain recorded in the artifact.
- One dependency-free, single-file CSS structural analyzer. No framework, cargo project, package build graph, linker cache or incremental compiler state is represented.
- The analyzer is small enough that process startup and toolchain fixed costs dominate. Larger projects can shift the conclusion.
- Human implementation time, editing mistakes, debugging time and cognitive complexity are not measured.
- The evolutions were implemented by the same agent in one session; patch size is objective, but implementation effort is only qualitative.
- The contract is behavioral and byte-exact for the selected inputs. It is not a complete CSS conformance suite.
- `text-output` has two additional contract invocations, so its larger runtime contract cost is expected and must not be read as a language regression.
- The intentional type-error probe measures detection existence and immediacy, not developer debugging productivity.
- Rust compilation here uses direct `rustc` on one file. Cargo incrementality, dependency compilation and linking behavior are separate questions.

## Reproduction

```sh
make bench-development-loop-ci  # CI-sized probe
make bench-development-loop     # full probe and committed artifact update
```

The committed artifacts are:

- `benchmarks/results/development-loop-economics.json`
- `benchmarks/results/development-loop-economics-build.json`
