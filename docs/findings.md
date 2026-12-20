# Findings index

This index is intentionally short. It links only consolidated public results and their validity perimeters; it is not yet a complete cross-experiment synthesis.

| Question | Verified conclusion inside its perimeter | Evidence |
|---|---|---|
| Does Bun AOT move work out of startup? | Yes in the isolated workload: cold first response improved from Node bundle and Bun JIT medians to a lower Bun AOT median. Warm throughput remains a separate question. | [AOT Runtime Shift](research/aot-runtime-shift.html) |
| Does that startup movement survive framework boundaries? | Yes for the small equivalent native Bun, Hono and Elysia contract, without establishing a universal warm winner. | [Runtime Shift Transfer](research/runtime-shift-transfer.html) |
| Are TypeScript annotations runtime guarantees? | No. The unsafe TypeScript control accepts invalid runtime shapes; validation libraries also differ in object identity and mutation behavior even when verdicts are close. | [Type & Validation Economics](research/type-validation-economics.html) |
| Is the Typia multi-gibibyte cache the validator artifact? | No. In the pinned environment it is mostly intermediate Go construction cache; the reusable transformer executable is much smaller and can be admitted from a correctly keyed cache locally. | [Compiler Provisioning Tax](research/compiler-provisioning-tax.html) |
| Does streaming universally improve rendering throughput? | No. In the isolated in-memory workload it is approximately throughput parity; its distinct evidence is much earlier producer-side first-chunk availability, not HTTP time-to-first-byte. | [Rendering Economics](research/rendering-economics.html) |
| Does Bun AOT make TypeScript tooling equivalent to native Rust? | No. It removes much startup cost in both Stylelint and the same-algorithm analyzer, but native parallel architecture and the small same-algorithm Rust control retain clear project-scale, memory and artifact-size advantages. | [Developer Tooling Economics](research/developer-tooling-economics.html) |
| Does removing a Bun AOT compiler warning itself explain the optimized analyzer result? | No. In the factorial follow-up, byte-oriented representation is the robust memory improvement and the clearest AOT representation effect; the optimized hash has no stable cross-runtime wall-time win, and structural hashing used for equivalence checking is itself a material cost. | [Developer Tooling Economics](research/developer-tooling-economics.html) |
| Is the fastest implementation runtime also the fastest development loop? | No. In the small dependency-free analyzer probe, direct TypeScript has the lowest edit-check-test wall time, Rust has the lowest runtime/memory cost, and Bun AOT is a distribution lane whose compile cost dominates a one-edit loop. | [Development Loop Economics](research/development-loop-economics.html) |

## Reading rule

Never transplant a conclusion without reading the validity perimeter. Heavy World JS treats exact dependency versions, workload shape, input domain, runtime and environment as part of the evidence.
