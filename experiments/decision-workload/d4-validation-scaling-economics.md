# D4 — Validation Scaling Economics

**Question:** from a developer's point of view, when does a validation library become preferable to writing validation manually?

D4 reframes Dependency Economics around adoption thresholds rather than fixed-stack comparison. The practical question is not “which validator is fastest?” but **“from what amount of validation work do I no longer want to write and maintain this by hand, and what do I pay for that reduction?”**

This first D4 probe isolates validation. Routing, rendering and persistence scaling are separate follow-up boundaries; they are not inferred from this artifact.

## Protocol

Three implementations validate the same normalized JSON-shaped candidates:

- **manual:** dependency-free TypeScript using small local shape, pattern, length and integer-range helpers. This is a competent manual control, not deliberately repetitive strawman code;
- **TypeBox:** `@sinclair/typebox` 0.34.52 with `TypeCompiler` precompilation and application-owned exact diagnostic adaptation;
- **Valibot:** `valibot` 1.5.0 with schema pipelines and application-owned exact diagnostic adaptation.

The manual and TypeBox implementations return the original candidate after successful validation. Valibot's normal `safeParse` behavior materializes a fresh output object graph. Because output identity/freshness is deliberately outside this first contract, valid-input runtime cost includes each implementation's actual output-materialization behavior rather than isolating a pure hypothetical type-checking operation.

The scale levels are fixed workloads, not a linear model of form complexity:

| scale | validated forms |
|---|---|
| small | order |
| medium | order, customer, product |
| large | order, customer, product, shipment, refund, invoice |

Every implementation must accept the same valid values, reject the same 41 invalid cases and produce exactly the same ordered diagnostics. Invalid cases cover scalar type/pattern/length/range errors, nested row errors, multiple simultaneous errors, row-count errors and row-count precedence over nested-row diagnostics. Row-count precedence is important because it prevents schema libraries from being measured on a convenient subset of the application contract.

Measured dimensions remain separate:

- **implementation surface:** files and nonblank/non-comment lines required for the complete scale;
- **correctness:** exact valid/invalid contract acceptance and diagnostics;
- **valid-input runtime cost:** all valid forms at that scale per iteration;
- **diagnostic runtime cost:** all invalid cases at that scale per iteration;
- **cold module initialization:** paired process-level module-load delta against a bare Bun module-load control;
- **typecheck feedback:** repeated interleaved `bun check --no-script` measurements of the scale entrypoint;
- **dependency footprint:** direct external package count and installed package bytes.

Runtime blocks use each of the six manual/TypeBox/Valibot permutations ten times per measurement series. Exact correctness is checked outside the timed loops; timed loops carry only a minimal output-reference sink so diagnostic comparison does not dominate the validation measurement. Module-load deltas use 16 paired repetitions in the full profile (8 in CI) with alternating first-measured side. Typecheck measurements use 11 repetitions in the full profile (5 in CI), are warmed and interleaved across all nine cells, but remain sensitive to machine noise.

## Validity perimeter

- Linux x86_64, Bun 1.5.0, pinned TypeBox 0.34.52 and Valibot 1.5.0.
- Controlled boundary evidence, not application evidence. No HTTP, form parsing, database persistence or business workflow is measured here.
- Inputs are already normalized JSON-shaped candidates. Mixed form/JSON normalization, unknown-field policy and root input-shape normalization are outside this probe.
- The invalid-input iteration covers every invalid contract case at that scale. It measures diagnostic-generation cost for a contract-covering case mix, not a user-traffic distribution.
- Acceptance and exact diagnostics are contractual; object identity, mutation behavior and output freshness are not contractual in this probe. Diagnostic adapters are straightforward application code rather than micro-optimized error-construction loops, so absolute diagnostic timings can move with adapter implementation quality even when the directional library cost remains.
- The manual baseline uses reusable local shape/check helpers from the small scale onward, while rule constants remain form-local. It is one competent implementation, not a proof of the minimum possible manual line count; a deliberately unrefactored repetitive baseline would answer a different question.
- Scale levels add different forms, not identical copies of one form. Line growth is workload-scaling evidence, not a precise per-form linear cost model.
- Installed package bytes are a local footprint measure for packages with no transitive package dependencies; they are not network download size, bundled size or production deployment size.
- Typecheck wall time is dominated by process and machine noise at this scale. It is retained as raw feedback evidence but not interpreted as a ranking.

## Evidence

The committed full artifact is [`benchmarks/results/validation-scaling-economics.json`](../../benchmarks/results/validation-scaling-economics.json). All 9 cells pass exact correctness for every valid form and invalid case. Runtime values below are medians of 60 block means; one valid-input iteration validates every valid form at that scale, while one invalid-input iteration validates every invalid case applicable at that scale.

## Results

### Implementation surface and dependency footprint

| scale | variant | files | nonblank lines | external packages | installed package bytes |
|---|---|---:|---:|---:|---:|
| small | manual | 2 | 70 | 0 | 0 |
| small | TypeBox | 2 | 65 | 1 | 1,907,776 |
| small | Valibot | 2 | 83 | 1 | 1,865,457 |
| medium | manual | 3 | 133 | 0 | 0 |
| medium | TypeBox | 3 | 103 | 1 | 1,907,776 |
| medium | Valibot | 3 | 118 | 1 | 1,865,457 |
| large | manual | 4 | 237 | 0 | 0 |
| large | TypeBox | 4 | 162 | 1 | 1,907,776 |
| large | Valibot | 4 | 176 | 1 | 1,865,457 |

Line growth between scale levels:

| variant | small | medium | large | small → medium | medium → large |
|---|---:|---:|---:|---:|---:|
| manual | 70 | 133 | 237 | +63 | +104 |
| TypeBox | 65 | 103 | 162 | +38 | +59 |
| Valibot | 83 | 118 | 176 | +35 | +58 |

The schemas scale more compactly than competent manual validation in this workload. The difference is not only schema declaration: both libraries still need exact diagnostic adaptation and row-count precedence glue, and those lines are included.

At large scale, the form-specific files contain 204 manual lines versus 119 TypeBox schema lines and 116 Valibot schema lines. The shared helper/adapters contain 33, 43 and 60 lines respectively. The schema advantage therefore comes from repeated form declaration, while the library-specific diagnostic plumbing is a fixed adoption cost visible already at small scale.

### Runtime cost

| scale | variant | valid median µs/iteration | valid/manual | invalid median µs/iteration | invalid/manual |
|---|---|---:|---:|---:|---:|
| small | manual | 0.09 | 1.00× | 0.71 | 1.00× |
| small | TypeBox | 0.06 | 0.69× | 31.85 | 44.64× |
| small | Valibot | 0.36 | 3.86× | 9.37 | 13.13× |
| medium | manual | 0.36 | 1.00× | 2.80 | 1.00× |
| medium | TypeBox | 0.22 | 0.59× | 115.91 | 41.43× |
| medium | Valibot | 1.30 | 3.57× | 28.76 | 10.28× |
| large | manual | 1.07 | 1.00× | 5.98 | 1.00× |
| large | TypeBox | 0.62 | 0.58× | 235.90 | 39.48× |
| large | Valibot | 4.45 | 4.16× | 53.97 | 9.03× |

TypeBox's compiled valid-input path is faster than the manual control across the three full-artifact scales, without enough evidence for a linear scaling law. That advantage reverses sharply when detailed diagnostics are produced: generating TypeBox errors costs about 39–45 times the manual diagnostic path. Valibot is slower than manual on both paths here, but its invalid-diagnostic cost is much lower than TypeBox's.

Output behavior is part of this result. Manual and TypeBox preserve the input object reference in every valid-form correctness check; Valibot materializes a fresh output object graph. Some of Valibot's valid-input cost is therefore output materialization rather than rule evaluation alone. That cost is real for an adopter, but the table must not be read as a pure comparison of validation algorithms under identical object-freshness semantics.

These are in-process microbenchmark costs per complete scale iteration. Block distributions still contain intermittent allocation/GC and machine-noise outliers, so medians are central-cost evidence rather than stable capacity measurements. They must not be converted into application throughput claims without an application-shaped measurement.

### Cold module initialization

| scale | variant | paired module-load delta vs bare control |
|---|---|---:|
| small | manual | +1.2 ms |
| small | TypeBox | +19.0 ms |
| small | Valibot | +4.4 ms |
| medium | manual | +1.6 ms |
| medium | TypeBox | +23.3 ms |
| medium | Valibot | +5.1 ms |
| large | manual | +1.9 ms |
| large | TypeBox | +24.1 ms |
| large | Valibot | +5.2 ms |

The TypeBox cost does not grow proportionally with the number of forms in this scale range, while Valibot has a smaller but consistent cost and manual module initialization remains close to the bare control. Paired samples still include occasional large positive and negative machine-noise outliers, so the exact millisecond medians are less robust than the directional TypeBox/Valibot/manual separation. This probe does not separate package import cost from schema compilation/construction cost; that decomposition is a follow-up measurement.

### Typecheck feedback

Interleaved typecheck medians overlap heavily: manual medians range from 48.7 ms to 51.9 ms, TypeBox from 51.1 ms to 54.0 ms and Valibot from 54.8 ms to 57.3 ms. Individual samples include machine-noise outliers above 100 ms. This probe does not demonstrate a robust marginal typecheck-cost ranking. The dependency-closure effect may exist, but this measurement scale and environment do not separate it cleanly enough to support an adoption decision.

## Interpretation inside the perimeter

### Implementation surface crosses earlier than dependency economics might suggest

At the small scale, TypeBox already uses fewer nonblank lines than competent manual validation (65 versus 70), while Valibot uses more (83). At medium scale both libraries are smaller than manual validation, and at large scale the difference is substantial: 237 manual lines versus 162 TypeBox and 176 Valibot lines.

A developer who mainly values compact validation declarations therefore has evidence for adoption earlier than a naive “libraries pay off only in large applications” rule. But this is only one dimension.

### Exact diagnostics are not free schema behavior

Row-count precedence, field-specific messages and nested `items[index]` paths require application-owned adaptation in both libraries. That adaptation is part of the measured implementation surface. The schema implementations also still evaluate nested row schemas before the adapter suppresses nested issues for an invalid row count; diagnostic runtime therefore includes hidden work that the manual control does not perform. The result is not “schema declarations are automatically application-ready”; it is “schema declarations plus a bounded diagnostic adapter still scale compactly.”

### Runtime economics depend on which input path dominates

TypeBox is attractive when most inputs are valid and validation cost matters in-process: compiled checking is faster than manual validation in this probe. It is costly when detailed invalid-input diagnostics are produced frequently, because the measured implementation first runs the fast compiled check and then uses TypeBox's separate schema-driven error enumeration to produce exact diagnostics. Valibot does not win either runtime path here; its cost profile is intermediate for diagnostics but worse than manual for valid input.

For ordinary HTML/form applications, invalid-input diagnostics are often part of the normal user-feedback path, not an exceptional edge. A valid-path-only benchmark would therefore reach a misleading adoption conclusion.

### Cold-start and serverless-like lifecycle cost can outweigh declaration savings

TypeBox adds about 19–24 ms to cold module initialization in this environment. Valibot adds about 4–5 ms. If a process handles very few validations per start, the schema library can cost more time at startup than it saves during validation. In a persistent Bun server, that initialization cost is amortized and the runtime trade-off matters more.

Illustrative arithmetic from the committed artifact makes the shape of that trade-off visible without turning it into a capacity model: TypeBox's cold-start penalty over manual corresponds to roughly 50,000–600,000 valid scale iterations depending on scale, and one invalid contract case producing exact diagnostics offsets roughly 75–117 valid form validations worth of TypeBox's valid-input savings. The invalid-case mix is contract coverage, not user traffic, so this is not a break-even prediction. It does show why a small valid-input advantage is fragile in applications where diagnostic feedback is common.

### The adoption boundary is multi-dimensional

Within this controlled validation boundary:

| adoption pressure | manual validation | TypeBox | Valibot |
|---|---|---|---|
| smallest dependency footprint | strongest | one direct package | one direct package |
| compact repeated form declaration | weakest at medium/large scale | strongest in this artifact | close to TypeBox at large scale, but not at small scale |
| valid-input-heavy runtime | adequate, but slower than TypeBox in this artifact | strongest in this artifact | weakest in this artifact |
| exact-diagnostic runtime cost | lowest | highest | intermediate |
| short-lived/cold process | strongest | weakest | intermediate |
| local reasoning without schema DSL | strongest | requires schema/compiler concepts | requires schema/pipeline concepts |

- **manual validation remains defensible** at small scale when dependency avoidance, cold start, exact diagnostic cost and simple local reasoning dominate;
- **TypeBox becomes attractive** when schema compactness and high-volume valid-input checking matter enough to pay dependency footprint, cold initialization and expensive diagnostic generation;
- **Valibot becomes attractive mainly for compact composable schemas** when its smaller cold-initialization cost and lower diagnostic cost than TypeBox matter more than its slower valid-input path.

This is not a universal validator ranking. It is an adoption-boundary map for one exact diagnostic contract under Bun 1.5.0.

## What this probe does not decide

- whether schema validation reduces evolution cost when a field becomes optional, localized, nullable or persisted;
- whether TypeScript type inference from schemas changes application maintenance enough to offset runtime or dependency costs;
- whether mixed HTML form/JSON input normalization amplifies or reduces library value;
- whether these conclusions transfer to Elysia/Hono integration boundaries or to a real application;
- whether routing, rendering or SQL abstractions have similar adoption thresholds.

Those are subsequent D4 questions, not consequences of this artifact.
