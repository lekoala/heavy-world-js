#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const artifactPath = process.argv[2] ?? 'benchmarks/results/tooling-economics.json';
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));

assert.equal(artifact.experiment, 'developer-tooling-economics-dt1');
assert.equal(artifact.schemaVersion, 1);
assert.equal(artifact.corpus.sourceRevision, '985807759ebaddebbb7fccdc0a62cb5fa9c1eeb1');
assert.equal(artifact.corpus.cssFileCount, 124);
assert.equal(artifact.corpus.project100FileCount, 100);
assert.equal(artifact.corpus.project1000FileCount, 1000);
assert.ok(artifact.corpus.largeFileBytes > artifact.corpus.smallFileBytes);
assert.equal(artifact.ruleMapping.pairs.length, 20);

const expectedCells = [
  'node-stylelint',
  'bun-jit-stylelint',
  'bun-bytecode-stylelint',
  'bun-aot-stylelint-allow-disk-code',
  'biome-native-reference',
];
assert.deepEqual(artifact.cells.map((cell) => cell.id), expectedCells);
assert.ok(artifact.build, 'build evidence must be embedded');
for (const build of artifact.build.builds) {
  assert.equal(build.exitCode, 0, `${build.id} build must succeed`);
  assert.ok(build.outputs[0].bytes > 0, `${build.id} output must exist`);
}
const directBytecodeBuild = artifact.build.builds.find((build) => build.id === 'stylelint-bytecode');
assert.match(directBytecodeBuild.stderrTail, /Failed to generate bytecode/, 'the direct bytecode build evidence must expose Bun partial-generation diagnostic');

const version = artifact.operations.version;
for (const cell of expectedCells.filter((cell) => cell !== 'bun-bytecode-stylelint')) {
  assert.equal(version.cells[cell].functional, true, `${cell} must execute --version`);
  assert.ok(version.cells[cell].summary.wallMs.median > 0);
}
assert.equal(version.cells['bun-bytecode-stylelint'].functional, false, 'the bytecode build must expose its admission failure even for --version');
assert.match(version.cells['bun-bytecode-stylelint'].failureEvidence.stderrTail, /import\.meta is only valid inside modules/);
for (const cell of ['node-stylelint', 'bun-jit-stylelint', 'bun-aot-stylelint-allow-disk-code']) {
  const versions = version.cells[cell].samples.map((sample) => sample.version);
  assert.deepEqual([...new Set(versions)], ['17.16.0'], `${cell} must run Stylelint 17.16.0`);
}
assert.deepEqual([...new Set(version.cells['biome-native-reference'].samples.map((sample) => sample.version))], ['2.6.11']);

const lintOperations = ['small-file', 'project100', 'project1000', 'large-file', 'autofix-project100'];
for (const operationId of lintOperations) {
  const operation = artifact.operations[operationId];
  for (const cell of ['node-stylelint', 'bun-jit-stylelint', 'bun-aot-stylelint-allow-disk-code', 'biome-native-reference']) {
    assert.equal(operation.cells[cell].functional, true, `${operationId}/${cell} must satisfy its output contract`);
    assert.ok(operation.cells[cell].summary.wallMs.median > 0);
    assert.equal(operation.cells[cell].summary.processedFiles.median, operation.expectedFiles);
  }
  assert.equal(operation.cells['bun-bytecode-stylelint'].functional, false, `${operationId}/bytecode must expose the dynamic builtin-rule loading failure`);
  assert.match(operation.cells['bun-bytecode-stylelint'].failureEvidence.stderrTail, /import\.meta is only valid inside modules|Cannot find module|Cannot resolve module/);
}

const plugin = artifact.operations['plugin-small-file'];
assert.equal(plugin.cells['biome-native-reference'], undefined, 'Biome must not be forced into the Stylelint plugin comparison');
for (const cell of ['node-stylelint', 'bun-jit-stylelint', 'bun-aot-stylelint-allow-disk-code']) {
  assert.equal(plugin.cells[cell].functional, true, `plugin/${cell} must load stylelint-order`);
  assert.equal(plugin.cells[cell].commonSummary.processedFiles.median, 1);
  assert.equal(plugin.cells[cell].externalPluginSummary.processedFiles.median, 1);
  assert.equal(plugin.cells[cell].pairedWallMsDifference.count, plugin.repetitions);
}
assert.equal(plugin.cells['bun-bytecode-stylelint'].functional, false);

for (const operationId of ['small-file', 'project100', 'project1000', 'large-file']) {
  const operation = artifact.operations[operationId];
  const canonical = new Map();
  for (const cell of ['node-stylelint', 'bun-jit-stylelint', 'bun-aot-stylelint-allow-disk-code']) {
    const hashes = operation.cells[cell].summary.canonicalOutputHashes;
    assert.equal(hashes.length, 1, `${operationId}/${cell} canonical output must be stable across repetitions`);
    canonical.set(cell, hashes[0]);
  }
  assert.equal(new Set(canonical.values()).size, 1, `${operationId} Stylelint runtime modes must produce the same canonical lint diagnostics`);
}

const autofix = artifact.operations['autofix-project100'];
const autofixCanonical = new Map();
const autofixTrees = new Map();
for (const cell of ['node-stylelint', 'bun-jit-stylelint', 'bun-aot-stylelint-allow-disk-code']) {
  const hashes = autofix.cells[cell].summary.canonicalOutputHashes;
  assert.equal(hashes.length, 1, `autofix/${cell} canonical diagnostics must be stable across repetitions`);
  autofixCanonical.set(cell, hashes[0]);
  const treeHashes = [...new Set(autofix.cells[cell].samples.map((sample) => sample.outputTree?.sha256))];
  assert.equal(treeHashes.length, 1, `autofix/${cell} rewritten tree must be stable across repetitions`);
  autofixTrees.set(cell, treeHashes[0]);
}
assert.equal(new Set(autofixCanonical.values()).size, 1, 'autofix Stylelint runtime modes must produce the same canonical residual diagnostics');
assert.equal(new Set(autofixTrees.values()).size, 1, 'autofix Stylelint runtime modes must produce the same rewritten tree');

const project100 = artifact.operations.project100;
assert.equal(project100.cells['node-stylelint'].summary.diagnosticCounts.median, 58);
assert.equal(project100.cells['biome-native-reference'].summary.diagnosticCounts.median, 56);
const project1000 = artifact.operations.project1000;
assert.equal(project1000.cells['node-stylelint'].summary.diagnosticCounts.median, 580);
assert.equal(project1000.cells['biome-native-reference'].summary.diagnosticCounts.median, 560);
const largeFile = artifact.operations['large-file'];
assert.equal(largeFile.cells['node-stylelint'].summary.diagnosticCounts.median, 192);
assert.equal(largeFile.cells['biome-native-reference'].summary.diagnosticCounts.median, 190);

const bytecodeAdmission = artifact.bytecodeAdmissionEvidence;
assert.equal(bytecodeAdmission.directCandidate.exitCode, 1);
assert.match(bytecodeAdmission.directCandidate.stderrTail, /import\.meta is only valid inside modules/);
assert.equal(bytecodeAdmission.esmWithPackageAsset.exitCode, 1);
assert.match(bytecodeAdmission.esmWithPackageAsset.stderrTail, /package\.json/);

const isolation = artifact.distributionEvidence;
assert.equal(isolation.commonRulesWithoutRepositoryModules.exitCode, 0, 'AOT builtin rules must remain usable without repository node_modules resolution');
assert.equal(isolation.externalPluginWithoutRepositoryModules.exitCode, 78, 'AOT external plugin resolution must fail closed without modules on disk');
assert.match(isolation.externalPluginWithoutRepositoryModules.stderrTail, /Could not find "stylelint-order"/);

for (const operation of Object.values(artifact.operations)) {
  for (const cellResult of Object.values(operation.cells)) {
    assert.equal(cellResult.sampleCount, operation.repetitions);
    if (operation.id === 'plugin-small-file') {
      assert.equal(cellResult.processSampleCount, operation.repetitions * 2);
      assert.ok(cellResult.functionalSampleCount <= cellResult.processSampleCount);
    } else {
      assert.ok(cellResult.functionalSampleCount <= cellResult.sampleCount);
    }
  }
}

console.log(`tooling economics artifact accepted: ${artifactPath}`);
