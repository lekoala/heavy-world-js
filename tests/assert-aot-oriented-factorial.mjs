#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const artifactPath = process.argv[2] ?? 'benchmarks/results/aot-oriented-factorial.json';
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));

assert.equal(artifact.experiment, 'developer-tooling-economics-dt3-factorial');
assert.equal(artifact.schemaVersion, 1);
assert.equal(artifact.corpus.sourceRevision, '985807759ebaddebbb7fccdc0a62cb5fa9c1eeb1');
assert.equal(artifact.corpus.cssFileCount, 124);
assert.equal(artifact.corpus.concatenatedBytes, 563009);
assert.equal(artifact.corpus.concatenatedX4Bytes, 2252036);

const expectedCells = [
  'bun-jit-a-string-orig-hash',
  'bun-jit-b-string-opt-hash',
  'bun-jit-c-byte-orig-hash',
  'bun-jit-d-byte-opt-hash',
  'bun-aot-a-string-orig-hash',
  'bun-aot-b-string-opt-hash',
  'bun-aot-c-byte-orig-hash',
  'bun-aot-d-byte-opt-hash',
  'rust-release',
];
assert.deepEqual(artifact.cells.map((cell) => cell.id), expectedCells);
assert.deepEqual(artifact.implementations.map((implementation) => implementation.id), [
  'a-string-orig-hash',
  'b-string-opt-hash',
  'c-byte-orig-hash',
  'd-byte-opt-hash',
  'rust-idiomatic-release',
]);

assert.ok(artifact.build, 'build evidence must be embedded');
for (const build of artifact.build.builds) {
  if (build.compile !== undefined) {
    assert.equal(build.compile.exitCode, 0, `${build.id} compile must succeed`);
    assert.equal(build.guards.exitCode, 0, `${build.id} guards report compilation must succeed`);
    assert.equal(build.allocations.exitCode, 0, `${build.id} allocations report compilation must succeed`);
    assert.ok(build.compile.explain.length > 0, `${build.id} explain report must be retained`);
    assert.ok(build.guards.report.length > 0, `${build.id} guards report must be retained`);
    assert.ok(build.allocations.report.length > 0, `${build.id} allocation report must be retained`);
  } else {
    assert.equal(build.exitCode, 0, `${build.id} build must succeed`);
  }
  assert.ok(build.outputs[0].bytes > 0, `${build.id} output must exist`);
}
for (const id of ['bun-aot-a-string-orig-hash', 'bun-aot-c-byte-orig-hash']) {
  const build = artifact.build.builds.find((entry) => entry.id === id);
  assert.match(build.compile.explain, /1 warning: it slows down a loop/, `${id} original-hash variant must retain the hash-loop explain warning`);
}
for (const id of ['bun-aot-b-string-opt-hash', 'bun-aot-d-byte-opt-hash']) {
  const build = artifact.build.builds.find((entry) => entry.id === id);
  assert.doesNotMatch(build.compile.explain, /warning: it slows down a loop/, `${id} compiler-guided hash variant must remove the loop warning`);
  assert.match(build.guards.report, /type guards can fail at run time/, 'guard evidence must remain explicit rather than claiming static types erased runtime checks');
}

const version = artifact.operations.version;
for (const cell of expectedCells) {
  assert.equal(version.cells[cell].functional, true, `${cell} must execute --version`);
  assert.equal(version.cells[cell].summary.wallMs.median > 0, true);
  for (const sample of version.cells[cell].samples) assert.equal(sample.stdout.trim(), '0.1.0');
}

const expectedAnalysis = {
  'small-file': { bytes: 321, nodes: 3, structuralHash: '9f37a754', parseErrors: 0 },
  corpus: { bytes: 563009, nodes: 6917, structuralHash: 'ede5864d', parseErrors: 0 },
  'edge-unterminated-comment': { bytes: 35, nodes: 2, structuralHash: '4132cda5', parseErrors: 1 },
  'edge-unterminated-string': { bytes: 39, nodes: 2, structuralHash: '09324bc8', parseErrors: 2 },
  'edge-invalid-utf8': { bytes: 28, nodes: 3, structuralHash: '8d305b9b', parseErrors: 0 },
  'corpus-x4': { bytes: 2252036, nodes: 27668, structuralHash: '1b18d13d', parseErrors: 0 },
};
for (const [operationId, expected] of Object.entries(expectedAnalysis)) {
  const operation = artifact.operations[operationId];
  assert.equal(operation.inputBytes, expected.bytes);
  const outputHashes = new Set();
  for (const cell of expectedCells) {
    const result = operation.cells[cell];
    assert.equal(result.functional, true, `${operationId}/${cell} must satisfy its output contract`);
    assert.equal(result.summary.stdoutHashes.length, 1, `${operationId}/${cell} stdout must be stable across repetitions`);
    outputHashes.add(result.summary.stdoutHashes[0]);
    assert.deepEqual(result.summary.exitCodes, [0]);
    assert.deepEqual(result.summary.structuralHashes, [expected.structuralHash], `${operationId}/${cell} structural hash`);
    assert.ok(result.summary.totalCpuMs.median > 0, `${operationId}/${cell} must report positive CPU`);
    assert.ok(result.summary.maxRssKiB.median > 0, `${operationId}/${cell} must report RSS`);
    for (const sample of result.samples) {
      assert.equal(sample.summary.bytes, expected.bytes);
      assert.equal(sample.summary.nodes, expected.nodes);
      assert.equal(sample.summary.parseErrors, expected.parseErrors);
    }
  }
  assert.equal(outputHashes.size, 1, `${operationId} all implementations must produce byte-identical stdout`);
}

for (const operation of Object.values(artifact.operations)) {
  for (const cellResult of Object.values(operation.cells)) {
    assert.equal(cellResult.sampleCount, operation.repetitions);
    assert.equal(cellResult.functionalSampleCount, cellResult.sampleCount);
  }
}

for (const operation of Object.values(artifact.operations)) {
  assert.equal(operation.repetitions % expectedCells.length, 0, `${operation.id} repetitions must balance the nine-cell rotation`);
  const byRepetition = new Map();
  for (const [cellId, cellResult] of Object.entries(operation.cells)) {
    for (const sample of cellResult.samples) {
      if (!byRepetition.has(sample.repetition)) byRepetition.set(sample.repetition, []);
      byRepetition.get(sample.repetition).push(sample.executionOrder);
    }
  }
  for (const [repetition, orders] of byRepetition) {
    assert.deepEqual([...orders].sort((left, right) => left - right), expectedCells.map((_, index) => index), `${operation.id}/${repetition} must record one complete rotated execution order`);
  }
}

for (const operationId of ['corpus', 'corpus-x4']) {
  for (const runtimeMode of ['bun-jit', 'bun-aot']) {
    const effects = artifact.factorialEffects?.[operationId]?.[runtimeMode];
    assert.ok(effects, `${operationId}/${runtimeMode} factorial effects must exist`);
    assert.equal(effects.repetitionCount, artifact.operations[operationId].repetitions);
    for (const metric of ['wallMs', 'totalCpuMs', 'maxRssKiB']) {
      for (const contrast of ['hashMainEffect', 'representationMainEffect', 'interactionDifferenceInDifferences', 'combinedMinusBaseline']) {
        assert.equal(effects.metrics[metric][contrast].count, artifact.operations[operationId].repetitions, `${operationId}/${runtimeMode}/${metric}/${contrast} count`);
      }
    }
  }
}

const hashDiagnostics = artifact.hashCostDiagnostics;
assert.ok(hashDiagnostics, 'hash-cost diagnostics must be present');
assert.equal(hashDiagnostics.inputBytes, 2252036);
assert.equal(hashDiagnostics.pairs.length, artifact.operations['corpus-x4'].repetitions * expectedCells.length);
const noHashOutputs = new Set();
const diagnosticHashOutputs = new Set();
for (const cell of expectedCells) {
  const result = hashDiagnostics.cells[cell];
  assert.ok(result, `${cell} hash diagnostics must exist`);
  assert.equal(result.withHash.length, artifact.operations['corpus-x4'].repetitions);
  assert.equal(result.withoutHash.length, artifact.operations['corpus-x4'].repetitions);
  const cellPairs = hashDiagnostics.pairs.filter((pair) => pair.cell === cell).sort((left, right) => left.repetition - right.repetition);
  assert.equal(cellPairs.length, artifact.operations['corpus-x4'].repetitions);
  for (let index = 1; index < cellPairs.length; index += 1) {
    assert.notEqual(cellPairs[index].noHashFirst, cellPairs[index - 1].noHashFirst, `${cell} hash diagnostic first mode must alternate across repetitions`);
  }
  assert.equal(result.withoutHashSummary.stdoutHashes.length, 1);
  noHashOutputs.add(result.withoutHashSummary.stdoutHashes[0]);
  diagnosticHashOutputs.add(result.withHashSummary.stdoutHashes[0]);
  for (const sample of result.withoutHash) assert.equal(JSON.parse(sample.stdout).structuralHash, 'disabled');
  for (const metric of ['wallMs', 'userCpuMs', 'totalCpuMs']) {
    assert.equal(result.deltaSummary[metric].count, artifact.operations['corpus-x4'].repetitions, `${cell}/${metric} hash delta count`);
  }
}
assert.equal(noHashOutputs.size, 1, 'all no-hash diagnostics must produce byte-identical stdout');
assert.equal(diagnosticHashOutputs.size, 1, 'all hash diagnostic baselines must produce byte-identical stdout');

console.log(`AOT-oriented factorial artifact accepted: ${artifactPath}`);
