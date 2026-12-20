# Findings

This page consolidates what the existing experiments support. It is a synthesis layer, not a replacement for the research pages, detailed reports or committed artifacts.

**Reading rule:** these are cross-cutting observations inside explicit validity perimeters, not universal laws. A negative result can be mature; a large number can remain exploratory.

## Costs move across lifecycle phases

**Observation.** Runtime savings can introduce preparation, provisioning and distribution costs. Moving work earlier is useful only when the moved work is amortized by enough reuse.

**Evidence.**

- In the isolated runtime probe, Bun JIT to Bun AOT cold first response improves from 26.6 ms to 11.4 ms.
- In the validation lifecycle probe, ArkType first valid validation moves from 15.49 ms in the runtime-compiled bundle cell to 0.057 ms in the precompiled-validator Bun AOT cell.
- In Development Loop Economics, rebuilding Bun AOT as part of every edit produces a 623.3 ms median combined loop, the slowest measured lane.

**Interpretation.** The question is not whether AOT or precompilation is “fast”. It is where the work is performed and how often that preparation repeats.

**Validity and uncertainty.** These are small controlled workloads and warm/single-machine development loops. No universal break-even point, production deployment amortization or application-scale claim is established.

**Evidence pages:** [AOT Runtime Shift](research/aot-runtime-shift.html), [Type & Validation Economics](research/type-validation-economics.html), [Development Loop Economics](research/development-loop-economics.html).

## Representation matters

**Observation.** Data representation can influence memory more strongly than compiler-guided local rewrites.

**Evidence.** In the DT3 factorial follow-up, byte-oriented representation has a median max-RSS effect 4.5 MiB lower at corpus-x4 under Bun AOT, lower in 18/18 repetitions. The optimized hash does not have a stable cross-runtime wall-time win. Rendering measurements also show that input shape and escaping work can dominate composition syntax.

**Interpretation.** Before rewriting logic around compiler diagnostics, measure whether the representation itself is the cost driver.

**Validity and uncertainty.** The strongest result comes from one dependency-free CSS analyzer and corpus. It is robust memory evidence inside that design, not a general claim that byte-oriented representations are always faster.

**Evidence pages:** [Developer Tooling Economics](research/developer-tooling-economics.html), [Rendering Economics](research/rendering-economics.html).

## Guarantees are not free

**Observation.** Runtime validation, output-equivalence checking and escaping guarantees are part of the workload. They cannot be treated as zero-cost annotations.

**Evidence.**

- Structural hashing introduced only to verify DT3 output equivalence accounts for 20–40% of measured Bun wall time in the factorial diagnostic.
- TypeScript annotations alone are an unsafe runtime control, while validation libraries differ in object identity, copying and mutation behavior even when acceptance verdicts are close.
- In D1, canonical field-specific validation diagnostics require application-owned adaptation even when schema validation is integrated; the cost depends on how closely framework defaults match the application contract.
- In rendering, the insecure trusted control is not semantically equivalent when input requires escaping; its cost cannot be compared as the same guarantee.

**Interpretation.** A performance number is incomplete unless the guarantee being purchased is explicit.

**Validity and uncertainty.** Different guarantees are not interchangeable. The evidence does not rank validators or renderers as products; it separates semantic and lifecycle costs in the measured contracts.

**Evidence pages:** [Type & Validation Economics](research/type-validation-economics.html), [Developer Tooling Economics](research/developer-tooling-economics.html), [Rendering Economics](research/rendering-economics.html).

## Dependencies have adoption boundaries

**Observation.** A dedicated dependency is not automatically profitable at small fixed application scale. Its value depends on how much application ownership it removes, whether its defaults match the required guarantees, whether the boundary is large enough to repay its fixed adoption cost and how the application evolves.

**Evidence.**

- In D2, replacing exactly one native boundary at a time changes boundary-owned code lines by +32 for itty-router routing, +8 for TypeBox validation, +41 for Kita HTML rendering and +59 for Drizzle persistence. None reduces physical application-owned lines in the fixed workload.
- The corresponding inferred production logical dependency closures are 0.039 MiB, 1.82 MiB, 1.57 MiB and 10.03 MiB; those bytes include metadata and type artifacts and are dependency surface rather than runtime executable size.
- Exact product guarantees still require application glue: strict canonical route admission for itty-router, exact numeric conversion and canonical diagnostics for TypeBox, disciplined `safe`/`escapeHtml` use for Kita HTML children and user-controlled attributes, and raw migration DDL plus database `CHECK` constraints for Drizzle.
- Interleaved in-process mechanism diagnostics separate library cost from noisy end-to-end mutation timings: itty health dispatch is 1.97× native but only +1.24 µs; TypeBox valid-input checking is near parity while invalid diagnostic generation is 15.64× native; Kita 50-order rendering is 1.49× native; Drizzle in-memory list/creation are 3.61×/8.11× native.
- In D3, adding a contextual high-value-order permission is exactly the same one-file 4/1 patch in native, Hono and Elysia because the invariant is already centralized in the application-owned store.
- Adding transactional status history requires 26 added/3 deleted nonblank lines in native or Kita versus 40 added/8 deleted lines across an additional file in Drizzle. The ORM schema declaration duplicates information that raw migration DDL still must carry.
- Adding the exact relational SKU filter is nearly line-count parity, 12/5 native versus 12/6 Drizzle, and the Drizzle implementation still embeds a SQL `EXISTS` fragment.
- Hono 4.13.24 → 5.0.3, Valibot 1.5.0 → 1.6.0 and Elysia 1.4.32 → 1.4.34 require no application source edit in the used API surface; adoption cost and update cost are separate dimensions.
- In D4 validation scaling, competent manual validation grows from 70 nonblank lines at one form to 237 at six forms, versus 65→162 for TypeBox and 83→176 for Valibot. Schema compactness therefore appears earlier than fixed-application evidence alone suggested, but exact diagnostic adaptation and row-count precedence remain application-owned.
- D4 runtime economics depend on the input path: at six forms TypeBox is 0.64× manual for valid-input checking but 26.76× manual for exact diagnostic generation; Valibot is 3.70×/7.95× manual. TypeBox also adds about 16–19 ms to cold module initialization versus about 4–5 ms for Valibot.

**Interpretation.** Dependency adoption is a boundary-crossing decision, not a default. At this fixed scale, native implementations remain sufficient; the measured libraries mainly purchase different abstraction and typing models, not immediate code reduction. Evolution shape matters as much as initial size: centralized domain invariants can make framework composition irrelevant, while typed persistence metadata can add a second schema representation during transactional evolution. D4 now provides validation-only scaling evidence; routing, rendering and persistence scaling remain unmeasured.

**Validity and uncertainty.** This is one small order-management workload on embedded SQLite. It does not measure routing/rendering/persistence scaling, composed dependency interaction, cumulative evolution, PostgreSQL or production deployment. D4 validation scaling is normalized boundary evidence rather than application transfer evidence. End-to-end warm timings are sequential single-machine evidence and must not be read as a library ranking; the interleaved diagnostics are microbenchmarks rather than deployed capacity evidence. D3 patches are implementation-surface evidence, not human productivity measurements, and dependency-update compatibility applies only to the narrow API surface used here.

**Evidence page:** [Dependency Economics](research/dependency-economics.html).

## Distribution is part of the design

**Observation.** A tool that is fast to execute may still be expensive to provision, compile, install or distribute.

**Evidence.**

- The cold Typia/`ttsc` probe records 2.68 GiB of intermediate Go compilation cache versus a 31.9 MiB reusable transformer executable.
- In Development Loop Economics, the self-contained Bun AOT analyzer executable is 68.9 MiB versus 0.36 MiB for the Rust executable; the tiny TypeScript source is not self-contained because it requires a runtime.
- External plugin loading can work for Bun AOT only when code remains available on disk, so it does not by itself provide self-contained extensible distribution.

**Interpretation.** Artifact size, provisioning residue, runtime prerequisites and trust boundaries are architectural costs, not packaging footnotes.

**Validity and uncertainty.** Sizes are logical bytes on Linux x86_64 with pinned toolchains. The provisioning result is a single-shot feasibility observation, and supply-chain-safe artifact distribution remains unresolved.

**Evidence pages:** [Compiler Provisioning Tax](research/compiler-provisioning-tax.html), [Developer Tooling Economics](research/developer-tooling-economics.html), [Development Loop Economics](research/development-loop-economics.html).

## Development and production have different optima

**Observation.** The lane with the fastest feedback loop is not necessarily the lane with the fastest production execution.

**Evidence.** In the small analyzer evolution probe, the TypeScript JIT combined edit-check-test median is 161.6 ms versus 451.9 ms for Rust. For the runtime-only contract, Rust is 5.3 ms versus 86.9 ms for direct TypeScript JIT. Bun AOT improves startup relative to JIT but is expensive when recompiled after every edit.

**Interpretation.** Runtime choice, development-loop choice and distribution format are separable architectural decisions.

**Validity and uncertainty.** This is feasibility evidence for one warm, dependency-free, single-file analyzer. It does not measure human productivity, watch mode, incremental compilation, cargo dependency graphs or larger applications.

**Evidence page:** [Development Loop Economics](research/development-loop-economics.html).

## Compiler guidance is not a performance budget

**Observation.** Compiler diagnostics can reveal specialization opportunities without proving that removing the diagnostic improves measured performance.

**Evidence.** The DT3 factorial follow-up separates compiler-guided hash specialization from byte representation. The optimized hash has no stable cross-runtime wall-time win; the robust effect is memory improvement from byte representation.

**Interpretation.** Compiler explanations are evidence about visible optimization opportunities, not budgets or causal proof. Measurements must remain the arbiter.

**Validity and uncertainty.** This is controlled negative evidence for Bun 1.5, one analyzer and the measured inputs. It does not mean compiler diagnostics are useless in general.

**Evidence page:** [Developer Tooling Economics](research/developer-tooling-economics.html).

## Research programme maturity

| Programme | Current maturity | What is supported now | Main missing transfer |
|---|---|---|---|
| [AOT Runtime Shift](research/aot-runtime-shift.html) | Controlled evidence · isolation | Bun AOT moves work out of startup in small controlled workloads. | Real application module graphs and deployment shapes. |
| [Runtime Shift Transfer](research/runtime-shift-transfer.html) | Transfer evidence · framework boundary | The startup effect survives small equivalent native Bun, Hono and Elysia endpoints. | Framework-specific features, real dependencies and application work. |
| [Type & Validation Economics](research/type-validation-economics.html) | Controlled evidence · contract lifecycle | TypeScript types are not runtime guarantees; validation lifecycle placement and semantic guarantees matter. | Larger schemas, real payload graphs and downstream consumption. |
| [Compiler Provisioning Tax](research/compiler-provisioning-tax.html) | Feasibility | Cold Typia/`ttsc` provisioning and local cache admission are measurable and costly. | Repeatable cold distribution, trust, portability and official support. |
| [Rendering Economics](research/rendering-economics.html) | Controlled evidence · isolated mechanics | Escaping, composition, materialization and first-chunk lifecycle are separable costs. | HTTP sockets, backpressure, framework renderers and real templates. |
| [Developer Tooling Economics](research/developer-tooling-economics.html) | Controlled evidence | Runtime substitution, representation and native architecture are distinct tooling cost variables. | Plugin ecosystems, larger real tools and distribution channels. |
| [Development Loop Economics](research/development-loop-economics.html) | Feasibility | Development-loop and execution optima can diverge for equivalent analyzer evolutions. | Incremental/watch loops, dependency ecosystems and human factors. |
| [Dependency Economics](research/dependency-economics.html) | Controlled evidence · application-shaped contract | Native primitives are locally sufficient for the fixed order workload; adoption, evolution and update costs are separable boundary decisions rather than throughput scores. | Real production applications, routing/rendering/persistence scaling, dependency interactions and cumulative evolution. |

## Experiment findings index

| Question | Verified conclusion inside its perimeter | Evidence |
|---|---|---|
| Does Bun AOT move work out of startup? | Yes in the isolated workload; warm throughput remains separate. | [AOT Runtime Shift](research/aot-runtime-shift.html) |
| Does that startup movement survive framework boundaries? | Yes for the small equivalent native Bun, Hono and Elysia contract, without a universal warm winner. | [Runtime Shift Transfer](research/runtime-shift-transfer.html) |
| Are TypeScript annotations runtime guarantees? | No. Runtime validators also differ in object identity and mutation behavior even when verdicts are close. | [Type & Validation Economics](research/type-validation-economics.html) |
| Is the Typia multi-gibibyte cache the validator artifact? | No. In the pinned environment it is mostly intermediate Go construction cache; the reusable transformer executable is much smaller. | [Compiler Provisioning Tax](research/compiler-provisioning-tax.html) |
| Does streaming universally improve rendering throughput? | No. It is approximately throughput parity; its distinct evidence is earlier producer-side first-chunk availability, not HTTP TTFB. | [Rendering Economics](research/rendering-economics.html) |
| Does Bun AOT make TypeScript tooling equivalent to native Rust? | No. It removes much startup cost, but native parallelism and the small Rust control retain clear project-scale, memory and artifact-size advantages. | [Developer Tooling Economics](research/developer-tooling-economics.html) |
| Does removing a Bun AOT compiler warning itself explain the optimized analyzer result? | No. Byte representation is the robust memory improvement; hash specialization has no stable cross-runtime wall-time win. | [Developer Tooling Economics](research/developer-tooling-economics.html) |
| Is the fastest implementation runtime also the fastest development loop? | No. Direct TypeScript has the lowest measured edit-check-test wall time; Rust has the lowest runtime/memory cost. | [Development Loop Economics](research/development-loop-economics.html) |
| Does a dedicated dependency automatically reduce application-owned code? | No in the fixed Decision Workload: isolated routing, validation, rendering and persistence substitutions all increase boundary-owned physical lines while adding dependency surface. In the normalized D4 validation catalog, however, schema validation does scale more compactly than manual validation across one-to-six forms. | [Dependency Economics](research/dependency-economics.html) |
| Does a faster validation path imply a cheaper validation dependency overall? | No in D4: TypeBox has the fastest large-scale valid-input path but the worst exact-diagnostic generation and cold-module initialization costs. | [Dependency Economics](research/dependency-economics.html) |
| Does framework composition necessarily change the cost of a business-rule evolution? | No. The contextual permission evolution is the same store-owned patch in native, Hono and Elysia. | [Dependency Economics](research/dependency-economics.html) |
| Does a query builder automatically reduce relational evolution work? | No in the measured SKU filter: native SQL and Drizzle have near line-count parity and the Drizzle implementation still embeds SQL. | [Dependency Economics](research/dependency-economics.html) |
