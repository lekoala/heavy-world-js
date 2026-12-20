# Dependency Economics — Decision Workload D2

D2 asks a narrower question than D1:

**What does each dedicated dependency contribute when it replaces exactly one native-baseline boundary, before dependencies are combined into a larger application stack?**

The desired output is part of a dependency-adoption boundary map, not a ranking of libraries. A result showing that a native implementation remains sufficient is a successful outcome; so is a result showing that a small dependency removes substantial application ownership.

## Isolation contract

The native Decision Workload remains the reference implementation. Each D2 variant changes one boundary and keeps the other implementation files behaviorally and, where applicable, byte-for-byte aligned with the native baseline:

| variant | substituted boundary | pinned candidate | held constant |
|---|---|---|---|
| `native` | none | no external runtime dependency | manual routing, validation, template literals, raw SQL |
| `itty-routing` | routing/dispatch | `itty-router` 5.0.24 | manual validation, shared template rendering, shared raw-SQL persistence |
| `typebox-validation` | validation | `@sinclair/typebox` 0.34.52 | manual routing, shared template rendering, shared raw-SQL persistence |
| `kita-rendering` | HTML rendering | `@kitajs/html` 5.0.1 | manual routing, manual validation, shared raw-SQL persistence |
| `drizzle-persistence` | persistence/query composition | `drizzle-orm` 0.45.4 over `bun:sqlite` | manual routing, manual validation, shared template rendering |

The candidates were admitted only after defining the boundary they were allowed to own:

1. the candidate must be a dedicated library for one boundary rather than a framework that silently absorbs additional boundaries;
2. it must preserve the fixed external behavior contract, including canonical validation diagnostics, CSRF behavior, HTML escaping and transaction rollback;
3. it must be possible to isolate its contribution without changing the workload, actors, dataset or business rules;
4. its runtime dependency closure must be measurable under the pinned dependency set;
5. a negative or inconclusive contribution is admissible evidence.

`tests/assert-d2-isolation.mjs` mechanically protects the isolation design: server entrypoints remain identical, non-target validation/application files remain identical, and the rendering/persistence application composition files may differ only by the import of the substituted module. This does not prove implementation quality, but it prevents accidental multi-variable drift.

## Boundary-specific experimental contracts

### Routing — itty-router

The library may own route declaration, method dispatch and path-parameter extraction. It may not own authentication policy, CSRF validation, body parsing, validation rules, rendering or persistence.

itty-router internally normalizes loose path spellings and has no strict-path option. Because externally visible route shape is part of application behavior, the variant carries explicit canonical-path admission glue before dispatch. That glue is counted as a contract-fit cost. The mutation CSRF checks remain inside the same application boundary as the native baseline, so alternate spellings cannot bypass mutation protection.

### Validation — TypeBox

The library may own validation-rule expression and rule evaluation. It may not own input-shape normalization, field whitelisting, CSV-shaped form-row parsing or the product's canonical diagnostics.

Exact mixed JSON/form semantics still require application glue. Numeric strings are normalized explicitly because the contract accepts decimal numeric strings but rejects fractional numbers, null, booleans and unsafe integers. TypeBox custom messages are adapted back into canonical field-specific and `items[index]` diagnostics; row-count precedence is imposed around schema evaluation. The measured question is therefore the marginal value of schema/rule expression under this exact contract, not whether TypeBox can replace the entire input boundary.

### Rendering — Kita HTML

The library may own server-side HTML component composition, attribute serialization and escaping primitives. It may not own routing, validation, persistence or business content.

Kita HTML v5 is a string-oriented TSX runtime, not React. Children are not escaped by default, and dynamic attribute serialization protects delimiters rather than canonical entity encoding. The implementation uses `safe` on the nearest native leaf wrapping untrusted text and explicit `escapeHtml` where static markup and dynamic text are mixed inside one element or where user-controlled values populate attributes. A synchronous-rendering assertion rejects accidental asynchronous rendering because this workload does not use streaming or Suspense. TSX adoption also requires `jsx: react-jsx` and `jsxImportSource: @kitajs/html` in `tsconfig.json`.

The repository does not add the separate `@kitajs/html-cli` XSS scanner because its current peer requirement would change the pinned TypeScript toolchain used by previously published compiler experiments. The small template surface is instead covered by behavioral escaping tests. That is a limitation of the evidence, not a claim that the scanner is unnecessary in production use.

### Persistence — Drizzle ORM

The library may own table/query representation, SQL generation, result mapping and transaction callback composition over the same `bun:sqlite` connection. It may not own authorization rules, validation, lifecycle policy or the externally visible representation.

The SQLite schema, constraints, indexes and migration DDL remain unchanged. Drizzle schema declarations duplicate table/column shape for query construction but do not encode every database `CHECK` constraint; the database remains the correctness backstop. The rollback probe runs against the Drizzle implementation itself and proves that an item-insertion failure after parent insertion leaves neither parent nor items persisted.

## Measurement dimensions

The artifact keeps the dimensions separate:

1. **Boundary structure** — nonblank/non-comment lines assigned to composition, validation, rendering, persistence and shared support. D2 does not use total marginal variant lines as the primary measure because removing a shared native file mechanically reclassifies the rest of a copied variant.
2. **Dependency surface** — direct packages, inferred production closure, installed logical bytes and runtime builtins. Logical bytes include metadata, documentation and type artifacts; they are distribution/maintenance surface, not application-logic line counts.
3. **Cold lifecycle** — process start to `/health`, credential verification, first post-login HTML page and their composition.
4. **Warm end-to-end behavior** — HTML list, complete JSON export, transactional creation, simple concurrent reads and resident memory. These artifacts remain application-level evidence, but variants run in separate sequential executions and file-backed SQLite mutation timings are not used for marginal mechanism attribution.
5. **Boundary mechanism diagnostics** — in-process native/variant pairs interleaved in alternating native-first/variant-first blocks. They cover route dispatch, valid/invalid validation, 50-order HTML rendering, scoped list retrieval and transactional creation in memory. These are microbenchmarks, not deployed capacity evidence, but they isolate library mechanism cost much more directly than end-to-end sequential timings.
6. **Hidden concepts and contract-fit glue** — declarative inventory of behavior supplied by the dependency and adaptation needed to preserve the exact contract.
7. **Correctness** — the same integration contract as D1 plus HTML text/attribute injection regressions and implementation-specific rollback proof.

The end-to-end measurements remain single-process Linux loopback evidence, with variants measured in separate sequential executions. Their cold measurements repeat process startup inside each variant but remain sensitive to filesystem/module-cache state; warm timing differences are likewise hypothesis-generating rather than a library ranking. The boundary diagnostics deliberately use paired interleaving, but remain microbenchmarks. No developer productivity, human maintenance cost or evolution cost is measured in D2.

## Evidence

The committed full artifacts are:

- [`benchmarks/results/decision-workload-native.json`](../../benchmarks/results/decision-workload-native.json)
- [`benchmarks/results/decision-workload-itty-routing.json`](../../benchmarks/results/decision-workload-itty-routing.json)
- [`benchmarks/results/decision-workload-typebox-validation.json`](../../benchmarks/results/decision-workload-typebox-validation.json)
- [`benchmarks/results/decision-workload-kita-rendering.json`](../../benchmarks/results/decision-workload-kita-rendering.json)
- [`benchmarks/results/decision-workload-drizzle-persistence.json`](../../benchmarks/results/decision-workload-drizzle-persistence.json)
- [`benchmarks/results/decision-workload-d2-boundary-diagnostics.json`](../../benchmarks/results/decision-workload-d2-boundary-diagnostics.json)

The end-to-end artifacts were produced on Linux x86_64 with Bun 1.5.0 and Node.js v24.11.1 as probe host. The boundary diagnostic runs entirely in Bun 1.5.0; its Bun process compatibility version is recorded separately. Exact dependency versions are pinned in `package.json` and recorded in each artifact.

## Interpretation inside the perimeter

### Marginal adoption cost

| substituted boundary | boundary-owned lines | production closure | start-to-health | interleaved mechanism diagnostic |
|---|---:|---:|---:|---|
| itty-router routing | 162 → 194 (+32) | 1 package, 0.039 MiB logical bytes | 13.6 → 14.5 ms | health-route dispatch 1.28 → 2.53 µs (+1.24 µs, 1.97×) |
| TypeBox validation | 76 → 84 (+8) | 1 package, 1.819 MiB logical bytes | 13.6 → 31.8 ms | valid input 0.41 → 0.37 µs (-0.04 µs, 0.91×); invalid diagnostics 0.31 → 4.88 µs (+4.57 µs, 15.64×) |
| Kita HTML rendering | 114 → 155 (+41) | 2 packages, 1.572 MiB logical bytes | 13.6 → 15.4 ms | 50-order list rendering 55.00 → 81.81 µs (+26.80 µs, 1.49×) |
| Drizzle ORM persistence | 225 → 284 (+59) | 1 package, 10.031 MiB logical bytes | 13.6 → 31.9 ms | scoped list 104.75 → 378.46 µs (+273.71 µs, 3.61×); transactional creation 33.88 → 274.78 µs (+240.90 µs, 8.11×) |

The line counts are physical nonblank/non-comment lines assigned to the substituted boundary. The mechanism timings are medians across eight alternating blocks, with each block itself represented by the mean per-operation cost of repeated operations. They include the same fixture/assertion harness on both sides, so they are comparative mechanism evidence rather than bare library microbenchmarks.

No isolated dependency reduces boundary-owned physical lines at this fixed application scale. That does **not** mean the dependencies have no value: their value may appear when route count, validation-rule complexity, template count or query-shape variation grows. D2 establishes the initial adoption boundary and fixed cost before that scaling question.

### Boundary-specific reading

**Routing.** itty-router's closure is tiny and the absolute dispatch overhead is about one microsecond for the measured health route. At the same time, exact externally visible route shape remains application-owned because the library normalizes loose spellings internally. For this small fixed route table, native dispatch is sufficient; the plausible adoption boundary is growth in route count or routing composition needs, not raw dispatch speed.

**Validation.** TypeBox valid-input checking is near parity with the manual validator in the interleaved diagnostic. Invalid-input diagnostic generation is much more expensive, although still measured in microseconds for this small schema. Exact numeric conversion, whitelisted input shape and canonical diagnostics remain application-owned. This is a mixed result: schema/rule expression has low valid-path mechanism cost here, but exact contract fit is not free.

**Rendering.** Kita HTML adds typed server-side TSX composition but the same logical 50-order list is about 1.49× the template-literal median, an absolute difference around 27 microseconds in this fixture. Children still are not escaped by default and dynamic attributes require explicit entity escaping for canonical round-trip behavior; correctness depends on disciplined nearest-leaf `safe` use and explicit escaping in mixed content and attributes. The plausible adoption boundary is a larger component graph where type checking and composition outweigh fixed overhead and escaping discipline.

**Persistence.** Drizzle has the largest measured marginal cost: the largest logical closure in this experiment, materially slower startup and hundreds of microseconds of additional mechanism cost in both measured in-memory operations. Its typed query composition and mapping may still become profitable when tables, joins and query variations multiply. For the fixed small SQLite workload, raw SQL plus explicit migration DDL remains sufficient and cheaper.

### Methodological result

The boundary diagnostics change the interpretation of the end-to-end artifacts. File-backed SQLite mutation timings in separate sequential executions are too unstable for marginal dependency attribution: validation-only substitution cannot plausibly explain multi-millisecond creation differences when direct valid-input validation is sub-microsecond, and raw SQL/Drizzle direct mechanism differences are hundreds of microseconds rather than the noisy end-to-end magnitudes. D2 therefore treats end-to-end warm mutation timings as application-environment observations, not as isolated dependency-cost measurements.

### Emerging adoption-boundary hypotheses

These are hypotheses for later scaling/evolution experiments, not demonstrated transfer laws:

- adopt a router when declarative route organization or route-count growth outweighs the need to preserve exact route-shape guarantees manually;
- adopt schema validation when the complexity and reuse of rules outweigh exact diagnostic adaptation and error-path cost; valid-path cost alone is not a reason to avoid TypeBox in this workload;
- adopt typed HTML composition when the number of templates/components makes type feedback and composition more valuable than fixed rendering overhead and manual escaping discipline;
- adopt a query builder/ORM when schema and query variation make typed composition more valuable than startup, dependency surface and per-operation query-construction cost.

The result is a first boundary map, not a verdict that dependencies are unnecessary.

## Validity perimeter and limitations

- One Linux x86_64 machine, 8 logical CPUs, Bun 1.5.0. End-to-end probes use Node.js v24.11.1 as orchestration host; boundary diagnostics run directly in Bun.
- SQLite is embedded and single-process. Drizzle results must not be transferred to PostgreSQL, network latency, connection pools or multi-process deployment.
- Line counts are physical source counts. They are useful because the non-target files are controlled, but they are not cognitive complexity or total cost of ownership.
- Installed logical bytes include package metadata, documentation and type artifacts. Peer/optional database drivers are outside the inferred closure even when real deployments may need them.
- D2 implementations aim to be competent and idiomatic, but another programmer could write more or less verbose adapters. The isolation assertions control drift, not style.
- Startup medians are not freshly provisioned first-install measurements. They compare repeated process startup after the local module/filesystem environment has already been used, so exact dependency startup deltas remain order- and cache-sensitive.
- Rendering evidence covers synchronous non-streaming HTML only. It does not evaluate Suspense, streaming, larger component graphs or the separate Kita XSS scanner.
- Validation evidence covers this exact canonical diagnostic contract. Applications willing to accept native schema diagnostics or coercion behavior have a different adoption boundary.
- TypeBox evidence covers the compiled-schema mode chosen for this implementation. Dynamic checking, transforms or a different schema compilation placement would measure a different lifecycle tradeoff.
- The variants are deliberately not combined. D2 cannot measure interaction effects, dependency-version alignment or the value of a composed application stack.
- No application evolution is imposed. Maintenance economics remains D3.

## Reproduction

```sh
make test-decision-workload      # isolation assertions plus all behavioral contracts
make bench-decision-workload-ci  # CI-sized measurement artifacts
make bench-decision-workload     # full local artifacts
```

The boundary diagnostic can also be run directly:

```sh
bun bin/decision-workload-boundary-probe.ts --artifact /tmp/d2-boundary.json
node tests/assert-d2-boundary-diagnostics.mjs /tmp/d2-boundary.json
```
