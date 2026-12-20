# Developer Tooling Economics — DT3 Factorial Follow-up

This follow-up separates the two transformations that DT3 combined in its compiler-guided TypeScript analyzer:

| variant | scanner representation | structural hash mixing |
|---|---|---|
| A — baseline | UTF-16 `string` scanner | original TypeScript loop |
| B — compiler-guided hash | UTF-16 `string` scanner | indexed numeric loop and explicit numeric conversion |
| C — representation | byte-oriented `Uint8Array` scanner | original TypeScript loop |
| D — combined | byte-oriented `Uint8Array` scanner | indexed numeric loop and explicit numeric conversion |

The research question is narrow: **which part of the DT3 compiler-guided result comes from hash specialization, which part comes from byte representation, and do the two transformations reinforce each other?** Rust remains only an external reference; it is not part of the factorial design.

## Measurement contract

The analyzer, input corpus, malformed-input cases, output field order and byte-identical stdout contract are inherited from DT3. Every primary analysis workload must produce identical JSON bytes across all nine cells before timings are compared.

The measured cells are the four TypeScript variants under Bun JIT and Bun AOT, plus the existing release Rust implementation as a reference. Variant A is a factorial copy of the DT3 typed TypeScript string implementation with only the diagnostic flag added, not the separate idiomatic JavaScript baseline; JavaScript and Node.js cells are intentionally outside this follow-up. The original DT3 sources remain unchanged so their committed evidence is not reinterpreted as a new measurement of modified files.

Cell execution order rotates by repetition, each sample records its execution order, and repetition counts are multiples of the nine cells so rotation positions balance. The committed full artifact contains 18 repetitions per cell and operation on one shared Linux x86_64 machine.

Structural hashing is part of the equivalence mechanism, not necessarily part of every real analyzer. A separate diagnostic therefore reruns `corpus-x4` with `--no-hash`. This diagnostic skips the whole structural-hash traversal — tree traversal, string encoding and hash mixing — so it measures the cost of the verification mechanism as implemented here, not only the cost of the optimized arithmetic loop. Hash and no-hash invocations are paired. The first mode alternates across repetitions using stable cell identity rather than rotated execution order, so the full profile has exactly 9 hash-first and 9 no-hash-first pairs for every cell.

## Primary workload results

Values are medians from the committed full artifact. Wall time is developer-visible CLI latency; total CPU is user plus system CPU for the short-lived process and can exceed wall time because runtimes use background compilation, GC or other threads.

| cell | corpus wall ms | corpus total CPU ms | corpus-x4 wall ms | corpus-x4 total CPU ms | corpus-x4 max RSS |
|---|---:|---:|---:|---:|---:|
| Bun JIT A string/original hash | 35.9 | 82.7 | 86.6 | 183.5 | 80.2 MiB |
| Bun JIT B string/optimized hash | 33.3 | 75.8 | 77.6 | 166.2 | 73.3 MiB |
| Bun JIT C bytes/original hash | 36.2 | 82.2 | 86.5 | 176.9 | 69.9 MiB |
| Bun JIT D bytes/optimized hash | 30.7 | 73.2 | 78.8 | 158.6 | 64.0 MiB |
| Bun AOT A string/original hash | 13.4 | 13.3 | 37.5 | 42.1 | 46.5 MiB |
| Bun AOT B string/optimized hash | 13.3 | 13.1 | 39.0 | 42.9 | 45.9 MiB |
| Bun AOT C bytes/original hash | 13.7 | 13.4 | 36.0 | 39.9 | 41.6 MiB |
| Bun AOT D bytes/optimized hash | 13.4 | 13.2 | 35.7 | 40.0 | 41.8 MiB |
| Rust release reference | 6.4 | 6.2 | 23.2 | 23.1 | 9.6 MiB |

At the smaller corpus size, startup remains a substantial part of every CLI invocation and the AOT factorial differences are too small for a reliable ordering. The `corpus-x4` workload is the useful scaling case. Its raw cell medians already suggest the shape of the result: the optimized-hash JIT cell and both byte-oriented cells use less memory, while the byte-oriented AOT cells have lower wall and CPU medians.

## Factorial effects

The primary factorial evidence is computed per repetition before summarizing. This is less fragile than subtracting independent cell medians because execution position rotates within each repetition. For each repetition:

- hash main effect: `((B - A) + (D - C)) / 2`
- representation main effect: `((C - A) + (D - B)) / 2`
- interaction: `(D - C) - (B - A)`
- combined effect: `D - A`

Negative cost deltas favor the optimized or changed representation. For interaction, negative means reinforcement and positive means neutralization. The table reports medians with negative/positive repetition counts in parentheses. These counts are sign evidence, not statistical significance tests.

| runtime | metric | hash main effect | representation main effect | interaction | combined D−A |
|---|---|---:|---:|---:|---:|
| Bun JIT | wall ms | -5.0 (12/6) | -5.1 (12/6) | -1.5 (10/8) | -6.5 (13/5) |
| Bun JIT | total CPU ms | -18.2 (15/3) | -15.0 (13/5) | -4.3 (10/8) | -27.8 (16/2) |
| Bun JIT | max RSS | -6.8 MiB (18/0) | -8.5 MiB (18/0) | -0.8 MiB (9/9) | -16.1 MiB (18/0) |
| Bun AOT | wall ms | +1.2 (8/10) | -3.1 (12/6) | -3.9 (13/5) | -2.1 (12/6) |
| Bun AOT | total CPU ms | +0.8 (8/10) | -3.5 (12/6) | -4.2 (12/6) | -1.9 (12/6) |
| Bun AOT | max RSS | -0.1 MiB (10/7) | -4.5 MiB (18/0) | +0.6 MiB (4/12) | -4.7 MiB (17/1) |

The most robust effect is memory representation economics. Byte-oriented scanning lowers `corpus-x4` maximum RSS in every repetition under both JIT and AOT. Under AOT it also has a modest negative wall/CPU direction, but only 12 of 18 repetitions are negative and the per-repetition ranges are wide; the effect is plausible, not a stable wall-time law.

The optimized hash loop is context-dependent. Under JIT it lowers total CPU in 15 of 18 repetitions and maximum RSS in all 18, with a negative wall median in 12 of 18. Under AOT its independent wall/CPU medians are slightly positive and its memory effect is absent or negligible. It therefore does not provide a stable cross-runtime wall-time win even though it removes the compiler warning.

The interaction does not establish reliable reinforcement. Several medians are negative and the AOT wall-time median is negative in 13 of 18 repetitions, but individual repetition ranges are wide and extend far across zero. Under JIT, interaction is close to sign-balanced. The strongest combined result is memory reduction, where the two transformations mostly add rather than multiply.

## Cost of structural hashing itself

The `--no-hash` diagnostic shows that the verification mechanism is a substantial share of this small analyzer's measured work:

| cell | with-hash wall ms | no-hash wall ms | median hash cost wall ms | share of with-hash wall | median hash cost total CPU ms |
|---|---:|---:|---:|---:|---:|
| Bun JIT A string/original hash | 80.6 | 52.4 | 31.4 | 39.0% | 56.1 |
| Bun JIT B string/optimized hash | 78.2 | 48.0 | 29.3 | 37.5% | 50.4 |
| Bun JIT C bytes/original hash | 87.2 | 48.3 | 34.5 | 39.5% | 66.7 |
| Bun JIT D bytes/optimized hash | 75.5 | 50.3 | 27.7 | 36.6% | 45.2 |
| Bun AOT A string/original hash | 37.8 | 28.5 | 9.0 | 23.8% | 11.8 |
| Bun AOT B string/optimized hash | 38.3 | 28.5 | 10.3 | 27.0% | 12.3 |
| Bun AOT C bytes/original hash | 34.3 | 26.5 | 8.0 | 23.2% | 9.9 |
| Bun AOT D bytes/optimized hash | 33.2 | 26.3 | 6.7 | 20.1% | 9.1 |
| Rust release reference | 23.0 | 21.6 | 1.3 | 5.7% | 1.3 |

This is a methodological result as important as the factorial decomposition. A large fraction of the measured Bun CLI cost comes from producing a structural hash whose purpose is to prove output equivalence. The paired wall-time delta is positive in at least 15 of 18 repetitions in every Bun cell. The Rust delta is much smaller and less stable: its median is positive, but only 12 of 18 pairs are positive. A production analyzer that only needs counts, diagnostics or a serialized tree would not necessarily pay the hashing cost. DT3-style implementation comparisons can therefore overstate the absolute cost of realistic analysis work, especially in Bun, even though the hash is applied consistently across cells.

The diagnostic does not prove that the optimized hash arithmetic is ineffective. It removes the complete hash traversal, including encoding and object traversal. The optimized arithmetic may reduce CPU inside that traversal, but the factorial and diagnostic evidence does not isolate a durable user-visible wall-time win for it.

## Compiler evidence

`bun compile --explain` behaves as expected at the structural level:

| variant | loop warning | potentially failing type guards | allocation entries classified `unknown` |
|---|---|---:|---:|
| A string/original hash | present | 26 | 30 |
| B string/optimized hash | absent | 26 | 30 |
| C bytes/original hash | present | 41 | 35 |
| D bytes/optimized hash | absent | 41 | 35 |

The optimized hash variants remove the warning; the byte-oriented variants introduce more typed-array and buffer operations whose guards remain visible. Yet the performance result does not follow the warning count: the hash specialization usually lowers JIT CPU and consistently lowers JIT memory, but does not win AOT wall time, while byte representation is the robust memory improvement. This confirms the DT3 warning that compiler diagnostics identify specialization opportunities but are not performance budgets.

## Interpretation

### The representation change is the robust memory optimization

At large input, byte-oriented scanning reduces maximum RSS in every repetition under both Bun JIT and Bun AOT. Its wall/CPU direction is favorable in medians under both runtimes but remains moderate and noisy. This is representation economics, not merely warning removal.

### The compiler-guided hash rewrite is real CPU/allocation work, not a latency guarantee

The optimized hash reduces JIT maximum RSS consistently and usually reduces JIT CPU; it may reduce JIT wall time. It does not retain an independent wall/CPU benefit under AOT. Treating warning removal as optimization would have overstated the result.

### The transformations do not strongly reinforce each other

The interaction is noisy and inconclusive despite several negative medians. There is no evidence here that byte representation and hash specialization multiply each other's benefits. Their combination is useful mainly because memory reductions accumulate and because neither transformation breaks the output contract.

### Equivalence verification itself has material cost

Structural hashing accounts for roughly one fifth to two fifths of measured Bun wall time in the diagnostic. Its Rust median share is much smaller and sign-unstable. That cost is controlled consistently across implementations, but it shapes the workload being measured. Future tooling experiments should state whether hashing is part of the production-like contract or only a laboratory verification mechanism.

## Validity perimeter and limits

- Linux x86_64, 8 logical CPUs, Bun 1.5.0 and the pinned Rust toolchain recorded in the artifact.
- One dependency-free hand-written CSS structural analyzer; not a complete CSS parser, linter or conformance suite.
- The pinned copied Actual CSS corpus is realistic input, while concatenation and x4 repetition are derived scaling workloads.
- Exact stdout equality covers the measured inputs only. It does not prove equivalence for every malformed byte sequence.
- The four TypeScript variants share the parsing state machine and output contract, but their runtime representations deliberately differ.
- The `--no-hash` flag adds a small amount of argument handling to every implementation; it is required for the diagnostic and is part of the measured source. This cost is small relative to parsing but not literally zero.
- The diagnostic measures the complete structural-hash traversal, not only arithmetic inside `mixByte`.
- Wall-time measurements remain noisy on this shared machine, especially below 50 ms and in JIT cells with wide tails. Raw samples, execution order and per-repetition factorial contrasts are committed.
- Rust is an external control, not a factorial cell. No additional languages, parsers, dependencies or Rust optimizations were introduced.

## Reproduction

```sh
make bench-aot-factorial-ci  # smaller CI probe plus assertions
make bench-aot-factorial     # full probe plus assertions
```

The committed full artifact is `benchmarks/results/aot-oriented-factorial.json`; build/compiler evidence is embedded there and also written to `benchmarks/results/aot-oriented-factorial-build.json`. CI artifacts are intentionally uncommitted.
