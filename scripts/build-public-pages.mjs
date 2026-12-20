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
const decisionWorkload = Object.fromEntries(['native', 'hono', 'elysia'].map((variant) => [
  variant,
  readJson(`benchmarks/results/decision-workload-${variant}.json`),
]));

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
${programmeCard('06', 'Dependency & Architecture Economics', 'Decision workload, application architecture, persistence and dependency composition', 'Controlled evidence · Application-shaped contract', 'measured', [
  { label: 'Dependency economics research', href: 'research/dependency-economics.html' },
  { label: 'Decision workload report', href: `${repository}/blob/main/experiments/decision-workload/README.md` },
], 'Compares the same order-management contract in native Bun, Hono and Elysia; architecture and evolution costs remain open research questions.')}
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
  subtitle: 'A case study of the same order-management workload in native Bun, Hono and Elysia',
  subjectHtml: '<p>The workload is a small server-rendered order-management application using <a href="https://bun.com/">Bun</a>, <a href="https://hono.dev/">Hono</a>, <a href="https://elysiajs.com/">Elysia</a>, <a href="https://valibot.dev/">Valibot</a>, <a href="https://github.com/sinclairzx81/typebox">TypeBox</a> and <code>bun:sqlite</code>. HTML rendering, persistence, authentication fixtures, canonical input-shape normalization/field whitelisting and domain behavior are shared; routing, validation integration and framework composition are the measured variables.</p>',
  motivationTitle: 'Why dependency economics?',
  motivationHtml: '<p>The research question is not which stack wins a benchmark. It is when each dependency becomes profitable: what application code disappears, what dependency surface appears, which framework concepts become implicit and which correctness glue remains application-owned.</p>',
  hypothesis: 'Framework composition should reduce routing and validation ownership, but exact mixed JSON/form semantics and canonical field-specific diagnostics may reintroduce application glue; startup and dependency footprint should rise while warm business behavior remains dominated by shared persistence, rendering and credential verification.',
  design: 'Implement the same fixed behavioral contract in native Bun, Hono with a Valibot schema invoked through the Standard Schema interface, and Elysia with integrated TypeBox validation. Measure structure, dependency closure, cold lifecycle, warm HTML/JSON representation, transactional creation, concurrent reads, hidden framework concepts and request traceability.',
  correctness: 'All three variants pass the same HTTP integration contract, including authentication, CSRF and alternate mutation-route spellings, scoped authorization, trimming, numeric-string normalization, ignored unknown fields, multiline customer names, malformed JSON, canonical field-specific validation diagnostics with row-count precedence, invalid-form repopulation, complete scoped export beyond the HTML list cap and multi-batch export beyond the order-item lookup batch size, error representations, state transitions, duplicate references and transaction rollback.',
  question: 'When do HTTP composition and validation dependencies become profitable in an application-shaped workload?',
  status: 'Controlled evidence · Decision workload',
  statusClass: 'measured',
  evidence: [
    { value: decisionVariantLines, label: 'marginal nonblank/non-comment variant lines: native / Hono / Elysia; shared application infrastructure is counted separately' },
    { value: decisionDependencyPackages, label: 'production dependency closure package count: native / Hono / Elysia' },
    { value: `${decisionStartup} ms`, label: 'process start to health median: native / Hono / Elysia' },
    { value: `${decisionFirstFeedback} ms`, label: 'login to first correct orders page median: native / Hono / Elysia; dominated by shared Argon2id verification, not a framework ranking' },
    { value: `${decisionHtmlStandard} ms`, label: 'standard-dataset HTML list median: native / Hono / Elysia; sequential run, not a throughput ranking' },
    { value: `${decisionResidentMemory} MiB`, label: 'resident memory after warmup: native / Hono / Elysia' },
  ],
  findings: [
    'The exact contract can be implemented in native Bun with no external runtime dependency imports; that is local sufficiency for this workload, not a general rejection of frameworks.',
    'Schema validation expresses rules compactly once canonical input-shape normalization is shared, but it does not reduce total application-owned marginal code in this exact contract: Hono is slightly larger than native after canonical row-count precedence glue, while Elysia exact-contract lifecycle glue is larger still. Hono carries two production packages and Elysia six.',
    'Startup cost rises from native to Hono to Elysia in the measured lifecycle, but credential verification dominates first correct business feedback and sequential warm timing differences are not a framework ranking.',
    'Elysia integrated validation does not eliminate application ownership here: mixed form/JSON adaptation, numeric-string normalization, invalid-form input preservation, validation-shape normalization and canonical error representation still require explicit glue.',
    'Framework-supplied body parsing, validation lifecycle and context dispatch are real value, but they are hidden concepts that must be made explicit when comparing understandability and maintenance; behavioral hardening exposed concrete mismatches in loose route matching, form-input preservation, row-count diagnostic precedence and regular-expression character semantics.',
  ],
  perimeter: [
    'Linux x86_64, Bun 1.5.0, Node.js v24.11.1 as probe host, exact pinned Hono, Elysia, Valibot and TypeBox versions recorded in package.json and artifacts.',
    'A small application-shaped order workload using embedded SQLite; no production deployment, multi-process concurrency, browser assets or real-user evidence.',
    'Line counts are physical application-owned source counts, not cognitive complexity or total cost of ownership; package logical bytes include metadata and type artifacts.',
    'Variants are measured in separate sequential probe executions rather than interleaved rounds, so warm timing differences are noise-sensitive.',
    'Canonical field-specific diagnostics are an intentional product guarantee; an application willing to accept framework-native diagnostics would measure a different dependency boundary.',
    'Input-shape normalization and field whitelisting are deliberately shared, so D1 measures validation-rule expression, lifecycle integration and diagnostic adaptation rather than total schema-library ownership of the input boundary.',
    'No application evolution or developer edit/check/test feedback cost is imposed yet; D1 does not answer maintenance economics.',
  ],
  counterexamples: [
    'Native Bun is sufficient for the fixed contract despite lacking a framework, which is evidence against automatic dependency adoption.',
    'Elysia has the most integrated validation model but not the smallest application-owned implementation under this exact mixed-representation contract.',
    'Hono adds routing composition and a two-package dependency closure without reducing marginal application-owned code here, while still leaving body parsing and validation error representation application-controlled for this contract.',
  ],
  report: experimentLinks.decisionWorkload,
  artifacts: [
    { label: 'Native artifact', href: `${repository}/blob/main/benchmarks/results/decision-workload-native.json` },
    { label: 'Hono artifact', href: `${repository}/blob/main/benchmarks/results/decision-workload-hono.json` },
    { label: 'Elysia artifact', href: `${repository}/blob/main/benchmarks/results/decision-workload-elysia.json` },
  ],
  reproduction: 'make bench-decision-workload',
  next: [
    'D2 should introduce routing, validation, rendering and persistence libraries individually against the native baseline before combining them.',
    'D3 should impose identical application evolutions and measure change surface, contract updates, dependency maintenance and developer feedback cost separately.',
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
