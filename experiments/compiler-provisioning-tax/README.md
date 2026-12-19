# Compiler Provisioning Tax

This probe is a narrow Dependency Economics experiment. It asks whether Typia's native transformer provisioning cost is a durable per-environment cost, or whether the expensive native compilation can be performed once and its result reused.

It follows the T2 discovery that a cold Typia/`ttsc` cache contained about 2.71 GiB of mostly intermediate Go compilation artifacts. This probe does not remeasure validation semantics or validator runtime performance.

## Questions

1. What does a truly cold environment cost when the Bun install cache, ttsc cache, Go build cache and Go module cache are all empty?
2. Can a precompiled native transformer plugin avoid Go compilation entirely in a fresh project?
3. What does validator regeneration cost after a semantic TypeScript interface edit, both as a one-shot compile and through `ttsc --watch`?

## Measurement contract

The measured project is the committed Typia validation project in this repository, cloned to a temporary path for fresh-project cells. The same pinned dependency set is used throughout: Typia 15.5.0, ttsc 0.38.5, TypeScript 7.0.2 and Bun 1.5.0.

In this repository, `bun install` does not invoke `ttsc` or manufacture the transformer. That work is deferred to `ttsc prepare` or the first compile/direct-execution path that needs the plugin. "Installation" in the questions therefore means complete environment provisioning through first usable compiler, not only the package-manager step.

The probe distinguishes four cache layers:

- the Bun package/install cache;
- the ttsc plugin cache;
- the Go build cache used while constructing the plugin;
- the Go module cache containing downloaded Go sources.

The truly cold cell passes an absent explicit directory to `bun install --cache-dir`, sets `TTSC_CACHE_DIR` and `TTSC_GO_CACHE_DIR` to an absent isolated ttsc tree, and sets `GOMODCACHE`/`GOPATH` to absent isolated directories. ttsc passes its dedicated Go build root to the compiler as `GOCACHE` for the actual build. A separate negative control runs `bun install --offline` against an explicitly empty isolated cache; it must fail with an empty cache; in the measured environment, where the repository installation has populated the host-global cache, this is a negative control against silent fallback to that cache when `--cache-dir` is used. Non-cold fresh-project cells use `bun install --offline` after the repository installation so the CI probe does not need registry access.

All temporary clones, transplants and cold caches live below a fresh system temporary directory and are removed in a `finally` path. The probe does not create additional working directories in the repository. Logical cache bytes are uncompressed local file bytes, not network-transfer bytes.

The important structural control is not timing: a reused plugin must preserve the same plugin key, leave the isolated Go build cache empty and produce identical generated output. One cell copies the small `plugins` cache tree; a stricter cell copies only the executable at `plugins/<key>/plugin`. Copying a binary into a cache is treated as a feasibility measurement of ttsc cache admission, not as proof of an official signed distribution channel or a secure supply chain.

Reported cache sizes are logical file bytes. They are not additive disk-block measurements, especially where Bun may use hard links between its cache and `node_modules`.

## Results

Results are written to `benchmarks/results/compiler-provisioning-tax.json` by `make bench-compiler-provisioning`. CI writes the smaller `benchmarks/results/ci-compiler-provisioning-tax.json` artifact and skips the network-dependent truly cold cell.

### Truly cold installation

One single-shot cold environment was measured with a fresh source copy, an empty Bun cache, an empty ttsc cache, an empty Go build cache and an empty Go module cache:

| stage or artifact | measured value |
|---|---:|
| `bun install --frozen-lockfile` | 627 ms |
| first `ttsc -p tsconfig.typia.json` compile, including Go module download and native plugin construction | 148.2 s |
| end-to-end wall time for these two stages | 148.8 s |
| Bun cache logical size | 243.4 MiB |
| `node_modules` logical package payload | 243.4 MiB |
| bundled `@ttsc/linux-x64` Go SDK logical package payload within it | 150.7 MiB |
| Go module cache logical size | 276.2 MiB |
| ttsc cache logical size | 2.714 GiB |
| ttsc Go build cache within it | 2.683 GiB |
| reusable plugin cache within it | 31.9 MiB |

The compile produced the same plugin key as the donor cache: `40d420989d821bbe4ba4985970ac84a9`. This confirms that the key is stable across the original and freshly cloned project paths for the pinned inputs measured here.

T2 had measured 120.6 s when the host Go module cache was already populated but ttsc/Go build caches were empty. The difference from this 148.2 s full-cold run is about 27.6 s, but that comparison crosses separate single runs and includes network variability; it is contextual evidence, not a controlled marginal download cost.

### Precompiled plugin reuse

The decisive structural result is positive: copying the correctly keyed plugin artifact was enough to avoid Go compilation completely. This held both for the whole small `plugins` cache tree and for copying only `plugins/<key>/plugin` into a fresh cloned project.

| cell | first compile ms | subsequent median ms | Go build cache | plugin key |
|---|---:|---:|---:|---|
| original project, existing plugin cache | 2218.8 | 566.3 | 0 bytes | unchanged |
| whole plugin tree transplanted, same project | 2594.0 | 503.7 | 0 bytes | unchanged |
| whole plugin tree transplanted, fresh clone | 3033.3 | 642.6 | 0 bytes | unchanged |
| binary-only transplant, fresh clone | 2810.9 | 572.2 | 0 bytes | unchanged |

In all transplant cells, ttsc did not print its source-plugin build message, the isolated Go build cache stayed empty, no second plugin key appeared and the generated validator hash was identical to the warm reference. The reusable binary itself is 33,485,362 bytes (31.9 MiB), statically linked, with debug information. The first invocation still cost about 2.2–3.0 s even when no compilation occurred; subsequent invocations were around 0.50–0.64 s in this small project. Plugin reuse removes native compilation, not all first-use loader/cache work.

This is evidence that the 2.68 GiB Go build cache is construction residue/acceleration state rather than a required runtime artifact. It is not yet evidence of a complete distribution design: a real precompiled-plugin mechanism would need versioned cache keys, platform coverage and supply-chain trust metadata.

### Incremental validator regeneration

The semantic edit changed `tags.MaxLength<200>` to `tags.MaxLength<201>` in the Typia validator interface. Structural assertions required the generated validator hash to change after the edit and return exactly to the baseline hash after restoration.

| feedback path | measured latency |
|---|---:|
| first baseline compile in the fresh project | 2805.7 ms |
| one-shot edit regeneration, two cycles | 547.8–581.7 ms |
| one-shot restore regeneration, two cycles | 566.4–599.6 ms |
| `ttsc --watch` initial startup/build | 2112.1 ms |
| watch-mode edit feedback, two cycles | 641.0–723.8 ms |
| watch-mode restore feedback, two cycles | 618.0–858.8 ms |

For this deliberately small project, the edit-feedback cost is sub-second once the plugin exists. One-shot regeneration and watch-mode feedback are in the same narrow range; the measurements do not show a large hidden watch-mode penalty or a large resident-compiler advantage. Neither result transfers automatically to a large application graph.

## Interpretation

Within this validity perimeter, the expensive native compilation is not intrinsically a per-environment requirement. A correctly keyed 31.9 MiB plugin executable can be reused across fresh project paths with no Go build cache population. The multi-gibibyte cost is therefore better understood as a **compiler provisioning tax paid when the environment must manufacture the transformer**, not as the cost of every validation build.

The central architectural question becomes distribution and trust: whether the exact plugin artifact can be produced once for a well-defined dependency/platform matrix and then admitted safely by downstream environments. The measured cache-admission behavior makes that direction technically plausible for the pinned versions, while supply-chain authenticity and upstream support remain open questions.

## Architectural evidence independent of timing

The installed Typia 15.5.0 package documents `ttsc`/`ttsx` as the required compilation and direct-execution path; stock `tsc`, `ts-node` and `tsx` cannot apply the transform. Its package metadata declares the transformer through `ttsc.plugin.transform` and lists `ttsc` as a peer dependency. For the pinned version, this is therefore an assumed toolchain architecture rather than an accidental local implementation detail. These facts do not establish whether upstream will keep this architecture in future versions.

The installed ttsc 0.38.5 CLI exposes `ttsc prepare` for source-plugin construction and `ttsc cache paths --json` for CI cache selection. In this repository the command classifies `node_modules/.cache/ttsc/plugins` as the required root and `node_modules/.cache/ttsc/go-build` as an accelerator root. That static contract matches the measured size asymmetry: the multi-gibibyte Go object cache accelerates construction, while the required reusable artifact is the much smaller plugin executable.

The provisioning cost also includes a bundled toolchain dependency. On this Linux x64 host, `@ttsc/linux-x64` contains a Go SDK whose binary reports `go1.27.4 linux/amd64`; the package contributes 158,040,772 logical bytes (150.7 MiB) to the dependency payload. The installed ttsc resolver prefers this bundled SDK when present, with explicit and host toolchain overrides available. Therefore the measured host did not need a system Go installation, but it did need to download and retain a large toolchain package before any transformer construction could begin.

## Validity perimeter and limits

- Evidence is level 1 toolchain evidence on Linux x86_64 with 8 logical CPUs, not cross-platform or real-application transfer.
- The truly cold install cell is a single-shot measurement. Registry, module-proxy and network timing are environmental and must not be treated as stable benchmark constants. Its logical package/cache sizes are not compressed network-byte measurements.
- The project is deliberately small. Incremental regeneration latency may scale with project size, import graph shape and type complexity.
- Transplanting a binary shows that this ttsc version admits a correctly keyed cache artifact across fresh project paths on this machine. It does not prove official upstream support for distributing that artifact, nor supply-chain authenticity, reproducibility, cross-OS portability or forward compatibility.
- ttsc's cache key intentionally covers platform, toolchain, source and environment inputs. A distributable artifact would need versioned keying and trust metadata; a bare executable copied between unrelated environments is not a generally safe distribution design.
- First-use compile timings include process startup, native binary loading and cold metadata caches. They are not pure validator-generation time; copying the donor binary may also warm the operating-system page cache.
- The probe does not measure watch-mode memory retention, multi-file project scaling, upstream release-policy intent or a signed plugin distribution format.

