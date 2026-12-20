# Reproduce the experiments

The repository is a measurement laboratory, not a packaged tool. Reproduction means regenerating probe artifacts and running structural assertions inside the documented validity perimeter.

## Requirements

- Linux x86_64 for the published measurements;
- Node.js 24+;
- Bun 1.5+;
- a C compiler for the small `wait4` measurement helper;
- `rustc` for the Rust reference and development-loop lanes.

Install pinned JavaScript dependencies:

```sh
bun install
```

## Fast validation

```sh
make check
make check-public-pages
make ci
```

`make ci` runs the CI-sized probes and assertions. Most CI-sized artifacts are local and gitignored, but some legacy probes write committed artifact paths; full probes can also rewrite benchmark artifacts. Always inspect `git status` and keep only intentional artifact updates.

## Public documentation

```sh
make docs
make check-public-pages
```

The generated pages must remain reproducible from `scripts/build-public-pages.mjs` and the committed artifacts.

## Experiment commands

| Research area | CI-sized command | Full command |
|---|---|---|
| AOT Runtime Shift | `make bench-aot-ci` | `make bench-aot` |
| Runtime Shift Transfer | `make bench-transfer-ci` | `make bench-transfer` |
| Type validation contract | `make bench-type-validation-t1` | `make bench-type-validation-t1` |
| Validation lifecycle | `make bench-type-validation-t2-ci` | `make bench-type-validation-t2` |
| Compiler provisioning | `make bench-compiler-provisioning-ci` | `make bench-compiler-provisioning` |
| Rendering Economics | `make bench-rendering-ci` | `make bench-rendering` |
| Dependency Economics D1+D2 | `make bench-decision-workload-ci` | `make bench-decision-workload` |
| Dependency Economics D3 | `make bench-decision-workload-d3-ci` | `make bench-decision-workload-d3` |
| Dependency Economics D4 validation scaling | `make bench-validation-scaling-ci` | `make bench-validation-scaling` |
| Developer Tooling DT1 | `make bench-tooling-ci` | `make bench-tooling` |
| DT3 AOT-oriented design | `make bench-aot-oriented-ci` | `make bench-aot-oriented` |
| DT3 factorial follow-up | `make bench-aot-factorial-ci` | `make bench-aot-factorial` |
| Development Loop Economics | `make bench-development-loop-ci` | `make bench-development-loop` |

Additional behavioral validation:

```sh
make test-decision-workload
```

## Evidence layout

- Detailed experiment reports live under `experiments/`.
- Raw committed artifacts live under `benchmarks/results/`.
- Public synthesized pages live under `docs/`.
- Most CI-sized artifacts are intentionally local and gitignored; check the Makefile for exact output paths.

Always read the experiment report before interpreting a number. Runtime versions, dependency revisions, workload shape, platform and correctness contract are part of the evidence.
