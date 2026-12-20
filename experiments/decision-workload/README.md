# Decision Workload — native Bun baseline

This experiment establishes the shared business workload used by the next Dependency Economics, Architecture Economics, Development Loop Economics, Persistence & Representation Economics and Request Lifetime probes. It is not itself proof that native Bun, a composed dependency set or a framework is the best answer.

The broader research question is: **how much infrastructure is actually necessary to build a correct, understandable, performant and evolvable business application?**

## Concrete subject

The reference workload is a deliberately small order-management application. It uses only technologies that can be compared across variants without changing the business contract:

- session authentication;
- CSRF-protected mutations;
- owner-scoped permissions;
- validated order creation inside one SQL transaction;
- a draft/submitted/confirmed state transition with role-dependent permission;
- a filterable HTML list;
- an HTML detail page;
- a scoped JSON export;
- integration tests exercising externally visible behavior.

The complete behavior contract is recorded in [`workload-contract.json`](workload-contract.json). The native baseline implements it with `Bun.serve`, `bun:sqlite`, manual routing, manual validation, in-memory sessions, template-literal HTML and explicit escaping. It has no external runtime dependency imports.

The contract deliberately fixes boundary semantics so later variants do not compare different applications: unknown fields are ignored and not retained, scalar input is trimmed before validation, form and JSON numeric strings are accepted where integer conversion is explicit, successful validation returns normalized data, protected mutations share the same CSRF boundary, with the token fixed to form fields for browser forms and `x-csrf-token` for JSON mutations, invalid input writes nothing, and error status/representation classes are fixed. It also records common limitations: in-memory sessions do not expire or survive restart, and the loopback development cookie intentionally has no `Secure` attribute.

## Why a reference workload?

The existing Heavy World JS probes isolate mechanisms: validation lifecycle, compiler provisioning, rendering and AOT transfer. Those mechanisms do not by themselves answer which costs matter when an application must remain maintainable for years.

This workload is intentionally small enough to reimplement and rich enough to expose cross-cutting infrastructure. It creates a common level 2/3 evidence support: variants can be compared without allowing each implementation to choose a different product, authorization model or correctness contract.

A framework being already adequate is a successful outcome. This baseline is therefore measurement infrastructure, not the seed of another framework.

## Measurement contract

The probe separates three evidence classes:

1. **Structure** — implementation files, lines, internal imports, external runtime dependencies, runtime builtins and route inventory.
2. **Cold lifecycle** — process start to `/health`, credential verification, first post-login HTML orders page and their composition.
3. **Warm behavior** — explicit warmup, median HTML-list rendering and JSON export across small/standard/large seeded datasets, transactional creation from an independent standard-dataset copy, simple concurrent reads and resident memory after warmup.

Correctness is behavioral, not benchmark-shaped. `tests/decision-workload-contract.mjs --variant=native` starts the real server and verifies authentication failure, cookie attributes, CSRF refusal for form/JSON/logout mutations, input trimming, numeric conversion, ignored unknown fields, boolean and unsafe-number rejection, malformed/validation error shapes, scoped visibility, role-dependent transitions, filtering, JSON export shape, duplicate-reference refusal and transaction rollback. The rollback proof is deliberately outside HTTP validation. Its common capability lives in `scripts/lib/order-transaction-probe.ts`: each persistence implementation must expose a narrow test hook that proves the expected failure happened at item insertion after parent insertion, then prove that neither parent nor item survives. The native adapter currently triggers and recognizes that failure through the SQL item quantity constraint without making the whole store abstract. The runner is variant-independent: the variant registry only selects the server entrypoint and rollback adapter, while every variant must satisfy the same assertions without framework-specific conditions.

All measurements are single-process local loopback evidence on one machine. They are comparative support for later variants, not deployed-system capacity evidence.

## Native baseline evidence

The full artifact is [`benchmarks/results/decision-workload-native.json`](../../benchmarks/results/decision-workload-native.json), produced on Linux x86_64 with Bun 1.5.0 and Node.js v24.11.1 used as the probe host.

### Structure

| measure | native baseline |
|---|---:|
| implementation files | 7 |
| total lines | 801 |
| nonblank/non-comment lines | 725 |
| contract routes | 10 |
| external runtime dependency imports | 0 |
| runtime builtins | `bun:sqlite` |
| recorded cross-cutting concepts | 11 |
| files in the order-creation HTTP path | 4 |

This is the first useful baseline observation: the narrow business contract can be implemented without external runtime dependencies, but correctness infrastructure is not free. Authentication, CSRF, validation, authorization, persistence, transaction handling, representation and escaping account for most of the application surface. The count is not yet a condemnation of the native style; it is the baseline against which composed and framework variants must demonstrate what they remove, move or obscure.

The structural inventory is explicit about ownership: these are application-owned source lines only. The native baseline has zero external runtime imports, so dependency-owned application-code lines are meaningfully zero here. The probe separates runtime dependency imports from type-only dependency imports. It also records an installed production-package footprint separately; peer, optional and type-only capabilities are outside that closure. The footprint includes package metadata, documentation and type artifacts and must not be read as dependency-owned application logic. The concept inventory and request traces are declarative baseline metadata, not automatic framework tracing. Explicit application concepts are separated from hidden framework concepts; the native baseline has an empty hidden-framework inventory, while future variants must declare rather than omit framework-supplied concepts. These are comparison questions, not proof of total cost of ownership.

### Cold lifecycle

| measure | median |
|---|---:|
| process start to `/health` | 12.38 ms |
| login including Argon2id credential verification | 136.54 ms |
| first HTML orders page after login | 1.45 ms |
| login to first correct business page | 137.73 ms |

The database is provisioned before process startup so these measurements represent application start rather than repeated user-seed provisioning. The large first-feedback component is deliberately not hidden: password verification is a security cost, and the first business page itself is fast after authentication. The measurement separates those two effects rather than reporting a single misleading startup number. Raw samples remain noisy on the shared measurement machine; the artifact preserves them rather than hiding that variability behind the medians.

### Warm behavior

| operation and dataset | median |
|---|---:|
| HTML order list, 5 seeded agent orders | 0.26 ms |
| HTML order list, 50 seeded agent orders | 0.47 ms |
| HTML order list, 200 seeded agent orders | 0.72 ms |
| scoped JSON export, 5 seeded agent orders | 0.19 ms |
| scoped JSON export, 50 seeded agent orders | 0.43 ms |
| scoped JSON export, 200 seeded agent orders | 0.66 ms |
| transactional order creation, standard dataset | 1.61 ms |

Read/export measurements use independent copies of the same deterministic seeded database. Each operation is explicitly warmed, then measured in three rounds; dataset order rotates and HTML/JSON measurement order alternates between rounds. The reported value is the median of round medians, and the artifact retains every round median. Small, standard and large datasets contain 5, 50 and 200 agent-owned orders in the full profile. The HTML list is deliberately bounded to 100 rows, while JSON export returns the complete scoped collection; representation costs therefore remain separated from unbounded browser rendering. Transactional creation warms the measured process with non-mutating reads on its initial standard dataset, because successful creation warmup would mutate that dataset. It intentionally persists each measured order, so its artifact discloses both the non-mutating warmup boundary and incremental dataset growth rather than pretending that mutation is read-only.

In the simple ten-worker concurrent read path, each measured batch contained 200 requests; the median batch took 51.53 ms (3,881 requests/s in this local profile) across 7 measured batches. Resident memory after warmup was 46.1 MiB. These numbers are baseline lifecycle/context evidence only; they do not establish production capacity or a framework ranking. The artifact keeps per-batch concurrency timings because even the medians can move materially on this shared measurement machine.

## Interpretation inside the perimeter

The native baseline demonstrates **local sufficiency**, not general superiority. For this small contract, Bun's runtime primitives and SQLite builtin are enough to produce correct behavior with no external runtime dependency imports. That makes the marginal adoption cost of routing, validation, HTML, context and persistence libraries visible in later variants.

At the same time, the 801-line implementation shows where native composition may become expensive: not in server startup, but in manually maintaining cross-cutting correctness. The next comparison must therefore measure more than throughput. It must compare application-code volume, concepts to master, dependency graph size, startup, first correct feedback, ability to follow a request to its response and the cost of a realistic business change. The artifact already records the native concept inventory and the files traversed by creation, listing, transition and export so later variants cannot improve the numbers merely by hiding the same operations behind unnamed framework conventions.

## Validity perimeter and limitations

- One Linux x86_64 machine, 8 logical CPUs, Bun 1.5.0, Node.js v24.11.1 as probe host.
- SQLite is used because the workload is small and embeddable. Concurrency and transaction conclusions must not be transferred to PostgreSQL or multi-process deployment without a separate experiment.
- Sessions are in-memory, do not expire and do not survive restart; users are fixture accounts. The workload exercises authentication mechanics but is not an authentication product design. Login is outside the authenticated-session CSRF boundary and this limitation is contractual across variants.
- HTML is intentionally minimal. Browser asset pipeline, accessibility completeness and design-system evolution are outside the measured contract.
- Structural line counts are simple physical counts of application-owned code, not total cost of ownership. Dependency-owned code, hidden framework concepts, runtime execution paths and change surface are separate measures. The current concept/request inventories are declarative, not automatically traced.
- The baseline is a direct native implementation, not a deliberately obfuscated strawman; nevertheless, a different competent programmer might organize the same dependencies differently. Architecture Economics must separate that concern explicitly.
- No comparative conclusion about composed or framework implementations is available yet.

## Reproduction

```sh
make test-decision-workload      # behavioral contract only
make bench-decision-workload-ci  # CI-sized measurement artifact
make bench-decision-workload     # full local artifact
```

The CI artifact is not committed. The full artifact is committed because it is the published baseline evidence.

## Next questions

1. **Dependency Economics:** implement the same contract with dedicated routing/validation/HTML/persistence libraries and with Hono/Elysia-style frameworks; compare structure, concepts, lifecycle and request-to-response traceability.
2. **Architecture Economics:** implement direct, composed and layered versions of order creation/transition while preserving behavior; measure modification impact, not only execution cost.
3. **Development Loop Economics:** measure edit → check → run → first correct feedback for each variant, including typechecking and test feedback.
4. **Persistence & Representation Economics:** separate SQL rows, domain objects and response representations instead of treating rows as sufficient domain evidence.
5. **Request Lifetime & Context:** compare explicit context propagation with implicit asynchronous context under concurrent requests, transactions and tests.
