#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const checkMode = process.argv.includes('--check');

function readJson(path) {
  return JSON.parse(readFileSync(join(root, path), 'utf8'));
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function ms(value, digits = 1) {
  return `${value.toFixed(digits)} ms`;
}

function micro(value, digits = 2) {
  return `${value.toFixed(digits)} µs`;
}

function mib(bytes) {
  return bytes / 1024 / 1024;
}

function gib(bytes) {
  return bytes / 1024 / 1024 / 1024;
}

function cellById(cells, id) {
  return cells.find((cell) => cell.id === id);
}

function firstValidMs(cell) {
  return cell.warm.repetitions.map((repetition) => repetition.first.valid.ms);
}


const aot = readJson('benchmarks/results/aot-probe.json');
const transfer = readJson('benchmarks/results/transfer-probe.json');
const t1 = readJson('benchmarks/results/type-validation-t1.json');
const lifecycle = readJson('benchmarks/results/type-validation-lifecycle.json');
const provisioning = readJson('benchmarks/results/compiler-provisioning-tax.json');
const rendering = readJson('benchmarks/results/rendering-economics.json');
const tooling = readJson('benchmarks/results/tooling-economics.json');
const dt3 = readJson('benchmarks/results/aot-oriented-design.json');
const dt3Factorial = readJson('benchmarks/results/aot-oriented-factorial.json');
const developmentLoop = readJson('benchmarks/results/development-loop-economics.json');
const decisionWorkloadD2Boundary = readJson('benchmarks/results/decision-workload-d2-boundary-diagnostics.json');
const decisionWorkloadD3 = readJson('benchmarks/results/decision-workload-d3-evolution-economics.json');
const validationScaling = readJson('benchmarks/results/validation-scaling-economics.json');
const decisionWorkload = Object.fromEntries(['native', 'hono', 'elysia', 'itty-routing', 'typebox-validation', 'kita-rendering', 'drizzle-persistence'].map((variant) => [
  variant,
  readJson(`benchmarks/results/decision-workload-${variant}.json`),
]));
for (const [variant, artifact] of Object.entries(decisionWorkload)) {
  if (artifact.profile !== 'full' || artifact.variant?.key !== variant) {
    throw new Error(`decision workload artifact for ${variant} must be a full-profile artifact for that variant`);
  }
}
if (decisionWorkloadD2Boundary.profile !== 'full') {
  throw new Error('decision workload boundary diagnostics must use the full-profile artifact');
}
if (decisionWorkloadD3.profile !== 'full' || decisionWorkloadD3.artifact !== 'decision-workload-d3-evolution-economics') {
  throw new Error('decision workload D3 must use the full-profile evolution artifact');
}
if (validationScaling.profile !== 'full' || validationScaling.schema !== 'validation-scaling-economics/v1') {
  throw new Error('validation scaling must use the full-profile D4 artifact');
}

const aotCold = aot.httpCold.summary;
const transferCold = transfer.httpCold.summary;
const validatorAgreements = Object.fromEntries(t1.validatorResults.map((result) => [
  result.validator.id,
  `${result.summary.targetAgreementCount}/${result.summary.caseCount}`,
]));
const arkRuntimeFirst = firstValidMs(cellById(lifecycle.cells, 'arktype-runtime-bundle'));
const arkPrecompiledAotFirst = firstValidMs(cellById(lifecycle.cells, 'arktype-precompiled-aot'));
const cold = provisioning.scenarios.trulyColdInstall;
const goBuildBytes = cold.ttscCache.goBuild.bytes;
const pluginBytes = cold.ttscCache.plugins.bytes;
const cacheRatio = goBuildBytes / pluginBytes;
const toolingSmall = tooling.operations['small-file'].cells;
const toolingProject1000 = tooling.operations.project1000.cells;
const dt3CorpusX4 = dt3.operations['corpus-x4'].cells;
const dt3Small = dt3.operations['small-file'].cells;
const dt3FactorialHash = dt3Factorial.hashCostDiagnostics.cells;
const aotRepresentationEffectRssKiB = dt3Factorial.factorialEffects['corpus-x4']['bun-aot'].metrics.maxRssKiB.representationMainEffect.median;
const aotRepresentationEffectRssNegativeCount = dt3Factorial.factorialEffects['corpus-x4']['bun-aot'].metrics.maxRssKiB.representationMainEffect.negativeCount;
const dt3FactorialAotRepetitionCount = dt3Factorial.factorialEffects['corpus-x4']['bun-aot'].repetitionCount;
const hashDiagnosticShares = Object.entries(dt3FactorialHash).filter(([cellId]) => cellId.startsWith('bun-')).map(([, cell]) => cell.deltaSummary.wallMs.median / cell.withHashSummary.wallMs.median);

function developmentLoopAggregate(operation, lane, metric) {
  const samples = Object.values(developmentLoop.scenarios).flatMap((scenario) => scenario.operations[operation][lane].samples);
  if (metric === 'totalCpuMs') return median(samples.map((sample) => sample.userCpuMs + sample.systemCpuMs));
  return median(samples.map((sample) => sample[metric]));
}

function decisionMedian(variant, select) {
  return select(decisionWorkload[variant]);
}

const decisionVariantLines = ['native', 'hono', 'elysia'].map((variant) => decisionWorkload[variant].structure.composition.variantCodeLines).join(' / ');
const decisionDependencyPackages = ['native', 'hono', 'elysia'].map((variant) => decisionWorkload[variant].structure.dependencyFootprint.packageCount).join(' / ');
const decisionStartup = ['native', 'hono', 'elysia'].map((variant) => decisionMedian(variant, (artifact) => artifact.cold.processStartToHealthMedianMs).toFixed(1)).join(' / ');
const decisionFirstFeedback = ['native', 'hono', 'elysia'].map((variant) => decisionMedian(variant, (artifact) => artifact.cold.loginToFirstOrdersHtmlMedianMs).toFixed(1)).join(' / ');
const decisionHtmlStandard = ['native', 'hono', 'elysia'].map((variant) => decisionMedian(variant, (artifact) => artifact.warm.representation.standard.readHtml.medianMs).toFixed(2)).join(' / ');
const decisionResidentMemory = ['native', 'hono', 'elysia'].map((variant) => decisionMedian(variant, (artifact) => artifact.warm.residentSetAfterWarmupMiB).toFixed(1)).join(' / ');

function pairText(pair, digits = 2) {
  return `${pair.native.medianUs.toFixed(digits)} → ${pair.variant.medianUs.toFixed(digits)} µs (${pair.medianDeltaUs >= 0 ? '+' : ''}${pair.medianDeltaUs.toFixed(digits)} µs, ${pair.medianRatio.toFixed(2)}×)`;
}

const d2RoutingDiagnostic = pairText(decisionWorkloadD2Boundary.boundaries.routing);
const d2ValidationValidDiagnostic = pairText(decisionWorkloadD2Boundary.boundaries.validation.valid);
const d2ValidationInvalidDiagnostic = pairText(decisionWorkloadD2Boundary.boundaries.validation.invalid);
const d2RenderingDiagnostic = pairText(decisionWorkloadD2Boundary.boundaries.rendering);
const d2PersistenceListDiagnostic = pairText(decisionWorkloadD2Boundary.boundaries.persistence.list);
const d2PersistenceCreateDiagnostic = pairText(decisionWorkloadD2Boundary.boundaries.persistence.create);

const d2Rows = [
  { variant: 'itty-routing', boundary: 'composition', label: 'Routing', dependency: 'itty-router', diagnostic: d2RoutingDiagnostic },
  { variant: 'typebox-validation', boundary: 'validation', label: 'Validation', dependency: 'TypeBox', diagnostic: `valid ${d2ValidationValidDiagnostic}; invalid ${d2ValidationInvalidDiagnostic}` },
  { variant: 'kita-rendering', boundary: 'rendering', label: 'Rendering', dependency: 'Kita HTML', diagnostic: d2RenderingDiagnostic },
  { variant: 'drizzle-persistence', boundary: 'persistence', label: 'Persistence', dependency: 'Drizzle ORM', diagnostic: `list ${d2PersistenceListDiagnostic}; create ${d2PersistenceCreateDiagnostic}` },
].map((row) => {
  const nativeArtifact = decisionWorkload.native;
  const artifact = decisionWorkload[row.variant];
  const nativeLines = nativeArtifact.structure.boundaryOwnership.boundaries[row.boundary].codeLines;
  const variantLines = artifact.structure.boundaryOwnership.boundaries[row.boundary].codeLines;
  return {
    ...row,
    artifact,
    nativeLines,
    variantLines,
    lineDelta: variantLines - nativeLines,
    nativeStartup: nativeArtifact.cold.processStartToHealthMedianMs,
    startup: artifact.cold.processStartToHealthMedianMs,
    packageCount: artifact.structure.dependencyFootprint.packageCount,
    dependencyMiB: artifact.structure.dependencyFootprint.totalLogicalBytes / 1024 / 1024,
    hiddenConcepts: artifact.structure.concepts.hiddenFramework.length,
  };
});

const d2BoundaryLineSummary = d2Rows.map((row) => `+${row.lineDelta}`).join(' / ');
const d2DependencySizeSummary = d2Rows.map((row) => `${row.dependencyMiB.toFixed(row.dependencyMiB < 0.1 ? 3 : 2)} MiB`).join(' / ');
const d2StartupSummary = d2Rows.map((row) => row.startup.toFixed(1)).join(' / ');
const d2ComparisonTable = `<section>
<h2>D2 marginal dependency evidence</h2>
<div class="table-wrap"><table>
<thead><tr><th>Boundary</th><th>Dependency</th><th>Boundary code lines</th><th>Dependency closure</th><th>Start to health</th><th>Interleaved boundary mechanism diagnostic</th></tr></thead>
<tbody>
${d2Rows.map((row) => `<tr><td>${row.label}</td><td>${row.dependency}</td><td>${row.nativeLines} → ${row.variantLines} (+${row.lineDelta})</td><td>${row.packageCount} package${row.packageCount === 1 ? '' : 's'} · ${row.dependencyMiB.toFixed(row.dependencyMiB < 0.1 ? 3 : 2)} MiB logical bytes</td><td>${row.nativeStartup.toFixed(1)} → ${row.startup.toFixed(1)} ms</td><td>${row.diagnostic}</td></tr>`).join('')}
</tbody>
</table></div>
<p class="caption">Line counts are nonblank/non-comment application-owned lines assigned to the substituted boundary. Mechanism diagnostics are in-process microbenchmarks interleaved in alternating native-first/variant-first blocks; they isolate library cost but are not deployed application capacity measurements. Logical bytes include metadata and type artifacts.</p>
</section>`;

function d3Cell(id) {
  return decisionWorkloadD3.cells.find((cell) => cell.id === id);
}

function d3PatchLines(cell) {
  return `${cell.surface.addedLines}/${cell.surface.deletedLines}`;
}

function d3CellsForScenario(scenario) {
  return decisionWorkloadD3.cells.filter((cell) => cell.scenario === scenario);
}

const d3ApplicationCells = decisionWorkloadD3.cells.filter((cell) => !cell.dependencyUpdate);
const d3TypecheckDeltas = d3ApplicationCells.map((cell) => cell.validation.typecheck.deltaMs);
const d3TypecheckDeltaMedian = median(d3TypecheckDeltas);
const d3TypecheckDeltaMinimum = Math.min(...d3TypecheckDeltas);
const d3TypecheckDeltaMaximum = Math.max(...d3TypecheckDeltas);
const d3DeleteCells = d3CellsForScenario('delete-order');
const d3DeleteAddedRange = `${Math.min(...d3DeleteCells.map((cell) => cell.surface.addedLines))}–${Math.max(...d3DeleteCells.map((cell) => cell.surface.addedLines))}`;
const d3ContextualCells = d3CellsForScenario('contextual-permission');
const d3StatusNative = d3Cell('status-history:native');
const d3StatusKita = d3Cell('status-history:kita-rendering');
const d3StatusDrizzle = d3Cell('status-history:drizzle-persistence');
const d3SkuNative = d3Cell('sku-filter:native');
const d3SkuDrizzle = d3Cell('sku-filter:drizzle-persistence');
const d3EmailCells = ['native', 'hono', 'elysia', 'typebox-validation', 'kita-rendering'].map((variant) => d3Cell(`optional-customer-email:${variant}`));
const d3VariantLabels = { native: 'Native', hono: 'Hono/Valibot', elysia: 'Elysia', 'typebox-validation': 'isolated TypeBox', 'kita-rendering': 'Kita HTML' };
const d3EmailSurface = d3EmailCells.map((cell) => `${d3VariantLabels[cell.variant]} ${d3PatchLines(cell)}`).join('; ');
const d3UpdateCells = d3CellsForScenario('dependency-update');
const d3UpdateApplicationFiles = d3UpdateCells.map((cell) => cell.surface.files.filter((file) => file.boundary !== 'dependency-manifest').length);
const d3UpdateInstalls = d3UpdateCells.map((cell) => cell.validation.install.wallMs.toFixed(1)).join(' / ');
const d3ContractRange = `${Math.min(...decisionWorkloadD3.cells.map((cell) => cell.validation.contract.medianMs)).toFixed(1)}–${Math.max(...decisionWorkloadD3.cells.map((cell) => cell.validation.contract.medianMs)).toFixed(1)}`;
const d3DrizzleTypecheckRange = `${Math.min(...d3ApplicationCells.filter((cell) => cell.variant === 'drizzle-persistence').map((cell) => cell.validation.typecheck.evolvedMedianMs)).toFixed(1)}–${Math.max(...d3ApplicationCells.filter((cell) => cell.variant === 'drizzle-persistence').map((cell) => cell.validation.typecheck.evolvedMedianMs)).toFixed(1)}`;
const d3ComparisonTable = `<section>
<h2>D3 evolution economics evidence</h2>
<div class="table-wrap"><table>
<thead><tr><th>Controlled evolution</th><th>Measured implementation surface</th><th>Research reading inside the perimeter</th></tr></thead>
<tbody>
<tr><td>Add draft-order deletion</td><td>${d3DeleteAddedRange} added nonblank lines across seven cells; three files touched in every cell</td><td>Cost is mostly invariant propagation across composition, persistence and rendering, not route declaration speed.</td></tr>
<tr><td>Add contextual high-value permission</td><td>Identical one-file ${d3PatchLines(d3ContextualCells[0])} patch for native, Hono and Elysia</td><td>When the guarantee is already a domain/persistence invariant, framework composition does not change the evolution patch.</td></tr>
<tr><td>Make customer email optional</td><td>${d3EmailSurface}; three files in every cell</td><td>Exact diagnostics, type-preserving normalization and form-boundary omission semantics determine cost; compact schema patterns and explicit rule composition have different readability and safety tradeoffs not captured by line count.</td></tr>
<tr><td>Add transactional status history</td><td>native/Kita ${d3PatchLines(d3StatusNative)} in ${d3StatusNative.surface.filesChanged} files versus Drizzle ${d3PatchLines(d3StatusDrizzle)} in ${d3StatusDrizzle.surface.filesChanged} files</td><td>The ORM adds schema metadata, mapping and transaction-aware propagation while raw DDL and database constraints remain necessary.</td></tr>
<tr><td>Add exact relational SKU filter</td><td>native ${d3PatchLines(d3SkuNative)} versus Drizzle ${d3PatchLines(d3SkuDrizzle)}</td><td>Physical surface is nearly identical and the Drizzle implementation still embeds a relational SQL EXISTS fragment.</td></tr>
<tr><td>Apply real stable dependency updates</td><td>${d3UpdateApplicationFiles.join(' / ')} application files for Hono / Valibot / Elysia; only manifests and lockfiles change</td><td>Updates pass for this narrow used API surface, showing that adoption cost and maintenance cost are separate dimensions—not that every application migration is free.</td></tr>
</tbody>
</table></div>
<p class="caption">Patch lines are nonblank added/deleted diff lines in independent patches against the same post-D2 baseline. They measure implementation surface, not human productivity. The paired type-check delta across application-evolution cells is median ${d3TypecheckDeltaMedian >= 0 ? '+' : ''}${d3TypecheckDeltaMedian.toFixed(1)} ms, range ${d3TypecheckDeltaMinimum.toFixed(1)}–${d3TypecheckDeltaMaximum.toFixed(1)} ms; small deltas remain noise-sensitive. Evolved Drizzle closure type-checks are ${d3DrizzleTypecheckRange} ms, scenario-contract medians are ${d3ContractRange} ms, and warm cached update installs are ${d3UpdateInstalls} ms; these are feedback-loop measurements, not throughput or clean-machine installation evidence.</p>
</section>`;

function d4Cell(scale, variant) {
  return validationScaling.cells.find((cell) => cell.scale === scale && cell.variant === variant);
}

const d4Scales = ['small', 'medium', 'large'];
const d4Variants = [
  ['manual', 'Manual'],
  ['typebox', 'TypeBox'],
  ['valibot', 'Valibot'],
];
const d4LargeLines = d4Variants.map(([variant]) => d4Cell('large', variant).surface.nonblankNonCommentLines).join(' / ');
const d4LargeValidRatios = d4Variants.map(([variant]) => d4Cell('large', variant).runtime.validRatioToManual.toFixed(2)).join(' / ');
const d4LargeInvalidRatios = d4Variants.map(([variant]) => d4Cell('large', variant).runtime.invalidRatioToManual.toFixed(2)).join(' / ');
const d4TypeboxLoadRange = `${Math.min(...d4Scales.map((scale) => d4Cell(scale, 'typebox').feedback.moduleLoad.medianPairedDeltaMs)).toFixed(1)}–${Math.max(...d4Scales.map((scale) => d4Cell(scale, 'typebox').feedback.moduleLoad.medianPairedDeltaMs)).toFixed(1)}`;
const d4ValibotLoadRange = `${Math.min(...d4Scales.map((scale) => d4Cell(scale, 'valibot').feedback.moduleLoad.medianPairedDeltaMs)).toFixed(1)}–${Math.max(...d4Scales.map((scale) => d4Cell(scale, 'valibot').feedback.moduleLoad.medianPairedDeltaMs)).toFixed(1)}`;
const d4TypeboxLifecycle = d4Scales.map((scale) => {
  const manual = d4Cell(scale, 'manual');
  const typebox = d4Cell(scale, 'typebox');
  const startupDeltaMs = typebox.feedback.moduleLoad.medianPairedDeltaMs - manual.feedback.moduleLoad.medianPairedDeltaMs;
  const validSavingUs = manual.runtime.valid.medianUs - typebox.runtime.valid.medianUs;
  const invalidPenaltyPerCaseUs = (typebox.runtime.invalid.medianUs - manual.runtime.invalid.medianUs) / manual.runtime.invalidCasesPerIteration;
  const validSavingPerFormUs = validSavingUs / manual.runtime.formsPerIteration;
  return {
    validIterationsToRepayStartup: startupDeltaMs * 1000 / validSavingUs,
    validFormsOffsetByOneInvalidCase: invalidPenaltyPerCaseUs / validSavingPerFormUs,
  };
});
function approximateCount(value) {
  const step = value < 100000 ? 10000 : 100000;
  return (Math.round(value / step) * step).toLocaleString('en-US');
}
const d4TypeboxStartupRepaymentRange = `${approximateCount(Math.min(...d4TypeboxLifecycle.map((entry) => entry.validIterationsToRepayStartup)))}–${approximateCount(Math.max(...d4TypeboxLifecycle.map((entry) => entry.validIterationsToRepayStartup)))}`;
const d4TypeboxInvalidOffsetRange = `${Math.round(Math.min(...d4TypeboxLifecycle.map((entry) => entry.validFormsOffsetByOneInvalidCase)))}–${Math.round(Math.max(...d4TypeboxLifecycle.map((entry) => entry.validFormsOffsetByOneInvalidCase)))}`;
const d4ComparisonTable = `<section>
<h2>D4 validation scaling evidence</h2>
<div class="table-wrap"><table>
<thead><tr><th>Scale</th><th>Manual</th><th>TypeBox</th><th>Valibot</th></tr></thead>
<tbody>
${d4Scales.map((scale) => {
  const manual = d4Cell(scale, 'manual');
  const typebox = d4Cell(scale, 'typebox');
  const valibot = d4Cell(scale, 'valibot');
  return `<tr><td>${scale}</td><td>${manual.surface.nonblankNonCommentLines} lines; valid ${manual.runtime.valid.medianUs.toFixed(2)} µs; invalid ${manual.runtime.invalid.medianUs.toFixed(2)} µs; load +${manual.feedback.moduleLoad.medianPairedDeltaMs.toFixed(1)} ms</td><td>${typebox.surface.nonblankNonCommentLines} lines; valid ${typebox.runtime.valid.medianUs.toFixed(2)} µs (${typebox.runtime.validRatioToManual.toFixed(2)}×); invalid ${typebox.runtime.invalid.medianUs.toFixed(2)} µs (${typebox.runtime.invalidRatioToManual.toFixed(2)}×); load +${typebox.feedback.moduleLoad.medianPairedDeltaMs.toFixed(1)} ms</td><td>${valibot.surface.nonblankNonCommentLines} lines; valid ${valibot.runtime.valid.medianUs.toFixed(2)} µs (${valibot.runtime.validRatioToManual.toFixed(2)}×); invalid ${valibot.runtime.invalid.medianUs.toFixed(2)} µs (${valibot.runtime.invalidRatioToManual.toFixed(2)}×); load +${valibot.feedback.moduleLoad.medianPairedDeltaMs.toFixed(1)} ms</td></tr>`;
}).join('')}
</tbody>
</table></div>
<p class="caption">D4 uses normalized JSON-shaped candidates and exact ordered diagnostics, including row-count precedence. One runtime iteration validates every valid form or invalid case at that scale. Runtime series execute each of the six variant permutations ten times; module-load deltas are paired against a bare Bun control. Manual and TypeBox preserve the valid input object reference, while Valibot materializes a fresh output graph. Block distributions include allocation/GC and machine-noise outliers; medians are not capacity measurements. These are controlled validation-boundary microbenchmarks, not application throughput or mixed form/JSON normalization evidence.</p>
</section>`;

const dleTextSurface = developmentLoop.scenarios['text-output'].changeSurface;
const dleDistribution = developmentLoop.scenarios.base.distribution;

function renderingStrategy(runtime, key) {
  return rendering.runtimes[runtime].strategies[key];
}

function renderingRatio(runtime, workload) {
  return renderingStrategy(runtime, `${workload}/array-flat-escaped`).medianMsPerDocument
    / renderingStrategy(runtime, `${workload}/array-flat-trusted-control`).medianMsPerDocument;
}

const renderingRuntimes = Object.keys(rendering.runtimes);
const plainEscapingRatios = renderingRuntimes.map((runtime) => renderingRatio(runtime, 'plain'));
const heavyEscapingRatios = renderingRuntimes.map((runtime) => renderingRatio(runtime, 'escape-heavy'));
const streamFirstByteMicroseconds = renderingRuntimes.flatMap((runtime) => [
  renderingStrategy(runtime, 'plain/generator-stream-escaped').firstByte.microsecondsPerDocument,
  renderingStrategy(runtime, 'escape-heavy/generator-stream-escaped').firstByte.microsecondsPerDocument,
]);
const nodePlainStream = renderingStrategy('node', 'plain/generator-stream-escaped');

const repository = 'https://github.com/lekoala/heavy-world-js';
const phpLaboratory = 'https://lekoala.github.io/heavy-world-experiment/';

const navItems = [
  { label: 'Overview', href: 'overview.html' },
  { label: 'Methodology', href: 'methodology.html' },
  { label: 'Findings', href: 'findings.html' },
  { label: 'Reproduce', href: 'reproduction.html' },
  { label: 'GitHub', href: 'https://github.com/lekoala/heavy-world-js', external: true },
];

function navLinks(prefix = '') {
  return navItems.map((item) => `<a href="${item.external ? item.href : `${prefix}${item.href}`}">${item.label}</a>`).join('\n      ');
}

function docsTopbar(brandHref, prefix = '') {
  return `<div class="topbar">
    <a class="brand" href="${brandHref}">HEAVY WORLD / JS</a>
    <nav aria-label="Public research navigation">
      ${navLinks(prefix)}
    </nav>
  </div>`;
}

function pageShell(title, description, body, relativeRoot = '.') {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="stylesheet" href="${relativeRoot}/assets/site.css">
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
}

function researchCard(number, title, question, status, statusClass, href) {
  return `<div class="card">
<span class="status ${statusClass}">${escapeHtml(status)}</span>
<h3><a href="${href}">${escapeHtml(title)}</a></h3>
<p>${escapeHtml(question)}</p>
<div class="meta">${number} · <a href="${href}">Research page</a></div>
</div>`;
}

const experimentLinks = {
  aot: `${repository}/blob/main/experiments/aot-runtime-shift/README.md`,
  transfer: `${repository}/blob/main/experiments/runtime-shift-transfer/README.md`,
  validation: `${repository}/blob/main/experiments/type-validation-economics/README.md`,
  provisioning: `${repository}/blob/main/experiments/compiler-provisioning-tax/README.md`,
  rendering: `${repository}/blob/main/experiments/rendering-economics/README.md`,
  tooling: `${repository}/blob/main/experiments/developer-tooling-economics/README.md`,
  toolingDt3: `${repository}/blob/main/experiments/developer-tooling-economics/dt3-aot-oriented-design.md`,
  toolingDt3Factorial: `${repository}/blob/main/experiments/developer-tooling-economics/dt3-factorial-follow-up.md`,
  developmentLoop: `${repository}/blob/main/experiments/development-loop-economics/README.md`,
  decisionWorkload: `${repository}/blob/main/experiments/decision-workload/README.md`,
  decisionWorkloadD2: `${repository}/blob/main/experiments/decision-workload/d2-marginal-dependency-economics.md`,
  decisionWorkloadD3: `${repository}/blob/main/experiments/decision-workload/d3-evolution-economics.md`,
  decisionWorkloadD4: `${repository}/blob/main/experiments/decision-workload/d4-validation-scaling-economics.md`,
};

function observationCard(number, title, maturity, statusClass, observation, evidence, limit, href) {
  return `<div class="card observation">
<span class="status ${statusClass}">${escapeHtml(maturity)}</span>
<h3>${escapeHtml(title)}</h3>
<p>${escapeHtml(observation)}</p>
<p class="support"><strong>Evidence:</strong> ${escapeHtml(evidence)}</p>
<p class="limit"><strong>Limit:</strong> ${escapeHtml(limit)}</p>
<div class="meta">${number} · <a href="${href}">Inspect the supporting research</a></div>
</div>`;
}

function programmeCard(number, title, subjects, maturity, statusClass, links, note) {
  const linkHtml = links.map((link) => `<a href="${link.href}">${escapeHtml(link.label)}</a>`).join(' · ');
  return `<div class="card programme">
<span class="status ${statusClass}">${escapeHtml(maturity)}</span>
<h3>${escapeHtml(title)}</h3>
<p class="subjects">${escapeHtml(subjects)}</p>
<p>${escapeHtml(note)}</p>
<div class="meta">${number} · ${linkHtml}</div>
</div>`;
}

const indexBody = `<section class="hero">
<div class="hero-inner">
  ${docsTopbar('./')}
  <div class="eyebrow">An empirical JavaScript research laboratory</div>
  <h1>The economics of JavaScript software architecture.</h1>
  <p class="subtitle">Empirical research into the costs of execution, representation, guarantees, development and distribution.</p>
  <p class="hero-note">Software is more than its execution time. Heavy World JS measures where work is performed, how often it repeats, what it guarantees and what it costs to change or distribute.</p>
</div>
</section>

<section>
<div class="section-heading">
<h2>What we have learned</h2>
<p>Cross-cutting observations supported by the existing experiments. They are not universal laws; every card links back to its concrete evidence and validity perimeter.</p>
</div>
<div class="grid">
${observationCard('01', 'Costs move across lifecycle phases', 'Synthesis · Mixed support', 'measured', 'Runtime savings can introduce preparation, provisioning and distribution costs. Earlier work pays only when it is reused often enough.', `Bun JIT → AOT cold first response is ${aotCold['bun-jit-bundle'].firstResponseMs.median.toFixed(1)} → ${aotCold['bun-aot'].firstResponseMs.median.toFixed(1)} ms in the isolated workload; ArkType first valid validation is ${median(arkRuntimeFirst).toFixed(2)} ms in the runtime-compiled bundle cell versus ${median(arkPrecompiledAotFirst).toFixed(3)} ms in the precompiled-validator Bun AOT cell; rebuilding Bun AOT in every edit makes it the slowest measured development-loop lane at ${ms(developmentLoopAggregate('combinedLoop', 'typescript-aot', 'wallMs'))}.`, 'Small controlled workloads; no universal break-even point is established.', 'findings.html#costs-move-across-lifecycle-phases')}
${observationCard('02', 'Representation matters', 'Synthesis · Controlled support', 'measured', 'Data layout can matter more than compiler-guided rewrites, especially for memory.', `In the DT3 factorial study, byte-oriented representation has a median max-RSS effect ${mib(Math.abs(aotRepresentationEffectRssKiB) * 1024).toFixed(1)} MiB lower at corpus-x4, lower in ${aotRepresentationEffectRssNegativeCount}/${dt3FactorialAotRepetitionCount} Bun AOT repetitions.`, 'One dependency-free analyzer and corpus; the robust effect is memory, not a stable wall-time win.', 'findings.html#representation-matters')}
${observationCard('03', 'Guarantees are not free', 'Synthesis · Controlled support', 'measured', 'Validation, escaping and equivalence checking are workload, not annotation overhead that disappears automatically.', `Structural hashing used only to verify analyzer equivalence accounts for ${(Math.min(...hashDiagnosticShares) * 100).toFixed(0)}–${(Math.max(...hashDiagnosticShares) * 100).toFixed(0)}% of measured Bun wall time in the DT3 diagnostic; in D1, canonical validation diagnostics require application-owned adaptation even when schema validation is integrated; validator verdicts can hide different object identity and mutation guarantees.`, 'The cost depends on the exact guarantee; TypeScript types, runtime validators and output-equivalence hashes are not interchangeable.', 'findings.html#guarantees-are-not-free')}
${observationCard('04', 'Distribution is part of the design', 'Synthesis · Mixed support', 'active', 'A tool that is fast to execute is not necessarily cheap to provision, compile, install or distribute.', `The Typia/ttsc cold probe records ${gib(goBuildBytes).toFixed(2)} GiB of intermediate Go cache versus a ${mib(pluginBytes).toFixed(1)} MiB reusable transformer; in the analyzer lifecycle, the self-contained Bun AOT executable is ${mib(dleDistribution.typeScriptAotExecutableBytes).toFixed(1)} MiB versus ${mib(dleDistribution.rustExecutableBytes).toFixed(2)} MiB for Rust.`, 'Linux x86_64, logical bytes and pinned toolchains; supply-chain-safe artifact distribution remains open.', 'findings.html#distribution-is-part-of-the-design')}
${observationCard('05', 'Development and production have different optima', 'Synthesis · Feasibility support', 'active', 'The fastest feedback loop and the fastest execution lane can be different architectural choices.', `In the small analyzer evolution probe, the TypeScript JIT combined edit-check-test median is ${ms(developmentLoopAggregate('combinedLoop', 'typescript-jit', 'wallMs'))} versus ${ms(developmentLoopAggregate('combinedLoop', 'rust-release', 'wallMs'))} for Rust, while the runtime-only contract is ${ms(developmentLoopAggregate('contract', 'rust-release', 'wallMs'))} for Rust versus ${ms(developmentLoopAggregate('contract', 'typescript-jit', 'wallMs'))} for TypeScript JIT.`, 'One warm dependency-free single-file analyzer; no watch mode, cargo graph or human productivity measurement.', 'findings.html#development-and-production-have-different-optima')}
${observationCard('06', 'Compiler guidance is not a performance budget', 'Synthesis · Controlled negative evidence', 'measured', 'A compiler diagnostic can reveal specialization opportunities without proving that removing it improves measured performance.', 'In the DT3 factorial follow-up, the compiler-guided hash has no stable cross-runtime wall-time win even though byte representation robustly improves memory.', 'Specific to Bun 1.5, this analyzer and these inputs; it is evidence about evidence quality, not a general claim that compiler diagnostics are useless.', 'findings.html#compiler-guidance-is-not-a-performance-budget')}
${observationCard('07', 'Dependencies have adoption boundaries', 'Synthesis · Controlled application-shaped support', 'measured', 'A dedicated dependency is not automatically profitable at small fixed application scale; exact guarantees, boundary size and evolution shape determine whether its abstraction cost is repaid.', `In D2, isolated substitutions change boundary-owned code lines by ${d2BoundaryLineSummary} for routing/validation/rendering/persistence while introducing ${d2DependencySizeSummary} of logical dependency closure. In D3, transactional status history is ${d3PatchLines(d3StatusNative)} in native/Kita versus ${d3PatchLines(d3StatusDrizzle)} in Drizzle. In D4 validation scaling, large-scale implementation surface is ${d4LargeLines} lines while valid/invalid runtime ratios diverge for manual, TypeBox and Valibot.`, 'One small application workload plus a normalized validation-only scaling catalog; the experiment does not measure routing/rendering/persistence scaling, cumulative evolution, composed dependency interaction or human productivity.', 'findings.html#dependencies-have-adoption-boundaries')}
</div>
</section>

<section>
<h2>Research programmes</h2>
<div class="grid">
${programmeCard('01', 'Runtime Economics', 'JIT, AOT, Node.js, Bun, Hono and Elysia', 'Controlled + transfer evidence', 'transfer', [
  { label: 'AOT Runtime Shift', href: 'research/aot-runtime-shift.html' },
  { label: 'Runtime Shift Transfer', href: 'research/runtime-shift-transfer.html' },
], 'Measures where execution work moves under packaging and runtime substitution, and whether the effect survives small equivalent framework boundaries.')}
${programmeCard('02', 'Type & Validation Economics', 'TypeBox, Zod, Valibot, ArkType, Typia and TypeScript controls', 'Controlled evidence + feasibility probe', 'measured', [
  { label: 'Validation lifecycle', href: 'research/type-validation-economics.html' },
  { label: 'Compiler provisioning', href: 'research/compiler-provisioning-tax.html' },
], 'Separates semantic guarantees, schema preparation, first use, repeated validation and the cost of provisioning validator-generating toolchains.')}
${programmeCard('03', 'Rendering Economics', 'HTML composition, escaping, materialization and streaming under Node.js and Bun', 'Controlled evidence', 'measured', [
  { label: 'Rendering research', href: 'research/rendering-economics.html' },
], 'Separates representation work from delivery lifecycle without designing a framework rendering API.')}
${programmeCard('04', 'Developer Tooling Economics', 'Stylelint, Biome, TypeScript, Rust, Bun JIT and Bun AOT', 'Controlled evidence', 'measured', [
  { label: 'Tooling research', href: 'research/developer-tooling-economics.html' },
], 'Consolidates DT1, DT3 and the factorial follow-up around runtime substitution, implementation representation and native architecture.')}
${programmeCard('05', 'Development Loop Economics', 'Checking, compiling, testing, patching and distribution in TypeScript/Bun and Rust', 'Feasibility', 'active', [
  { label: 'Development-loop research', href: 'research/development-loop-economics.html' },
], 'Measures small functional evolutions of equivalent analyzers without claiming human productivity evidence.')}
${programmeCard('06', 'Dependency & Architecture Economics', 'Decision workload, application architecture, persistence evolution, dependency maintenance and validation scaling', 'Controlled evidence · Application-shaped contract', 'measured', [
  { label: 'Dependency economics research', href: 'research/dependency-economics.html' },
  { label: 'D1 framework composition report', href: `${repository}/blob/main/experiments/decision-workload/README.md` },
  { label: 'D2 marginal dependency report', href: `${repository}/blob/main/experiments/decision-workload/d2-marginal-dependency-economics.md` },
  { label: 'D3 evolution economics report', href: `${repository}/blob/main/experiments/decision-workload/d3-evolution-economics.md` },
  { label: 'D4 validation scaling report', href: `${repository}/blob/main/experiments/decision-workload/d4-validation-scaling-economics.md` },
], 'Compares framework composition, isolated marginal dependencies, controlled application evolutions and validation scaling; routing, rendering and persistence scaling plus composed dependency interaction remain open research questions.')}
</div>
</section>

<section>
<h2>Evidence maturity</h2>
<div class="levels">
  <div class="level"><strong>Feasibility</strong><span>The protocol is executable and produces observations, but causal isolation or repetition is still limited.</span></div>
  <div class="level"><strong>Controlled evidence</strong><span>The main variables are isolated under an explicit correctness contract inside a narrow perimeter.</span></div>
  <div class="level"><strong>Transfer evidence</strong><span>The result is confronted with representative runtime or framework boundaries, still short of a real application.</span></div>
  <div class="level"><strong>Application evidence</strong><span>The result remains decision-relevant in a realistic application shape.</span></div>
</div>
<p class="caption">A negative result can be mature. A spectacular number can remain exploratory. Read <a href="methodology.html">the methodology</a> before transferring any conclusion.</p>
</section>

<section>
<h2>Research principles</h2>
<div class="grid">
<div class="card">
<h3>Equivalent contracts before comparison</h3>
<p>Externally visible behavior must be equivalent, or differences must be explicit controls. Performance is never compared before the correctness contract is stated.</p>
</div>
<div class="card">
<h3>Evidence over advocacy</h3>
<p>Heavy World JS is independent research. It is not intended to drive the development of kaly-js or any other framework, and an existing framework can be the correct answer.</p>
</div>
<div class="card">
<h3>Negative results count</h3>
<p>Inconclusive interactions, failed bytecode admission, unstable compiler-guided optimization and missing transfer are preserved as evidence rather than hidden.</p>
</div>
<div class="card">
<h3>Artifacts remain inspectable</h3>
<p>Public pages are generated from committed artifacts; detailed reports link raw JSON, exact versions, commands and validity perimeters.</p>
</div>
</div>
<p><strong>Shared question with the PHP laboratory:</strong> where, when, how often and under which guarantees should work be performed? <a href="${phpLaboratory}">Visit Heavy World Experiment ↗</a></p>
</section>

<footer>
<p>Independent research · Reproducible evidence · No framework advocacy</p>
<p><a href="overview.html">Overview</a> · <a href="findings.html">Findings</a> · <a href="methodology.html">Methodology</a> · <a href="reproduction.html">Reproduce</a> · <a href="${repository}">GitHub repository ↗</a></p>
</footer>`;

function researchPage({ title, subtitle = '', subjectHtml = '', motivationTitle = '', motivationHtml = '', question, hypothesis, design, correctness, status, statusClass, evidence, findings, perimeter, counterexamples, report, artifact, artifacts, reproduction, next, afterEvidence = '' }) {
  const evidenceHtml = evidence.map((item) => `<div class="evidence"><strong>${escapeHtml(item.value)}</strong><span>${escapeHtml(item.label)}</span></div>`).join('\n');
  const list = (items) => `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;
  const artifactLinks = (artifacts ?? [{ label: 'Raw artifact', href: artifact }]).map((item) => `<a href="${item.href}">${item.label} ↗</a>`).join(' · ');
  return pageShell(`${title} — Heavy World JS`, question, `<section class="research-hero">
${docsTopbar('../index.html', '../')}
<span class="status ${statusClass}">${escapeHtml(status)}</span>
<h1>${escapeHtml(title)}</h1>
${subtitle ? `<p class="subjectline">${escapeHtml(subtitle)}</p>` : ''}
<p>${escapeHtml(question)}</p>
</section>

${subjectHtml ? `<section>
<h2>Concrete subject</h2>
${subjectHtml}
</section>` : ''}

${motivationHtml ? `<section>
<h2>${escapeHtml(motivationTitle || 'Why this subject?')}</h2>
${motivationHtml}
</section>` : ''}

<section>
<h2>Research question</h2>
<p>${escapeHtml(question)}</p>
</section>

<section>
<h2>Hypothesis</h2>
<p>${escapeHtml(hypothesis)}</p>
</section>

<section>
<h2>Experimental design</h2>
<p>${escapeHtml(design)}</p>
</section>

<section>
<h2>Correctness contract</h2>
<p>${escapeHtml(correctness)}</p>
</section>

<section>
<h2>Evidence</h2>
<div class="evidence-grid">
${evidenceHtml}
</div>
<p class="caption">Measurements are local evidence inside the stated protocol. Follow the artifact link for exact versions, samples and raw values.</p>
</section>
${afterEvidence}

<section>
<h2>Findings</h2>
${list(findings.map(escapeHtml))}
</section>

<section>
<h2>Validity perimeter</h2>
${list(perimeter.map(escapeHtml))}
</section>

<section>
<h2>Counterexamples and negative controls</h2>
${list(counterexamples.map(escapeHtml))}
</section>

<section>
<h2>Reproduction</h2>
<p><code>${escapeHtml(reproduction)}</code></p>
<p><a href="${report}">Experiment report ↗</a> · ${artifactLinks} · <a href="../index.html">All research pages</a></p>
</section>

<section>
<h2>Next questions</h2>
${list(next.map(escapeHtml))}
</section>`, '..');
}

const compilerVisual = `<section>
<h2>Go compilation cache vs reusable transformer</h2>
<div class="big-visual">
<p class="muted">Single cold observation, in logical bytes.</p>
<div class="compare">
  <div>Go compilation cache<strong>${gib(goBuildBytes).toFixed(2)} GiB</strong><span>Intermediate artifacts produced while building the native Typia transformer.</span></div>
  <div>ttsc-typia executable<strong>${mib(pluginBytes).toFixed(1)} MiB</strong><span>The resulting reusable native transformer.</span></div>
</div>
<div class="sizebar" role="img" aria-label="The intermediate cache is about ${cacheRatio.toFixed(0)} times larger than the executable"><div class="executable"></div></div>
<div class="legend"><span><i class="cache"></i>Intermediate cache</span><span><i class="exe"></i>Executable</span></div>
<div class="ratio">${cacheRatio.toFixed(0)}×</div>
<p>The intermediate cache represents about ${cacheRatio.toFixed(0)} times the size of the produced executable.</p>
<p class="muted">A size comparison, not a measure of recoverable disk space and not a conclusion about Typia's runtime performance.</p>
<p><a href="${experimentLinks.provisioning}">Inspect the experiment report ↗</a></p>
</div>
</section>`;

function jekyllLayout() {
  const nav = navItems.map((item) => item.external
    ? `<a href="${item.href}">${item.label}</a>`
    : `<a href="{{ '/${item.href}' | relative_url }}">${item.label}</a>`).join('\n      ');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{% if page.title and page.title != "" %}{{ page.title }} · {% endif %}Heavy World JS</title>
<meta name="description" content="Empirical research into the economics of JavaScript software architecture.">
<link rel="stylesheet" href="{{ '/assets/site.css' | relative_url }}">
</head>
<body>
<header class="doc-header">
  <div class="doc-header-inner">
    <a class="brand" href="{{ '/' | relative_url }}">HEAVY WORLD / JS</a>
    <nav class="site-nav" aria-label="Documentation">
      ${nav}
    </nav>
  </div>
</header>
<main class="document">
{{ content }}
</main>
<footer class="site-footer document">
  <p>Heavy World JS preserves measured facts, validity perimeters, negative controls and reproduction evidence. Independent research; no framework advocacy.</p>
</footer>
</body>
</html>
`;
}

const files = new Map();
files.set('docs/_layouts/default.html', jekyllLayout());
files.set('docs/index.html', pageShell('Heavy World JS — The economics of JavaScript software architecture', 'Empirical research into the costs of execution, representation, guarantees, development and distribution.', indexBody));

files.set('docs/research/aot-runtime-shift.html', researchPage({
  title: 'AOT Runtime Shift',
  subtitle: 'A case study of Node.js 24, Bun 1.5 bundles and Bun standalone executables',
  subjectHtml: '<p>The experiment compares a shared application bundle under <a href="https://nodejs.org/">Node.js</a> and <a href="https://bun.com/">Bun</a> with a Bun-compiled standalone executable. It does not measure TypeScript or application frameworks in general.</p>',
  hypothesis: 'Moving application code into a Bun-compiled executable shifts part of module loading and preparation away from process startup, without necessarily improving steady-state execution.',
  design: 'Run the same typed, dynamic and normalized workloads through a shared bundle in Node.js, Bun JIT and a Bun-compiled executable; measure cold CLI and HTTP startup separately from warm throughput.',
  correctness: 'Canonical stdout or HTTP response bytes must be byte-identical across cells before timings are compared; dynamic and normalized controls prevent treating one favorable workload as universal.',
  question: 'Where does execution work move when Bun compiles the application ahead of time?',
  status: 'Controlled evidence · Isolation',
  statusClass: 'measured',
  evidence: [
    { value: ms(aotCold['node-bundle'].firstResponseMs.median), label: 'Node bundle cold first response, median' },
    { value: ms(aotCold['bun-jit-bundle'].firstResponseMs.median), label: 'Bun JIT cold first response, median' },
    { value: ms(aotCold['bun-aot'].firstResponseMs.median), label: 'Bun AOT cold first response, median' },
  ],
  findings: [
    'AOT compilation really moves work out of process startup in the small isolated workload.',
    'Warm throughput is a separate question; startup improvement does not prove steady-state superiority.',
    'The normalized-copy direction does not pay for itself in the measured single-pass aggregation shape.',
  ],
  perimeter: [
    'Small synthetic CLI and HTTP workloads on one Linux x86_64 machine.',
    'Node.js v24.11.1 and Bun 1.5.0 with a shared bundle and canonical-output controls.',
    'No framework server, real application module graph, Bun.serve comparison or production deployment shape.',
  ],
  counterexamples: [
    'Dynamic and normalized workload shapes do not share the same cost ranking as the typed workload.',
    'The compiled artifact is large relative to the tiny source workload, so startup savings must be weighed against build and distribution costs.',
  ],
  report: experimentLinks.aot,
  artifact: `${repository}/blob/main/benchmarks/results/aot-probe.json`,
  reproduction: 'make bench-aot',
  next: [
    'Separate direct TypeScript execution, bundling and AOT compilation in native HTTP execution.',
    'Measure repeated downstream consumption before claiming amortization of normalization work.',
  ],
}));

files.set('docs/research/runtime-shift-transfer.html', researchPage({
  title: 'Runtime Shift Transfer',
  subtitle: 'A case study of Bun.serve, Hono and Elysia under direct, bundled and AOT execution',
  subjectHtml: '<p>The experiment compares equivalent endpoints implemented with native <a href="https://bun.com/docs/runtime/http/server">Bun.serve</a>, <a href="https://hono.dev/">Hono</a> and <a href="https://elysiajs.com/">Elysia</a>. The transfer target is framework dispatch and packaging, not the full feature surface of those frameworks.</p>',
  hypothesis: 'The startup movement survives representative framework boundaries, while framework-specific initialization and warm execution may weaken or reverse the effect.',
  design: 'Implement the same intentionally small HTTP contract in native Bun, Hono and Elysia, then compare direct TypeScript, bundled and AOT execution under pinned dependency versions.',
  correctness: 'Equivalent route responses must be byte-identical and non-200 responses rejected; framework-specific features and additional optimizations remain outside the compared contract.',
  question: 'Does the startup effect survive equivalent native Bun, Hono and Elysia applications?',
  status: 'Transfer evidence · Frameworks',
  statusClass: 'transfer',
  evidence: [
    { value: ms(transferCold['native-bun-aot'].firstResponseMs.median), label: 'Native Bun AOT cold first response' },
    { value: ms(transferCold['hono-aot'].firstResponseMs.median), label: 'Hono AOT cold first response' },
    { value: ms(transferCold['elysia-aot'].firstResponseMs.median), label: 'Elysia AOT cold first response' },
  ],
  findings: [
    'The startup transfer survives framework boundaries in the measured equivalent contract.',
    'Warm throughput does not have a universal AOT winner across the measured endpoints and frameworks.',
    'The evidence does not justify a new router or framework abstraction; existing frameworks can already be adequate.',
  ],
  perimeter: [
    'Two intentionally small endpoints with equivalent behavior under native Bun, Hono and Elysia.',
    'Bun direct TypeScript, bundle and AOT build modes are compared; Node framework adapters are outside the perimeter.',
    'No real application dependency graph, rendering workload, database or deployment packaging.',
  ],
  counterexamples: [
    'Direct TypeScript execution can be competitive at startup for some framework shapes even before bundling.',
    'Warm empty-endpoint and summary-endpoint measurements answer different cost questions and must not be merged into one winner.',
  ],
  report: experimentLinks.transfer,
  artifact: `${repository}/blob/main/benchmarks/results/transfer-probe.json`,
  reproduction: 'make bench-transfer',
  next: [
    'Real application transfer with compose-panel as one candidate rather than a privileged target.',
    'More explicit separation of framework initialization, route compilation and application module loading.',
  ],
}));

files.set('docs/research/type-validation-economics.html', researchPage({
  title: 'Type & Validation Economics',
  subtitle: 'A case study of TypeBox, Zod, Valibot, ArkType and Typia validation lifecycles',
  subjectHtml: '<p>The experiment compares <a href="https://github.com/sinclairzx81/typebox">TypeBox</a>, <a href="https://zod.dev/">Zod</a>, <a href="https://valibot.dev/">Valibot</a>, <a href="https://arktype.io/">ArkType</a> and <a href="https://typia.io/">Typia</a> against one explicit order-payload contract. TypeScript annotations remain a deliberately unsafe control, not evidence of runtime validation.</p>',
  hypothesis: 'Runtime validation cost depends on where schema preparation, first use and repeated validation happen, and semantic guarantees differ even when acceptance verdicts appear similar.',
  design: 'First compare validators against one shared positive/negative corpus, then measure preparation, cold process startup, first valid/invalid validation and warm repeated validation across build modes.',
  correctness: 'Validators are compared through declared target verdicts, returned-value behavior, object identity and mutation observations; TypeScript is retained only as a deliberately unsafe control.',
  question: 'What do runtime guarantees cost across their validation lifecycle?',
  status: 'Controlled evidence · Validation',
  statusClass: 'measured',
  evidence: [
    { value: validatorAgreements['typescript-control'], label: 'TypeScript unsafe control agreement with target verdicts' },
    { value: `${median(arkRuntimeFirst).toFixed(2)} ms`, label: 'ArkType runtime first valid validation, bundle median' },
    { value: `${median(arkPrecompiledAotFirst).toFixed(3)} ms`, label: 'ArkType precompiled first valid validation, AOT median' },
  ],
  findings: [
    'TypeScript annotations are compile-time evidence, not runtime guarantees.',
    'Similar acceptance verdicts can hide different returned-object identity, copying and mutation guarantees.',
    'Validator precompilation, application bundling and application AOT are distinct movements of work.',
    'Runtime compilation can amortize over repeated validations, but the current evidence does not establish a universal break-even point.',
  ],
  perimeter: [
    'Thirty-two shared contract cases and one deliberately small validation workload.',
    'Exact dependency versions are part of the evidence; validator behavior may evolve.',
    'JSON-domain inputs and JavaScript object-domain inputs are explicitly distinguished.',
  ],
  counterexamples: [
    'TypeBox diverges on present undefined optional properties in the JavaScript object domain.',
    'Zod diverges on the astral/UTF-16 length boundary.',
    'Object-identity preservation differs even when acceptance verdicts are close.',
  ],
  report: experimentLinks.validation,
  artifacts: [
    { label: 'T1 raw artifact', href: `${repository}/blob/main/benchmarks/results/type-validation-t1.json` },
    { label: 'Lifecycle raw artifact', href: `${repository}/blob/main/benchmarks/results/type-validation-lifecycle.json` },
  ],
  reproduction: 'make bench-type-validation-t1 && make bench-type-validation-t2',
  next: [
    'Measure repeated downstream consumption under explicitly comparable downstream guarantees.',
    'Separate wrong-runtime-type fallback from explicit validation failure in a dedicated probe.',
  ],
}));

files.set('docs/research/compiler-provisioning-tax.html', researchPage({
  title: 'Compiler Provisioning Tax',
  subtitle: 'A case study of Typia, ttsc and TypeScript-Go',
  subjectHtml: '<p><a href="https://typia.io/">Typia</a> generates runtime validators directly from TypeScript types. In the native toolchain studied here, this requires a transformer executable built through <a href="https://ttsc.dev/">ttsc</a> with Go and linked against substantial parts of <a href="https://github.com/microsoft/typescript-go">TypeScript-Go</a>.</p><p>This experiment investigates the cost of provisioning that transformer, rather than the runtime performance of the validators it generates.</p>',
  motivationTitle: 'Why Typia?',
  motivationHtml: '<p>Typia is architecturally interesting because it avoids maintaining TypeScript types and runtime validation schemas as two separate sources of truth. That benefit is precisely why its toolchain provisioning cost deserves measurement: the API simplicity does not by itself reveal the cost of manufacturing the transformer.</p>',
  hypothesis: 'Most of the measured multi-gibibyte cache is intermediate compiler construction state rather than a recurring validator artifact, so cache admission may replace repeated local compiler builds.',
  design: 'Create isolated package, module and build caches for a truly cold provisioning observation, then transplant exactly keyed plugin artifacts into fresh projects and measure first/subsequent validator generation.',
  correctness: 'The plugin cache key and generated validator must be identical, no Go build cache may be repopulated, and the empty-cache offline Bun negative control must fail rather than silently using the host cache.',
  question: 'What does it cost to manufacture the transformer before it can generate application validators?',
  status: 'Feasibility · Provisioning',
  statusClass: 'active',
  evidence: [
    { value: `${(cold.endToEndWallMs / 1000).toFixed(1)} s`, label: 'single-shot cold provisioning end-to-end' },
    { value: `${gib(goBuildBytes).toFixed(2)} GiB`, label: 'intermediate Go build cache, logical bytes' },
    { value: `${mib(pluginBytes).toFixed(1)} MiB`, label: 'reusable transformer executable, logical bytes' },
  ],
  findings: [
    'The multi-gibibyte cost is primarily construction residue/acceleration state, not a required runtime artifact.',
    'A correctly keyed plugin executable can be admitted in fresh project clones without repopulating the Go build cache in the measured environment.',
    'The architectural question becomes distribution, versioning and trust rather than repeated local compilation.',
    'The bundled Go SDK contributes 150.7 MiB of logical dependency payload even though no system Go installation is required.',
  ],
  perimeter: [
    'One Linux x86_64 machine, Typia 15.5.0, ttsc 0.38.5, TypeScript 7.0.2 and Bun 1.5.0.',
    'The cold measurement is single-shot and network-dependent; logical bytes are not compressed network-transfer bytes.',
    'Cache transplantation demonstrates local admission feasibility only.',
  ],
  counterexamples: [
    'Plugin reuse does not remove first-use loader/cache work; first compile invocations still cost seconds in the small project.',
    'A bare copied executable is not a supply-chain-safe distribution design.',
    'Cross-platform, forward-compatible and officially supported artifact distribution remain unproven.',
  ],
  report: experimentLinks.provisioning,
  artifact: `${repository}/blob/main/benchmarks/results/compiler-provisioning-tax.json`,
  reproduction: 'make bench-compiler-provisioning',
  afterEvidence: compilerVisual,
  next: [
    'Investigate versioned, authenticated distribution of transformer artifacts.',
    'Measure incremental regeneration in larger application graphs and multi-file projects.',
  ],
}));

files.set('docs/research/rendering-economics.html', researchPage({
  title: 'Rendering Economics',
  subtitle: 'A case study of string, array, tagged-template and generator rendering under Node.js and Bun',
  subjectHtml: '<p>The experiment compares hand-written composition strategies under <a href="https://nodejs.org/">Node.js</a> and <a href="https://bun.com/">Bun</a>. It studies rendering mechanics only; it is not a benchmark of a framework template engine.</p>',
  hypothesis: 'Composition shape, escaping guarantees, materialization strategy and streaming lifecycle have separable costs; streaming is expected to trade lifecycle and first-chunk availability rather than universally improve throughput.',
  design: 'Compare byte-identical escaped rendering strategies under Node.js and Bun across plain and replacement-heavy ASCII-only documents, with a deliberately insecure trusted control and batched producer-side first-byte measurements.',
  correctness: 'Escaped strategies must produce byte-identical canonical HTML for the same workload; the trusted control is allowed to diverge precisely because it omits the escaping guarantee and exposes raw script-shaped input.',
  question: 'Where should representation work happen: composition, escaping, materialization or streaming?',
  status: 'Controlled evidence · Rendering',
  statusClass: 'measured',
  evidence: [
    { value: `${Math.min(...plainEscapingRatios).toFixed(2)}–${Math.max(...plainEscapingRatios).toFixed(2)}×`, label: 'plain escaped array cost vs insecure trusted control' },
    { value: `${Math.min(...heavyEscapingRatios).toFixed(2)}–${Math.max(...heavyEscapingRatios).toFixed(2)}×`, label: 'escape-heavy array cost vs smaller insecure control' },
    { value: `${Math.min(...streamFirstByteMicroseconds).toFixed(2)}–${Math.max(...streamFirstByteMicroseconds).toFixed(2)} µs`, label: 'producer-side first chunk availability across runtimes/workloads' },
  ],
  findings: [
    'Escaping cost is strongly input-shaped and can dominate composition shape in replacement-heavy input.',
    'Incremental concatenation is not a naive baseline that arrays always beat; it is the fastest escaped materialized plain-input strategy in both measured runtimes.',
    'Full generator streaming is approximately throughput parity, while first-chunk availability is materially lower because only the first chunk must be produced.',
    'Runtime transfer is behavioral rather than ranking-preserving; allocation and GC tails remain visible.',
  ],
  perimeter: [
    'Artificial ASCII-only 80-item documents consumed in memory under Node.js v24.11.1 and Bun 1.5.0.',
    'No socket, HTTP server, backpressure, write batching, UTF-8 output encoding, framework renderer or real application template graph.',
    'One tagged-template implementation is measured as a composition fixture, not as a proposed rendering API.',
  ],
  counterexamples: [
    'The trusted control is smaller and insecure in replacement-heavy input, so its speed cannot be compared as semantically equivalent rendering.',
    'Producer-side first-byte evidence is not HTTP time-to-first-byte, streaming throughput, memory superiority or framework transfer evidence.',
    'Some distributions are bimodal or tail-sensitive, so medians must not be read as universal strategy rankings.',
  ],
  report: experimentLinks.rendering,
  artifact: `${repository}/blob/main/benchmarks/results/rendering-economics.json`,
  reproduction: 'make bench-rendering',
  next: [
    'Measure socket/write batching and backpressure separately before claiming HTTP time-to-first-byte transfer.',
    'Test representative framework rendering only if this fundamental lifecycle effect justifies that transfer target.',
  ],
}));

files.set('docs/research/developer-tooling-economics.html', researchPage({
  title: 'Developer Tooling Economics',
  subtitle: 'A case study of Stylelint, Biome, Bun JIT/AOT and a same-algorithm Rust CSS analyzer',
  subjectHtml: '<p>DT1 compares the unmodified <a href="https://stylelint.io/">Stylelint</a> CLI under Node.js, Bun JIT and Bun AOT with the native <a href="https://biomejs.dev/">Biome</a> binary on a mapped rule subset. DT3 then isolates implementation design with a small hand-written CSS structural analyzer in JavaScript, TypeScript and Rust. A DT3 factorial follow-up then separates byte representation from compiler-guided hash specialization.</p>',
  motivationTitle: 'Why developer tools?',
  motivationHtml: '<p>Developer tools are latency-sensitive and repeatedly invoked, but their cost is a mixture of runtime startup, dependency loading, parsing architecture, parallelism, plugin extensibility and distribution. Runtime substitution alone cannot separate those variables.</p>',
  hypothesis: 'Bun AOT can remove much of the startup penalty without rewriting an existing tool, while same-algorithm native implementation evidence is needed before attributing the remaining gap to language alone.',
  design: 'First measure an unmodified real CLI across runtime substitutions on the pinned Actual CSS corpus. Then compare byte-identical same-algorithm analyzer implementations in idiomatic JavaScript, typed TypeScript, compiler-guided byte-oriented TypeScript and release Rust. The follow-up measures string/bytes × original/optimized hash variants under Bun JIT/AOT, with rotated execution order.',
  correctness: 'DT1 canonicalizes scheduler-dependent lint output across Stylelint runtimes and reports diagnostic differences from Biome explicitly. DT3 and its factorial follow-up require byte-identical JSON summaries, including malformed-input parse-error accounting, before any timing comparison. Hash-disabled runs are a separate diagnostic, not part of the primary equivalence workload.',
  question: 'When do runtime substitution, AOT-oriented design and native implementation change command-line tool cost?',
  status: 'Controlled evidence · Tooling',
  statusClass: 'measured',
  evidence: [
    { value: `${ms(toolingSmall['node-stylelint'].summary.wallMs.median)} → ${ms(toolingSmall['bun-aot-stylelint-allow-disk-code'].summary.wallMs.median)}`, label: 'unmodified Stylelint small-file median: Node → Bun AOT' },
    { value: ms(toolingSmall['biome-native-reference'].summary.wallMs.median), label: 'Biome native small-file median reference' },
    { value: `${ms(toolingProject1000['bun-aot-stylelint-allow-disk-code'].summary.wallMs.median)} vs ${ms(toolingProject1000['biome-native-reference'].summary.wallMs.median)}`, label: 'AOT Stylelint vs Biome at 1000 files' },
    { value: `${ms(dt3CorpusX4['bun-aot-ts-optimized'].summary.wallMs.median)} vs ${ms(dt3CorpusX4['rust-release'].summary.wallMs.median)}`, label: 'same-algorithm optimized Bun AOT vs Rust, corpus-x4' },
    { value: `${mib(Math.abs(aotRepresentationEffectRssKiB) * 1024).toFixed(1)} MiB lower`, label: `DT3 factorial byte-representation median max-RSS effect at corpus-x4, negative in ${aotRepresentationEffectRssNegativeCount}/${dt3FactorialAotRepetitionCount} AOT repetitions` },
    { value: `${(Math.min(...hashDiagnosticShares) * 100).toFixed(0)}–${(Math.max(...hashDiagnosticShares) * 100).toFixed(0)}%`, label: 'share of measured Bun wall cost attributable to structural hashing diagnostic' },
  ],
  findings: [
    'Runtime substitution is real for startup-dominated CLI invocations: unmodified Stylelint becomes much cheaper under Bun AOT.',
    'The native parallel Biome implementation remains far ahead at project scale, so startup removal does not close the architectural gap.',
    'Direct bytecode packaging is a negative admission result for the unmodified Stylelint CLI, not a slower working middle mode.',
    'In the same-algorithm DT3 analyzer, compiler-guided TypeScript lowers CPU or memory in several workload/runtime combinations, but does not produce a stable wall-time victory.',
    'Optimized Bun AOT remains behind the small Rust control in wall time, memory and executable size, while staying within a small enough range to be a plausible engineering trade-off for some tools.',
    'The DT3 factorial follow-up identifies byte representation as the robust memory improvement and clearest AOT representation effect, not merely hash-loop warning removal.',
    'Structural hashing used for equivalence checking is a material workload component, so analyzer comparisons must say whether verification is part of the production-like contract.',
  ],
  perimeter: [
    'Linux x86_64, pinned Stylelint/Biome versions, Node.js v24.11.1, Bun 1.5.0 and the pinned copied Actual CSS revision.',
    'DT1 uses default tool parallelism and a conceptual rule mapping; it is not a linter quality or semantic equivalence comparison.',
    'DT3 uses one dependency-free hand-written structural analyzer without parallelism or a complete CSS conformance suite.',
    'Single-machine short-lived CLI evidence; installation, download, Windows/macOS and plugin ecosystem distribution remain separate questions.',
  ],
  counterexamples: [
    'The direct Stylelint bytecode executable compiles but cannot execute the tool, so it is excluded from performance conclusions.',
    'AOT external plugin loading works only with code available on disk and is not a self-contained extensible distribution.',
    'The DT3 optimized TypeScript variant has more potentially failing guards in the compiler report even though it removes the original loop warning.',
    'Compiler-guided hash specialization has no stable independent wall-time win in the factorial artifact; compiler diagnostics are not performance budgets.',
  ],
  report: experimentLinks.tooling,
  artifacts: [
    { label: 'DT1 raw artifact', href: `${repository}/blob/main/benchmarks/results/tooling-economics.json` },
    { label: 'DT3 raw artifact', href: `${repository}/blob/main/benchmarks/results/aot-oriented-design.json` },
    { label: 'DT3 factorial artifact', href: `${repository}/blob/main/benchmarks/results/aot-oriented-factorial.json` },
    { label: 'DT3 report', href: experimentLinks.toolingDt3 },
    { label: 'DT3 factorial report', href: experimentLinks.toolingDt3Factorial },
  ],
  reproduction: 'make bench-tooling && make bench-aot-oriented && make bench-aot-factorial',
  next: [
    'Development Loop Economics: measure the cost of building, evolving, compiling and distributing tools before further runtime microbenchmarks.',
    'Content Mapping Economics: evaluate typed integration of external representations without code generation.',
    'DT4: isolate plugin and dynamic-code extensibility costs rather than treating extensibility as a packaging footnote.',
  ],
}));


files.set('docs/research/development-loop-economics.html', researchPage({
  title: 'Development Loop Economics',
  subtitle: 'A case study of evolving the same CSS analyzer in TypeScript/Bun and release Rust',
  subjectHtml: '<p>The experiment evolves the dependency-free DT3 CSS structural analyzer in two languages. TypeScript runs directly under <a href="https://bun.com/">Bun</a> or is compiled with Bun AOT; Rust is compiled with <a href="https://www.rust-lang.org/">rustc</a>. The measured object is the validation loop, not general developer productivity.</p>',
  motivationTitle: 'Why development loops?',
  motivationHtml: '<p>DT3 showed that runtime performance alone cannot choose a tooling implementation language. The next architectural cost is how often a developer must check, compile, test and redistribute the tool while evolving it.</p>',
  hypothesis: 'Direct TypeScript should reduce edit-check-test wall time, while Rust should retain execution and distribution advantages; Bun AOT should behave as a distribution lane rather than a free inner loop.',
  design: 'Apply three independent functional changes in both languages: an additive empty-rule diagnostic, whitespace-aware important declaration detection and a configured text output mode. Measure preparation, behavioral contract execution and their combined loop with rotated lane order.',
  correctness: 'Before timing, stdout bytes and exit codes must be identical across TypeScript JIT, TypeScript AOT and Rust for every contract input. A deliberately invalid counter mutation verifies that both type systems reject the same kind of error before execution.',
  question: 'What does a small functional evolution cost in TypeScript and Rust validation loops?',
  status: 'Feasibility · Development loop',
  statusClass: 'active',
  evidence: [
    { value: `${ms(developmentLoopAggregate('combinedLoop', 'typescript-jit', 'wallMs'))} vs ${ms(developmentLoopAggregate('combinedLoop', 'rust-release', 'wallMs'))}`, label: 'median combined edit-check-test loop: TypeScript JIT lane vs Rust lane' },
    { value: ms(developmentLoopAggregate('combinedLoop', 'typescript-aot', 'wallMs')), label: 'median combined loop when Bun AOT compiles before the same contract' },
    { value: `${ms(developmentLoopAggregate('contract', 'rust-release', 'wallMs'))} vs ${ms(developmentLoopAggregate('contract', 'typescript-jit', 'wallMs'))}`, label: 'runtime-only behavioral contract: Rust vs TypeScript JIT' },
    { value: `${mib(dleDistribution.typeScriptAotExecutableBytes).toFixed(1)} MiB vs ${mib(dleDistribution.rustExecutableBytes).toFixed(2)} MiB`, label: 'self-contained Bun AOT executable vs Rust executable, base scenario' },
    { value: `+${dleTextSurface.typeScript.linesAdded}/-${dleTextSurface.typeScript.linesDeleted} vs +${dleTextSurface.rust.linesAdded}/-${dleTextSurface.rust.linesDeleted}`, label: 'text-output patch surface: TypeScript vs Rust changed lines' },
  ],
  findings: [
    'The fastest measured inner loop and the fastest execution lane are different: direct TypeScript minimizes edit-check-test wall time, while Rust minimizes runtime wall and memory.',
    'Bun AOT compilation dominates a one-edit validation loop; its startup advantage is useful when the produced executable is reused, not when it is rebuilt after every edit.',
    'Small additive and rule-modification patches have similar surface in the two implementations, while the output/configuration patch is larger in Rust in this analyzer.',
    'Both TypeScript and Rust reject the injected numeric/string counter error before execution.',
    'No evolution introduced an external runtime dependency or crate, so ecosystem acquisition cost remains outside this probe.',
  ],
  perimeter: [
    'Linux x86_64, Bun 1.5.0, direct single-file rustc compilation and the pinned dependency-free DT3 analyzer.',
    'Warm single-machine loops without watch mode, incremental compiler state, cargo dependency graphs or remote CI cache behavior.',
    'Human implementation time and cognitive complexity are qualitative only; patch size is not a productivity measurement.',
    'The text-output scenario intentionally adds two contract invocations, so cross-scenario loop growth is descriptive rather than a controlled scaling law.',
  ],
  counterexamples: [
    'Rust wins runtime execution but loses the measured inner-loop wall comparison to direct TypeScript.',
    'Bun AOT improves startup after compilation but is the slowest lane when compilation is part of every edit cycle.',
    'The tiny TypeScript source distribution is not self-contained: it requires Bun or another compatible runtime to already exist.',
  ],
  report: experimentLinks.developmentLoop,
  artifacts: [
    { label: 'Raw measurement artifact', href: `${repository}/blob/main/benchmarks/results/development-loop-economics.json` },
    { label: 'Build artifact', href: `${repository}/blob/main/benchmarks/results/development-loop-economics-build.json` },
  ],
  reproduction: 'make bench-development-loop',
  next: [
    'Measure incremental/watch-mode loops and cargo or package-graph effects before transferring to larger tools.',
    'Measure ecosystem-mediated evolution separately, where TypeScript dependencies or Rust crates are actually introduced.',
    'Content Mapping Economics remains the next typing-oriented study rather than an additional runtime microbenchmark.',
  ],
}));

files.set('docs/research/dependency-economics.html', researchPage({
  title: 'Dependency Economics',
  subtitle: 'A case study of framework composition, marginal dependency adoption, controlled application evolution and validation scaling thresholds',
  subjectHtml: '<p>The workload is a small server-rendered order-management application using <a href="https://bun.com/">Bun</a>, <a href="https://hono.dev/">Hono</a>, <a href="https://elysiajs.com/">Elysia</a>, <a href="https://valibot.dev/">Valibot</a>, <a href="https://github.com/sinclairzx81/typebox">TypeBox</a>, <a href="https://github.com/kwhitley/itty-router">itty-router</a>, <a href="https://html.kitajs.org/">Kita HTML</a>, <a href="https://orm.drizzle.team/">Drizzle ORM</a> and <code>bun:sqlite</code>. D1 compares native, Hono and Elysia composition. D2 starts from the native baseline and substitutes one dedicated dependency at a time: routing, validation, rendering or persistence. D3 applies independent controlled evolutions—CRUD addition, contextual permission, contract propagation, transactional history, relational filtering and dependency updates—against the unchanged post-D2 baseline. D4 starts the scaling phase with a controlled validation catalog comparing competent manual validation, TypeBox and Valibot at one, three and six validated business forms.</p>',
  motivationTitle: 'Why dependency economics?',
  motivationHtml: '<p>The research question is not which stack or library wins a benchmark. It is when each dependency becomes profitable: what application code disappears, what dependency surface appears, which framework concepts become implicit and which correctness glue remains application-owned.</p>',
  hypothesis: 'Dependencies should remove repetitive application ownership as a boundary grows, but a small fixed contract may not cross that profitability boundary: exact mixed JSON/form semantics, canonical diagnostics, strict route shape, escaping discipline and database constraints can reintroduce application glue before any composition benefit appears.',
  design: 'D1 implements the same fixed behavioral contract in native Bun, Hono with Valibot invoked through the Standard Schema interface, and Elysia with integrated TypeBox validation. D2 then isolates one dependency boundary at a time against the unchanged native baseline: itty-router for routing, TypeBox for validation, Kita HTML for rendering and Drizzle ORM over bun:sqlite for persistence. Structure, dependency closure, cold lifecycle, warm behavior, transactional creation, hidden concepts, contract-fit glue and request traceability are measured separately rather than collapsed into one framework score. D3 then measures implementation surface, paired before/after type-check feedback, scenario correctness and dependency-update behavior separately; it does not measure human productivity. D4 validation scaling keeps implementation surface, exact diagnostics, valid-input cost, diagnostic cost, module initialization, typecheck feedback and dependency footprint separate across small, medium and large validation workloads.',
  correctness: 'All seven variants pass the same HTTP integration contract, including authentication, CSRF and alternate mutation-route spellings, scoped authorization, trimming, numeric-string normalization, ignored unknown fields, multiline customer names, malformed JSON, canonical field-specific validation diagnostics with row-count precedence, invalid-form repopulation, complete scoped export beyond the HTML list cap and multi-batch export beyond the order-item lookup batch size, error representations, state transitions, duplicate references, transaction rollback, and HTML text/attribute injection regressions. A static isolation assertion also prevents non-target D2 files from drifting away from the native baseline. Every D3 cell applies cleanly, passes type checking and passes a scenario-specific HTTP contract; dependency-update cells verify the installed target package version. Every D4 cell accepts the same valid forms and rejects 41 invalid cases with exactly the same ordered diagnostics, including simultaneous failures and row-count precedence.',
  question: 'When do HTTP composition, validation, rendering and persistence dependencies become profitable in an application-shaped workload?',
  status: 'Controlled evidence · Decision workload',
  statusClass: 'measured',
  evidence: [
    { value: decisionVariantLines, label: 'D1 marginal nonblank/non-comment variant lines: native / Hono / Elysia; shared application infrastructure is counted separately' },
    { value: decisionDependencyPackages, label: 'D1 production dependency closure package count: native / Hono / Elysia' },
    { value: d2BoundaryLineSummary, label: 'D2 boundary-owned code-line delta versus native: routing / validation / rendering / persistence' },
    { value: d2DependencySizeSummary, label: 'D2 production dependency closure logical bytes: itty-router / TypeBox / Kita HTML / Drizzle ORM' },
    { value: `${decisionWorkloadD2Boundary.boundaries.routing.medianRatio.toFixed(2)}× / ${decisionWorkloadD2Boundary.boundaries.validation.invalid.medianRatio.toFixed(2)}×`, label: 'interleaved in-process mechanism ratio: itty health-route dispatch / TypeBox invalid-input diagnostics' },
    { value: `${decisionWorkloadD2Boundary.boundaries.rendering.medianRatio.toFixed(2)}× / ${decisionWorkloadD2Boundary.boundaries.persistence.list.medianRatio.toFixed(2)}×`, label: 'interleaved in-process mechanism ratio: Kita 50-order HTML rendering / Drizzle scoped list' },
    { value: `${decisionStartup} ms`, label: 'D1 process start to health median: native / Hono / Elysia' },
    { value: `${d2StartupSummary} ms`, label: 'D2 process start to health median: itty-router / TypeBox / Kita HTML / Drizzle ORM' },
    { value: `${decisionFirstFeedback} ms`, label: 'D1 login to first correct orders page median: native / Hono / Elysia; dominated by shared Argon2id verification, not a framework ranking' },
    { value: `${d3PatchLines(d3ContextualCells[0])}`, label: 'D3 contextual-permission nonblank patch lines, identical for native / Hono / Elysia because the invariant is store-owned' },
    { value: `${d3PatchLines(d3StatusNative)} → ${d3PatchLines(d3StatusDrizzle)}`, label: 'D3 transactional status-history nonblank patch lines: native/Kita → Drizzle ORM' },
    { value: `${d3PatchLines(d3SkuNative)} → ${d3PatchLines(d3SkuDrizzle)}`, label: 'D3 exact SKU-filter nonblank patch lines: native SQL → Drizzle ORM' },
    { value: `${d3TypecheckDeltaMedian >= 0 ? '+' : ''}${d3TypecheckDeltaMedian.toFixed(1)} ms`, label: `D3 median paired type-check delta across ${d3ApplicationCells.length} application-evolution cells; small deltas remain noise-sensitive` },
    { value: d4LargeLines, label: 'D4 large validation-surface nonblank lines: manual / TypeBox / Valibot' },
    { value: `${d4LargeValidRatios}×`, label: 'D4 large valid-input runtime ratio to manual: manual / TypeBox / Valibot' },
    { value: `${d4LargeInvalidRatios}×`, label: 'D4 large invalid-diagnostic runtime ratio to manual: manual / TypeBox / Valibot' },
    { value: `+${d4TypeboxLoadRange} / +${d4ValibotLoadRange} ms`, label: 'D4 paired cold module-load delta ranges: TypeBox / Valibot' },
  ],
  findings: [
    'The exact fixed contract can be implemented in native Bun with no external runtime dependency imports; that is local sufficiency for this workload, not a general rejection of frameworks or libraries.',
    'D1 framework composition does not reduce marginal application-owned code in this exact contract: Hono is close to native, while Elysia exact-contract lifecycle glue is larger; Hono carries two production packages and Elysia six.',
    'D2 shows fixed adoption cost before composition benefit: no isolated library reduces boundary-owned physical lines at this application scale. itty-router, TypeBox, Kita HTML and Drizzle respectively add the boundary-line deltas shown above while introducing dependency surface and correctness glue.',
    'itty-router has a very small logical footprint and its measured dispatch overhead is only about one microsecond for the health route, but strict externally visible route shape is not supplied: canonical-path admission is explicit application glue because loose path spellings are normalized internally.',
    `TypeBox expresses validation rules declaratively and remains explicitly invoked. Valid-input checking is near parity in the interleaved mechanism diagnostic, but invalid-input diagnostic generation is ${decisionWorkloadD2Boundary.boundaries.validation.invalid.medianRatio.toFixed(2)}× the native median. Exact numeric conversion and canonical field/item diagnostics stay application-owned.`,
    `Kita HTML adds typed server-side TSX composition. Rendering the same 50-order list is ${decisionWorkloadD2Boundary.boundaries.rendering.medianRatio.toFixed(2)}× the template-literal median in-process, an absolute delta of ${decisionWorkloadD2Boundary.boundaries.rendering.medianDeltaUs.toFixed(1)} µs. It does not automatically escape children or canonicalize user-controlled attribute entities, so the correctness guarantee still depends on disciplined safe leaves and explicit escapeHtml use.`,
    `Drizzle ORM has the largest measured marginal cost in this fixed workload: startup moves from ${decisionWorkload.native.cold.processStartToHealthMedianMs.toFixed(1)} ms native to ${decisionWorkload['drizzle-persistence'].cold.processStartToHealthMedianMs.toFixed(1)} ms, while interleaved in-memory mechanism diagnostics are ${decisionWorkloadD2Boundary.boundaries.persistence.list.medianRatio.toFixed(2)}× native for scoped list and ${decisionWorkloadD2Boundary.boundaries.persistence.create.medianRatio.toFixed(2)}× native for transactional creation. End-to-end file-backed mutation timings remain noisy because SQLite write/flush cost dominates; the mechanism diagnostic separates query-builder cost from that noise. Raw migration DDL and database CHECK constraints remain necessary.`,
    'These results do not prove that the libraries are unprofitable in larger applications. D4 now measures validation scaling separately; equivalent scaling evidence for routes, templates, tables and query shapes remains open.',
    'D3 shows that one additional CRUD-like mutation is dominated by invariant propagation across composition, persistence and rendering, not by route declaration alone. No composition framework removes a meaningful amount of application work at that scale.',
    'The contextual high-value-order permission is exactly the same one-file patch in native, Hono and Elysia. Centralizing the invariant in the application-owned store neutralizes framework composition for that evolution.',
    'Transactional status history differentiates persistence boundaries: raw SQL native/Kita requires 26 added and 3 deleted nonblank lines, while Drizzle requires 40 added and 8 deleted lines across an additional file because typed schema metadata, event mapping and transaction-aware reads must be propagated alongside raw DDL.',
    'The exact relational SKU filter is nearly line-count parity between native SQL and Drizzle, and the Drizzle implementation still embeds a SQL EXISTS fragment. Typed composition does not eliminate relational reasoning.',
    'Hono 5.0.3, Valibot 1.6.0 and Elysia 1.4.34 install, type-check and pass the smoke contract without application source edits in the used API surface. Dependency-adoption cost and dependency-update cost are therefore separate dimensions.',
    'D4 validation scaling shows why fixed-contract evidence cannot identify adoption thresholds: TypeBox is already smaller than competent manual validation at one form in this normalized catalog, and both schema libraries are smaller at three forms; the gap widens at six forms.',
    `D4 runtime economics depend on the input path: at large scale TypeBox valid-input checking is ${d4Cell('large', 'typebox').runtime.validRatioToManual.toFixed(2)}× manual, while exact diagnostic generation is ${d4Cell('large', 'typebox').runtime.invalidRatioToManual.toFixed(2)}× manual. Valibot is ${d4Cell('large', 'valibot').runtime.validRatioToManual.toFixed(2)}× valid-input manual and ${d4Cell('large', 'valibot').runtime.invalidRatioToManual.toFixed(2)}× invalid-diagnostic manual.`,
    `D4 cold module initialization reverses part of the schema compactness benefit for short-lived processes: TypeBox adds ${d4TypeboxLoadRange} ms and Valibot ${d4ValibotLoadRange} ms over the bare control across the measured scales.`,
    `Illustrative D4 arithmetic, not a capacity model: repaying TypeBox's cold-start penalty through valid-input savings alone takes roughly ${d4TypeboxStartupRepaymentRange} complete valid scale iterations, while one invalid contract case offsets about ${d4TypeboxInvalidOffsetRange} valid form validations.`,
    'D4 does not contradict D2: D2 measured one small application validation boundary dominated by exact mixed-representation glue, while D4 measures a normalized multi-form validation catalog. They answer different adoption questions.',
  ],
  perimeter: [
    'Linux x86_64, Bun 1.5.0, Node.js v24.11.1 as probe host, exact pinned dependency versions recorded in package.json and artifacts.',
    'A small application-shaped order workload using embedded SQLite; no production deployment, multi-process concurrency, browser assets, PostgreSQL, network database latency or real-user evidence.',
    'Line counts are physical application-owned source counts, not cognitive complexity, abstraction quality or total cost of ownership. D2 isolation controls non-target files but cannot measure how implementation verbosity scales with application size.',
    'Package logical bytes include metadata, documentation and type artifacts; peer and optional capabilities are outside the inferred closure. Drizzle logical bytes therefore are dependency surface, not executable code size.',
    'End-to-end variants are measured in separate sequential probe executions rather than interleaved rounds, so warm timing differences—especially file-backed SQLite mutations—are noise-sensitive. D2 therefore uses the separate interleaved in-process boundary diagnostic for mechanism-cost comparisons.',
    'Startup medians repeat process startup inside each sequential variant execution but are not freshly provisioned first-install measurements; exact startup deltas remain sensitive to module/filesystem cache state.',
    'Canonical field-specific diagnostics, exact numeric normalization, strict route shape and output escaping are intentional product guarantees; an application willing to accept library-native behavior would measure a different dependency boundary.',
    'Input-shape normalization and field whitelisting are deliberately shared, so validation measurements cover rule expression, lifecycle integration and diagnostic adaptation rather than total ownership of the input boundary.',
    'Kita evidence covers synchronous non-streaming rendering without the separate scanner; TypeScript 7.0.2 remains pinned for artifact reproducibility rather than upgraded merely to satisfy the scanner peer requirement.',
    'D3 patches are independent rather than cumulative and are implemented by one agent without a human-subject protocol. Patch size is implementation-surface evidence, not productivity or cognitive-complexity measurement.',
    'D3 machine feedback uses warm temporary workspaces. Paired type-check measurements reduce ordering bias but remain sensitive to machine noise; dependency-update type-checks are sequential because installed dependencies cannot be reverse-patched in the same node_modules.',
    'D3 contract wall times include process startup, seeded users, Argon2id logins and multiple assertions. They are feedback-loop costs, not throughput measurements, and must not be compared across scenarios that intentionally perform different work.',
    'Dependency-update evidence covers only the API surface used by this workload and a warm dependency cache. A zero-source-change migration here does not generalize to applications using more framework features.',
    'D4 validation scaling is controlled boundary evidence, not application evidence: inputs are normalized JSON-shaped candidates; HTTP, mixed form/JSON normalization, persistence, unknown-field policy and real user workflows are outside the probe. Root output-reference behavior is measured but not part of the acceptance contract.',
    'D4 scale levels add different business forms rather than identical copies, so line growth is workload-scaling evidence rather than a precise linear per-form cost model. The manual control uses competent local helpers rather than deliberately repetitive strawman code.',
    'D4 typecheck samples remain noise-dominated at this scale even after warming and interleaving; they are retained as raw feedback evidence but not interpreted as a validator ranking.',
  ],
  counterexamples: [
    'Native Bun is sufficient for the fixed contract despite lacking a framework, which is evidence against automatic dependency adoption.',
    'Elysia has the most integrated validation model but not the smallest application-owned implementation under this exact mixed-representation contract.',
    'TypeBox validation does not reduce boundary-owned lines here even though schema declaration is declarative, because exact diagnostics and conversion semantics dominate this small validation surface.',
    'Kita HTML introduces typed composition yet preserves substantial escaping responsibility; dependency adoption does not automatically transfer the security guarantee.',
    'Drizzle ORM is the most abstraction-rich persistence candidate and the clearest negative startup/footprint/mechanism-cost result in this small fixed workload, while file-backed end-to-end mutation magnitude remains unstable.',
    'Drizzle also has the largest transactional status-history evolution patch, contradicting the assumption that the richest persistence abstraction automatically reduces evolution surface.',
    'Hono 5 is a major-version update yet requires no application source edit for this exact narrow surface; major version numbers alone are not maintenance-cost measurements.',
    'No small D3 application patch demonstrates a robust material paired type-check regression, so marginal machine feedback remains mostly below this environment\'s noise floor.',
    'TypeBox has the smallest large-scale validation surface and fastest valid-input path in D4, yet the worst invalid-diagnostic and cold-module costs; no single validator wins every adoption dimension.',
    'Valibot scales compactly but remains slower than competent manual validation on both measured runtime paths in this exact-diagnostic probe.',
  ],
  report: experimentLinks.decisionWorkload,
  artifacts: [
    { label: 'D2 report', href: experimentLinks.decisionWorkloadD2 },
    { label: 'D2 boundary diagnostics artifact', href: `${repository}/blob/main/benchmarks/results/decision-workload-d2-boundary-diagnostics.json` },
    { label: 'D3 report', href: experimentLinks.decisionWorkloadD3 },
    { label: 'D3 evolution artifact', href: `${repository}/blob/main/benchmarks/results/decision-workload-d3-evolution-economics.json` },
    { label: 'D4 validation scaling report', href: `${repository}/blob/main/experiments/decision-workload/d4-validation-scaling-economics.md` },
    { label: 'D4 validation scaling artifact', href: `${repository}/blob/main/benchmarks/results/validation-scaling-economics.json` },
    { label: 'Native artifact', href: `${repository}/blob/main/benchmarks/results/decision-workload-native.json` },
    { label: 'Hono artifact', href: `${repository}/blob/main/benchmarks/results/decision-workload-hono.json` },
    { label: 'Elysia artifact', href: `${repository}/blob/main/benchmarks/results/decision-workload-elysia.json` },
    { label: 'itty-router artifact', href: `${repository}/blob/main/benchmarks/results/decision-workload-itty-routing.json` },
    { label: 'TypeBox artifact', href: `${repository}/blob/main/benchmarks/results/decision-workload-typebox-validation.json` },
    { label: 'Kita HTML artifact', href: `${repository}/blob/main/benchmarks/results/decision-workload-kita-rendering.json` },
    { label: 'Drizzle artifact', href: `${repository}/blob/main/benchmarks/results/decision-workload-drizzle-persistence.json` },
  ],
  reproduction: 'make bench-decision-workload && make bench-decision-workload-d3 && make bench-validation-scaling',
  afterEvidence: `${d2ComparisonTable}${d3ComparisonTable}${d4ComparisonTable}`,
  next: [
    'Extend D4 scaling evidence from validation to routing, rendering and persistence boundaries before combining dependencies.',
    'Only after the isolated contributions are understood, study a composed application and dependency interaction/version alignment explicitly.',
    'Measure cumulative evolution sequences and merge/interaction costs; independent D3 patches deliberately cannot answer that question.',
    'Measure whether schema validation reduces evolution cost under optional/nullable/localized field changes and mixed form/JSON representations; D4 scaling alone does not answer evolution economics.',
    'PostgreSQL, multi-process deployment and production asset concerns require separate transfer experiments.',
  ],
}));

const failures = [];
for (const [path, content] of files) {
  const absolute = join(root, path);
  if (checkMode) {
    if (!existsSync(absolute) || readFileSync(absolute, 'utf8') !== content) {
      failures.push(`${path} is not up to date; run node scripts/build-public-pages.mjs`);
    }
  } else {
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, content);
  }
}

if (failures.length > 0) {
  console.error(failures.map((failure) => `- ${failure}`).join('\n'));
  process.exit(1);
}
console.log(checkMode ? 'public pages are up to date' : `wrote ${files.size} public pages`);
