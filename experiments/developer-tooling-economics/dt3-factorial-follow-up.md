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

Structural hashing is part of the equivalence mechanism, not necessarily part of every real analyzer. A separate diagnostic therefore reruns `corpus-x4` with `--no-hash`. This diagnostic skips the whole structural-hash traversal — tree traversal, string encoding and hash mixing — so it measures the cost of the verification mechanism as implemented here, not only the cost of the optimized arithmetic loop. Hash and no-hash invocations are paired, with their order alternated inside each repetition.

## Primary workload results

Values are medians from the committed full artifact. Wall time is developer-visible CLI latency; total CPU is user plus system CPU for the short-lived process and can exceed wall time because runtimes use background compilation, GC or other threads.

| cell | corpus wall ms | corpus total CPU ms | corpus-x4 wall ms | corpus-x4 total CPU ms | corpus-x4 max RSS |
|---|---:|---:|---:|---:|---:|
| Bun JIT A string/original hash | 37.0 | 86.2 | 85.7 | 182.1 | 80.6 MiB |
| Bun JIT B string/optimized hash | 32.4 | 76.6 | 81.8 | 170.4 | 73.3 MiB |
| Bun JIT C bytes/original hash | 36.6 | 87.6 | 87.3 | 183.0 | 69.3 MiB |
| Bun JIT D bytes/optimized hash | 32.2 | 74.1 | 82.8 | 171.3 | 64.1 MiB |
| Bun AOT A string/original hash | 13.6 | 13.4 | 41.1 | 46.3 | 46.1 MiB |
| Bun AOT B string/optimized hash | 14.2 | 13.9 | 39.8 | 45.6 | 46.2 MiB |
| Bun AOT C bytes/original hash | 13.6 | 13.4 | 38.0 | 42.9 | 41.9 MiB |
| Bun AOT D bytes/optimized hash | 13.5 | 13.4 | 36.4 | 41.6 | 42.0 MiB |
| Rust release reference | 6.4 | 6.3 | 23.6 | 23.3 | 9.6 MiB |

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
| Bun JIT | wall ms | -4.7 (13/5) | +1.2 (7/11) | -7.2 (11/7) | -4.3 (13/5) |
| Bun JIT | total CPU ms | -16.3 (18/0) | -3.0 (10/8) | +0.9 (9/9) | -20.2 (17/1) |
| Bun JIT | max RSS | -6.6 MiB (18/0) | -9.2 MiB (18/0) | +2.3 MiB (4/13) | -16.0 MiB (18/0) |
| Bun AOT | wall ms | -0.3 (9/9) | -2.9 (11/7) | -1.8 (10/8) | -4.3 (12/6) |
| Bun AOT | total CPU ms | -0.4 (9/9) | -3.1 (11/7) | -2.8 (10/8) | -4.9 (12/6) |
| Bun AOT | max RSS | +0.3 MiB (8/10) | -4.4 MiB (18/0) | -0.6 MiB (11/7) | -4.6 MiB (16/2) |

The most robust effect is memory representation economics. Byte-oriented scanning lowers `corpus-x4` maximum RSS in every repetition under both JIT and AOT. Under AOT it also has a modest negative wall/CPU direction, but only 11 of 18 repetitions are negative; the effect is plausible, not a stable wall-time law.

The optimized hash loop is context-dependent. Under JIT it lowers total CPU in all 18 repetitions and maximum RSS in all 18, with a negative wall median in 13 of 18. Under AOT its independent wall/CPU effect is almost exactly balanced (9 negative and 9 positive repetitions) and its memory effect is absent. It therefore does not provide a stable cross-runtime wall-time win even though it removes the compiler warning.

The interaction is not a reliable reinforcement effect. AOT medians are slightly negative, but sign counts are close and individual ranges are wide. Under JIT the negative wall-time interaction must be read together with the positive representation main effect: it mostly offsets the cost of combining representations rather than creating additional benefit, and the combined variant is not materially better in wall time than the optimized-hash string variant alone. The strongest combined result is memory reduction, where the two transformations mostly add rather than multiply.

## Cost of structural hashing itself

The `--no-hash` diagnostic shows that the verification mechanism is a substantial share of this small analyzer's measured work:

| cell | with-hash wall ms | no-hash wall ms | median hash cost wall ms | share of with-hash wall | median hash cost total CPU ms |
|---|---:|---:|---:|---:|---:|
| Bun JIT A string/original hash | 85.0 | 54.1 | 31.6 | 37.2% | 60.5 |
| Bun JIT B string/optimized hash | 81.7 | 50.7 | 29.5 | 36.1% | 46.4 |
| Bun JIT C bytes/original hash | 86.9 | 52.1 | 31.1 | 35.8% | 57.7 |
| Bun JIT D bytes/optimized hash | 85.4 | 49.4 | 32.5 | 38.1% | 55.6 |
| Bun AOT A string/original hash | 39.9 | 29.3 | 10.4 | 26.0% | 12.4 |
| Bun AOT B string/optimized hash | 40.1 | 29.0 | 11.2 | 27.9% | 13.8 |
| Bun AOT C bytes/original hash | 38.3 | 27.6 | 8.9 | 23.2% | 11.1 |
| Bun AOT D bytes/optimized hash | 36.6 | 27.7 | 8.6 | 23.5% | 10.5 |
| Rust release reference | 25.2 | 21.8 | 3.2 | 12.9% | 3.2 |

This is a methodological result as important as the factorial decomposition. A large fraction of the measured CLI cost comes from producing a structural hash whose purpose is to prove output equivalence. The paired wall-time delta is positive in at least 14 of 18 repetitions in every cell, and in all 18 repetitions for five of the eight Bun cells. A production analyzer that only needs counts, diagnostics or a serialized tree would not necessarily pay that cost. DT3-style implementation comparisons can therefore overstate the absolute cost of realistic analysis work, even though the hash is applied consistently across cells.

The diagnostic does not prove that the optimized hash arithmetic is ineffective. It removes the complete hash traversal, including encoding and object traversal. The optimized arithmetic may reduce CPU inside that traversal, but the factorial and diagnostic evidence does not isolate a durable user-visible wall-time win for it.

## Compiler evidence

`bun compile --explain` behaves as expected at the structural level:

| variant | loop warning | potentially failing type guards | allocation entries classified `unknown` |
|---|---|---:|---:|
| A string/original hash | present | 26 | 30 |
| B string/optimized hash | absent | 26 | 30 |
| C bytes/original hash | present | 41 | 35 |
| D bytes/optimized hash | absent | 41 | 35 |

The optimized hash variants remove the warning; the byte-oriented variants introduce more typed-array and buffer operations whose guards remain visible. Yet the performance result does not follow the warning count: the hash specialization is useful CPU/allocation evidence under JIT but neutral in AOT wall time, while byte representation is the robust memory improvement. This confirms the DT3 warning that compiler diagnostics identify specialization opportunities but are not performance budgets.

## Interpretation

### The representation change is the robust memory optimization

At large input, byte-oriented scanning reduces maximum RSS in every repetition under both Bun JIT and Bun AOT. Its wall/CPU improvement is clearest under AOT but remains moderate and noisy. This is representation economics, not merely warning removal.

### The compiler-guided hash rewrite is real CPU/allocation work, not a latency guarantee

The optimized hash reduces JIT CPU and memory consistently and may reduce JIT wall time. It does not retain an independent wall/CPU benefit under AOT. Treating warning removal as optimization would have overstated the result.

### The transformations do not strongly reinforce each other

The interaction is noisy and close to sign-balanced. There is no evidence here that byte representation and hash specialization multiply each other's benefits. Their combination is useful mainly because memory reductions accumulate and because neither transformation breaks the output contract.

### Equivalence verification itself has material cost

Structural hashing accounts for roughly one quarter to two fifths of measured Bun wall time in the diagnostic and about one eighth of the Rust reference median. That cost is controlled consistently across implementations, but it shapes the workload being measured. Future tooling experiments should state whether hashing is part of the production-like contract or only a laboratory verification mechanism.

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
