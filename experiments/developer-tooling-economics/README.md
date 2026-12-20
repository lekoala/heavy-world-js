# Developer Tooling Economics — DT1 Runtime Substitution

This probe asks whether an existing JavaScript command-line tool can be accelerated without rewriting it, and how much of the gap with a native Rust tool remains. The concrete case is **Stylelint 17.16.0** running on a copied CSS corpus from [Actual CSS](https://github.com/lekoala/actual-css), with **Biome 2.6.11** as a native cross-language reference.

It is not a linter quality comparison and not a general Rust-versus-TypeScript benchmark. The compared rule sets are a deliberately small conceptual intersection; rule implementations, CSS conformance databases and diagnostic wording differ.

## Measurement contract

The copied corpus is `src/css` from Actual CSS revision `985807759ebaddebbb7fccdc0a62cb5fa9c1eeb1`: 124 CSS files, 562,885 bytes, MIT licensed. The tree is measurement input, not vendored application code.

The operations are:

| operation | input | question |
|---|---|---|
| `version` | `--version` | minimal CLI admission and startup |
| `small-file` | one 321-byte component file | interactive feedback |
| `project100` | first 100 sorted corpus files | small project-wide lint |
| `project1000` | ten deterministic copies of those 100 files | project traversal and scaling |
| `large-file` | one 564,212-byte concatenation, with 122 top-level imports removed | parsing and AST traversal without file-level parallelism |
| `plugin-small-file` | small file plus `stylelint-order` | external plugin loading in Stylelint |
| `autofix-project100` | fresh project100 copy per run | transformation and rewrite orchestration |

The Stylelint cells are Node.js v24.11.1, Bun 1.5.0 JIT, a direct Bun bytecode executable and a Bun AOT executable compiled with `--aot-allow-code-from-disk`. The direct bytecode command is the candidate form: `bun build --compile --bytecode node_modules/stylelint/bin/stylelint.mjs`. Biome is invoked directly as its native Linux x86_64 binary, not through its Node.js package wrapper.

Twenty rules are conceptually mapped between Stylelint and Biome, for example `property-no-unknown` ↔ `correctness/noUnknownProperty`, `block-no-empty` ↔ `suspicious/noEmptyBlock` and `no-descending-specificity` ↔ `style/noDescendingSpecificity`. This is not proof of identical semantics. The artifact records the complete mapping and per-rule diagnostic counts.

Stylelint output equivalence is evaluated after sorting file results and warnings, because multi-file JSON emission order is scheduler-dependent. Under that canonical ordering, Node, Bun JIT and Bun AOT produce identical lint diagnostics for `small-file`, `project100`, `project1000` and `large-file`.

The cross-tool outputs are deliberately not identical. In `project100`, Stylelint reports 58 diagnostics: 40 descending-specificity, 6 duplicate selectors, 9 duplicate properties and 3 unknown pseudo-classes. Biome reports 56: 42 descending-specificity, 6 duplicate selectors and 8 duplicate properties. This is exactly why the probe treats Biome as a native reference implementation, not as a semantic replacement for Stylelint.

## Results

Values are medians of the committed full-artifact repetitions: 11 for `version`, 9 for `small-file`, `project100` and `large-file`, 4 for `project1000`, 7 for `plugin-small-file` and 5 for `autofix-project100`, interleaved across cells. Wall time is the short-lived CLI latency a developer perceives; total CPU is included because several implementations use background compilation, GC or worker threads. Ranges remain in the JSON artifact and are sometimes wide on this shared machine.

### Minimal startup: `--version`

| implementation | wall ms | total CPU ms | max RSS |
|---|---:|---:|---:|
| Node Stylelint | 188.6 | 291.0 | 87.9 MiB |
| Bun JIT Stylelint | 92.9 | 120.2 | 54.0 MiB |
| Bun bytecode Stylelint | not functional | — | — |
| Bun AOT Stylelint | 16.8 | 16.5 | 38.1 MiB |
| Biome native | 6.1 | 6.1 | 15.1 MiB |

The bytecode executable does not reach functional admission even for `--version`: it terminates with `SyntaxError: import.meta is only valid inside modules` in the bundled entrypoint. A second admission probe using `--format=esm` and embedding the Stylelint `package.json` as an asset gets past that module-format error, but then fails while reading package metadata through `/package.json`. Neither bytecode artifact reaches a lint measurement. The direct bytecode command exits 0 while itself reporting `error: Failed to generate bytecode for ./stylelint-bytecode`; it produces a 157.5 MiB executable in 219.2 ms, but size and process exit status do not imply either successful bytecode generation or a working tool.

### Interactive feedback: one small CSS file

| implementation | wall ms | total CPU ms | max RSS |
|---|---:|---:|---:|
| Node Stylelint | 275.8 | 407.5 | 97.4 MiB |
| Bun JIT Stylelint | 158.2 | 199.8 | 62.4 MiB |
| Bun AOT Stylelint | 24.9 | 25.2 | 43.6 MiB |
| Biome native | 14.3 | 17.3 | 34.4 MiB |

This is the strongest runtime-substitution result. Moving the same unmodified Stylelint CLI from Node to Bun JIT reduces median latency from 275.8 to 158.2 ms; Bun AOT reduces it to 24.9 ms. The remaining difference with Biome is 10.6 ms median wall time in this cell, not an order of magnitude.

That does not mean TypeScript AOT generally equals Rust. It means that for a very small lint invocation, startup and module-loading work dominate sufficiently that removing them changes the practical comparison.

### Project scaling

| implementation | project100 wall ms | project100 total CPU ms | project1000 wall ms | project1000 total CPU ms |
|---|---:|---:|---:|---:|
| Node Stylelint | 706.6 | 1,230.0 | 2,464.6 | 3,938.8 |
| Bun JIT Stylelint | 520.2 | 1,007.9 | 2,209.2 | 3,903.6 |
| Bun AOT Stylelint | 293.1 | 315.7 | 1,940.2 | 2,230.1 |
| Biome native | 29.3 | 92.6 | 112.8 | 582.1 |

At project scale the native tool remains far ahead in wall latency: roughly 10.0× faster than AOT Stylelint at 100 files and 17.2× at 1000 files in this run. Bun AOT still improves Stylelint substantially over Node and Bun JIT, but it does not close the architectural gap.

CPU time narrows the gap less than wall time might suggest. Biome uses parallelism efficiently across files: at 1000 files it consumes 582.1 ms CPU while finishing in 112.8 ms wall. Stylelint's CPU consumption exceeds its wall time partly because runtime compilation, GC and other background work are counted; these are real costs of the CLI even when not all are lint algorithm work.

### One large file

| implementation | wall ms | total CPU ms | max RSS | diagnostics |
|---|---:|---:|---:|---:|
| Node Stylelint | 682.1 | 1,207.8 | 214.4 MiB | 192 |
| Bun JIT Stylelint | 515.7 | 1,064.4 | 174.4 MiB | 192 |
| Bun AOT Stylelint | 303.8 | 323.8 | 95.9 MiB | 192 |
| Biome native | 351.8 | 354.3 | 149.9 MiB | 190 |

The single-file shape reverses the intuitive scaling story: Biome's project-level parallelism cannot help in the same way, and its median is in the same range as AOT Stylelint. This is not evidence that AOT Stylelint is “faster than Rust”; diagnostics are not identical and the implementations use different parsers and rule internals. It is evidence that input shape and internal architecture can matter as much as implementation language once startup is removed.

### External plugin loading

Common and plugin configurations are measured in pairs within each repetition, alternating which one runs first. The last column is the median of the paired per-repetition differences, not the difference between the two displayed medians. Bun JIT differences include negative samples and are noisy; the AOT paired differences are consistently positive in this artifact.

| implementation | common rules, small file wall ms | plugin config, small file wall ms | median paired difference |
|---|---:|---:|---:|
| Node Stylelint | 262.0 | 286.8 | +20.4 |
| Bun JIT Stylelint | 154.3 | 163.2 | +12.6 |
| Bun AOT Stylelint | 23.4 | 102.8 | +78.9 |

The AOT executable was intentionally compiled with `--aot-allow-code-from-disk` so that external code can load. It does load `stylelint-order` when the repository `node_modules` tree is resolvable, but the plugin path is much more expensive than the compiled built-in-rule path. This is consistent with dynamically loaded code not receiving the same static compilation benefit, though this probe does not isolate interpreter/JIT policy inside the AOT runtime.

The isolation probe gives the distribution boundary: when the executable, input and configuration are copied outside the repository so `stylelint-order` cannot resolve from `node_modules`, the common-rule configuration still exits successfully, while the plugin configuration exits 78 with `Could not find "stylelint-order"`. The measured AOT executable is therefore **not** a self-contained extensible Stylelint distribution.

### Autofix orchestration

The rewrite operation is explicitly not semantically equivalent. In the selected rule subset, Stylelint can fix duplicate properties; Biome 2.6.11 reports the corresponding diagnostics but has no safe fix for them. Median wall times are nevertheless useful as orchestration evidence:

| implementation | wall ms | diagnostics after rewrite pass |
|---|---:|---:|
| Node Stylelint | 687.7 | 49 |
| Bun JIT Stylelint | 519.4 | 49 |
| Bun AOT Stylelint | 303.6 | 49 |
| Biome native | 30.6 | 56 |

Biome's lower number must not be read as faster equivalent autofixing: it performs no corresponding property-removal fix in this configuration. The result mainly shows that autofix economics must compare actual transformation coverage before comparing speed.

## Interpretation

### Runtime substitution is real, but only for the part of cost caused by runtime startup and module loading

The unmodified Stylelint CLI becomes dramatically cheaper for small invocations under Bun AOT. This supports the hypothesis that some CLI tools do not need to be rewritten merely to remove startup latency. The effect is much smaller as useful work grows: at 1000 files, AOT improves Stylelint but remains far behind Biome.

### Bytecode packaging is a negative result, not a slower-but-working middle mode

The direct bytecode executable is not a functional substitution cell in this probe. It compiles, but cannot run the unmodified Stylelint CLI. This must not be averaged into performance conclusions. DT4 should investigate which packaging adaptations are legitimate and which change the tool's extension or filesystem contract.

### Native-tool advantage is not only “Rust is faster”

Biome's largest advantage appears when many files can be scanned and processed in parallel. In the single large-file workload, AOT Stylelint and Biome are in the same median wall-time range. That does not erase the large project-scale gap; it shows that architecture, parallelism, parser representation and input shape are separate variables.

### Extensibility changes the economics of AOT

Allowing code from disk preserves a form of extensibility, but the plugin path costs +78.9 ms median on a small file in this artifact and is not distribution-complete without `node_modules`. “Compile the CLI” and “compile the plugin ecosystem” are different problems.

## Validity perimeter and limits

- Linux x86_64, 8 logical CPUs, Node.js v24.11.1, Bun 1.5.0, Stylelint 17.16.0, Biome 2.6.11, stylelint-order 9.0.0.
- Stylelint 17.16.0 is used because it supports the measured Node.js version; Stylelint 18.2.0 declares a newer Node.js engine range.
- One copied Actual CSS revision; the corpus is real but the selected lint configuration is a measurement fixture, not the upstream project's own lint policy.
- The 1000-file input repeats files deterministically. It measures scaling with file count, not the diversity of a real 1000-file application.
- The large input is derived by concatenating sources and removing import statements; it is a parsing workload, not a naturally authored monolithic stylesheet.
- The conceptual rule mapping does not guarantee identical semantics. Canonical diagnostics are identical only across the three functional Stylelint runtime modes, not across Stylelint and Biome.
- Measurements use default tool parallelism. This is appropriate for CLI economics but does not isolate language performance. DT3 must use same-algorithm implementations for that question.
- The probe uses a warm filesystem cache and interleaved repetitions on one machine. It does not measure cold package installation, first-use disk cache, Windows/macOS, or distribution download cost.
- Biome's Node.js package wrapper is deliberately bypassed; measuring the wrapper would answer a different packaging question.

## Reproduction

```sh
make bench-tooling-ci  # smaller CI probe plus assertions
make bench-tooling     # full probe plus assertions
```

The committed full artifact is `benchmarks/results/tooling-economics.json`; build evidence is embedded in that artifact and also written to `benchmarks/results/tooling-economics-build.json`. CI artifacts are intentionally uncommitted.

## Follow-up probes

- [DT3 — AOT-oriented Design](dt3-aot-oriented-design.md): same-algorithm JavaScript, TypeScript and Rust analyzer implementations, separating runtime substitution from implementation design.
- [DT3 Factorial Follow-up](dt3-factorial-follow-up.md): separates scanner representation from compiler-guided hash specialization and measures the cost of structural hashing itself.
