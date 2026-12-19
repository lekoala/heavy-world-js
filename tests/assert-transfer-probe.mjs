#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

function expectedSummary(itemCount) {
  let paidCount = 0;
  let quantity = 0;
  let totalMinor = 0;
  let checksum = 0;
  for (let index = 0; index < itemCount; index += 1) {
    const id = index + 1;
    const skuLength = `SKU-${String(index % 97).padStart(2, '0')}`.length;
    const unitPriceMinor = 100 + ((index * 37) % 2500);
    const itemQuantity = 1 + (index % 7);
    const lineTotal = unitPriceMinor * itemQuantity;
    totalMinor += lineTotal;
    quantity += itemQuantity;
    if (index % 5 !== 0) {
      paidCount += 1;
    }
    checksum = (checksum + Math.imul(lineTotal, 31) + Math.imul(id, 17) + skuLength) >>> 0;
  }
  return {
    itemCount,
    paidCount,
    quantity,
    totalMinor,
    checksumHex: checksum.toString(16).padStart(8, '0'),
  };
}

function expectedSummaryDigest(itemCount) {
  const payload = {
    kind: 'http-summary-v1',
    itemCount,
    result: expectedSummary(itemCount),
  };
  return sha256(`${JSON.stringify(payload)}\n`);
}

const expectedEmptyDigest = sha256(`${JSON.stringify({ kind: 'empty-v1' })}\n`);
const artifactPath = resolve(process.argv[2] ?? 'benchmarks/results/transfer-probe.json');
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));
const failures = [];

function assert(condition, message) {
  if (!condition) {
    failures.push(message);
  }
}

assert(artifact.experiment === 'runtime-shift-transfer', 'unexpected experiment name');
assert(artifact.probe === 'transfer-v1', 'unexpected probe version');
assert(typeof artifact.profile?.coldRepetitions === 'number', 'missing cold repetition count');
assert(typeof artifact.profile?.warmRepetitions === 'number', 'missing warm repetition count');
assert(artifact.comparedContract?.endpoints?.join(',') === '/empty,/summary', 'unexpected compared endpoint contract');

const implementations = ['native-bun', 'hono', 'elysia'];
const buildModes = ['direct-ts', 'bundle', 'aot'];
const cells = implementations.flatMap((implementation) => buildModes.map((mode) => `${implementation}-${mode}`));
assert(cells.length === 9, 'test expectation drifts from the 3x3 cell matrix');

const coldDigests = artifact.httpCold?.canonicalDigests ?? [];
assert(coldDigests.length === 1, 'cold /summary output diverged across cells');
assert(
  coldDigests[0] === expectedSummaryDigest(artifact.profile.coldItemCount),
  'cold /summary output differs from the independent expected result',
);

for (const cell of cells) {
  const samples = artifact.httpCold?.samples?.filter((sample) => sample.cell === cell) ?? [];
  assert(samples.length === artifact.profile.coldRepetitions, `${cell}: missing cold samples`);
  assert(samples.every((sample) => sample.status === 200), `${cell}: cold non-200 response`);
  assert(samples.every((sample) => Number.isFinite(sample.firstResponseMs) && sample.firstResponseMs > 0), `${cell}: invalid cold timing`);
  assert(samples.every((sample) => Number.isFinite(sample.rssAfterFirstResponseKiB) && sample.rssAfterFirstResponseKiB > 0), `${cell}: invalid cold RSS`);

  const cellResult = artifact.httpWarm?.[cell];
  assert(cellResult !== undefined, `${cell}: missing warm result`);
  assert(cellResult.implementation === implementations.find((implementation) => cell.startsWith(`${implementation}-`)), `${cell}: implementation metadata mismatch`);
  assert(cellResult.buildMode === buildModes.find((mode) => cell.endsWith(`-${mode}`)), `${cell}: build mode metadata mismatch`);

  for (const endpoint of ['empty', 'summary']) {
    const result = cellResult?.measurements?.[endpoint];
    const warmSamples = result?.samples ?? [];
    assert(warmSamples.length === artifact.profile.warmRepetitions, `${cell}/${endpoint}: missing warm samples`);
    assert(warmSamples.every((sample) => sample.completed === artifact.profile.endpoints[endpoint].measuredRequests), `${cell}/${endpoint}: incomplete measured requests`);
    assert(warmSamples.every((sample) => sample.errors === 0), `${cell}/${endpoint}: transport or status errors`);
    assert(warmSamples.every((sample) => sample.canonicalMismatches === 0), `${cell}/${endpoint}: within-cell canonical mismatch`);
    assert(warmSamples.every((sample) => Number.isFinite(sample.wallMs) && sample.wallMs > 0), `${cell}/${endpoint}: invalid warm wall timing`);
    assert(warmSamples.every((sample) => Number.isFinite(sample.serverCpuSecondsDuringMeasuredWindow) && sample.serverCpuSecondsDuringMeasuredWindow >= 0), `${cell}/${endpoint}: invalid server CPU measurement`);
    assert(warmSamples.every((sample) => Number.isFinite(sample.harnessCpuSecondsDuringMeasuredWindow) && sample.harnessCpuSecondsDuringMeasuredWindow >= 0), `${cell}/${endpoint}: invalid harness CPU measurement`);
    assert(warmSamples.every((sample) => Number.isFinite(sample.peakRssAfterMeasuredWindowKiB) && sample.peakRssAfterMeasuredWindowKiB > 0), `${cell}/${endpoint}: invalid warm RSS`);

    const expectedDigest = endpoint === 'empty'
      ? expectedEmptyDigest
      : expectedSummaryDigest(artifact.profile.warmItemCount);
    const digests = result?.summary?.canonicalDigests ?? [];
    assert(digests.length === 1, `${cell}/${endpoint}: canonical output diverged across repetitions`);
    assert(digests[0] === expectedDigest, `${cell}/${endpoint}: canonical output differs from the independent expected result`);
    assert((result?.summary?.errors ?? 1) === 0, `${cell}/${endpoint}: aggregate errors present`);
    assert((result?.summary?.canonicalMismatches ?? 1) === 0, `${cell}/${endpoint}: aggregate mismatches present`);
  }
}

if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`assertion failed: ${failure}`);
  }
  process.exit(1);
}
console.log(`transfer probe structural assertions passed for ${artifactPath}`);
