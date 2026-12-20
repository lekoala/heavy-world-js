# Rendering Economics — Feasibility

This probe is narrow level 1 evidence about server-side JavaScript HTML generation. It isolates four choices that are often conflated in template API discussions:

1. composition shape: flat rendering, item partials and nested tagged templates;
2. escaping work: scanning ordinary dynamic text versus replacement-heavy adversarial text;
3. materialization: incremental string concatenation, array joins and intermediate partial strings;
4. streaming: lazy chunk generation and producer-side first-byte availability.

It does not design a rendering API and does not claim that one implementation is a universal winner. In particular, the tagged-template implementation here is a measurement fixture, not a proposed `kaly-js` or framework API.

## Measurement contract

The workload is a deterministic ASCII-only order report with 80 items. The plain input contains no characters requiring replacement; the escape-heavy input places markup, ampersands, quotes and a script-shaped marker in every item field. The ASCII restriction is deliberate: JavaScript string length equals UTF-8 byte count for the measured output.

The compared strategies are:

| strategy | measured shape |
|---|---|
| `concat-flat-escaped` | idiomatic incremental string concatenation with escaped dynamic text |
| `array-flat-escaped` | one flat chunk array joined once |
| `array-item-partials-escaped` | one intermediate string per item, then a final join |
| `tagged-nested-escaped` | nested tagged-template chunk tree flattened and joined once |
| `generator-stream-escaped` | lazy generator chunks consumed by an in-memory sink |
| `array-flat-trusted-control` | negative/guarantee control: no escaping at all |

All escaped strategies must produce byte-identical canonical HTML. The trusted control is not semantically equivalent: it coincides with the plain output only because that input needs no replacement, and it must expose the raw script marker in the escape-heavy workload.

Streaming is measured without sockets. Full-generation timing consumes every chunk in memory; first-byte timing measures only producer-side availability of the first chunk. It does not measure HTTP time-to-first-byte, backpressure, write batching, network transport or UTF-8 encoding. Reading the first code unit may also force runtime-specific string representation work for materialized strings.

## Canonical output controls

- Plain canonical output: 8,267 bytes, SHA-256 prefix `2ee6e08b`.
- Escape-heavy canonical escaped output: 21,832 bytes, SHA-256 prefix `ba0bf720`.
- Escape-heavy trusted-control output: 14,244 bytes, SHA-256 prefix `e9185eec`; it contains the raw script marker and none of the escaped marker.
- Both hashes are identical under Node.js 24.11.1 and Bun 1.5.0 for every escaped strategy.
- The stream exposes 728 chunks for one 80-item document; materialized strategies expose one document string to the consumer. The tagged-template fixture records 728 intermediate pieces before joining.

## Results

Timings are microseconds per document. `median` is the median of nine full-generation samples in the committed artifact; `range` is the minimum–maximum sample range and is included because allocation/GC tails are part of the measurement noise. First-byte values are batched medians, not HTTP timings.

### Plain input — escaping scans but performs no replacements

| runtime / strategy | full generation median µs | sample range µs | first byte µs |
|---|---:|---:|---:|
| Node concat flat | 27.4 | 25.1–29.6 | 29.32 |
| Node array flat | 34.6 | 33.0–35.9 | 34.27 |
| Node array item partials | 44.9 | 40.7–48.7 | 38.02 |
| Node tagged nested | 49.3 | 45.2–108.1 | 42.66 |
| Node generator stream | 42.5 | 35.4–53.3 | 0.14 |
| Node trusted control | 17.0 | 16.4–18.6 | 13.81 |
| Bun concat flat | 17.8 | 16.2–19.1 | 28.11 |
| Bun array flat | 24.2 | 23.2–34.9 | 27.09 |
| Bun array item partials | 25.8 | 24.4–28.3 | 30.93 |
| Bun tagged nested | 31.8 | 30.9–34.3 | 38.18 |
| Bun generator stream | 23.3 | 22.3–44.1 | 0.15 |
| Bun trusted control | 12.5 | 11.1–13.5 | 12.48 |

### Escape-heavy input — replacements in every dynamic field

| runtime / strategy | full generation median µs | sample range µs | first byte µs |
|---|---:|---:|---:|
| Node concat flat | 167.4 | 160.8–171.1 | 170.45 |
| Node array flat | 165.7 | 157.5–196.8 | 156.51 |
| Node array item partials | 168.1 | 164.6–169.2 | 167.12 |
| Node tagged nested | 330.5 | 183.2–406.1 | 172.49 |
| Node generator stream | 166.8 | 162.9–193.3 | 0.09 |
| Node trusted control | 15.3 | 14.1–15.8 | 14.18 |
| Bun concat flat | 150.8 | 144.4–166.1 | 150.06 |
| Bun array flat | 165.1 | 157.6–199.3 | 296.77 |
| Bun array item partials | 175.5 | 155.1–329.7 | 173.14 |
| Bun tagged nested | 173.9 | 162.3–192.8 | 193.93 |
| Bun generator stream | 161.5 | 151.2–282.6 | 0.17 |
| Bun trusted control | 15.6 | 14.2–19.3 | 15.86 |

## Interpretation

### Escaping is input-shaped and can dominate composition

Even when no replacement is needed, escaped array rendering costs about 2.0× the trusted control in both runtimes in this artifact: 34.6 versus 17.0 µs under Node and 24.2 versus 12.5 µs under Bun. That isolates scanning and guarantee enforcement for ordinary text.

In the replacement-heavy boundary workload, the same comparison is about 10.8× under Node and 10.6× under Bun. This is not an apples-to-apples safe/unsafe output comparison — the trusted output is smaller and insecure — but it shows that escaping cost is strongly data-shaped. It also shows why a plain-only benchmark would badly underestimate adversarial or markup-rich text.

### Concatenation is not a naive baseline that arrays always beat

For the plain workload, incremental concatenation is the fastest escaped materialized strategy in both runtimes. Array joining, item partials and tagged composition add measurable overhead. This does not prove concatenation is generally preferable; it shows that modern JavaScript runtimes optimize string concatenation well enough that “use an array and join” is not a universal rendering law.

### Composition overhead is visible in plain input but is usually secondary in replacement-heavy input

In the plain workload, moving from concatenation to nested tagged templates costs roughly +22 µs per document under Node and +14 µs under Bun. In the escape-heavy workload, most escaped strategies cluster around 151–176 µs; escaping/replacement work dominates the composition choice. The Node tagged-template distribution is a counterexample in this run, with several 330–406 µs samples. That bimodality is evidence of allocation/GC sensitivity, not a stable universal tagged-template cost.

### Streaming is a lifecycle trade, not a throughput trick

Full generator-stream generation is approximately parity with array joining here, not a consistent throughput win. It still performs the same escaping and string production and adds generator/chunk overhead.

The first-byte result is fundamentally different: about 0.09–0.18 µs for the first static chunk versus tens or hundreds of microseconds before a materialized document is available. This is expected mechanically, but the probe makes the trade explicit. The first stream chunk is only the static frame, not meaningful dynamic content; the stream also fragments one document into 728 chunks. The real architectural question is therefore time-to-first-byte, memory lifetime and backpressure policy, not simply render throughput.

### Runtime transfer is behavioral, not ranking-preserving

Node.js and Bun produce identical canonical output, but they do not preserve a stable performance ranking across every composition shape. Bun is faster for most plain-input cells; allocation-heavy escape-heavy distributions differ in shape and tails. This is cross-runtime behavioral evidence, not a cross-framework or real-application transfer result.

## Architectural consequences

1. Escaping should be treated as a semantic guarantee with input-dependent cost, not as a fixed small tax.
2. Template composition should be chosen from measured allocation/materialization behavior; “array plus join” and “partials are expensive” are both incomplete rules.
3. Streaming should be justified by first-byte lifecycle, memory retention and backpressure requirements. It should not be sold as inherently higher throughput.
4. A rendering API decision needs a level 2 probe with real framework/server transport before it can inform framework design. This probe only isolates the phenomenon.

## Validity perimeter and limits

- Linux x86_64, 8 logical CPUs, Node.js v24.11.1, Bun 1.5.0; one artificial 80-item document shape.
- ASCII-only output; UTF-8 encoding cost is excluded.
- In-memory consumption only; no socket, HTTP server, backpressure, write batching or client timing.
- Escape-heavy input is an adversarial boundary case, not a representative content distribution.
- Medians and ranges come from one committed run. Allocation/GC tails are visible and runtime-dependent; do not use small differences as rankings.
- The tagged-template fixture is one possible implementation. Other tagged-template implementations may have different allocation and flattening costs.
- No framework, JSX, template-compiler, cache, partial reuse or real application transfer is measured.

## Reproduction

```sh
make bench-rendering-ci  # smaller CI probe plus assertions
make bench-rendering     # full probe plus assertions
```

The committed full artifact is `benchmarks/results/rendering-economics.json`. CI writes the intentionally uncommitted `benchmarks/results/ci-rendering-economics.json`.
