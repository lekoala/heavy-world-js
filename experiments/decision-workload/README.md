# Dependency Economics — Decision Workload D1

This experiment compares the same application-shaped business contract in **native Bun**, **Hono** and **Elysia**. It is not a framework ranking and it is not proof that one stack is the correct default. The research question is:

**When do HTTP composition and validation dependencies become profitable, and when do native runtime primitives remain sufficient?**

The broader Heavy World question remains: **how much infrastructure is actually necessary to build a correct, understandable, performant and evolvable business application?**

## Concrete subject

The reference workload is a deliberately small order-management application. It covers behavior that microbenchmarks usually omit:

- session authentication;
- CSRF-protected mutations;
- owner-scoped permissions;
- validated order creation inside one SQL transaction;
- a draft/submitted/confirmed state transition with role-dependent permission;
- filterable server-rendered HTML;
- scoped JSON export;
- integration tests exercising externally visible behavior.

The complete behavior contract is recorded in [`workload-contract.json`](workload-contract.json). It deliberately fixes boundary semantics so the variants do not compare different applications: unknown fields are ignored and not retained, scalar input is trimmed before validation, form and JSON numeric strings are accepted where integer conversion is explicit, successful validation returns normalized data, protected mutations share the same CSRF boundary, invalid input writes nothing, and error status/representation classes are fixed. It also records common limitations: in-memory sessions do not expire or survive restart, and the loopback development cookie intentionally has no `Secure` attribute.

The compared implementations are:

| component | native | Hono | Elysia |
|---|---|---|---|
| HTTP | `Bun.serve` | `Bun.serve` | `Bun.serve` |
| routing | manual branches | Hono routes/middleware | Elysia routes/lifecycle |
| validation | manual application validation | Valibot schema invoked through the Standard Schema interface | integrated TypeBox schema |
| HTML | shared escaping/templates | shared escaping/templates | shared escaping/templates |
| persistence | shared `bun:sqlite` store | shared `bun:sqlite` store | shared `bun:sqlite` store |
| business rules | shared store/types | shared store/types | shared store/types |

This design isolates HTTP/application composition. It does not compare arbitrary full stacks. Canonical input-shape normalization — distinguishing missing/wrongly typed object fields from constraint failures and whitelisting the fields retained by the contract — plus CSV-shaped `itemsText` parsing are shared because they are product-contract behavior, not framework routing or validation-rule ownership. The artifact separates those shared lines from marginal variant lines.

Hono validation integration is deliberately explicit rather than middleware-based: the application parses the representation, invokes the Valibot schema through the Standard Schema interface and adapts issues to the canonical diagnostics. That explicit invocation is part of the measured composition cost. Elysia, by contrast, owns the parse/validate lifecycle before the handler, which is why its hidden-concept inventory is larger.

TypeBox is imported directly in the Elysia schema even though Elysia re-exports TypeBox helpers. That keeps a required validation peer dependency visible in the dependency inventory instead of treating framework re-export as dependency erasure.

D1 answers the framework-composition question. The isolated marginal contribution of individual routing, validation, rendering and persistence dependencies is reported separately in [D2 — Marginal Dependency Economics](d2-marginal-dependency-economics.md).


## Why this experiment?

The existing Heavy World JS probes isolate mechanisms: validation lifecycle, compiler provisioning, rendering, tooling and development loops. Those mechanisms do not by themselves answer which costs matter when several concerns must fit in one application.

D1 is deliberately small enough to reimplement and rich enough to expose cross-cutting infrastructure. A framework being already adequate is a successful outcome. Native sufficiency is also a successful outcome. The desired result is a map of dependency adoption boundaries, not a league table.

## Measurement contract

The probe separates three evidence classes:

1. **Structure** — application-owned files and lines, shared versus marginal variant composition, internal imports, external runtime dependencies, production dependency closure, runtime builtins and route inventory.
2. **Cold lifecycle** — process start to `/health`, credential verification, first post-login HTML orders page and their composition.
3. **Warm behavior** — explicit warmup, median HTML-list rendering and JSON export across small/standard/large seeded datasets, transactional creation from an independent standard-dataset copy, simple concurrent reads and resident memory after warmup.

Correctness is behavioral, not benchmark-shaped. `tests/decision-workload-contract.mjs --variant=<native|hono|elysia>` starts the real server and verifies authentication failure, cookie attributes, CSRF refusal for form/JSON/logout mutations including alternate trailing-slash spellings, input trimming, numeric conversion, ignored unknown fields, multiline customer names inside the length contract, malformed/validation error shapes, row-count diagnostic precedence, invalid-form value repopulation, scoped visibility, complete JSON export beyond the 100-row HTML cap, multi-batch scoped export beyond the order-item lookup batch size, role-dependent transitions, filtering, duplicate-reference refusal and transaction rollback. The rollback proof is deliberately outside HTTP validation. Its common capability lives in `scripts/lib/order-transaction-probe.ts`: each persistence implementation must expose a narrow test hook that proves the expected failure happened at item insertion after parent insertion, then prove that neither parent nor item survives. The current adapter triggers and recognizes that failure through the SQL item quantity constraint without making the whole store abstract.

Validation diagnostics are deliberately contractual product behavior rather than incidental native-baseline copy. The application exposes stable, field-specific messages in HTML and JSON, including `items[index]` paths; missing or wrongly typed scalar fields use the same messages as constraint failures, and malformed or wrongly sized item arrays collapse to the canonical row-count error without additional item-level diagnostics. This strict guarantee is representative of applications that need stable user-facing or API error contracts. If an application can accept framework-native diagnostics and coercion behavior, dependency economics may differ; that looser contract is outside D1.

All measurements are single-process local loopback evidence on one Linux x86_64 machine. Variants are measured in separate sequential probe executions rather than interleaved rounds, so warm timing differences are noise-sensitive. They are comparative evidence inside this protocol, not deployed-system capacity evidence and not a framework ranking.

## Evidence

The committed full artifacts are:

- [`benchmarks/results/decision-workload-native.json`](../../benchmarks/results/decision-workload-native.json)
- [`benchmarks/results/decision-workload-hono.json`](../../benchmarks/results/decision-workload-hono.json)
- [`benchmarks/results/decision-workload-elysia.json`](../../benchmarks/results/decision-workload-elysia.json)

They were produced on Linux x86_64 with Bun 1.5.0 and Node.js v24.11.1 as probe host. Exact dependency versions are pinned in `package.json` and recorded in each artifact.

### Structure and dependency ownership

| measure | native | Hono | Elysia |
|---|---:|---:|---:|
| implementation files in local import closure | 11 | 11 | 11 |
| application-owned total lines | 831 | 851 | 890 |
| application-owned nonblank/non-comment lines | 760 | 763 | 801 |
| shared application infrastructure lines | 557 | 557 | 557 |
| marginal variant implementation lines | 274 | 294 | 333 |
| marginal variant nonblank/non-comment lines | 255 | 258 | 296 |
| external runtime dependency imports | 0 | 2 (`hono`, `valibot`) | 2 (`elysia`, `@sinclair/typebox`) |
| inferred production dependency closure | 0 packages | 2 packages | 6 packages |
| installed production-package logical footprint | 0 MiB | 3.04 MiB | 3.09 MiB |
| declared hidden framework concepts | 0 | 1 | 3 |

The line counts are simple physical counts, not a complexity score. They nevertheless expose an important shape: most of the workload is shared correctness infrastructure — persistence, authorization, sessions, CSRF, HTML and representation — rather than route declaration. Changing the composition model moves only the marginal variant surface.

The current artifacts include one additional shared support file because `StoreError` was moved out of the raw SQL store during D2. That keeps a replacement persistence implementation from inheriting the raw SQL implementation merely through error typing. The split adds one import line to each marginal variant and does not change behavior or the D1 interpretation.

The per-file shape is more informative than the total:

| implementation surface | native | Hono | Elysia |
|---|---:|---:|---:|
| application composition file | 170 lines | 184 lines | 234 lines |
| validation file | 83 lines | 89 lines | 78 lines |
| server entrypoint | 21 lines | 21 lines | 21 lines |

Once canonical input-shape normalization is shared, the validation files themselves remain compact: 83 lines manually, 89 with Valibot through the Standard Schema interface and 78 with TypeBox/Elysia. Schema validation can express the rule set compactly, but canonical diagnostic precedence consumes part of that advantage in this contract. Hono is slightly larger than native because exact row-count precedence must be imposed around schema validation. The larger difference appears around the schema: Hono's application-controlled parsing and error representation return responsibility to the composition file, while Elysia requires the largest composition file for mixed form/JSON adaptation, numeric-string normalization, CSRF pre-validation, strict route matching, validation-shape normalization, invalid-form input preservation, validation-error mapping and store-error mapping. This is not a criticism of either framework; it is evidence that schema concision and contract-fit glue are different costs.

The dependency footprint is not a dependency-owned code-line count. Installed package logical bytes include metadata, documentation and type artifacts. They are still relevant distribution and maintenance surface. The native variant has zero external runtime dependency imports; Hono closes over two direct packages; Elysia closes over six packages because TypeBox and small internal dependencies are part of its production closure.

### Cold lifecycle

| measure, median | native | Hono | Elysia |
|---|---:|---:|---:|
| process start to `/health` | 13.59 ms | 22.98 ms | 50.93 ms |
| login including Argon2id credential verification | 158.33 ms | 161.56 ms | 160.34 ms |
| first HTML orders page after login | 1.73 ms | 1.96 ms | 2.06 ms |
| login to first correct business page | 160.23 ms | 163.71 ms | 162.17 ms |

Framework/module loading is visible in process start: native is fastest, Hono adds a moderate cost and Elysia adds a larger cost in this small application. The post-startup credential path tells a different lifecycle story: Argon2id verification dominates it completely, with all three implementations clustered around 158–162 ms. Small differences inside that cluster are not evidence that a framework accelerates or slows the shared credential path. Moving work earlier is not automatically user-visible; the frequency and position of that work in the lifecycle matter.

### Warm behavior

| operation and dataset, median | native | Hono | Elysia |
|---|---:|---:|---:|
| HTML order list, 5 seeded agent orders | 0.36 ms | 0.51 ms | 0.31 ms |
| HTML order list, 50 seeded agent orders | 0.52 ms | 0.60 ms | 0.49 ms |
| HTML order list, 200 seeded agent orders | 0.78 ms | 0.76 ms | 0.74 ms |
| scoped JSON export, 5 seeded agent orders | 0.37 ms | 0.45 ms | 0.28 ms |
| scoped JSON export, 50 seeded agent orders | 0.46 ms | 0.53 ms | 0.50 ms |
| scoped JSON export, 200 seeded agent orders | 0.92 ms | 1.03 ms | 0.93 ms |
| transactional order creation, standard dataset | 1.55 ms | 2.07 ms | 1.38 ms |
| resident memory after warmup | 50.0 MiB | 54.1 MiB | 58.4 MiB |
| simple concurrent-read median batch | 64.46 ms | 55.39 ms | 47.94 ms |

The JSON export is intentionally unbounded, so the 200-order measurement exports the complete scoped collection rather than the 100-row HTML page window. In this sequential run no warm ordering is stable across representations and operations. That variation is not evidence that a framework accelerates the shared store, renderer or serializer; it demonstrates how sensitive these small measurements are to run conditions and dispatch-specific effects. All three implementations nevertheless remain in the same sub-millisecond-to-low-millisecond operating range for the measured representations. The stronger structural observation is that framework adoption does not remove the dominant business work: persistence, serialization, authorization and rendering remain shared.

## Hidden framework concepts and traceability

The probe records declarative concept and request-trace inventories rather than pretending that static line counts capture all ownership.

Native has no hidden framework concepts beyond `Bun.serve` dispatch: routing, body parsing and validation are visible application code. Hono supplies route/context dispatch, while body parsing and validation error representation remain application-controlled for this contract. Elysia supplies body parsing, schema-validation lifecycle and route/context dispatch. Those are real framework services; they are also concepts a maintainer must understand when behavior moves out of the visible handler.

The behavioral hardening loop exposed why dependency economics cannot be measured by happy-path code volume alone. Elysia's default loose path matching initially let trailing-slash spellings reach mutation handlers while the exact-path CSRF gate did not; strict path matching now makes that boundary explicit. Its validation-error value did not retain the representation-specific `itemsText` needed to repopulate an invalid form, so the variant carries explicit preservation glue. Neither schema pipeline encoded the product's row-count diagnostic precedence, so Hono and Elysia reshape oversized candidates before item-level validation. TypeBox regular-expression semantics also required an explicit character class before internal line breaks in customer names matched the length-only contract. These are contract-fit costs, not claims that the frameworks are defective.

Creation touches 6 files in every variant once canonical shape normalization and form-row parsing are counted as shared behavior. List, transition and export touch the same number across variants. This is not proof that one is easier to debug; it is a baseline for the later Architecture Economics and Request Lifetime probes.

## Interpretation inside the perimeter

1. **Native primitives are locally sufficient.** For this fixed small contract, `Bun.serve` plus manual composition can implement the behavior with zero external runtime dependency imports. That is a boundary result: dependency adoption is not automatic merely because an application has routes and validation.
2. **Hono's value is incremental composition, not automatic contract ownership or initial code reduction.** It does not reduce marginal nonblank/non-comment lines in this exact contract (258 versus 255 native), because parsing, Standard Schema invocation, diagnostic precedence and error representation remain application-controlled. Its cost is a two-package production closure and a measurable startup increase; its potential payoff is compositional clarity and later evolution, which D1 does not yet measure.
3. **Elysia's integrated validation is powerful but not free of adaptation cost.** Its validation file is the smallest, yet exact error shape, mixed representations, numeric normalization, input repopulation, row-count precedence and character semantics push glue into application lifecycle code. Its hidden framework services must be counted as concepts even when they reduce visible code.
4. **Lifecycle placement matters.** Startup cost rises with framework loading, but first correct feedback is dominated by credential verification. Warm CRUD-like behavior remains dominated by shared application work rather than framework dispatch.
5. **The result is a dependency-boundary map, not a winner.** Hono may be attractive when lightweight composition and explicit control are desired. Elysia may be attractive when its validation and inference model matches the application contract. Native remains credible when the contract is small and explicit ownership is acceptable. D1 does not decide the general boundary; it makes the variables measurable.

## Validity perimeter and limitations

- One Linux x86_64 machine, 8 logical CPUs, Bun 1.5.0, Node.js v24.11.1 as probe host.
- SQLite is used because the workload is small and embeddable. Concurrency and transaction conclusions must not be transferred to PostgreSQL or multi-process deployment without a separate experiment.
- Sessions are in-memory, do not expire and do not survive restart; users are fixture accounts. The workload exercises authentication mechanics but is not an authentication product design. Login is outside the authenticated-session CSRF boundary and this limitation is contractual across variants.
- HTML is intentionally minimal. Browser asset pipeline, accessibility completeness and design-system evolution are outside the measured contract.
- Structural line counts are physical application-owned source counts, not cognitive complexity, total cost of ownership or dependency-owned application logic. The concept/request inventories are declarative, not automatically traced.
- The implementations aim to be competent and idiomatic, but a different programmer could organize them differently. Architecture Economics must separate implementation style from dependency choice.
- Variants are measured in separate sequential executions. Warm timing differences are noise-sensitive and must not be treated as a framework ranking.
- Canonical input-shape normalization and field whitelisting are deliberately shared. D1 therefore measures validation-rule expression, lifecycle integration and diagnostic adaptation, not whether a schema library could own the entire input-normalization boundary; that belongs to a dedicated validation dependency experiment.
- No evolution is imposed in D1 itself. D1 cannot answer maintenance cost; it only prepares the common application baseline needed to measure it. Developer edit/check/test feedback is likewise not measured here: cold startup is lifecycle evidence, not a DX proxy. D3 now provides first controlled evolution evidence in a separate report.

## Reproduction

```sh
make test-decision-workload      # behavioral contract for all measured variants
make bench-decision-workload-ci  # CI-sized measurement artifacts
make bench-decision-workload     # full local artifacts
```

The CI artifacts are not committed. The full artifacts are committed because they are the published D1 evidence.

## Next questions

1. **D2 — Marginal Dependency Economics:** now reported in [the D2 marginal dependency report](d2-marginal-dependency-economics.md); dependencies remain deliberately uncombined.
2. **D3 — Evolution Economics:** now reported in [the D3 evolution economics report](d3-evolution-economics.md); independent patches measure implementation surface, correctness, machine feedback and dependency-update behavior.
3. **D4 — Dependency Scaling Economics:** validation scaling is now reported in [the D4 validation scaling report](d4-validation-scaling-economics.md); routing, rendering and persistence scaling remain open.
4. **Architecture Economics:** implement direct, composed and layered versions of order creation/transition while preserving behavior; measure modification impact, not only execution cost.
5. **Persistence & Representation Economics:** separate SQL rows, domain objects and response representations instead of treating rows as sufficient domain evidence.
6. **Request Lifetime & Context:** compare explicit context propagation with implicit asynchronous context under concurrent requests, transactions and tests.
