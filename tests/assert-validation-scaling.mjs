#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const artifactPath = resolve(process.argv[2] ?? 'benchmarks/results/validation-scaling-economics.json');
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));

assert.equal(artifact.schema, 'validation-scaling-economics/v1');
assert.ok(['ci', 'full'].includes(artifact.profile));
const [bunMajor, bunMinor] = artifact.bun.split('.').map(Number);
assert.ok(Number.isInteger(bunMajor) && Number.isInteger(bunMinor) && (bunMajor > 1 || (bunMajor === 1 && bunMinor >= 5)), `unsupported Bun version ${artifact.bun}`);
assert.equal(artifact.cpuCount > 0, true);
assert.deepEqual(artifact.variants, ['manual', 'typebox', 'valibot']);
assert.equal(artifact.contract.normalizedJsonInputs, true);
assert.equal(artifact.contract.acceptanceAndExactDiagnosticsOnly, true);
assert.equal(artifact.contract.outputIdentityMeasured, true);
assert.equal(artifact.contract.exactCorrectnessOutsideTimedLoops, true);
assert.equal(artifact.contract.invalidCaseCount, 41);
assert.equal(artifact.dependencyVersions['@sinclair/typebox'], '0.34.52');
assert.equal(artifact.dependencyVersions.valibot, '1.5.0');
assert.equal(typeof artifact.bunProcessVersion, 'string');
assert.deepEqual(artifact.contract.scaleForms.small, ['order']);
assert.deepEqual(artifact.contract.scaleForms.medium, ['order', 'customer', 'product']);
assert.deepEqual(artifact.contract.scaleForms.large, ['order', 'customer', 'product', 'shipment', 'refund', 'invoice']);
assert.equal(artifact.cells.length, 9);

const expectedForms = { small: 1, medium: 3, large: 6 };
const expectedFiles = { small: 2, medium: 3, large: 4 };
const expectedInvalidCases = { small: 9, medium: 23, large: 41 };
const permutations = [
  'manual-typebox-valibot',
  'manual-valibot-typebox',
  'typebox-manual-valibot',
  'typebox-valibot-manual',
  'valibot-manual-typebox',
  'valibot-typebox-manual',
];

for (const cell of artifact.cells) {
  assert.equal(cell.id, `${cell.scale}:${cell.variant}`);
  assert.equal(cell.formCount, expectedForms[cell.scale]);
  assert.equal(cell.forms.length, expectedForms[cell.scale]);
  assert.equal(cell.correctness.passed, true, `${cell.id} correctness`);
  assert.equal(cell.correctness.validForms, expectedForms[cell.scale]);
  assert.equal(cell.correctness.validOutputPreservesInputReferenceCount, cell.variant === 'valibot' ? 0 : expectedForms[cell.scale]);
  assert.equal(cell.correctness.invalidCases, expectedInvalidCases[cell.scale]);
  assert.equal(cell.runtime.invalidCasesPerIteration, expectedInvalidCases[cell.scale]);

  assert.equal(cell.surface.fileCount, expectedFiles[cell.scale]);
  assert.equal(cell.surface.files.length, expectedFiles[cell.scale]);
  assert.equal(cell.surface.physicalLines >= cell.surface.nonblankNonCommentLines, true);
  assert.equal(cell.surface.nonblankNonCommentLines > 0, true);
  if (cell.variant === 'manual') {
    assert.deepEqual(cell.surface.externalImports, []);
    assert.equal(cell.surface.dependencyPackageCount, 0);
    assert.equal(cell.surface.dependencyBytes, 0);
  } else {
    assert.equal(cell.surface.externalImports.length, 1);
    assert.equal(cell.surface.dependencyPackageCount, 1);
    assert.equal(cell.surface.dependencyBytes > 1_000_000, true);
  }

  assert.equal(cell.feedback.typecheck.samplesMs.length, artifact.profile === 'ci' ? 5 : 11);
  assert.equal(cell.feedback.typecheck.medianMs > 0, true);
  assert.equal(cell.feedback.moduleLoad.variantSamplesMs.length, artifact.profile === 'ci' ? 8 : 16);
  assert.equal(cell.feedback.moduleLoad.bareSamplesMs.length, artifact.profile === 'ci' ? 8 : 16);
  assert.equal(cell.feedback.moduleLoad.medianPairedDeltaMs > -5, true, `${cell.id} paired module-load delta should not be a large impossible negative`);
  assert.equal(cell.feedback.moduleLoad.executionOrder.filter((entry) => entry === 'variant-first').length, cell.feedback.moduleLoad.executionOrder.length / 2);

  for (const kind of ['valid', 'invalid']) {
    assert.equal(cell.runtime[kind].blockMeansUs.length, 60, `${cell.id}/${kind} block count`);
    assert.equal(cell.runtime[kind].medianUs > 0, true);
    assert.equal(cell.runtime[kind].iterationsPerBlock, artifact.profile === 'ci' ? 250 : 500);
    assert.equal(cell.runtime[kind].warmupIterations, artifact.profile === 'ci' ? 100 : 500);
    assert.equal(Number.isFinite(cell.runtime[`${kind}RatioToManual`]), true);
    assert.equal(cell.runtime[`${kind}RatioToManual`] > 0, true);
    assert.equal(Number.isFinite(cell.runtime[`${kind}DeltaToManualUs`]), true);
    const order = cell.runtime[`${kind}ExecutionOrder`];
    assert.equal(order.length, 60);
    for (const permutation of permutations) {
      assert.equal(order.filter((entry) => entry === permutation).length, 10, `${cell.id}/${kind} balanced permutation ${permutation}`);
    }
  }
}

console.log(`validation scaling artifact accepted: ${artifactPath}`);
