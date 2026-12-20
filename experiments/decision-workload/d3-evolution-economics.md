# D3 — Evolution Economics

**Question:** what does it cost to evolve the same Decision Workload when routing, validation, rendering, persistence and dependency maintenance boundaries are stressed one at a time?

D3 changes the unit of measurement. D1 and D2 measured the cost of building the fixed contract; D3 measures controlled modifications applied to that contract. The result is evolution evidence, not a developer-productivity claim: patch surface and machine validation cost are objective, while human editing time and cognitive effort remain outside the experiment.

## Protocol

Each scenario is an independent patch against the unmodified post-D2 baseline. Scenarios are not cumulative, because cumulative ordering would make attribution depend on implementation order. A scenario patch is applied to a clean temporary copy of the application, type-checked and exercised through a scenario-specific HTTP contract. The baseline invariant contract remains the reference for externally visible behavior that the scenario does not deliberately change.

Measured dimensions are kept separate:

- **implementation surface:** files touched, added/deleted nonblank patch lines, patch bytes and boundary-tagged files;
- **machine feedback:** before/after wall time of variant-closure `bun check`, plus repeated scenario-contract executions in the patched temporary workspace;
- **correctness:** explicit scenario assertions, with authentication, CSRF, validation and permission behavior exercised where they are part of the scenario contract;
- **dependency maintenance:** exact package/version delta, required application patch surface and validation result;
- **performance drift:** no cross-scenario throughput ranking is made because the evolved applications intentionally do different work.

Human implementation time is not measured. Patch size is sensitive to formatting and to where the baseline centralizes logic, so small differences should not be over-read.

## Controlled evolutions

| scenario | controlled application evolution | primary boundary revealed | measured cells |
|---|---|---|---|
| `delete-order` | Add draft-order deletion through `POST /orders/:id/delete`, with the same CSRF, owner/admin authorization, error-representation and detail-page rendering rules as existing mutations. Deletion is deliberately limited to draft orders. | marginal CRUD feature and route composition cost | native, Hono, Elysia, itty-router, TypeBox, Kita HTML, Drizzle |
| `contextual-permission` | Require administrator submission for draft orders above €100 while allowing agents to submit their own lower-value drafts. | composition of authorization and business guarantees | native, Hono, Elysia |
| `optional-customer-email` | Make `customerEmail` optional while preserving exact validation diagnostics, canonical input normalization, mixed representations and form rendering. An omitted/empty email is represented as an empty string inside this fixed contract. | propagation of a required-field contract | native, Hono, Elysia, TypeBox, Kita HTML |
| `status-history` | Record order creation and status transitions in an `order_events` table in the same transaction as the mutation and expose the history on the order detail page. | transaction composition and schema/persistence propagation | native, Drizzle, Kita HTML |
| `sku-filter` | Add an exact relational `sku` filter to the order list and JSON export while preserving owner/admin scoping and existing filters. | relational query expressiveness and rendering propagation | native, Drizzle, Kita HTML |
| `dependency-update` | Apply real pinned stable updates available at the measurement date: Hono 4.13.24 → 5.0.3, Valibot 1.5.0 → 1.6.0 and Elysia 1.4.32 → 1.4.34. | dependency maintenance cost | Hono, Hono/Valibot, Elysia |

The matrix is deliberately targeted rather than Cartesian. A scenario is applied to the variants whose architectural boundary it stresses; native remains the control for every application evolution. The absence of a cell is not evidence that the variant cannot implement the scenario.

## Dependency-update limits

At the measurement date, `itty-router` 5.0.24, TypeBox 0.34.52, Kita HTML 5.0.1 and Drizzle ORM 0.45.4 are already their latest stable versions. There is therefore no honest stable-upgrade cell for those dependencies in this probe. Prerelease migration cost is a separate experiment and must not be represented as stable maintenance evidence.

## Artifact contract

The D3 artifact records, for every cell:

- scenario and variant identity;
- patch hash, files touched, added/deleted lines and patch bytes;
- boundary-tagged changed files;
- type-check and scenario-contract samples;
- scenario-contract exit result, repetitions and output tail;
- exact versions and dependency-update metadata when applicable;
- workspace and measurement limitations.

## Validity perimeter

- Linux x86_64, Bun 1.5.0, the pinned dependency set and the fixed post-D2 Decision Workload.
- Patches are implemented by one agent without a controlled human-subject protocol. They are implementation-surface evidence, not productivity measurements.
- Independent patches do not measure cumulative evolution interaction, merge conflicts or long-lived migration history.
- Machine feedback is measured in warm temporary workspaces with installed dependencies; no clean CI cache, watch mode, editor feedback or remote CI queue is represented.
- SQLite remains embedded and single-process. Persistence evolution evidence does not transfer to PostgreSQL or network failure modes.
- The `optional-customer-email` scenario deliberately uses an empty-string representation rather than nullable database/null-prototype modeling; a nullable-contract evolution is a separate persistence/migration experiment.

## Evidence

The committed full artifact is [`benchmarks/results/decision-workload-d3-evolution-economics.json`](../../benchmarks/results/decision-workload-d3-evolution-economics.json). It was produced on Linux x86_64 with Bun 1.5.0 and Node.js v24.11.1 as the orchestration host. Every cell applies cleanly, type-checks and passes its scenario contract. Dependency-update cells also verify the installed target package version.

Patch lines below are nonblank added/deleted diff lines. They measure implementation surface, not human time or cognitive complexity.

## Results

### Implementation surface

| scenario | cell | files | nonblank +/- lines | patch bytes |
|---|---|---:|---:|---:|
| `delete-order` | native | 3 | 25/0 | 3,524 |
| `delete-order` | Hono | 3 | 25/0 | 3,341 |
| `delete-order` | Elysia | 3 | 24/0 | 3,503 |
| `delete-order` | itty-router | 3 | 26/1 | 3,985 |
| `delete-order` | TypeBox | 3 | 25/0 | 3,572 |
| `delete-order` | Kita HTML | 3 | 31/0 | 3,297 |
| `delete-order` | Drizzle ORM | 3 | 29/0 | 3,647 |
| `contextual-permission` | native / Hono / Elysia | 1 | 4/1 | 1,402 |
| `optional-customer-email` | native | 3 | 10/7 | 4,328 |
| `optional-customer-email` | Hono/Valibot | 3 | 9/5 | 3,483 |
| `optional-customer-email` | Elysia | 3 | 4/4 | 3,001 |
| `optional-customer-email` | TypeBox | 3 | 8/8 | 4,435 |
| `optional-customer-email` | Kita HTML | 3 | 10/7 | 4,399 |
| `status-history` | native | 3 | 26/3 | 5,212 |
| `status-history` | Drizzle ORM | 4 | 40/8 | 6,977 |
| `status-history` | Kita HTML | 3 | 26/3 | 4,978 |
| `sku-filter` | native | 3 | 12/5 | 3,917 |
| `sku-filter` | Drizzle ORM | 3 | 12/6 | 4,428 |
| `sku-filter` | Kita HTML | 3 | 12/5 | 3,906 |
| `dependency-update` | Hono 4.13.24 → 5.0.3 | 2 | 3/3 | 1,313 |
| `dependency-update` | Valibot 1.5.0 → 1.6.0 | 2 | 3/3 | 1,425 |
| `dependency-update` | Elysia 1.4.32 → 1.4.34 | 2 | 3/3 | 3,337 |

The dependency-update patches touch only `package.json` and `bun.lock`; no application source adaptation was required for the framework surface used by this workload. The Elysia patch is larger in bytes because the lockfile stores its dependency and peer-metadata entry as very long lines, not because application code changed.

### Machine feedback

For ordinary application patches, type-checking is measured in paired baseline/evolved repetitions inside the same temporary workspace, with patch application reversed between pairs and first-measured side selected by stable cell identity. The reported delta is the median of per-pair differences. This controls ordering better than two independent medians, but does not eliminate machine noise.

Across the 21 non-dependency-update cells, paired type-check deltas range from -1.8 ms to +2.8 ms with a median of 0.0 ms; all 21 cells are within ±5 ms and signs split 13 positive / 8 negative. No small application patch demonstrates a robust material marginal type-check regression in this protocol. The pre-existing variant closure matters more than the patch: in ordinary application-patch cells, evolved Drizzle closures type-check in 263.1-268.0 ms, while evolved non-Drizzle closures are 55.5-77.1 ms. The ranges remain machine-noise-sensitive, but the separation is much larger than the marginal patch deltas. That is dependency/type-surface feedback cost carried before evolution, not proof that any one D3 patch caused the difference.

Dependency-update type-checks cannot use reverse-patch pairing because installing the upgraded dependency changes `node_modules`. Their sequential median differences are +7.2 ms for Hono 5.0.3, -1.9 ms for Valibot 1.6.0 and -3.5 ms for Elysia 1.4.34. These non-paired differences are not treated as maintenance-cost evidence. Warm cached `bun install --frozen-lockfile` executions are 68.5 ms, 76.0 ms and 67.9 ms respectively; they verify executability but are not clean-machine installation measurements.

Scenario-contract medians range from 683.2 ms to 850.2 ms. They include process startup, seeded users, Argon2id logins and multiple HTTP assertions. They are useful as feedback-loop cost, but they are not throughput measurements and must not be ranked across scenarios that intentionally perform different work.

## Interpretation inside the perimeter

### Marginal CRUD evolution is mostly invariant propagation, not route declaration

Adding draft deletion touches composition, persistence and rendering in every implementation. Native, Hono and TypeBox each add 25 nonblank lines; Elysia adds 24 including canonical numeric admission, itty-router 26 with one deletion, Kita HTML 31 and Drizzle ORM 29. The differences are real implementation-surface evidence, but they are small relative to formatting and centralization choices.

The more specific observations are architectural:

- itty-router still carries explicit canonical-path admission because externally visible strict route shape is application behavior. Elysia also needs a canonical numeric guard inside the new delete route: its parameter route matches numeric spellings such as exponent notation that the digits-only CSRF gate does not protect;
- Kita HTML adds a typed delete-form component/helper, so the rendering portion is more verbose than the shared template-literal form in this small page;
- Drizzle ORM adds four more persistence lines than raw SQL for the same check-and-delete transaction;
- changing validation alone has no effect: the TypeBox variant follows the native composition/persistence/rendering shape because this scenario does not stress validation.

There is no evidence here that a composition framework removes a meaningful amount of application work for one additional CRUD-like mutation.

### Centralizing a business invariant neutralizes framework differences

The contextual high-value-order permission produces exactly the same one-file 4/1 patch for native, Hono and Elysia. This is the clearest D3 result. Because owner/admin authorization and transition rules already live in the application-owned store, the new invariant belongs there too; the HTTP composition framework is not involved.

This does not prove that middleware or framework authorization abstractions have no value. It shows a boundary condition: when the guarantee is a domain/persistence invariant rather than a transport concern, framework composition does not change the evolution patch.

### Contract propagation can be small in lines but still semantically delicate

Making `customerEmail` optional is a three-file validation/normalization/rendering change once invalid input types are preserved rather than normalized away. Native and Kita are 10/7 in nonblank patch lines, Hono/Valibot 9/5, TypeBox 8/8 and Elysia 4/4. All cells also change shared input normalization because converting every non-string to the newly valid empty string would otherwise accept JSON values such as `true`, `null` or `1` as an omitted email. Native, Hono/Valibot, TypeBox and Kita additionally translate a missing urlencoded form field to that canonical empty string at their form boundary; an explicit JSON `null` remains invalid.

The line counts do not capture semantic subtlety. TypeBox and Elysia encode the empty-string alternative compactly in a pattern, while Hono/Valibot makes the alternation explicit. Elysia has the smallest physical patch, but its raw pre-trim pattern must separate the all-whitespace and email alternatives; nesting optional content between two whitespace repetitions creates avoidable backtracking on long invalid whitespace inputs. A shorter patch is not automatically more understandable or safer. The correct research reading is that exact diagnostic preservation and type-preserving normalization, not schema declaration alone, determine the evolution cost.

### Transactional history is where persistence abstraction cost becomes visible

`status-history` is the strongest persistence evolution signal. Raw SQL native and Kita both require 26 added and 3 deleted nonblank lines across three files. Drizzle requires 40 added and 8 deleted lines across four files.

The additional Drizzle surface is not accidental verbosity: the table must be declared in the typed schema in addition to the raw DDL, events must be mapped into the shared order contract, inserts must be composed inside creation/transition transactions and transaction-aware reads must be passed through the same mapping path. The database DDL and SQLite `CHECK` constraints remain necessary in both implementations.

At this scale, the ORM does not amortize its schema/query abstraction during evolution; it adds a second representation of the schema. This strengthens, but does not generalize, the D2 adoption-boundary result.

### Relational filtering reaches SQL either way

The exact SKU filter has almost the same physical patch size in native SQL and Drizzle: 12/5 versus 12/6 nonblank lines. The Drizzle implementation still embeds an `EXISTS` SQL fragment because the required contract is relational and exact. The query builder composes the surrounding conditions, but it does not remove the need to understand the relational query.

Kita has the same surface as native because rendering propagation is only the filter input and filter-state type. Here the persistence boundary dominates the evolution.

### Stable dependency maintenance is cheap for the used API surface, within narrow limits

Hono 4.13.24 → 5.0.3, Valibot 1.5.0 → 1.6.0 and Elysia 1.4.32 → 1.4.34 all install, type-check and pass the smoke contract without application source edits. In this workload their maintenance surface is only the dependency manifest and lockfile.

This is positive evidence for the exact used surface, not a general compatibility claim. The workload uses a narrow slice of each package, does not exercise every framework feature and uses a warm dependency cache. A major-version upgrade passing here does not imply zero migration cost for applications that use more APIs.

## Boundary-map implications

D3 refines the adoption-boundary map without closing it:

1. **A router/framework is not repaid merely because an application adds one CRUD-like route.** At this scale, most work is business-rule, persistence and rendering propagation.
2. **Centralized domain invariants can make framework choice irrelevant for some evolutions.** This is an argument for explicit boundary placement before framework selection.
3. **Schema validation cost depends on diagnostic fidelity.** Compact schema patterns and explicit composable rules have different readability/evolution tradeoffs that line counts cannot capture.
4. **A typed persistence abstraction can add evolution surface when the schema must exist both as migration DDL and ORM metadata.** Its profitability must come from enough query/schema variation to amortize that duplication.
5. **Query builders do not eliminate relational reasoning.** Exact relational predicates may still be SQL even when composition is typed.
6. **Dependency-update cost and dependency-adoption cost are separate.** A dependency can be costly to adopt yet cheap to update, or the reverse; these dimensions must not be collapsed.

These are perimeter-bound observations and hypotheses for scaling experiments, not general laws.

## Counterexamples and negative results

- No variant shows a decisive small-patch type-check regression after paired measurement; marginal machine feedback is mostly below the noise floor of this environment.
- Hono 5 is a major-version update, yet it requires no application source edit for this exact surface. Major version numbers alone are not maintenance-cost measurements.
- Drizzle has the largest status-history patch despite being the most abstraction-rich persistence implementation in the matrix.
- Native SQL and Drizzle have nearly the same SKU-filter line count, contradicting the assumption that a query builder automatically reduces relational-filter evolution work.
- Elysia framework parameter matching requires application-owned canonical admission for the new delete route when the CSRF gate is digits-only; framework integration does not by itself make externally visible path shape canonical.
- Native Bun remains sufficient for every application evolution measured here. This is evidence within the fixed workload, not a general rejection of dependencies.

## Reproduction

```sh
make bench-decision-workload-d3-ci  # CI-sized artifact and assertions
make bench-decision-workload-d3     # full local artifact and assertions
```

The probe creates temporary workspaces, applies committed patches from `experiments/decision-workload/d3-patches/`, type-checks the relevant variant closure and executes `tests/decision-workload-d3-contract.mjs`. Full measurement uses 31 paired type-check repetitions and three contract repetitions per cell; CI uses smaller repetition counts.
