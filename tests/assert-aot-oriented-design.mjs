#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const artifactPath = process.argv[2] ?? 'benchmarks/results/aot-oriented-design.json';
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));

assert.equal(artifact.experiment, 'developer-tooling-economics-dt3');
assert.equal(artifact.schemaVersion, 1);
assert.equal(artifact.corpus.sourceRevision, '985807759ebaddebbb7fccdc0a62cb5fa9c1eeb1');
assert.equal(artifact.corpus.cssFileCount, 124);
assert.equal(artifact.corpus.concatenatedBytes, 563009);
assert.equal(artifact.corpus.concatenatedX4Bytes, 2252036);

const expectedCells = [
  'node-js-idiomatic',
  'bun-jit-js-idiomatic',
  'bun-jit-ts-typed',
  'bun-jit-ts-optimized',
  'bun-aot-js-idiomatic',
  'bun-aot-ts-typed',
  'bun-aot-ts-optimized',
  'rust-release',
];
assert.deepEqual(artifact.cells.map((cell) => cell.id), expectedCells);
assert.deepEqual(artifact.implementations.map((implementation) => implementation.id), [
  'javascript-idiomatic',
  'typescript-typed',
  'typescript-compiler-guided',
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
for (const id of ['bun-aot-js-idiomatic', 'bun-aot-ts-typed']) {
  const build = artifact.build.builds.find((entry) => entry.id === id);
  assert.match(build.compile.explain, /1 warning: it slows down a loop/, `${id} baseline must retain the hash-loop explain warning used as optimization input`);
}
const optimizedBuild = artifact.build.builds.find((entry) => entry.id === 'bun-aot-ts-optimized');
assert.match(optimizedBuild.compile.explain, /No warnings\./, 'compiler-guided TypeScript must remove the loop warning');
assert.match(optimizedBuild.guards.report, /type guards can fail at run time/, 'guard evidence must remain explicit rather than claiming static types erased runtime checks');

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

const corpusX4 = artifact.operations['corpus-x4'];
assert.ok(corpusX4.cells['node-js-idiomatic'].summary.maxRssKiB.median > corpusX4.cells['rust-release'].summary.maxRssKiB.median, 'the object-graph JavaScript baseline should expose a larger retained footprint than the Rust control in this workload');
assert.ok(artifact.operations.version.cells['rust-release'].summary.maxRssKiB.median < artifact.operations.version.cells['bun-aot-ts-optimized'].summary.maxRssKiB.median, 'the Rust control should expose a smaller startup image/resident footprint than the Bun AOT cell');

console.log(`AOT-oriented design artifact accepted: ${artifactPath}`);
