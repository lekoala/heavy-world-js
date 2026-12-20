#!/usr/bin/env node
import { readFileSync } from 'node:fs';

const artifactPath = process.argv[2];
if (!artifactPath) {
  throw new Error('artifact path is required');
}
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));
const failures = [];

function check(condition, message) {
  if (!condition) {
    failures.push(message);
  }
}

function checkPair(pair, label) {
  check(pair?.native?.medianUs > 0, `${label} native median must be positive`);
  check(pair?.variant?.medianUs > 0, `${label} variant median must be positive`);
  check(pair?.native?.blockMeansUs?.length === 8, `${label} must have 8 native block means`);
  check(pair?.variant?.blockMeansUs?.length === 8, `${label} must have 8 variant block means`);
  check(pair?.native?.iterationsPerBlock >= 60, `${label} must repeat native operations`);
  check(pair?.variant?.iterationsPerBlock >= 60, `${label} must repeat variant operations`);
  check(pair?.executionOrder?.length === 8, `${label} must record execution order`);
  check(pair?.executionOrder?.filter((entry) => entry === 'native-first').length === 4, `${label} must balance native-first blocks`);
  check(pair?.executionOrder?.filter((entry) => entry === 'variant-first').length === 4, `${label} must balance variant-first blocks`);
  check(Number.isFinite(pair?.medianDeltaUs), `${label} must record a finite microsecond delta`);
  check(Number.isFinite(pair?.medianRatio) && pair.medianRatio > 0, `${label} must record a positive finite ratio`);
}

check(artifact.schemaVersion === 1, 'schema version must be 1');
check(artifact.artifact === 'decision-workload-d2-boundary-diagnostics', 'artifact name must be stable');
check(artifact.runtime?.bunVersion === '1.5.0', 'artifact must record the pinned Bun version');
check(typeof artifact.runtime?.bunProcessVersion === 'string', 'artifact must distinguish Bun process compatibility version');
check(artifact.measurementNote?.includes('alternating native-first/variant-first'), 'artifact must disclose interleaved block order');
check(artifact.measurementNote?.includes('microbenchmarks'), 'artifact must disclose microbenchmark limits');
check(artifact.measurementNote?.includes('SQL statement decomposition'), 'artifact must disclose that persistence implementations do not use identical SQL decomposition');
check(artifact.correctness?.validation?.includes('compared for equality'), 'artifact must record validation diagnostic equivalence');
checkPair(artifact.boundaries?.routing, 'routing');
checkPair(artifact.boundaries?.validation?.valid, 'validation valid');
checkPair(artifact.boundaries?.validation?.invalid, 'validation invalid');
checkPair(artifact.boundaries?.rendering, 'rendering');
checkPair(artifact.boundaries?.persistence?.list, 'persistence list');
checkPair(artifact.boundaries?.persistence?.create, 'persistence create');

if (failures.length > 0) {
  console.error(failures.map((failure) => `- ${failure}`).join('\n'));
  process.exit(1);
}
console.log(`D2 boundary diagnostics accepted: ${artifactPath}`);
