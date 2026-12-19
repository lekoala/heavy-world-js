#!/usr/bin/env node
import { readFileSync } from 'node:fs';

const [artifactPath] = process.argv.slice(2);
if (artifactPath === undefined) {
  throw new Error('usage: node tests/assert-rendering-economics.mjs <artifact>');
}
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));
const failures = [];

function check(condition, message) {
  if (!condition) {
    failures.push(message);
  }
}

check(artifact.schemaVersion === 1, 'schemaVersion must be 1');
check(artifact.runtimes?.node?.runtime?.version?.startsWith('v24.'), 'Node 24 runtime evidence must be present');
check(artifact.runtimes?.bun?.runtime?.version === '1.5.0', 'Bun runtime evidence must be pinned to 1.5.0');

const escapedStrategies = [
  'concat-flat-escaped',
  'array-flat-escaped',
  'array-item-partials-escaped',
  'tagged-nested-escaped',
  'generator-stream-escaped',
];
const workloads = ['plain', 'escape-heavy'];

for (const workload of workloads) {
  let referenceHash = null;
  let referenceBytes = null;
  for (const runtime of ['node', 'bun']) {
    const strategies = artifact.runtimes?.[runtime]?.strategies;
    check(strategies !== undefined, `${runtime} strategies must exist`);
    for (const strategyName of escapedStrategies) {
      const key = `${workload}/${strategyName}`;
      const result = strategies?.[key];
      check(result !== undefined, `${key} must exist`);
      check(result?.medianMsPerDocument > 0, `${key} must have positive timing`);
      check(result?.medianDocumentsPerSecond > 0, `${key} must have positive throughput`);
      check(result?.samples?.length >= 1, `${key} must record repeated samples`);
      check(result?.correctness?.containsRawScript === false, `${key} must not contain the raw script marker`);
      check(result?.correctness?.asciiOnly === true, `${key} must remain ASCII-only so string length equals UTF-8 bytes`);
      if (workload === 'escape-heavy') {
        check(result?.correctness?.containsEscapedScript === true, `${key} must contain the escaped script marker`);
      }
      if (referenceHash === null) {
        referenceHash = result?.correctness?.sha256;
        referenceBytes = result?.correctness?.bytes;
      }
      check(result?.correctness?.sha256 === referenceHash, `${key} must reproduce the cross-runtime canonical hash`);
      check(result?.correctness?.bytes === referenceBytes, `${key} must reproduce the cross-runtime canonical byte count`);
    }

    const trusted = strategies?.[`${workload}/array-flat-trusted-control`];
    check(trusted?.medianMsPerDocument > 0, `${workload} trusted control must have positive timing`);
    if (workload === 'plain') {
      check(trusted?.correctness?.sha256 === referenceHash, 'plain trusted control coincidentally reproduces canonical output because no replacement is needed');
    } else {
      check(trusted?.correctness?.sha256 !== referenceHash, 'escape-heavy trusted control must not reproduce canonical escaped output');
      check(trusted?.correctness?.containsRawScript === true, 'escape-heavy trusted control must expose raw script input');
      check(trusted?.correctness?.containsEscapedScript === false, 'escape-heavy trusted control must not contain escaped script output');
    }

    const stream = strategies?.[`${workload}/generator-stream-escaped`];
    const array = strategies?.[`${workload}/array-flat-escaped`];
    const tagged = strategies?.[`${workload}/tagged-nested-escaped`];
    check(stream?.consumedChunksPerDocument > 100, `${workload} stream must expose many small chunks`);
    check(array?.consumedChunksPerDocument === 1, `${workload} materialized array rendering must consume one document string`);
    check(tagged?.consumedChunksPerDocument === 1, `${workload} tagged rendering must consume one materialized document string`);
    check(tagged?.intermediatePiecesPerDocument > 100, `${workload} tagged rendering must record its intermediate piece tree`);
    check(array?.firstByte?.microsecondsPerDocument > 0, `${workload} materialized first-byte latency must be positive`);
    check(stream?.firstByte?.microsecondsPerDocument > 0, `${workload} stream first-byte latency must be positive`);
    check(
      stream?.firstByte?.microsecondsPerDocument < array?.firstByte?.microsecondsPerDocument / 2,
      `${workload} stream first-byte latency must be materially lower than materialized first-byte latency`,
    );
  }
}

const plainBytes = artifact.runtimes?.node?.strategies?.['plain/array-flat-escaped']?.correctness?.bytes;
const escapedBytes = artifact.runtimes?.node?.strategies?.['escape-heavy/array-flat-escaped']?.correctness?.bytes;
check(plainBytes > 5_000, 'plain document should be large enough to exercise list composition');
check(escapedBytes > plainBytes * 1.5, 'escape-heavy output should be materially larger than plain output');

if (failures.length > 0) {
  console.error(failures.map((failure) => `- ${failure}`).join('\n'));
  process.exit(1);
}
console.log(`rendering economics artifact accepted: ${artifactPath}`);
