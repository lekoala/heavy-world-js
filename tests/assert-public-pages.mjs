#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];

function check(condition, message) {
  if (!condition) {
    failures.push(message);
  }
}

function read(path) {
  return readFileSync(join(root, path), 'utf8');
}

const required = [
  'docs/index.html',
  'docs/_layouts/default.html',
  'docs/overview.md',
  'docs/methodology.md',
  'docs/findings.md',
  'docs/reproduction.md',
  'docs/assets/site.css',
  'docs/research/aot-runtime-shift.html',
  'docs/research/runtime-shift-transfer.html',
  'docs/research/type-validation-economics.html',
  'docs/research/compiler-provisioning-tax.html',
  'docs/research/rendering-economics.html',
  'docs/research/developer-tooling-economics.html',
  'docs/research/development-loop-economics.html',
  'docs/research/dependency-economics.html',
];
for (const path of required) {
  check(existsSync(join(root, path)), `${path} must exist`);
}

const index = read('docs/index.html');
for (const expected of [
  'The economics of JavaScript software architecture',
  'What we have learned',
  'Costs move across lifecycle phases',
  'Representation matters',
  'Guarantees are not free',
  'Distribution is part of the design',
  'Development and production have different optima',
  'Compiler guidance is not a performance budget',
  'Dependencies have adoption boundaries',
  'Research programmes',
  'Dependency &amp; Architecture Economics',
  'Evidence maturity',
  'Application evidence',
  'No framework advocacy',
]) {
  check(index.includes(expected), `index must include ${expected}`);
}
for (const unexpected of ['Research experiments', 'Level 1 — Isolation', 'Level 2 — Transfer', 'Level 3 — Application']) {
  check(!index.includes(unexpected), `index must not include ${unexpected}`);
}
check(!index.includes('0.09–0.18 µs'), 'index must not publish preliminary rendering numbers');
check(!index.includes('Compiler provisioning — intermediate state vs executable'), 'index must keep the large compiler comparison on its research page');
check(!index.includes('2.68 GiB → 31.9 MiB'), 'index must not make compiler provisioning the hero evidence');

const compiler = read('docs/research/compiler-provisioning-tax.html');
for (const expected of ['A case study of Typia, ttsc and TypeScript-Go', 'Why Typia?', 'https://typia.io/', 'https://ttsc.dev/', 'https://github.com/microsoft/typescript-go', 'Go compilation cache', 'ttsc-typia executable', '148.8 s', '2.68 GiB', '31.9 MiB', '86×', 'local admission feasibility only', 'supply-chain-safe distribution design']) {
  check(compiler.includes(expected), `compiler page must include ${expected}`);
}

const methodology = read('docs/methodology.md');
for (const expected of ['Generalize the questions, particularize the evidence', 'Independence does not require anonymity', 'Feasibility', 'Controlled evidence', 'Transfer evidence', 'Application evidence', 'Compiler diagnostics are not performance budgets']) {
  check(methodology.includes(expected), `methodology must include ${expected}`);
}

const findings = read('docs/findings.md');
for (const expected of ['## Costs move across lifecycle phases', '## Representation matters', '## Guarantees are not free', '## Distribution is part of the design', '## Development and production have different optima', '## Compiler guidance is not a performance budget', '## Dependencies have adoption boundaries', 'Research programme maturity', 'Controlled evidence · application-shaped contract']) {
  check(findings.includes(expected), `findings must include ${expected}`);
}

const config = read('docs/_config.yml');
check(config.includes('description: Empirical research into the economics of JavaScript software architecture.'), 'Jekyll config must use the consolidated project description');

const reproduction = read('docs/reproduction.md');
for (const expected of ['make bench-development-loop-ci', 'make bench-aot-factorial', 'make ci', 'Evidence layout']) {
  check(reproduction.includes(expected), `reproduction must include ${expected}`);
}

const readme = read('README.md');
check(readme.split('\n').length <= 150, 'README must remain a concise project gateway');
for (const expected of ['Research website', 'Key findings', 'Research programmes', 'Research principles', 'Evidence maturity', 'Detailed reproduction commands']) {
  check(readme.includes(expected), `README must include ${expected}`);
}
check(!readme.includes('make bench-aot-oriented-ci'), 'README must not keep the exhaustive experiment command inventory');

const developmentLoop = read('docs/research/development-loop-economics.html');
for (const expected of ['A case study of evolving the same CSS analyzer in TypeScript/Bun and release Rust', 'Feasibility · Development loop', '161.6 ms vs 451.9 ms', '623.3 ms', '5.3 ms vs 86.9 ms', '68.9 MiB vs 0.36 MiB', 'not general developer productivity', 'make bench-development-loop']) {
  check(developmentLoop.includes(expected), `development loop page must include ${expected}`);
}

const dependency = read('docs/research/dependency-economics.html');
for (const expected of ['A case study of framework composition, marginal dependency adoption, controlled application evolution and validation scaling thresholds', 'Controlled evidence · Decision workload', 'Valibot', 'TypeBox', 'itty-router', 'Kita HTML', 'Drizzle ORM', 'D2 marginal dependency evidence', 'D3 evolution economics evidence', 'Interleaved boundary mechanism diagnostic', 'in-process microbenchmarks', 'mixed JSON/form semantics', 'separate sequential probe executions', 'transactional status history', 'store-owned', 'make bench-decision-workload', 'D4 validation scaling evidence', 'row-count precedence', 'manual / TypeBox / Valibot']) {
  check(dependency.includes(expected), `dependency economics page must include ${expected}`);
}

const rendering = read('docs/research/rendering-economics.html');
for (const expected of ['Controlled evidence · Rendering', '10.57–10.83×', '0.09–0.17 µs', 'not HTTP time-to-first-byte', 'make bench-rendering']) {
  check(rendering.includes(expected), `rendering page must include ${expected}`);
}

function sourceExistsForHtmlLink(baseFile, href) {
  if (href.startsWith('http') || href.startsWith('#') || href.startsWith('mailto:')) {
    return true;
  }
  const clean = href.split('#')[0].split('?')[0];
  if (clean === '') {
    return true;
  }
  const target = resolve(dirname(join(root, baseFile)), clean);
  if (existsSync(target)) {
    return true;
  }
  if (target.endsWith('.html') && existsSync(target.replace(/\.html$/, '.md'))) {
    return true;
  }
  return false;
}

for (const path of required.filter((entry) => entry.endsWith('.html') && !entry.startsWith('docs/_layouts/'))) {
  const html = read(path);
  for (const match of html.matchAll(/href="([^"]+)"/g)) {
    check(sourceExistsForHtmlLink(path, match[1]), `${path} has broken local link ${match[1]}`);
  }
  for (const match of html.matchAll(/src="([^"]+)"/g)) {
    check(sourceExistsForHtmlLink(path, match[1]), `${path} has broken local source ${match[1]}`);
  }
}

if (failures.length > 0) {
  console.error(failures.map((failure) => `- ${failure}`).join('\n'));
  process.exit(1);
}
console.log('public pages structural assertions passed');
