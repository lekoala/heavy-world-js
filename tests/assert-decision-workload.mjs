#!/usr/bin/env node
import { readFileSync } from 'node:fs';

const [artifactPath] = process.argv.slice(2);
if (artifactPath === undefined) {
  throw new Error('usage: node tests/assert-decision-workload.mjs <artifact>');
}
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));
const failures = [];

function check(condition, message) {
  if (!condition) {
    failures.push(message);
  }
}

check(artifact.schemaVersion === 1, 'schemaVersion must be 1');
check(artifact.artifact === 'decision-workload-native', 'artifact identity must be decision-workload-native');
check(artifact.runtime?.bunVersion === '1.5.0', 'Bun runtime evidence must be pinned to 1.5.0');
check(artifact.variant?.key === 'native', 'variant must be native');
check(artifact.structure?.implementationFiles >= 5, 'native implementation should span the application files actually used');
check(artifact.structure?.totalLines > 500, 'implementation size must be recorded for the complete business workload');
check(artifact.structure?.routeInventory === 10, 'route inventory must expose the ten contract routes');
check(Array.isArray(artifact.structure?.externalRuntimeDependencies), 'external dependency inventory must be an array');
check(artifact.structure?.externalRuntimeDependencies?.length === 0, 'native variant must not import external runtime dependencies');
check(artifact.structure?.runtimeBuiltins?.includes('bun:sqlite'), 'native persistence must identify bun:sqlite as a runtime builtin');
check(Array.isArray(artifact.structure?.concepts), 'concept inventory must be recorded');
check(artifact.structure?.concepts?.length >= 10, 'concept inventory must cover cross-cutting infrastructure');
for (const operation of ['createOrder', 'listOrdersHtml', 'transitionOrder', 'exportOrdersJson']) {
  const trace = artifact.structure?.requestTraceability?.[operation];
  check(Array.isArray(trace?.files), `${operation} trace files must be recorded`);
  check(trace?.fileCount === trace?.files?.length, `${operation} trace file count must match its files`);
  check(trace?.fileCount > 0 && trace?.fileCount <= 5, `${operation} trace should stay within the small baseline file set`);
}
check(artifact.cold?.processStartToHealthMedianMs > 0, 'cold process startup timing must be positive');
check(artifact.cold?.loginToFirstOrdersHtmlMedianMs > 0, 'first correct business feedback timing must be positive');
check(artifact.cold?.loginMedianMs > 0, 'credential verification timing must be positive');
check(artifact.cold?.firstOrdersHtmlAfterLoginMedianMs > 0, 'post-login first order rendering timing must be positive');
check(artifact.cold?.iterations >= 5, 'cold measurements must be repeated');
for (const key of ['readHtml', 'exportJson', 'transactionalCreate']) {
  check(artifact.warm?.[key]?.medianMs > 0, `${key} median must be positive`);
  check(artifact.warm?.[key]?.iterations >= 10, `${key} must be repeated`);
  check(artifact.warm?.[key]?.maxMs >= artifact.warm?.[key]?.medianMs, `${key} max must be at least the median`);
}
check(artifact.warm?.concurrentRead?.concurrency === 10, 'concurrent read must use ten workers');
check(artifact.warm?.concurrentRead?.throughputRequestsPerSecond > 0, 'concurrent throughput must be positive');
check(artifact.warm?.residentSetAfterWarmupMiB > 0, 'resident set after warmup must be recorded');
check(artifact.warm?.measurementNote?.includes('not deployed-system capacity evidence'), 'warm measurements must carry their capacity limit');

if (failures.length > 0) {
  console.error(failures.map((failure) => `- ${failure}`).join('\n'));
  process.exit(1);
}
console.log(`decision workload artifact accepted: ${artifactPath}`);
