# Methodology

Heavy World JS separates three levels of evidence. These levels describe transfer, not importance.

| Level | Meaning | Required caution |
|---|---|---|
| Level 1 — Isolation | The phenomenon exists in a controlled environment. | Do not transfer it to frameworks or applications without more evidence. |
| Level 2 — Transfer | The phenomenon survives representative runtime or framework boundaries. | Do not assume that every framework or real application preserves the effect. |
| Level 3 — Application | The phenomenon remains significant in a realistic application shape. | Still read the application contract, dependency graph and environment. |

Maturity is independent from level. An experiment can be complete at level 1 while making no level 2 claim.

## Publication contract for experiment pages

Each research page should make these sections explicit:

1. **Research question** — what uncertainty motivates the measurement.
2. **Experimental design** — how the phenomenon is isolated.
3. **Correctness contract** — what must remain equivalent before costs are compared.
4. **Evidence** — measured results, with raw artifact links.
5. **Findings** — what the evidence supports inside its perimeter.
6. **Validity perimeter** — environment, workload shape, versions and excluded transfer.
7. **Counterexamples** — results that nuance or contradict the simple hypothesis.
8. **Reproduction** — commands and artifact identity.
9. **Next questions** — uncertainties that remain open.

## Measurement rules

- Canonical correctness is checked outside the measured path.
- Structural evidence and timing evidence are distinct.
- Compiler explanations, static structure, runtime profiles and measured cost are distinct evidence dimensions.
- A median is not a distribution; allocation and GC tails must remain visible when relevant.
- Cache size, network-transfer size, disk blocks and logical file bytes are not interchangeable.
- A feasibility result is not proof of official upstream support, supply-chain trust or portability.
- A finding that existing frameworks already handle a problem adequately is a successful outcome.
