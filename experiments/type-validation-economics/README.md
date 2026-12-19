# Type & Validation Economics

## Status

Level 1 evidence: fundamental phenomenon isolation. This is a semantic conformance probe, not a benchmark and not a cross-framework transfer result.

Raw artifact: [`benchmarks/results/type-validation-t1.json`](../../benchmarks/results/type-validation-t1.json)

## Question

Before comparing validator performance, can representative validation approaches express the same runtime contract and produce equivalent outcomes?

The probe separates three questions that are often conflated:

1. Does the validator accept or reject the same values?
2. When it accepts, does it return the same value, object graph and mutability properties?
3. When it rejects, are error counts, paths, codes and messages equivalent enough to treat diagnostics as portable?

No latency, throughput, schema-construction cost or memory conclusion is drawn in T1.

## Target contract

The shared contract is `order-payload-contract-v1`:

- an exact root object with `reference`, `customer`, `items`, optional `coupon` and optional `note`;
- exact nested `customer` and line-item objects;
- a string reference matching `^ORD-[0-9]{6}$`;
- a simple constrained email-like string;
- integer numeric bounds, with no coercion;
- one to twenty line items;
- `coupon` may be absent, a string or `null`; a present `undefined` value is invalid;
- `note` may be absent or a string of at most 200 UTF-16 code units; a present `undefined` value is invalid;
- unknown properties are rejected at root and nested object levels;
- no coercion, transformation or default application;
- validation must not mutate its input;
- accepted output must be deeply equal to input.

Object identity is measured but is **not** prescribed by the target contract: a validator may return the input graph or a copy while still returning an equivalent value.

## Corpus

The corpus contains 32 deterministic cases:

- 5 positive cases, including minimal data, complete data, `coupon: null`, the 200-UTF-16-code-unit ASCII note boundary and the equivalent boundary written with 100 astral characters;
- 27 negative cases covering malformed input, missing properties, nested missing properties, unknown properties, pattern violations, integer and range violations, empty arrays, wrong nullability, present-`undefined` optional keys, an astral string over the UTF-16 boundary and coercion controls such as numeric strings and string booleans.

The corpus is intentionally small enough to inspect case by case. Agreement on this corpus is evidence of equivalence **on this corpus**, not a proof of complete schema semantics.

Each case is also classified by input domain:

| Input situation | Representable as JSON data | Representable in a JavaScript object graph |
|---|---:|---:|
| absent property | yes | yes |
| `coupon: null` | yes | yes |
| `coupon: undefined` present | no | yes |
| shared identity between two objects | no — `JSON.parse()` creates a tree, not the original graph | yes |

Thirty cases are JSON-representable. The two present-`undefined` cases are JavaScript-object cases. This distinction matters at the boundary: a validator immediately after `request.json()` cannot receive a JSON document containing `undefined`, while the same validator applied to an internally constructed or transformed object can. The classification does not mean JSON input preserves object identity or aliases; it does not.

## Implementations

| Implementation | Version | Role | Configuration |
|---|---:|---|---|
| `typescript-control` | none | deliberately unsafe control | casts unknown input to the static TypeScript type; no runtime validation |
| `@sinclair/typebox` | 0.34.52 | runtime validator | JSON Schema objects, `additionalProperties: false`, `Value.Check` |
| `zod` | 4.6.7 | runtime validator | `strictObject`, `exactOptional`, `safeParse` |
| `valibot` | 1.5.0 | runtime validator | `strictObject`, `exactOptional`, `safeParse` |
| `arktype` | 3.0.6 | runtime validator | per-object undeclared-key rejection, exact optional keys |

Versions are exact. ArkType 3 is intentionally included as a rapidly evolving research subject; the exact pin is part of the evidence.

Typia is not included in T1. Its generated validators require a build/transformation pipeline, so adding it here would mix contract equivalence with the lifecycle questions owned by T2. It remains a candidate implementation for T2 rather than a preselected winner.

## Results

### Acceptance and returned values

| Implementation | Target agreement | False accepts | False rejects | Accepted output deeply equal to input | Input mutation observed |
|---|---:|---:|---:|---|---|
| TypeScript control | 5/32 | 27 | 0 | yes | no |
| TypeBox `Value.Check` | 30/32 | 2 | 0 | yes | no |
| Zod strict exact optional | 31/32 | 1 | 0 | yes | no |
| Valibot strict exact optional | 32/32 | 0 | 0 | yes | no |
| ArkType reject undeclared | 32/32 | 0 | 0 | yes | no |

The TypeScript control behaves as expected for a negative control: static annotations alone accept every malformed runtime input. Its 5/32 agreement is only the five positive cases.

TypeBox diverges on exactly two cases: `coupon` or `note` present with the value `undefined`. Both are JavaScript-object-domain cases rather than JSON-representable inputs. `Type.Optional` treats those cases like absent optional keys in this configuration. This is not presented as a defect: JSON Schema semantics do not naturally model JavaScript's distinction between an absent property and a property present with `undefined`. It is nevertheless a real contract difference when the target does make that distinction, especially for internally constructed objects rather than data freshly produced by `JSON.parse()`.

Zod diverges on one additional boundary case: 101 astral characters are 202 UTF-16 code units and therefore invalid under the target, but Zod 4.6.7 accepts them. The measured behavior is consistent with counting Unicode code points rather than UTF-16 code units; this probe does not inspect or assert Zod's implementation mechanism. Valibot and ArkType agree with the target on every corpus case. Whenever two runtime validators accepted the same case, their accepted output values were also deeply equal.

### Object graph identity and freezing

For accepted positive cases:

| Implementation | Root reference | Nested customer/items references | Output frozen |
|---|---|---|---|
| TypeScript control | original | original | no |
| TypeBox `Value.Check` | original | original | no |
| Zod strict exact optional | copy | copies | no |
| Valibot strict exact optional | copy | copies | no |
| ArkType reject undeclared | original | original | no |

This is the central guarantee-propagation distinction found by T1. Even among validators that accept the valid positive cases, object-graph relationships differ:

- TypeBox `Value.Check` only checks and therefore returns the original input reference;
- ArkType preserves the original object graph for this non-transforming schema;
- Zod and Valibot returned copies at every measured object level — root, customer, items array and first line item — in this corpus and these pinned versions;
- none of the implementations froze the measured levels of the output object graph.

Similar validation verdicts therefore do **not** imply identical downstream aliasing, mutation-invalidation or memory behavior. Those consequences belong to T3, but T1 establishes that they exist before any timing measurement.

### Diagnostics are not portable

Even when validators agree on rejection, their diagnostics differ structurally.

Examples from the artifact:

- missing `reference`: TypeBox reports two errors (`Expected required property` and `Expected string`), while Zod, Valibot and ArkType each report one top-level error;
- unknown root property: TypeBox, Valibot and ArkType locate the error at `$.unexpected`; Zod reports `unrecognized_keys` at `$` with the key in the issue payload;
- `coupon: undefined`: Valibot's top-level message says `(string | null) but received undefined`; Zod's top-level union message is only `Invalid input`, with the concrete string/null branch failures nested below it;
- the astral-length divergence is semantic rather than diagnostic: a validator can agree on ASCII boundaries while using different string-length semantics for non-BMP characters;
- codes are library-specific (`typebox-type-*`, Zod issue codes, Valibot schema/action types and ArkType codes).

Therefore an implementation must not treat error count, exact path shape, code or message text as interchangeable merely because validators share a schema interface or reject the same input.

## Interpretation

1. **Runtime contract equivalence must be established before performance comparison.** Otherwise a benchmark can compare validators with different unknown-key, optional-key, coercion, copying or diagnostic semantics.
2. **The entry boundary determines which divergences are reachable.** A JSON boundary cannot produce present-`undefined` object properties, while an internal JavaScript boundary can. T2/T3 scenarios must therefore state whether validation happens immediately after parsing or later in an object graph.
3. **Interface compatibility is not semantic equivalence.** This probe does not test Standard Schema directly, but the observed differences reinforce that a shared interface cannot be assumed to imply identical contract semantics.
4. **The exact optional-key distinction is empirically important.** TypeBox's standard optional-property approximation differs from the explicit JavaScript target, while Zod `exactOptional`, Valibot `exactOptional` and ArkType optional keys express it in these configurations.
5. **String length is part of the contract.** The target deliberately uses UTF-16 code units. Zod diverges on an astral-character boundary that the other strict validators classify according to the target. ASCII-only conformance cases would have hidden that difference. Grapheme-cluster semantics remain outside this probe.
6. **Acceptance similarity can hide representation differences.** Copy-versus-original object identity differs even among validators that accept the valid positive cases. That difference is invisible if a probe compares only booleans or canonical JSON.
7. **Validation does not establish immutability.** No measured output level was frozen. A successful validation says nothing by itself about later mutations of the value or aliases to it. The mutation control is also limited: canonical comparison detects value changes in this acyclic corpus, not prototype changes, property-descriptor changes or temporary mutations restored before comparison.
8. **TypeScript types are not runtime proof.** The unsafe control accepts malformed input even when the desired static type is precise.

## Validity perimeter and limitations

- The corpus is finite and focused on one order payload. Agreement here is not proof of universal semantic equivalence.
- The probe runs under Bun direct TypeScript execution. No cross-runtime or cross-framework transfer is claimed.
- The schemas were written to approximate one strict target. Different application contracts may make other library defaults appropriate.
- Error normalization captures top-level errors and a small amount of nested union detail; it is not a complete diagnostic model.
- The target deliberately defines note length in UTF-16 code units so the corpus can expose implementation differences. Grapheme-cluster and normalization semantics are outside scope.
- Input mutation is reported as "not observed in this corpus", not as a universal library guarantee. Canonical comparison does not detect prototype/descriptor mutations or temporary mutations that are restored.
- Freezing is measured only at root, customer, items-array and first-item levels; it is not a proof of deep immutable structure.
- The structural assertions intentionally pin characterization results for these exact versions. They are regression controls for the artifact, not permanent claims that changed future library behavior would be incorrect.
- No performance, memory, schema-construction, startup or build cost is measured here.
- Typia, TypeBox compilation strategies, ArkType precompilation and Bun application AOT are deliberately deferred to lifecycle work.

## Follow-up implications

T2 should not time all implementations as if they were one undifferentiated matrix. It should first separate validators into semantic classes established here:

- unsafe TypeScript control;
- check-only/original-graph validation represented by TypeBox `Value.Check`;
- strict parsing/copying validation represented by Zod and Valibot, while preserving their measured Unicode-length difference;
- non-transforming original-graph validation represented by ArkType in this corpus.

Lifecycle measurements can then compare preparation, first validation, warm validation, memory and artifact cost within and across those classes without confusing semantic differences with performance differences. T2 should distinguish idiomatic library performance from strategies that produce comparable downstream guarantees, including any explicit copy or normalization needed to make those guarantees comparable. It should also state whether the measured input is freshly parsed JSON or a JavaScript object graph.

T3 should explicitly test mutation, aliasing and repeated downstream consumption. T1 already shows why that experiment is necessary: equal validation verdicts do not imply the same propagation guarantee.


---

# T2 — Validation Lifecycle

## Status

Level 1 evidence: fundamental phenomenon isolation under Bun 1.5.0 on one Linux x86-64 machine. This is not a cross-runtime, cross-framework or real-application transfer result.

Raw artifacts:

- runtime measurements: [`benchmarks/results/type-validation-lifecycle.json`](../../benchmarks/results/type-validation-lifecycle.json)
- build, typechecking, artifact-size and compiler-explain measurements: [`benchmarks/results/type-validation-lifecycle-build.json`](../../benchmarks/results/type-validation-lifecycle-build.json)
- compact Bun compiler explanations: `benchmarks/results/validation-*-explain.txt`

## Question

Where does validation work happen in the lifecycle: schema definition, typechecking, validator generation, application bundling, process startup, first validation or warm validation? What is moved by validator precompilation, and what is moved separately by Bun application AOT compilation?

The probe deliberately treats these as different movements of work:

1. **validator compilation or generation** — TypeBox `TypeCompiler`, ArkType runtime type construction/lazy compilation, ArkType `@ark/aot` precompilation or Typia `ttsc` generation;
2. **application bundling** — Bun bundle construction;
3. **application AOT compilation** — `bun compile --production` consuming the already bundled artifact.

It also records compiler-visible structure and sampled runtime profiles without treating either one as a complete call graph.

## Measurement contract

The measured valid input is T1 `valid-complete`; the invalid input is T1 `unknown-root-property`. Both are JSON-representable. Each measured process serializes them, parses them once with `JSON.parse()`, then reuses the resulting object graphs for warm validation. JSON parsing is excluded from the validation timings. Correctness controls still use the full T1 JavaScript-object corpus, including the present-`undefined` cases.

The implementation factory is invoked after module loading so schema preparation can be measured separately from process startup. Process startup is the wall clock for a short-lived process that loads the entrypoint, prepares the validator and exits; it includes output and teardown common to the harness. First valid validation is measured once per measurement process after preparation, in a process that continues into the warm loops. First invalid validation is measured in an independent measurement process so it is not affected by a prior valid validation; that process also continues into the same warm-loop shape to avoid early-exit timing artifacts. Warm validation is the median across three measured processes, each running 1,000 warmup iterations then 50,000 measured iterations. Cold-start measurements use seven process repetitions.

Uninstrumented timing runs are separate from `bun:jsc.profile()` observation runs. Profiles are sampled at 100 microseconds and are never mixed into timing summaries. Short first validations often produce zero or only a few samples; that visibility limit is part of the evidence, not a defect in the timing artifact.

Invalid-input timings are diagnostic-inclusive because the harness requests an error count. They are **not** diagnostically equivalent across libraries: error count, shape and cost remain library-specific even when verdicts agree. `structured-clone-control` isolates deep-copy work as a normalization-cost reference. It does not by itself prove the cost of a combined validate-then-copy strategy.

## Implementations

| Implementation | Exact version/toolchain | Lifecycle strategy |
|---|---|---|
| `typescript-control` | no runtime library | unsafe static-type control; no validation work |
| `structured-clone-control` | no runtime library | deep-copy control; no validation work |
| `typebox-runtime` | `@sinclair/typebox` 0.34.52 | schema object plus `Value.Check` at runtime |
| `typebox-compiled` | `@sinclair/typebox` 0.34.52 | `TypeCompiler.Compile` during application initialization |
| `zod-runtime` | Zod 4.6.7 | strict schema construction plus `safeParse` |
| `valibot-runtime` | Valibot 1.5.0 | strict schema construction plus `safeParse` |
| `arktype-runtime` | ArkType 3.0.6 | type construction in initialization, with substantial lazy work still visible at first validation |
| `arktype-precompiled` | ArkType 3.0.6 + `@ark/aot` 3.0.6 | validator construction moved into bundling |
| `typia-generated` | Typia 15.5.0 + `ttsc` 0.38.5 + TypeScript 7.0.2 | validator generated during TypeScript compilation |

The lockfile also pins `@typia/interface` 15.6.0 and `@typescript/typescript-linux-x64` 7.0.2. Direct TypeScript execution is intentionally unsupported for the ArkType-precompiled cell because direct execution cannot apply the bundler transform, and for the untransformed Typia cell because `typia.createValidateEquals` requires transformation.

## Correctness controls

Lifecycle implementation did not erase the T1 semantic differences:

| Implementation | Corpus mismatches |
|---|---:|
| TypeScript control | 27/32 |
| structured-clone control | 27/32 |
| TypeBox runtime/compiled | 2/32 — both present-`undefined` JavaScript-object cases |
| Zod | 1/32 — astral UTF-16 boundary |
| Valibot | 0/32 |
| ArkType runtime/precompiled | 0/32 |
| Typia generated | 3/32 — both present-`undefined` cases and the astral UTF-16 boundary |

Consequently the timing matrix must not be read as a comparison of perfectly equivalent contracts. Valibot and ArkType are the only measured implementations with complete target-corpus agreement. Typia's lifecycle result is still useful, but its semantic class differs in exactly the ways listed above.

## Build, feedback and artifact cost

Medians are repeated one-shot measurements in the same environment. They represent warm iterative build behavior, not a cold CI provisioner, except for the explicitly isolated Typia cold-toolchain measurement.

| Implementation | Bun check ms | Bun.build ms | Bundle KiB | AOT compile ms | AOT MiB | Explain causes | Warnings |
|---|---:|---:|---:|---:|---:|---:|---:|
| `typescript-control` | 72.3 | 3.8 | 9.9 | 544.7 | 75.1 | 43 | 0 |
| `structured-clone-control` | 85.6 | 3.7 | 9.9 | 589.3 | 75.1 | 43 | 0 |
| `typebox-runtime` | 67.3 | 12.6 | 79.3 | 720.8 | 75.3 | 143 | 12 |
| `typebox-compiled` | 66.6 | 11.4 | 98.7 | 674.0 | 75.6 | 230 | 19 |
| `zod-runtime` | 66.3 | 9.8 | 96.3 | 576.1 | 75.6 | 1134 | 10 |
| `valibot-runtime` | 91.6 | 7.5 | 16.9 | 521.7 | 75.1 | 175 | 0 |
| `arktype-runtime` | 76.0 | 19.7 | 383.5 | 1428.2 | 79.9 | 3107 | 10 |
| `arktype-precompiled` | 73.1 | 144.5 | 24.3 | 574.9 | 75.2 | 113 | 0 |
| `typia-generated` | 44.1 | 9.0 | 18.2 | 530.5 | 75.1 | 59 | 0 |

The `Bun.build` column is the marginal time inside the `Bun.build()` API call; the artifact also retains the enclosing one-shot helper wall time, which includes constant harness startup. The control bundle is about 9.9 KiB and is mostly shared measurement harness/corpus, so raw bundle differences rather than absolute sizes are the meaningful comparison. The AOT binary is dominated by the Bun runtime: even large validator-side bundle reductions move only a small fraction of the final executable size.

Bun `--explain` is run on the exact bundle consumed by application AOT compilation. Its cause count is compiler-visible residual structure, not a static call graph, not a function count and not a direct prediction of execution time. The contrast is nevertheless large: ArkType runtime exposes 3,107 causes and a 383.5 KiB bundle, while the precompiled ArkType artifact exposes 113 causes and a 24.3 KiB bundle. Zod exposes 1,134 causes; Typia exposes 59.

### Typia toolchain cost

The current Typia/`ttsc` toolchain has a distinct provisioning cost. With an intentionally empty isolated ttsc/Go cache, building the native Typia transformer took **120.6 s** and wrote **2.71 GiB** of cache content: **31.9 MiB** in the reusable plugin cache and **2.68 GiB** in the Go build cache. Once that plugin cache existed, project typechecking/validator generation took **458 ms** for this small project. The project-local cache footprint after the run was again about **2.71 GiB**, almost entirely Go build cache.

The cache is not the application validator and not a 2.71 GiB Typia binary. The exact cold measurement was 2,913,644,750 bytes — 2.91 GB in decimal units, or 2.71 GiB — split into 2,880,042,213 bytes of Go build cache, 33,485,704 bytes for the final statically linked plugin executable and 116,833 bytes of small ttsc metadata. Inspection of the regenerated cache found 1,491 files in `go-build`, of which 243 were Go package object archives totaling 2,744.2 MiB; the remaining build-cache metadata was only a few MiB. The largest single object archive was 189.6 MiB for `github.com/microsoft/typescript-go/internal/ast`.

The compilation target is `github.com/samchon/typia/packages/typia/native/cmd/ttsc-typia`, Typia's native transformer backend. Its embedded module metadata shows that it links Typia's native transformer, the `ttsc` host/shim packages and large parts of `github.com/microsoft/typescript-go` (`ast`, `checker`, `compiler`, `parser`, `printer`, `scanner`, `vfs` and related packages), plus smaller dependencies such as `golang.org/x/text`, `x/sys`, `x/sync`, `go-json-experiment/json`, `xxh3` and `cpuid`. The Go build cache retains intermediate package object archives for that dependency graph; it is not needed after the 31.9 MiB plugin executable has been produced. The separately downloaded Go module cache — including about 336 MiB for the TypeScript-Go module on this machine — was not isolated and is not included in the 2.71 GiB figure.

This is not the same cost as the 44 ms `bun check` feedback measurement: Bun typechecking does not prove the Typia transformer ran. The CI workflow therefore caches only the approximately 32 MiB reusable ttsc plugin cache plus small metadata and discards the multi-GiB Go build cache. That cache is a developer/provisioning optimization; it must not be confused with the measured cold cost.

## Runtime lifecycle results

| Implementation | Mode | Cold start ms | Schema prep ms | First valid ms | First invalid ms | Warm valid ns | Warm invalid ns | Cold max RSS MiB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `typescript-control` | `direct-ts` | 12.38 | 0.015 | 0.016 | 0.013 | 31 | 19 | 20.9 |
| `typescript-control` | `bundle` | 11.32 | 0.016 | 0.010 | 0.010 | 28 | 20 | 19.6 |
| `typescript-control` | `aot` | 6.17 | 0.001 | 0.000 | 0.000 | 1 | 1 | 20.9 |
| `structured-clone-control` | `direct-ts` | 13.32 | 0.015 | 0.022 | 0.021 | 208 | 121 | 21.0 |
| `structured-clone-control` | `bundle` | 11.39 | 0.014 | 0.020 | 0.019 | 209 | 120 | 19.8 |
| `structured-clone-control` | `aot` | 5.71 | 0.001 | 0.035 | 0.038 | 285 | 154 | 21.1 |
| `typebox-runtime` | `direct-ts` | 27.56 | 0.202 | 0.547 | 2.472 | 842 | 3226 | 28.4 |
| `typebox-runtime` | `bundle` | 15.17 | 0.297 | 0.599 | 2.544 | 962 | 3299 | 23.1 |
| `typebox-runtime` | `aot` | 6.13 | 0.229 | 0.262 | 0.352 | 1954 | 3395 | 22.1 |
| `typebox-compiled` | `direct-ts` | 31.84 | 3.918 | 0.173 | 2.091 | 213 | 2998 | 34.9 |
| `typebox-compiled` | `bundle` | 19.01 | 3.900 | 0.162 | 2.112 | 187 | 2881 | 27.2 |
| `typebox-compiled` | `aot` | 7.35 | 0.909 | 0.271 | 0.310 | 1079 | 2996 | 25.2 |
| `zod-runtime` | `direct-ts` | 31.39 | 3.109 | 2.643 | 3.647 | 1700 | 2912 | 32.5 |
| `zod-runtime` | `bundle` | 21.32 | 3.063 | 2.519 | 4.790 | 2122 | 2650 | 26.4 |
| `zod-runtime` | `aot` | 7.75 | 1.186 | 1.264 | 1.376 | 2458 | 3189 | 24.0 |
| `valibot-runtime` | `direct-ts` | 15.74 | 0.445 | 0.505 | 0.478 | 1055 | 879 | 22.5 |
| `valibot-runtime` | `bundle` | 12.50 | 0.357 | 0.454 | 0.518 | 1248 | 916 | 20.1 |
| `valibot-runtime` | `aot` | 6.87 | 0.211 | 0.122 | 0.114 | 1774 | 1087 | 22.0 |
| `arktype-runtime` | `direct-ts` | 43.56 | 2.122 | 18.109 | 17.194 | 221 | 949 | 34.8 |
| `arktype-runtime` | `bundle` | 30.80 | 1.768 | 15.494 | 16.702 | 198 | 854 | 28.5 |
| `arktype-runtime` | `aot` | 8.04 | 0.583 | 4.251 | 7.636 | 1760 | 3901 | 27.5 |
| `arktype-precompiled` | `bundle` | 13.27 | 0.016 | 0.289 | 0.673 | 179 | 491 | 20.2 |
| `arktype-precompiled` | `aot` | 6.11 | 0.000 | 0.057 | 0.155 | 214 | 667 | 21.8 |
| `typia-generated` | `bundle` | 12.27 | 0.017 | 0.407 | 0.806 | 462 | 1406 | 20.0 |
| `typia-generated` | `aot` | 6.00 | 0.001 | 0.066 | 0.105 | 367 | 711 | 21.2 |

Memory is maximum RSS of the short-lived child process. Warm measurements also record in-process heap/RSS, but their invalid-loop allocations make the warm high-water mark a memory-pressure signal rather than proof of retained live memory. Cold max RSS is therefore the cleaner comparison in this probe.

## What moved, and what did not

### 1. Schema preparation is not the whole preparation cost

ArkType runtime type construction costs about 1.8–2.1 ms in direct/bundle initialization, but the first valid validation still costs about 15.5–18.1 ms. Warm validation then drops to about 198–221 ns. This is a clear lazy-compilation/amortization pattern: the expensive work is not fully captured by measuring schema construction alone.

Precompiled ArkType removes almost all of that first-validation cost — 0.289 ms in the bundle and 0.057 ms in the AOT artifact in this run — while keeping the same corpus acceptance behavior. Typia similarly has near-zero runtime preparation because its validator is generated during `ttsc` compilation.

### 2. Application AOT startup and validator warm execution are separate questions

Every measured AOT cell starts faster than its bundle/direct counterpart in this harness, but warm validation often does not improve. Examples:

- TypeBox compiled: 187 ns warm-valid in the bundle versus 1,079 ns in AOT;
- Zod: 2,122 ns in the bundle versus 2,458 ns in AOT;
- ArkType runtime: 198 ns in the bundle versus 1,760 ns in AOT;
- ArkType precompiled: 179 ns in the bundle versus 214 ns in AOT.

Typia is a counterexample in the other direction here — 462 ns in the bundle versus 367 ns in AOT — which reinforces that warm AOT behavior is implementation-specific rather than a universal regression or improvement.

The exact numbers are environment- and workload-specific, but the sign differences are enough to reject a simplistic “AOT makes validation faster” claim. Bun application AOT moves startup/packaging work; it does not erase the independent question of how JavaScriptCore optimizes the warm validator.

### 3. Runtime compilation can amortize, but only after paying for it

TypeBox shows the clearest local amortization contrast. In direct TypeScript execution, runtime `Value.Check` costs 842 ns per warm valid validation, while the `TypeCompiler` variant costs 213 ns after spending about 3.9 ms in initialization. Naive local arithmetic gives a crossover around six thousand valid validations for this payload `(3.9 ms - 0.2 ms) / (842 ns - 213 ns)`. That is **not** a universal break-even: it excludes invalid inputs, memory pressure, downstream consumption, different schema shapes and application startup constraints. It merely demonstrates that lifecycle amortization is real and measurable.

ArkType shows a different version of the same point: once warm, runtime-compiled ArkType is fast in direct/bundle execution, but a short-lived process may pay a first-validation cost larger than all the validation work it subsequently performs.

### 4. First invalid validation is a distinct lifecycle path

First-invalid validation is not merely first-valid validation with a boolean flipped. In this run, TypeBox runtime costs 2.5 ms for the independent first invalid validation in the bundle versus 0.6 ms for first valid; Zod costs 4.8 ms versus 2.5 ms; ArkType runtime remains expensive on both paths (16.7 ms invalid versus 15.5 ms valid in the bundle). Precompiled ArkType and Typia keep both first-use paths sub-millisecond. The controls are near zero, so this is not simply harness overhead. These invalid-path numbers remain diagnostic-inclusive and input-shape-specific; they should not be compared as pure accept/reject throughput.

### 5. Artifact and compiler-surface reductions are real but do not dominate binary size

ArkType precompilation reduces the bundle from 383.5 KiB to 24.3 KiB and compiler-explain causes from 3,107 to 113 in this harness. Typia and Valibot artifacts are similarly small. Yet the final Bun AOT executable remains about 75 MiB for nearly every implementation because the runtime dominates the binary. Validator precompilation is therefore more important here for startup/first-use behavior, dependency surface and compiler work than for total executable size.

### 6. Copying and validation guarantees remain separate

The structured-clone control costs about 209 ns per warm valid input in the bundle and 285 ns in AOT. This is the same order of magnitude as several validator hot paths. T1 established that Zod and Valibot copy at measured object levels while TypeBox and ArkType preserve the original graph. Therefore a validator that appears cheap because it returns the original object is not necessarily providing the same downstream isolation guarantee as a copying parser. Conversely, adding copying to an original-graph validator may erase part or all of its warm-path advantage when deep independence is required. T3 must measure that propagation directly rather than infer it by addition.

### 7. Profiling explains execution tiers, but visibility is limited

The separated `bun:jsc` observation runs show why warm behavior differs. In direct TypeScript execution, warm TypeBox/Zod/Valibot/ArkType loops are dominated by Baseline/DFG/FTL samples. For example, direct Zod warm validation is mostly FTL (73.3%), while direct ArkType is split across Baseline/DFG/FTL. In AOT executables, ArkType runtime and TypeBox compiled still show large LLInt fractions (73.5% and 67.3% respectively), while Valibot, precompiled ArkType and Typia are almost entirely in the reported AOT tier. Zod is mixed LLInt/AOT (36.9%/63.1%).

These profiles are consistent with the measured fact that “AOT tier present” does not automatically mean faster warm execution. They also expose observation boundaries:

- first validations often produce zero to six samples and cannot support detailed attribution;
- AOT/minified profile symbols are less readable than direct-TypeScript symbols;
- the sampler reports CPU execution, not logical operation counts, allocation history or asynchronous waiting;
- no static call graph is reconstructed here, so Bun explain causes and runtime profiles must not be treated as the same evidence.

## Narrow conclusions

1. Validator lifecycle work is measurable and can dominate short-lived execution independently of warm throughput.
2. ArkType runtime compilation is heavily amortized but can make first validation expensive; `@ark/aot` successfully moves much of that cost into the build in this exact setup.
3. Typia also moves validator work to compilation, but the current toolchain introduces a substantial cold provisioning cost and a multi-GiB temporary Go build cache before warm generation becomes sub-second.
4. TypeScript compilation, validator generation, application bundling and Bun application AOT are distinct lifecycle stages; treating “compiled” as one binary category hides the important costs.
5. Bun application AOT consistently reduces short-process startup here, but warm validation remains workload- and implementation-dependent and is often slower in this probe.
6. Compiler-explain cause counts provide useful structural evidence of residual compiler surface, especially ArkType runtime versus precompiled, but they are neither call graphs nor execution counts.
7. Semantic equivalence remains a prerequisite: Typia, TypeBox and Zod do not expose the same target-corpus behavior as Valibot/ArkType on the identified edge cases, so raw timing rank is not a validator recommendation.

## Validity perimeter and limitations

- One payload shape, one machine, one Bun version and exact pinned dependencies; no Node.js, framework or real-application transfer is claimed.
- Warm timings reuse one object graph and exclude parsing, allocation of fresh request input and downstream consumption. Valid and invalid inputs also have different shapes, so valid/invalid timing differences include both error-path behavior and input-shape differences.
- Invalid measurements include error-count/diagnostic work and are not diagnostically equivalent across libraries.
- Memory is high-water RSS/in-process usage in short-lived processes, not proof of retained live memory after garbage collection.
- Build measurements are warm iterative one-shot builds except for the isolated Typia cold-toolchain measurement; no watch-mode or incremental-editor feedback claim is made. The Typia cold measurement isolates ttsc/Go build caches but not the host Go module cache, so a completely fresh machine may pay additional module-download cost.
- The measurement harness and corpus are included in every bundle. Bundle sizes are therefore most meaningful as differences from the approximately 9.9 KiB control.
- Profile tier strings are JavaScriptCore/Bun observational evidence, not a complete optimization model. Symbols in bundled/AOT profiles are often minified.
- No true static call graph is constructed. A dedicated structure-versus-execution experiment should compare a resolved static graph, Bun compiler decisions and dynamic execution evidence without assuming they represent the same graph.

## Follow-up implications

T3 should measure repeated downstream consumption, mutation/invalidation and normalized representation strategies directly. It should include validate-then-copy combinations rather than inferring them from the standalone clone control.

A separate small structure/profiling feasibility probe is now justified before expanding the matrix: compare static call-graph extraction, Bun explain output and CPU/heap profiles on controlled workloads, including unused dependencies, initialization side effects, many short calls and asynchronous waiting. That probe should measure what each observation mechanism can and cannot see before using it to explain architectural costs.
