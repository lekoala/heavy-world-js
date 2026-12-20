#!/usr/bin/env node
import { readFileSync } from 'node:fs';

const [artifactPath] = process.argv.slice(2);
if (artifactPath === undefined) {
  throw new Error('usage: node tests/assert-decision-workload.mjs <artifact>');
}
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));
const contract = JSON.parse(readFileSync('experiments/decision-workload/workload-contract.json', 'utf8'));
const failures = [];

function check(condition, message) {
  if (!condition) {
    failures.push(message);
  }
}

check(contract.schemaVersion === 3, 'workload contract schema must be 3');
check(contract.inputBoundary?.unknownFields?.includes('ignored'), 'contract must fix unknown-field behavior');
check(contract.inputBoundary?.jsonNumbers?.includes('numeric strings'), 'contract must fix JSON numeric conversion behavior');
check(contract.inputBoundary?.strings?.includes('line breaks'), 'contract must fix multiline customer-name behavior');
check(contract.errorContract?.invalidFormInput?.includes('repopulating'), 'contract must fix invalid-form repopulation behavior');
check(contract.errorContract?.validationDiagnostics?.includes('without additional item-level diagnostics'), 'contract must fix row-count diagnostic precedence');
check(contract.errorContract?.missingOrWrongCsrf?.includes('403'), 'contract must fix CSRF error behavior');
check(contract.errorContract?.malformedJson?.includes('400'), 'contract must fix malformed JSON error behavior');
check(contract.securityBoundary?.csrf?.includes('x-csrf-token header'), 'contract must fix the JSON CSRF transport');
check(contract.securityBoundary?.csrf?.includes('alternate route spellings'), 'contract must fix alternate-route CSRF behavior');
check(contract.securityBoundary?.sessions?.includes('no expiration'), 'contract must disclose session expiration limits');
check(contract.persistenceContract?.comparisonHook?.includes('rollback'), 'contract must require a reusable rollback capability');
check(contract.representationContract?.htmlList?.includes('100 orders'), 'contract must fix the bounded HTML representation');
check(contract.representationContract?.jsonExport?.includes('complete scoped order collection'), 'contract must fix the unbounded scoped JSON export');
check(artifact.schemaVersion === 3, 'schemaVersion must be 3');
check(['native', 'hono', 'elysia', 'itty-routing', 'typebox-validation', 'kita-rendering', 'drizzle-persistence'].includes(artifact.variant?.key), 'artifact must identify a known decision workload variant');
check(artifact.artifact === `decision-workload-${artifact.variant?.key}`, 'artifact identity must match its variant');
check(artifact.runtime?.bunVersion === '1.5.0', 'Bun runtime evidence must be pinned to 1.5.0');
check(artifact.structure?.implementationFiles >= 5, 'implementation inventory should span the application files actually used');
check(artifact.structure?.totalLines > 500, 'implementation size must be recorded for the complete business workload');
check(artifact.structure?.routeInventory === 10, 'route inventory must expose the ten contract routes');
check(Array.isArray(artifact.structure?.externalRuntimeDependencies), 'external dependency inventory must be an array');
if (artifact.variant?.key === 'native') {
  check(artifact.structure?.externalRuntimeDependencies?.length === 0, 'native variant must not import external runtime dependencies');
}
if (artifact.variant?.key === 'hono') {
  check(artifact.structure?.externalRuntimeDependencies?.includes('hono'), 'hono variant must inventory the hono import');
  check(artifact.structure?.externalRuntimeDependencies?.includes('valibot'), 'hono variant must inventory the valibot import');
}
if (artifact.variant?.key === 'elysia') {
  check(artifact.structure?.externalRuntimeDependencies?.includes('elysia'), 'elysia variant must inventory the elysia import');
  check(artifact.structure?.dependencyFootprint?.packages?.['@sinclair/typebox'], 'elysia production dependency closure must inventory TypeBox');
}
if (artifact.variant?.key === 'itty-routing') {
  check(artifact.structure?.dependencyFootprint?.directPackages?.includes('itty-router'), 'itty routing variant must inventory the itty-router package');
}
if (artifact.variant?.key === 'typebox-validation') {
  check(artifact.structure?.dependencyFootprint?.directPackages?.includes('@sinclair/typebox'), 'TypeBox validation variant must inventory the TypeBox package');
}
if (artifact.variant?.key === 'kita-rendering') {
  check(artifact.structure?.dependencyFootprint?.directPackages?.includes('@kitajs/html'), 'Kita rendering variant must inventory the Kita HTML package');
}
if (artifact.variant?.key === 'drizzle-persistence') {
  check(artifact.structure?.dependencyFootprint?.directPackages?.includes('drizzle-orm'), 'Drizzle persistence variant must inventory the drizzle-orm package');
}
check(artifact.structure?.runtimeBuiltins?.includes('bun:sqlite'), 'native persistence must identify bun:sqlite as a runtime builtin');
check(typeof artifact.structure?.concepts === 'object' && artifact.structure?.concepts !== null, 'concept inventory must be recorded');
check(new Set((artifact.structure?.concepts?.explicit ?? []).map((entry) => entry.concept)).size === (artifact.structure?.concepts?.explicit ?? []).length, 'explicit concept inventory must not contain duplicate concepts');
check(artifact.structure?.concepts?.explicit?.length >= 10, 'concept inventory must cover cross-cutting infrastructure');
const expectedHiddenConcepts = {
  native: 0,
  hono: 1,
  elysia: 3,
  'itty-routing': 1,
  'typebox-validation': 0,
  'kita-rendering': 2,
  'drizzle-persistence': 3,
};
check(artifact.structure?.concepts?.hiddenFramework?.length === expectedHiddenConcepts[artifact.variant?.key], `${artifact.variant?.key} must declare the expected hidden dependency/framework concept count`);
check(artifact.structure?.composition?.sharedTotalLines > 0, 'shared application-owned infrastructure lines must be recorded');
check(artifact.structure?.composition?.variantTotalLines > 0, 'variant marginal composition lines must be recorded');
check(artifact.structure?.composition?.sharedTotalLines + artifact.structure?.composition?.variantTotalLines === artifact.structure?.totalLines, 'shared and variant lines must sum to total application-owned lines');
check(Array.isArray(artifact.structure?.boundaryOwnership?.missingFiles), 'boundary ownership must retain missing-file diagnostics');
check(artifact.structure?.boundaryOwnership?.missingFiles?.length === 0, 'boundary ownership files must be present in the implementation closure');
let boundaryLineTotal = 0;
for (const boundary of ['composition', 'validation', 'rendering', 'persistence', 'support']) {
  const stats = artifact.structure?.boundaryOwnership?.boundaries?.[boundary];
  check(stats?.fileCount > 0, `${boundary} boundary must contain implementation files`);
  check(stats?.totalLines > 0, `${boundary} boundary lines must be recorded`);
  check(stats?.codeLines > 0, `${boundary} boundary code lines must be recorded`);
  boundaryLineTotal += stats?.totalLines ?? 0;
}
check(boundaryLineTotal === artifact.structure?.totalLines, 'semantic boundary lines must sum to total application-owned lines');
check(Array.isArray(artifact.structure?.implementationFileList), 'implementation inventory must retain file identity');
for (const operation of ['createOrder', 'listOrdersHtml', 'transitionOrder', 'exportOrdersJson']) {
  const trace = artifact.structure?.requestTraceability?.[operation];
  check(Array.isArray(trace?.files), `${operation} trace files must be recorded`);
  check(trace?.fileCount === trace?.files?.length, `${operation} trace file count must match its files`);
  check(trace?.fileCount > 0 && trace?.fileCount <= 6, `${operation} trace should stay within the small variant file set`);
}
check(Array.isArray(artifact.structure?.dependencyFootprint?.directPackages), 'dependency footprint must inventory direct packages');
check(artifact.structure?.dependencyFootprint?.measurementNote?.includes('not a dependency-owned application-code line count'), 'dependency footprint must disclose installed-package semantics');
check(artifact.structure?.dependencyFootprint?.measurementNote?.includes('peer and optional capabilities'), 'dependency footprint must disclose peer/optional limits');
check(artifact.structure?.dependencyFootprint?.measurementNote?.includes('primarily type artifacts'), 'dependency footprint must disclose type-artifact payload limits');
check(artifact.structure?.inventoryMode?.includes('declarative'), 'inventory mode must disclose declarative concept/trace metadata');
check(artifact.structure?.codeOwnership?.applicationOwnedFiles === artifact.structure?.implementationFiles, 'application-owned file count must match implementation inventory');
check(artifact.structure?.codeOwnership?.applicationOwnedTotalLines === artifact.structure?.totalLines, 'application-owned line count must match implementation inventory');
check(artifact.structure?.codeOwnership?.dependencyOwnedRuntimeImportCount === artifact.structure?.externalRuntimeDependencies?.length, 'dependency-owned import count must match external dependency inventory');
if ((artifact.structure?.externalRuntimeDependencies?.length ?? 1) === 0) {
  check(artifact.structure?.codeOwnership?.dependencyOwnedCodeLines === 0, 'dependency-owned code lines must be zero only without external runtime imports');
} else {
  check(artifact.structure?.codeOwnership?.dependencyOwnedCodeLines === null, 'unmeasured dependency-owned code lines must be null rather than zero');
}
check(artifact.cold?.processStartToHealthMedianMs > 0, 'cold process startup timing must be positive');
check(artifact.cold?.loginToFirstOrdersHtmlMedianMs > 0, 'first correct business feedback timing must be positive');
check(artifact.cold?.loginMedianMs > 0, 'credential verification timing must be positive');
check(artifact.cold?.firstOrdersHtmlAfterLoginMedianMs > 0, 'post-login first order rendering timing must be positive');
check(artifact.cold?.iterations >= 5, 'cold measurements must be repeated');
for (const key of ['readHtml', 'exportJson']) {
  const measurement = artifact.warm?.representation?.standard?.[key];
  check(measurement?.medianMs > 0, `${key} median must be positive`);
  check(measurement?.iterationsPerRound >= 10, `${key} must repeat operations within each round`);
  check(measurement?.maxRoundMedianMs >= measurement?.medianMs, `${key} slowest round median must be at least the median`);
}
check(artifact.warm?.transactionalCreate?.medianMs > 0, 'transactionalCreate median must be positive');
check(artifact.warm?.transactionalCreate?.iterations >= 10, 'transactionalCreate must be repeated');
check(Array.isArray(artifact.warm?.transactionalCreate?.samplesMs) && artifact.warm.transactionalCreate.samplesMs.length === artifact.warm.transactionalCreate.iterations, 'transactional creation samples must be retained');
check(artifact.warm?.transactionalCreate?.maxMs >= artifact.warm?.transactionalCreate?.medianMs, 'transactionalCreate max must be at least the median');
for (const label of ['small', 'standard', 'large']) {
  check(artifact.warm?.datasets?.[label]?.seededAgentOrders > 0, `${label} dataset must record a positive seeded order count`);
  check(artifact.warm?.representation?.[label]?.seededAgentOrders === artifact.warm?.datasets?.[label]?.seededAgentOrders, `${label} representation measurement must use the declared dataset`);
  check(artifact.warm?.representation?.[label]?.readHtml?.warmupIterations > 0, `${label} HTML reads must be explicitly warmed`);
  check(artifact.warm?.representation?.[label]?.readHtml?.rounds >= 2, `${label} HTML reads must use repeated rounds`);
  check(Array.isArray(artifact.warm?.representation?.[label]?.readHtml?.roundMediansMs), `${label} HTML reads must retain round medians`);
  check(artifact.warm?.representation?.[label]?.exportJson?.warmupIterations > 0, `${label} JSON exports must be explicitly warmed`);
  check(artifact.warm?.representation?.[label]?.exportJson?.rounds >= 2, `${label} JSON exports must use repeated rounds`);
  check(Array.isArray(artifact.warm?.representation?.[label]?.exportJson?.roundMediansMs), `${label} JSON exports must retain round medians`);
}
check(artifact.warm?.datasets?.small?.seededAgentOrders < artifact.warm?.datasets?.standard?.seededAgentOrders, 'small dataset must be smaller than standard');
check(artifact.warm?.datasets?.standard?.seededAgentOrders < artifact.warm?.datasets?.large?.seededAgentOrders, 'standard dataset must be smaller than large');
check(artifact.warm?.transactionalCreate?.dataset === 'standard-copy', 'transactional creation must use the standard dataset copy');
check(artifact.warm?.transactionalCreate?.growthNote?.includes('intentionally persists'), 'transactional creation must disclose dataset growth');
check(artifact.warm?.transactionalCreate?.warmupNote?.includes('measured process is warmed with non-mutating reads'), 'transactional creation must warm the measured process without mutating its initial state');
check(artifact.warm?.transactionalCreate?.warmupNote?.includes('not prewarmed'), 'transactional creation must disclose that the mutating operation itself is not prewarmed');
check(artifact.warm?.concurrentRead?.warmupBatch === true, 'concurrent reads must use an explicit warmup batch');
check(artifact.warm?.concurrentRead?.measuredBatches >= 3, 'concurrent reads must measure multiple batches');
check(Array.isArray(artifact.warm?.concurrentRead?.batchTotalsMs), 'concurrent reads must retain raw batch timings');
check(artifact.warm?.concurrentRead?.concurrency === 10, 'concurrent read must use ten workers');
check(artifact.warm?.concurrentRead?.throughputRequestsPerSecond > 0, 'concurrent throughput must be positive');
check(artifact.warm?.residentSetAfterWarmupMiB > 0, 'resident set after warmup must be recorded');
check(artifact.warm?.representationProtocol?.includes('alternates'), 'representation protocol must disclose HTML/JSON alternation');
check(artifact.warm?.measurementNote?.includes('not deployed-system capacity evidence') || artifact.warm?.measurementNote?.includes('rather than deployed-system capacity evidence'), 'warm measurements must carry their capacity limit');

if (failures.length > 0) {
  console.error(failures.map((failure) => `- ${failure}`).join('\n'));
  process.exit(1);
}
console.log(`decision workload artifact accepted: ${artifactPath}`);
