import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const artifactPath = process.argv[2] ?? join(root, 'benchmarks/results/decision-workload-d3-evolution-economics.json');
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));

function check(condition, message) {
  assert.equal(Boolean(condition), true, message);
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

check(artifact.schemaVersion === 1, 'schemaVersion must be 1');
check(artifact.artifact === 'decision-workload-d3-evolution-economics', 'artifact identity mismatch');
check(['ci', 'full'].includes(artifact.profile), 'profile must be ci or full');
check(artifact.runtime?.bunVersion === '1.5.0', 'artifact must record Bun 1.5.0');
check(artifact.measurementNote?.includes('not human productivity evidence'), 'artifact must disclaim productivity evidence');
check(artifact.measurementNote?.includes('independent scenario patches'), 'artifact must disclose independent patch scope');

const cells = artifact.cells ?? [];
check(cells.length === 24, `expected 24 D3 cells, got ${cells.length}`);
check(new Set(cells.map((cell) => cell.id)).size === cells.length, 'cell ids must be unique');

for (const cell of cells) {
  const patchText = readFileSync(join(root, cell.patch), 'utf8');
  check(cell.patchSha256 === sha256(patchText), `${cell.id} artifact patch hash must match the committed patch`);
  check(cell.surface?.filesChanged > 0, `${cell.id} must change at least one file`);
  check(cell.surface?.addedLines + cell.surface?.deletedLines > 0, `${cell.id} must count changed lines`);
  check(cell.validation?.typecheck?.exitCodes?.length === 1 && cell.validation.typecheck.exitCodes[0] === 0, `${cell.id} typecheck must pass`);
  check(cell.validation?.typecheck?.medianMs > 0, `${cell.id} typecheck median must be positive`);
  check(cell.validation?.typecheck?.baselineMedianMs > 0, `${cell.id} baseline typecheck median must be positive`);
  check(cell.validation?.typecheck?.evolvedMedianMs > 0, `${cell.id} evolved typecheck median must be positive`);
  check(cell.validation?.typecheck?.baselineSamplesMs?.length === cell.validation?.typecheck?.repetitions, `${cell.id} baseline typecheck repetitions must be recorded`);
  check(cell.validation?.typecheck?.evolvedSamplesMs?.length === cell.validation?.typecheck?.repetitions, `${cell.id} evolved typecheck repetitions must be recorded`);
  check(Number.isFinite(cell.validation?.typecheck?.deltaMs), `${cell.id} typecheck delta must be numeric`);
  if (cell.dependencyUpdate) {
    check(cell.validation?.typecheck?.design === 'sequential-before-after-install', `${cell.id} dependency update typechecks must disclose sequential design`);
    check(cell.validation?.typecheck?.pairDeltasMs === null, `${cell.id} dependency update typechecks are sequential rather than paired`);
  } else {
    check(cell.validation?.typecheck?.design === 'paired-interleaved-reverse-patch', `${cell.id} application patches must use paired interleaved typechecks`);
    check(['baseline-first', 'evolved-first'].includes(cell.validation?.typecheck?.order), `${cell.id} paired typecheck order must be explicit`);
    check(cell.validation?.typecheck?.pairDeltasMs?.length === cell.validation?.typecheck?.repetitions, `${cell.id} paired typecheck deltas must be recorded`);
  }
  check(cell.validation?.typecheck?.repetitions >= (artifact.profile === 'ci' ? 3 : 5), `${cell.id} must repeat typecheck`);
  check(cell.validation?.contract?.exitCodes?.length === 1 && cell.validation.contract.exitCodes[0] === 0, `${cell.id} scenario contract must pass`);
  check(cell.validation?.contract?.medianMs > 0, `${cell.id} contract wall time must be positive`);
  check(cell.validation?.contract?.repetitions >= (artifact.profile === 'ci' ? 2 : 3), `${cell.id} must repeat the scenario contract`);
}

const byId = new Map(cells.map((cell) => [cell.id, cell]));
for (const variant of ['native', 'hono', 'elysia', 'itty-routing', 'typebox-validation', 'kita-rendering', 'drizzle-persistence']) {
  const cell = byId.get(`delete-order:${variant}`);
  check(cell, `missing delete-order cell for ${variant}`);
  check(cell.surface.byBoundary.composition?.addedLines > 0, `delete-order:${variant} must change composition`);
  check(cell.surface.byBoundary.persistence?.addedLines > 0, `delete-order:${variant} must change persistence`);
  check(cell.surface.byBoundary.rendering?.addedLines > 0, `delete-order:${variant} must change rendering`);
}

const contextualHashes = ['native', 'hono', 'elysia'].map((variant) => byId.get(`contextual-permission:${variant}`)?.patchSha256);
check(new Set(contextualHashes).size === 1, 'contextual permission cells should share the same application-owned patch');
for (const variant of ['native', 'hono', 'elysia']) {
  const cell = byId.get(`contextual-permission:${variant}`);
  check(Object.keys(cell.surface.byBoundary).length === 1 && cell.surface.byBoundary.persistence, `contextual-permission:${variant} must be localized to persistence/domain logic`);
}

for (const variant of ['native', 'hono', 'elysia', 'typebox-validation', 'kita-rendering']) {
  const cell = byId.get(`optional-customer-email:${variant}`);
  check(cell?.surface.byBoundary.validation, `optional-customer-email:${variant} must change validation`);
  check(cell?.surface.byBoundary.rendering, `optional-customer-email:${variant} must change rendering`);
}

for (const variant of ['native', 'drizzle-persistence', 'kita-rendering']) {
  const statusCell = byId.get(`status-history:${variant}`);
  check(statusCell?.surface.byBoundary.persistence, `status-history:${variant} must change persistence`);
  check(statusCell?.surface.byBoundary.rendering, `status-history:${variant} must change rendering`);
  check(statusCell?.surface.byBoundary['shared-contract'], `status-history:${variant} must change the shared order contract`);
  const skuCell = byId.get(`sku-filter:${variant}`);
  check(skuCell?.surface.byBoundary.persistence, `sku-filter:${variant} must change persistence`);
  check(skuCell?.surface.byBoundary.rendering, `sku-filter:${variant} must change rendering`);
  check(skuCell?.surface.byBoundary.composition, `sku-filter:${variant} must change composition`);
}

const updates = [
  ['dependency-update:hono', 'hono', '4.13.24', '5.0.3', 'major'],
  ['dependency-update:hono-valibot', 'valibot', '1.5.0', '1.6.0', 'minor'],
  ['dependency-update:elysia', 'elysia', '1.4.32', '1.4.34', 'patch'],
];
for (const [id, packageName, from, to, kind] of updates) {
  const cell = byId.get(id);
  check(cell, `missing ${id}`);
  assert.deepEqual(cell.dependencyUpdate, { package: packageName, from, to, kind });
  check(Object.keys(cell.surface.byBoundary).length === 1 && cell.surface.byBoundary['dependency-manifest'], `${id} must only change dependency manifests when no application adaptation is required`);
  check(cell.validation.install?.exitCode === 0, `${id} installation must pass`);
  check(cell.validation.install?.installedVersion === to, `${id} must install the target version`);
  check(cell.validation.install?.wallMs > 0, `${id} installation wall time must be positive`);
}

console.log(`D3 evolution economics artifact accepted: ${artifactPath}`);
