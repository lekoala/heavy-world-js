#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, platform as osPlatform, release as osRelease, arch as osArch } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profile = process.env.DEVELOPMENT_LOOP_PROFILE === 'ci' ? 'ci' : 'full';
const bun = process.env.BUN_BIN ?? 'bun';
const artifactDir = join(root, 'artifacts-dle');

const scenarios = [
  {
    id: 'base',
    typeScript: 'src/tooling-dt3/css-analyzer-factorial-d-byte-opt-hash.ts',
    rust: 'src/tooling-dt3/css-analyzer-factorial.rs',
  },
  {
    id: 'empty-rules',
    typeScript: 'src/tooling-dle/css-analyzer-ts-empty-rules.ts',
    rust: 'src/tooling-dle/css-analyzer-rust-empty-rules.rs',
  },
  {
    id: 'important-whitespace',
    typeScript: 'src/tooling-dle/css-analyzer-ts-important-whitespace.ts',
    rust: 'src/tooling-dle/css-analyzer-rust-important-whitespace.rs',
  },
  {
    id: 'text-output',
    typeScript: 'src/tooling-dle/css-analyzer-ts-text-output.ts',
    rust: 'src/tooling-dle/css-analyzer-rust-text-output.rs',
  },
];

function run(command, args) {
  const started = performance.now();
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8' });
  return {
    command: [command, ...args],
    wallMs: performance.now() - started,
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: (result.stdout ?? '').slice(-2000),
    stderrTail: (result.stderr ?? '').slice(-2000),
  };
}

function fileInfo(path) {
  try {
    return { path, bytes: statSync(join(root, path)).size };
  } catch {
    return { path, bytes: null };
  }
}

rmSync(artifactDir, { recursive: true, force: true });
mkdirSync(artifactDir, { recursive: true });
mkdirSync(join(root, 'benchmarks/results'), { recursive: true });

const helper = run('cc', [
  '-O2',
  '-Wall',
  '-Wextra',
  '-Werror',
  '-o',
  'artifacts-dle/measure-process',
  'scripts/measure-process.c',
]);

const builds = [{ id: 'measure-process-helper', ...helper, outputs: [fileInfo('artifacts-dle/measure-process')] }];
const failures = [];
if (helper.exitCode !== 0) failures.push('measure-process helper build failed');

for (const scenario of scenarios) {
  const aotOutput = `artifacts-dle/css-analyzer-${scenario.id}-bun-aot`;
  const rustOutput = `artifacts-dle/css-analyzer-${scenario.id}-rust`;
  const aot = run(bun, ['compile', scenario.typeScript, '--outfile', aotOutput]);
  const rust = run('rustc', ['-O', '-C', 'strip=symbols', scenario.rust, '-o', rustOutput]);
  builds.push({ id: `${scenario.id}-bun-aot`, scenario: scenario.id, ...aot, outputs: [fileInfo(aotOutput)] });
  builds.push({ id: `${scenario.id}-rust-release`, scenario: scenario.id, ...rust, outputs: [fileInfo(rustOutput)] });
  if (aot.exitCode !== 0) failures.push(`${scenario.id} Bun AOT build failed`);
  if (rust.exitCode !== 0) failures.push(`${scenario.id} Rust build failed`);
}

const artifact = {
  experiment: 'development-loop-economics',
  phase: 'build',
  generatedAt: new Date().toISOString(),
  profile,
  platform: {
    platform: osPlatform(),
    release: osRelease(),
    arch: osArch(),
    cpuCount: cpus().length,
    cpuModel: cpus()[0]?.model ?? null,
  },
  toolchains: {
    bun: (spawnSync(bun, ['--version'], { encoding: 'utf8' }).stdout ?? '').trim(),
    node: process.version,
    rustc: (spawnSync('rustc', ['--version'], { encoding: 'utf8' }).stdout ?? '').trim(),
  },
  scenarios,
  builds,
  failures,
};

const output = profile === 'ci'
  ? join(root, 'benchmarks/results/ci-development-loop-economics-build.json')
  : join(root, 'benchmarks/results/development-loop-economics-build.json');
writeFileSync(output, `${JSON.stringify(artifact, null, 2)}\n`);
console.log(`wrote ${output}`);
if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exit(1);
}
