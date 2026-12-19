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

function expectedDigest(kind, itemCount) {
  const payload = {
    kind,
    itemCount,
    result: expectedSummary(itemCount),
  };
  return sha256(`${JSON.stringify(payload)}\n`);
}

const artifactPath = resolve(process.argv[2] ?? 'benchmarks/results/aot-probe.json');
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));
const failures = [];

function assert(condition, message) {
  if (!condition) {
    failures.push(message);
  }
}

assert(artifact.experiment === 'aot-runtime-shift', 'unexpected experiment name');
assert(artifact.probe === 'feasibility-v1', 'unexpected probe version');
assert(typeof artifact.profile?.cliRepetitions === 'number', 'missing CLI repetition count');
assert(typeof artifact.profile?.coldRepetitions === 'number', 'missing cold repetition count');
assert(typeof artifact.profile?.warmRepetitions === 'number', 'missing warm repetition count');

const cells = ['node-bundle', 'bun-jit-bundle', 'bun-aot'];
const cliWorkloads = [
  { id: 'typed', kind: 'cli-typed-v1' },
  { id: 'dynamic', kind: 'cli-dynamic-v1' },
  { id: 'normalized', kind: 'cli-normalized-v1' },
];
const endpoints = [
  { id: 'typed', pathKind: 'http-summary-v1' },
  { id: 'dynamic', pathKind: 'http-dynamic-summary-v1' },
  { id: 'normalized', pathKind: 'http-normalized-summary-v1' },
];

for (const workload of cliWorkloads) {
  const digests = artifact.cli?.canonicalDigests?.[workload.id] ?? [];
  assert(digests.length === 1, `CLI ${workload.id}: canonical output diverged across runtimes`);
  assert(
    digests[0] === expectedDigest(workload.kind, artifact.profile.cliItemCount),
    `CLI ${workload.id}: canonical output differs from the independent expected result`,
  );
}

for (const cell of cells) {
  for (const workload of cliWorkloads) {
    const samples = artifact.cli?.samples?.filter((sample) => (
      sample.cell === cell && sample.workload === workload.id
    )) ?? [];
    assert(samples.length === artifact.profile.cliRepetitions, `${cell}/${workload.id}: missing CLI samples`);
    assert(samples.every((sample) => sample.exitCode === 0), `${cell}/${workload.id}: CLI failure`);
    assert(samples.every((sample) => Number.isFinite(sample.wallMs) && sample.wallMs >= 0), `${cell}/${workload.id}: invalid CLI wall timing`);
    assert(samples.every((sample) => Number.isFinite(sample.maxRssKiB) && sample.maxRssKiB > 0), `${cell}/${workload.id}: invalid CLI RSS`);
  }
}

for (const cell of cells) {
  for (const workload of cliWorkloads.filter((candidate) => candidate.id !== 'typed')) {
    const samples = artifact.negativeControls?.samples?.filter((sample) => (
      sample.cell === cell && sample.workload === workload.id
    )) ?? [];
    assert(samples.length === 1, `${cell}/${workload.id}: missing negative control`);
    assert(samples.every((sample) => sample.exitCode !== 0), `${cell}/${workload.id}: corrupted input was not rejected`);
  }
}

assert(artifact.httpCold?.canonicalDigests?.length === 1, 'cold HTTP canonical response diverged across runtimes');
assert(
  artifact.httpCold?.canonicalDigests?.[0] === expectedDigest('http-summary-v1', artifact.profile.coldServerItemCount),
  'cold HTTP canonical response differs from the independent expected result',
);
for (const cell of cells) {
  const samples = artifact.httpCold?.samples?.filter((sample) => sample.cell === cell) ?? [];
  assert(samples.length === artifact.profile.coldRepetitions, `${cell}: missing cold HTTP samples`);
  assert(samples.every((sample) => sample.status === 200), `${cell}: cold HTTP non-200 response`);
  assert(samples.every((sample) => Number.isFinite(sample.firstResponseMs) && sample.firstResponseMs > 0), `${cell}: invalid cold HTTP timing`);
}

for (const endpoint of endpoints) {
  const warmDigests = new Set();
  for (const cell of cells) {
    const result = artifact.httpWarm?.[cell]?.measurements?.[endpoint.id];
    assert(result !== undefined, `${cell}/${endpoint.id}: missing warm HTTP result`);
    if (result === undefined) {
      continue;
    }
    const samples = result.samples ?? [];
    assert(samples.length === artifact.profile.warmRepetitions, `${cell}/${endpoint.id}: missing warm repetitions`);
    for (const sample of samples) {
      assert(sample.completed === sample.totalRequests, `${cell}/${endpoint.id}: incomplete warm HTTP measurement`);
      assert(sample.errors === 0, `${cell}/${endpoint.id}: warm HTTP errors`);
      assert(sample.canonicalMismatches === 0, `${cell}/${endpoint.id}: warm HTTP response changed within cell`);
      assert(typeof sample.canonicalSha256 === 'string', `${cell}/${endpoint.id}: missing warm canonical digest`);
      warmDigests.add(sample.canonicalSha256);
      assert(sample.latencyMs.count === sample.completed, `${cell}/${endpoint.id}: missing per-request latencies`);
      assert(Number.isFinite(sample.harnessCpuSecondsDuringMeasuredWindow), `${cell}/${endpoint.id}: missing harness CPU measurement`);
      assert(Number.isFinite(sample.serverCpuSecondsDuringMeasuredWindow), `${cell}/${endpoint.id}: missing server CPU measurement`);
      assert(Number.isFinite(sample.peakRssAfterMeasuredWindowKiB), `${cell}/${endpoint.id}: missing warm peak RSS`);
    }
    assert(result.summary?.completed === artifact.profile.warmRepetitions * artifact.profile.measuredRequests, `${cell}/${endpoint.id}: invalid warm completion summary`);
    assert(result.summary?.errors === 0, `${cell}/${endpoint.id}: invalid warm error summary`);
    assert(result.summary?.canonicalMismatches === 0, `${cell}/${endpoint.id}: invalid warm mismatch summary`);
    assert(result.summary?.canonicalDigests?.length === 1, `${cell}/${endpoint.id}: invalid warm digest summary`);
  }
  assert(warmDigests.size === 1, `warm HTTP ${endpoint.id}: canonical response diverged across runtimes`);
  assert(
    [...warmDigests][0] === expectedDigest(endpoint.pathKind, artifact.profile.serverItemCount),
    `warm HTTP ${endpoint.id}: canonical response differs from the independent expected result`,
  );
}

if (failures.length > 0) {
  console.error(`AOT probe structural assertions failed for ${artifactPath}:`);
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log(`AOT probe structural assertions passed for ${artifactPath}`);
