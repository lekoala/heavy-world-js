# Type & Validation Economics — T1 Contract Equivalence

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

| Implementation | Target agreement | False accepts | False rejects | Accepted output deeply equal to input | Input mutated |
|---|---:|---:|---:|---|---|
| TypeScript control | 5/32 | 27 | 0 | yes | no |
| TypeBox `Value.Check` | 30/32 | 2 | 0 | yes | no |
| Zod strict exact optional | 31/32 | 1 | 0 | yes | no |
| Valibot strict exact optional | 32/32 | 0 | 0 | yes | no |
| ArkType reject undeclared | 32/32 | 0 | 0 | yes | no |

The TypeScript control behaves as expected for a negative control: static annotations alone accept every malformed runtime input. Its 5/32 agreement is only the five positive cases.

TypeBox diverges on exactly two cases: `coupon` or `note` present with the value `undefined`. `Type.Optional` treats those cases like absent optional keys in this configuration. This is not presented as a defect: JSON Schema semantics do not naturally model JavaScript's distinction between an absent property and a property present with `undefined`. It is nevertheless a real contract difference when the target does make that distinction.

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
- none of the implementations froze the output object graph.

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
2. **Interface compatibility is not semantic equivalence.** This probe does not test Standard Schema directly, but the observed differences reinforce that a shared interface cannot be assumed to imply identical contract semantics.
3. **The exact optional-key distinction is empirically important.** TypeBox's standard optional-property approximation differs from the explicit JavaScript target, while Zod `exactOptional`, Valibot `exactOptional` and ArkType optional keys express it in these configurations.
4. **String length is part of the contract.** The target deliberately uses UTF-16 code units. Zod diverges on an astral-character boundary that the other strict validators classify according to the target. ASCII-only conformance cases would have hidden that difference. Grapheme-cluster semantics remain outside this probe.
5. **Acceptance similarity can hide representation differences.** Copy-versus-original object identity differs even among validators that accept the valid positive cases. That difference is invisible if a probe compares only booleans or canonical JSON.
6. **Validation does not establish immutability.** Every accepted output remained mutable. A successful validation says nothing by itself about later mutations of the value or aliases to it.
7. **TypeScript types are not runtime proof.** The unsafe control accepts malformed input even when the desired static type is precise.

## Validity perimeter and limitations

- The corpus is finite and focused on one order payload. Agreement here is not proof of universal semantic equivalence.
- The probe runs under Bun direct TypeScript execution. No cross-runtime or cross-framework transfer is claimed.
- The schemas were written to approximate one strict target. Different application contracts may make other library defaults appropriate.
- Error normalization captures top-level errors and a small amount of nested union detail; it is not a complete diagnostic model.
- The target deliberately defines note length in UTF-16 code units so the corpus can expose implementation differences. Grapheme-cluster and normalization semantics are outside scope.
- No performance, memory, schema-construction, startup or build cost is measured here.
- Typia, TypeBox compilation strategies, ArkType precompilation and Bun application AOT are deliberately deferred to lifecycle work.

## Follow-up implications

T2 should not time all implementations as if they were one undifferentiated matrix. It should first separate validators into semantic classes established here:

- unsafe TypeScript control;
- check-only/original-graph validation represented by TypeBox `Value.Check`;
- strict parsing/copying validation represented by Zod and Valibot, while preserving their measured Unicode-length difference;
- non-transforming original-graph validation represented by ArkType in this corpus.

Lifecycle measurements can then compare preparation, first validation, warm validation, memory and artifact cost within and across those classes without confusing semantic differences with performance differences.

T3 should explicitly test mutation, aliasing and repeated downstream consumption. T1 already shows why that experiment is necessary: equal validation verdicts do not imply the same propagation guarantee.
