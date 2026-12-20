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
};

const indexBody = `<section class="hero">
<div class="hero-inner">
  ${docsTopbar('./')}
  <div class="eyebrow">An empirical JavaScript laboratory</div>
  <h1>The economics of moving work.</h1>
  <p class="subtitle">What happens when JavaScript work moves between provisioning, build time, startup, first use and steady-state execution?</p>
  <div class="hero-metrics">
    <div class="hero-metric"><strong>${aotCold['bun-jit-bundle'].firstResponseMs.median.toFixed(1)} → ${aotCold['bun-aot'].firstResponseMs.median.toFixed(1)} ms</strong><span>Bun JIT → AOT cold first response</span></div>
    <div class="hero-metric"><strong>${median(arkRuntimeFirst).toFixed(2)} → ${median(arkPrecompiledAotFirst).toFixed(3)} ms</strong><span>ArkType first validation: runtime bundle → precompiled AOT</span></div>
    <div class="hero-metric"><strong>${(nodePlainStream.medianMsPerDocument * 1000).toFixed(2)} → ${nodePlainStream.firstByte.microsecondsPerDocument.toFixed(2)} µs</strong><span>Generator full document → first chunk availability</span></div>
  </div>
  <p class="hero-note">Examples of moved work · Local measurements · Read each validity perimeter</p>
</div>
</section>

<section>
<h2>The lifecycle of work</h2>
<div class="lifecycle" aria-label="Work lifecycle">
  <div class="lifecycle-step">Provision</div>
  <div class="lifecycle-step">Build</div>
  <div class="lifecycle-step">Startup</div>
  <div class="lifecycle-step">First use</div>
  <div class="lifecycle-step">Steady state</div>
</div>
<div class="lifecycle-loop">Moving work changes its cost and frequency.</div>
<p class="caption">Heavy World JS studies where JavaScript work is performed, how often it repeats, what it guarantees, and whether moving it actually removes the cost.</p>
</section>

<section>
<h2>Research experiments</h2>
<div class="grid">
${researchCard('01', 'AOT Runtime Shift', 'Where does execution work move when Bun compiles the application ahead of time?', 'Level 1 · Feasibility', 'measured', 'research/aot-runtime-shift.html')}
${researchCard('02', 'Runtime Shift Transfer', 'Does the startup effect survive equivalent native Bun, Hono and Elysia applications?', 'Level 2 · Transfer', 'transfer', 'research/runtime-shift-transfer.html')}
${researchCard('03', 'Type & Validation Economics', 'What do runtime guarantees cost across their validation lifecycle?', 'Level 1 · Measured', 'measured', 'research/type-validation-economics.html')}
${researchCard('04', 'Compiler Provisioning Tax', 'What does it cost to manufacture the toolchain before it can produce application artifacts?', 'Level 1 · Probe', 'measured', 'research/compiler-provisioning-tax.html')}
${researchCard('05', 'Rendering Economics', 'Where should representation work happen: composition, escaping, materialization or streaming?', 'Level 1 · Feasibility', 'measured', 'research/rendering-economics.html')}
${researchCard('06', 'Developer Tooling Economics', 'When do runtime substitution, AOT-oriented design and native implementation change CLI cost?', 'Level 1 · Measured', 'measured', 'research/developer-tooling-economics.html')}
${researchCard('07', 'Development Loop Economics', 'What does a small functional evolution cost in TypeScript and Rust validation loops?', 'Level 1 · Feasibility', 'measured', 'research/development-loop-economics.html')}
</div>
</section>

<section>
<h2>Three levels of evidence</h2>
<div class="levels">
  <div class="level"><strong>Level 1 — Isolation</strong><span>The phenomenon exists in a controlled environment with explicit correctness controls.</span></div>
  <div class="level"><strong>Level 2 — Transfer</strong><span>The phenomenon survives across representative runtimes or frameworks with documented equivalence.</span></div>
  <div class="level"><strong>Level 3 — Application</strong><span>The phenomenon remains significant in a realistic application shape.</span></div>
</div>
<p class="caption">Maturity is independent of level: an experiment can be complete at level 1 without demonstrated level 2 transferability.</p>
</section>

<section>
<h2>A research program, not framework advocacy</h2>
<div class="grid">
<div class="card">
<h3>JavaScript laboratory</h3>
<p>Runtime architecture, compilation, validation, provisioning and rendering. Heavy World JS is independent research; it is not intended to drive the development of kaly-js or any other framework.</p>
<p><a href="overview.html">Read the overview</a></p>
</div>
<div class="card">
<h3>PHP laboratory</h3>
<p>Application architecture, persistence, integration testing, coordination, representation and guarantees. The JavaScript laboratory reuses the research discipline, not the application implementation.</p>
<p><a href="${phpLaboratory}">Visit Heavy World Experiment ↗</a></p>
</div>
</div>
<p><strong>Shared question:</strong> where, when, how often and under which guarantees should work be performed?</p>
</section>

<footer>
<p>Independent research · Reproducible evidence · No framework advocacy</p>
<p><a href="methodology.html">Methodology</a> · <a href="findings.html">Findings</a> · <a href="${repository}">GitHub repository ↗</a></p>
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
<meta name="description" content="An empirical JavaScript laboratory for the economics of moving work.">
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
files.set('docs/index.html', pageShell('Heavy World JS — The economics of moving work', 'An empirical JavaScript laboratory for runtime architecture, compilation, validation, provisioning and rendering.', indexBody));

files.set('docs/research/aot-runtime-shift.html', researchPage({
  title: 'AOT Runtime Shift',
  subtitle: 'A case study of Node.js 24, Bun 1.5 bundles and Bun standalone executables',
  subjectHtml: '<p>The experiment compares a shared application bundle under <a href="https://nodejs.org/">Node.js</a> and <a href="https://bun.com/">Bun</a> with a Bun-compiled standalone executable. It does not measure TypeScript or application frameworks in general.</p>',
  hypothesis: 'Moving application code into a Bun-compiled executable shifts part of module loading and preparation away from process startup, without necessarily improving steady-state execution.',
  design: 'Run the same typed, dynamic and normalized workloads through a shared bundle in Node.js, Bun JIT and a Bun-compiled executable; measure cold CLI and HTTP startup separately from warm throughput.',
  correctness: 'Canonical stdout or HTTP response bytes must be byte-identical across cells before timings are compared; dynamic and normalized controls prevent treating one favorable workload as universal.',
  question: 'Where does execution work move when Bun compiles the application ahead of time?',
  status: 'Level 1 · Feasibility',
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
  status: 'Level 2 · Transfer',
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
  status: 'Level 1 · Measured',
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
  status: 'Level 1 · Probe',
  statusClass: 'measured',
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
  status: 'Level 1 · Feasibility',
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
  status: 'Level 1 · Measured',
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
  status: 'Level 1 · Feasibility',
  statusClass: 'measured',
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
