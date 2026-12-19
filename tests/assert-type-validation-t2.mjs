#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const runtimePath = process.argv[2] ?? 'benchmarks/results/type-validation-lifecycle.json';
const buildPath = process.argv[3] ?? 'benchmarks/results/type-validation-lifecycle-build.json';
const runtime = JSON.parse(readFileSync(runtimePath, 'utf8'));
const build = JSON.parse(readFileSync(buildPath, 'utf8'));

const expectedImplementations = [
  'typescript-control',
  'structured-clone-control',
  'typebox-runtime',
  'typebox-compiled',
  'zod-runtime',
  'valibot-runtime',
  'arktype-runtime',
  'arktype-precompiled',
  'typia-generated',
];
const expectedMismatchCounts = {
  'typescript-control': 27,
  'structured-clone-control': 27,
  'typebox-runtime': 2,
  'typebox-compiled': 2,
  'zod-runtime': 1,
  'valibot-runtime': 0,
  'arktype-runtime': 0,
  'arktype-precompiled': 0,
  'typia-generated': 3,
};

assert.equal(runtime.experiment, 'type-validation-lifecycle');
assert.equal(runtime.evidenceLevel, 1);
assert.equal(build.experiment, 'type-validation-lifecycle');
assert.deepEqual(build.implementations.map((entry) => entry.id), expectedImplementations);
assert.equal(runtime.cells.length, 27);
assert.equal(runtime.cells.filter((cell) => cell.supported).length, 25);
assert.deepEqual(
  runtime.cells.filter((cell) => !cell.supported).map((cell) => cell.id).sort(),
  ['arktype-precompiled-direct-ts', 'typia-generated-direct-ts'],
);
assert.match(runtime.methodology.inputDomain, /JSON-compatible T1 inputs/);
assert.match(runtime.methodology.measurementBoundary, /separate from bun:jsc sampled CPU profile runs/);
assert.match(runtime.methodology.callgraphBoundary, /no static call graph reconstruction/i);
assert.match(runtime.methodology.guaranteeBoundary, /structured-clone-control/);

const correctnessByImplementation = new Map();
for (const cell of runtime.cells) {
  if (!cell.supported) {
    assert.equal(cell.correctness, undefined);
    continue;
  }
  assert.equal(cell.command.length > 0, true);
  assert.equal(cell.correctness.resultCount, 32);
  correctnessByImplementation.set(cell.implementation, cell.correctness.mismatchCount);
  assert.equal(cell.correctness.mismatchCount, expectedMismatchCounts[cell.implementation]);
  for (const repetition of cell.cold.repetitions) {
    assert.equal(Number.isFinite(repetition.wallMs), true);
    assert.equal(repetition.wallMs >= 0, true);
    assert.equal(Number.isFinite(repetition.schemaPrepareMs), true);
    assert.equal(repetition.schemaPrepareMs >= 0, true);
    assert.equal(repetition.maxRssKiB > 0, true);
  }
  for (const repetition of cell.warm.repetitions) {
    assert.equal(repetition.first.valid.accepted, true);
    assert.equal(repetition.first.valid.errorCount, 0);
    assert.equal(repetition.independentFirstInvalid.result.accepted, cell.implementation.endsWith('-control'));
    assert.equal(Number.isFinite(repetition.first.valid.ms), true);
    assert.equal(Number.isFinite(repetition.independentFirstInvalid.result.ms), true);
    assert.equal(Number.isFinite(repetition.afterFirstValid.invalid.ms), true);
    assert.equal(Number.isFinite(repetition.warm.valid.nsPerValidation), true);
    assert.equal(repetition.warm.valid.nsPerValidation >= 0, true);
    assert.equal(Number.isFinite(repetition.warm.invalid.nsPerValidation), true);
    assert.equal(repetition.warm.invalid.nsPerValidation >= 0, true);
    assert.match(repetition.inputMeaning, /reuses those object graphs and excludes JSON parsing/);
  }
  if (cell.buildMode !== 'bundle') {
    assert.notEqual(cell.profiles, null);
    assert.deepEqual(
      cell.profiles.profiles.map((entry) => entry.label),
      ['schema-preparation', 'first-valid-validation', 'invalid-validation-after-first-valid', 'warm-valid-loop', 'warm-invalid-loop'],
    );
    for (const profile of cell.profiles.profiles) {
      assert.equal(profile.available, true);
      assert.equal(Array.isArray(profile.functions), true);
      assert.equal(typeof profile.bytecodeTiers.totalSamples === 'number' || profile.bytecodeTiers.totalSamples === null, true);
    }
  } else {
    assert.equal(cell.profiles, null);
  }
}
assert.deepEqual(Object.fromEntries(correctnessByImplementation), expectedMismatchCounts);

assert.equal(build.typechecks.length, expectedImplementations.length);
for (const typecheck of build.typechecks) {
  assert.equal(typecheck.exitCode, 0);
  assert.equal(Number.isFinite(typecheck.wallMs), true);
  assert.match(typecheck.feedbackMeaning, /typechecking/i);
}
assert.equal(build.typiaGeneration.warm.exitCode, 0);
assert.equal(build.typiaGeneration.warm.generatedEntry.bytes > 0, true);
assert.equal(build.typiaGeneration.warm.generatedValidator.bytes > 0, true);
if (build.profile === 'full') {
  assert.notEqual(build.typiaGeneration.cold, null);
  assert.equal(build.typiaGeneration.cold.exitCode, 0);
  assert.match(build.typiaGeneration.cold.meaning, /empty ttsc/i);
} else {
  assert.equal(build.typiaGeneration.cold, null);
}

assert.equal(build.bundles.length, expectedImplementations.length);
assert.equal(build.aotBuilds.length, expectedImplementations.length);
for (const bundle of build.bundles) {
  assert.equal(bundle.exitCode, 0);
  assert.equal(bundle.outputs.length > 0, true);
  assert.equal(bundle.outputs[0].bytes > 0, true);
  assert.equal(Number.isFinite(bundle.wallMs), true);
}
for (const aotBuild of build.aotBuilds) {
  assert.equal(aotBuild.exitCode, 0);
  assert.equal(aotBuild.output.bytes > 1_000_000, true);
}
for (const explanation of build.explanations) {
  assert.equal(explanation.exitCode, 0);
  assert.equal(Number.isInteger(explanation.causes), true);
  assert.equal(explanation.causes >= 0, true);
  assert.equal(Number.isInteger(explanation.warningCount), true);
  assert.match(explanation.explanationOutput, /compact JSONL/);
}

console.log(`type-validation lifecycle artifact structure ok: ${runtimePath}`);
