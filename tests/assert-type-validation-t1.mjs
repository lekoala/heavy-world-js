import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const artifactPath = process.argv[2] ?? 'benchmarks/results/type-validation-t1.json';
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));

assert.equal(artifact.experiment, 'type-validation-economics');
assert.equal(artifact.probe, 't1-contract-equivalence');
assert.equal(artifact.evidenceLevel, 1);
assert.equal(artifact.methodology.performanceBenchmark, false);
assert.equal(artifact.targetContract.id, 'order-payload-contract-v1');
assert.equal(artifact.corpus.length, 32);
assert.equal(artifact.corpus.filter((entry) => entry.expectedAccepted).length, 5);
assert.equal(artifact.corpus.filter((entry) => !entry.expectedAccepted).length, 27);
const positiveCaseIds = artifact.corpus.filter((entry) => entry.expectedAccepted).map((entry) => entry.id);
assert.equal(artifact.corpus.filter((entry) => entry.inputDomain === 'json').length, 30);
assert.deepEqual(
  artifact.corpus.filter((entry) => entry.inputDomain === 'javascript-object').map((entry) => entry.id),
  ['invalid-coupon-undefined-present', 'invalid-note-undefined-present'],
);
for (const entry of artifact.corpus) {
  assert(entry.inputDomain === 'json' || entry.inputDomain === 'javascript-object', `${entry.id}: invalid input domain`);
}


const expectedValidatorIds = [
  'typescript-control',
  'typebox-value-check',
  'zod-strict-exact-optional',
  'valibot-strict-exact-optional',
  'arktype-reject-undeclared',
];
assert.deepEqual(artifact.validatorResults.map((entry) => entry.validator.id), expectedValidatorIds);

const byValidator = new Map(artifact.validatorResults.map((entry) => [entry.validator.id, entry]));
function result(id) {
  const entry = byValidator.get(id);
  assert(entry, `missing validator result: ${id}`);
  return entry;
}
function caseResult(validatorId, caseId) {
  const entry = result(validatorId).cases.find((candidate) => candidate.caseId === caseId);
  assert(entry, `missing case ${caseId} for ${validatorId}`);
  return entry;
}

for (const validatorId of expectedValidatorIds) {
  const validatorResult = result(validatorId);
  assert.equal(validatorResult.cases.length, 32, `${validatorId}: incomplete corpus`);
  assert.deepEqual(validatorResult.summary.inputMutationCases, [], `${validatorId}: input mutation detected`);
  assert.deepEqual(validatorResult.summary.thrownCases, [], `${validatorId}: validator threw`);
  assert.deepEqual(
    validatorResult.summary.acceptedOutputNotDeepEqualCases,
    [],
    `${validatorId}: accepted output differs from input`,
  );
  for (const entry of validatorResult.cases) {
    assert(entry.inputDomain === 'json' || entry.inputDomain === 'javascript-object', `${validatorId}/${entry.caseId}: missing input domain`);
    assert.equal(typeof entry.inputDigest, 'string');
    assert.equal(entry.inputDigest.length, 64);
    if (entry.accepted) {
      assert.equal(typeof entry.outputDigest, 'string');
      assert.equal(entry.outputDigest.length, 64);
      assert.equal(entry.outputDeepEqualInput, true);
    } else if (validatorId !== 'typescript-control') {
      assert(entry.errorCount >= 1, `${validatorId}/${entry.caseId}: rejection without error detail`);
    }
  }
}

const control = result('typescript-control').summary;
assert.equal(control.targetAgreementCount, 5);
assert.equal(control.falseAccepts.length, 27);
assert.deepEqual(control.falseRejects, []);

const typebox = result('typebox-value-check').summary;
assert.equal(typebox.targetAgreementCount, 30);
assert.deepEqual(typebox.falseAccepts, [
  'invalid-coupon-undefined-present',
  'invalid-note-undefined-present',
]);
assert.deepEqual(typebox.falseRejects, []);

const zod = result('zod-strict-exact-optional').summary;
assert.equal(zod.targetAgreementCount, 31);
assert.deepEqual(zod.falseAccepts, ['invalid-note-astral-length-boundary']);
assert.deepEqual(zod.falseRejects, []);

for (const validatorId of ['valibot-strict-exact-optional', 'arktype-reject-undeclared']) {
  const summary = result(validatorId).summary;
  assert.equal(summary.targetAgreementCount, 32, `${validatorId}: target agreement changed`);
  assert.deepEqual(summary.falseAccepts, [], `${validatorId}: false accepts`);
  assert.deepEqual(summary.falseRejects, [], `${validatorId}: false rejects`);
}

for (const validatorId of ['typescript-control', 'typebox-value-check', 'arktype-reject-undeclared']) {
  const identity = result(validatorId).summary.positiveIdentity;
  for (const caseId of positiveCaseIds) {
    assert.equal(identity.rootSameReference[caseId], true, `${validatorId}/${caseId}: root identity`);
    assert.equal(identity.customerSameReference[caseId], true, `${validatorId}/${caseId}: customer identity`);
    assert.equal(identity.itemsArraySameReference[caseId], true, `${validatorId}/${caseId}: items identity`);
    assert.equal(identity.firstItemSameReference[caseId], true, `${validatorId}/${caseId}: first item identity`);
  }
}
for (const validatorId of ['zod-strict-exact-optional', 'valibot-strict-exact-optional']) {
  const identity = result(validatorId).summary.positiveIdentity;
  for (const caseId of positiveCaseIds) {
    assert.equal(identity.rootSameReference[caseId], false, `${validatorId}/${caseId}: root identity`);
    assert.equal(identity.customerSameReference[caseId], false, `${validatorId}/${caseId}: customer identity`);
    assert.equal(identity.itemsArraySameReference[caseId], false, `${validatorId}/${caseId}: items identity`);
    assert.equal(identity.firstItemSameReference[caseId], false, `${validatorId}/${caseId}: first item identity`);
  }
}

for (const validatorId of expectedValidatorIds) {
  const identity = result(validatorId).summary.positiveIdentity;
  for (const caseId of positiveCaseIds) {
    assert.equal(identity.rootFrozen[caseId], false, `${validatorId}/${caseId}: output root unexpectedly frozen`);
    assert.equal(identity.customerFrozen[caseId], false, `${validatorId}/${caseId}: output customer unexpectedly frozen`);
    assert.equal(identity.itemsArrayFrozen[caseId], false, `${validatorId}/${caseId}: output items unexpectedly frozen`);
    assert.equal(identity.firstItemFrozen[caseId], false, `${validatorId}/${caseId}: output first item unexpectedly frozen`);
  }
}

for (const pair of artifact.pairComparisons) {
  const [left, right] = pair.pair;
  if (left === 'typebox-value-check' && right === 'zod-strict-exact-optional') {
    assert.equal(pair.acceptanceDifferenceCount, 3, `${pair.pair}: typebox exact-optional plus zod unicode difference`);
  }
  if (left === 'typebox-value-check' && ['valibot-strict-exact-optional', 'arktype-reject-undeclared'].includes(right)) {
    assert.equal(pair.acceptanceDifferenceCount, 2, `${pair.pair}: typebox exact-optional difference`);
  }
  if (left === 'zod-strict-exact-optional' && ['valibot-strict-exact-optional', 'arktype-reject-undeclared'].includes(right)) {
    assert.equal(pair.acceptanceDifferenceCount, 1, `${pair.pair}: zod unicode length difference`);
  }
  if (left === 'valibot-strict-exact-optional' && right === 'arktype-reject-undeclared') {
    assert.equal(pair.acceptanceDifferenceCount, 0, `${pair.pair}: valibot/arktype acceptance divergence`);
  }
  assert.equal(pair.acceptedOutputDifferenceCount, 0, `${pair.pair}: accepted output value divergence`);
}

assert.equal(caseResult('typebox-value-check', 'missing-reference').errorCount, 2);
assert.equal(caseResult('zod-strict-exact-optional', 'missing-reference').errorCount, 1);
assert.equal(caseResult('zod-strict-exact-optional', 'unknown-root-property').errors[0].path, '$');
assert.equal(caseResult('typebox-value-check', 'unknown-root-property').errors[0].path, '$.unexpected');
assert.equal(caseResult('valibot-strict-exact-optional', 'unknown-root-property').errors[0].path, '$.unexpected');
assert.equal(caseResult('arktype-reject-undeclared', 'unknown-root-property').errors[0].path, '$.unexpected');

const serialized = JSON.stringify(artifact);
for (const timingKey of ['durationMs', 'requestsPerSecond', 'latencyMs', 'wallMs']) {
  assert(!serialized.includes(`\"${timingKey}\"`), `performance field leaked into T1 artifact: ${timingKey}`);
}

console.log(`type-validation T1 structural assertions passed for ${artifactPath}`);
