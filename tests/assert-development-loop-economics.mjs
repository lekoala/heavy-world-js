#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const artifactPath = resolve(process.argv[2] ?? 'benchmarks/results/development-loop-economics.json');
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));

const expectedScenarios = ['base', 'empty-rules', 'important-whitespace', 'text-output'];
const expectedLanes = ['typescript-jit', 'typescript-aot', 'rust-release'];
const expectedOperations = ['preparation', 'contract', 'combinedLoop'];

assert.equal(artifact.experiment, 'development-loop-economics');
assert.equal(artifact.phase, 'measure');
assert.ok([6, 9].includes(artifact.repetitions));
assert.equal(artifact.repetitions % expectedLanes.length, 0, 'repetitions must balance the three-lane rotation');
assert.deepEqual(Object.keys(artifact.scenarios), expectedScenarios);
assert.deepEqual(artifact.failures, []);

assert.equal(artifact.errorDetection.typeScript.exitCode, 1);
assert.match(`${artifact.errorDetection.typeScript.stdoutTail}
${artifact.errorDetection.typeScript.stderrTail}`, /Type 'string' is not assignable to type 'number'/);
assert.ok(artifact.errorDetection.rust.exitCode !== 0);
assert.match(artifact.errorDetection.rust.stderrTail, /cannot add-assign `&str` to `usize`/);
assert.ok(artifact.errorDetection.typeScript.wallMs > 0);
assert.ok(artifact.errorDetection.rust.wallMs > 0);

for (const scenarioId of expectedScenarios) {
  const scenario = artifact.scenarios[scenarioId];
  assert.ok(scenario, `${scenarioId} must exist`);
  assert.deepEqual(scenario.dependencyDelta.typeScriptExternalRuntimeDependenciesAdded, []);
  assert.deepEqual(scenario.dependencyDelta.rustExternalCratesAdded, []);
  assert.equal(scenario.contract.failures.length, 0);
  assert.equal(scenario.contract.invocationCount, scenarioId === 'text-output' ? 7 : 5);
  assert.ok(scenario.distribution.typeScriptJitSourceBytes > 0);
  assert.ok(scenario.distribution.typeScriptAotExecutableBytes > scenario.distribution.typeScriptJitSourceBytes);
  assert.ok(scenario.distribution.rustExecutableBytes > 0);

  if (scenarioId === 'base') {
    assert.deepEqual(scenario.changeSurface.typeScript, { filesChanged: 0, linesAdded: 0, linesDeleted: 0, patchBytes: 0 });
    assert.deepEqual(scenario.changeSurface.rust, { filesChanged: 0, linesAdded: 0, linesDeleted: 0, patchBytes: 0 });
  } else {
    for (const language of ['typeScript', 'rust']) {
      assert.equal(scenario.changeSurface[language].filesChanged, 1, `${scenarioId}/${language} changed files`);
      assert.ok(scenario.changeSurface[language].linesAdded > 0, `${scenarioId}/${language} added lines`);
      assert.ok(scenario.changeSurface[language].patchBytes > 0, `${scenarioId}/${language} patch bytes`);
    }
  }

  const rotationOrders = new Map();
  for (const operationId of expectedOperations) {
    assert.deepEqual(Object.keys(scenario.operations[operationId]), expectedLanes);
    for (const laneId of expectedLanes) {
      const result = scenario.operations[operationId][laneId];
      assert.equal(result.samples.length, artifact.repetitions, `${scenarioId}/${operationId}/${laneId} sample count`);
      assert.deepEqual(result.summary.exitCodes, [0], `${scenarioId}/${operationId}/${laneId} exits`);
      assert.ok(result.summary.wallMs.median > 0, `${scenarioId}/${operationId}/${laneId} wall median`);
      for (const sample of result.samples) {
        if (!rotationOrders.has(sample.repetition)) rotationOrders.set(sample.repetition, []);
        rotationOrders.get(sample.repetition).push(sample.executionOrder);
      }
    }
  }
  for (const [repetition, orders] of rotationOrders) {
    assert.deepEqual([...new Set(orders)].sort((left, right) => left - right), [0, 1, 2], `${scenarioId}/${repetition} must cover all lane rotation positions`);
  }

  for (const result of scenario.contract.results) {
    const hashes = new Set(Object.values(result.laneOutputs).map((output) => output.stdoutSha256));
    const bytes = new Set(Object.values(result.laneOutputs).map((output) => output.stdoutBytes));
    assert.equal(hashes.size, 1, `${scenarioId}/${result.id} stdout hashes`);
    assert.equal(bytes.size, 1, `${scenarioId}/${result.id} stdout bytes`);
    for (const laneId of expectedLanes) {
      assert.equal(result.laneOutputs[laneId].exitCode, 0, `${scenarioId}/${result.id}/${laneId} exit`);
    }
  }

  const byInput = Object.fromEntries(scenario.contract.results.map((result) => [result.id, result]));
  if (scenarioId === 'empty-rules') {
    assert.equal(byInput['empty-rules-feature'].jsonFacts.emptyRules, 3);
  } else {
    assert.equal(byInput['empty-rules-feature'].jsonFacts.emptyRules, null);
  }
  if (scenarioId === 'important-whitespace') {
    assert.equal(byInput['important-feature'].jsonFacts.importantDeclarations, 3);
  } else {
    assert.equal(byInput['important-feature'].jsonFacts.importantDeclarations, 1);
  }
  assert.equal(byInput['edge-unterminated-comment'].jsonFacts.parseErrors > 0, true);
  assert.equal(typeof byInput['edge-invalid-utf8'].jsonFacts.structuralHash, 'string');

  if (scenarioId === 'text-output') {
    const textResult = scenario.contract.results.find((result) => result.id === 'important-feature-text');
    assert.ok(textResult.textOutputSample.includes('importantDeclarations='), 'text output must expose the configured diagnostic format');
    assert.equal(textResult.jsonFacts, null, 'text output sample is not JSON');
  }
}

console.log(`development loop economics artifact accepted: ${artifactPath}`);
