#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, platform as osPlatform, release as osRelease, arch as osArch } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profile = process.env.AOT_FACTORIAL_PROFILE === 'ci' ? 'ci' : 'full';
const bun = process.env.BUN_BIN ?? 'bun';

function run(command, args) {
  const started = performance.now();
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8' });
  return {
    command: [command, ...args],
    wallMs: performance.now() - started,
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    stdoutTail: (result.stdout ?? '').slice(-4000),
    stderrTail: (result.stderr ?? '').slice(-4000),
  };
}

function fileInfo(path) {
  try {
    return { path, bytes: statSync(join(root, path)).size };
  } catch {
    return { path, bytes: null };
  }
}

function compilerEvidence(id, source, output) {
  const explain = run(bun, ['compile', '--explain', source, '--outfile', output]);
  const guards = run(bun, ['compile', '--explain=guards', source, '--outfile', 'artifacts-dt3-factorial/explain-scratch']);
  const allocations = run(bun, ['compile', '--explain=allocations', source, '--outfile', 'artifacts-dt3-factorial/explain-scratch']);
  return {
    id,
    source,
    compile: {
      command: explain.command,
      wallMs: explain.wallMs,
      exitCode: explain.exitCode,
      signal: explain.signal,
      stdoutTail: explain.stdoutTail,
      stderrTail: explain.stderrTail,
      explain: explain.stderr,
    },
    guards: {
      wallMs: guards.wallMs,
      exitCode: guards.exitCode,
      report: guards.stderr,
    },
    allocations: {
      wallMs: allocations.wallMs,
      exitCode: allocations.exitCode,
      report: allocations.stderr,
    },
    outputs: [fileInfo(output)],
  };
}

rmSync(join(root, 'artifacts-dt3-factorial'), { recursive: true, force: true });
mkdirSync(join(root, 'artifacts-dt3-factorial'), { recursive: true });
mkdirSync(join(root, 'benchmarks/results'), { recursive: true });

const helper = run('cc', [
  '-O2',
  '-Wall',
  '-Wextra',
  '-Werror',
  '-o',
  'artifacts-dt3-factorial/measure-process',
  'scripts/measure-process.c',
]);

const rust = run('rustc', [
  '-O',
  '-C',
  'strip=symbols',
  'src/tooling-dt3/css-analyzer-factorial.rs',
  '-o',
  'artifacts-dt3-factorial/css-analyzer-rust',
]);

const artifact = {
  experiment: 'developer-tooling-economics-dt3-factorial',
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
  builds: [
    { id: 'measure-process-helper', ...helper, outputs: [fileInfo('artifacts-dt3-factorial/measure-process')] },
    { id: 'rust-release', ...rust, outputs: [fileInfo('artifacts-dt3-factorial/css-analyzer-rust')] },
    compilerEvidence('bun-aot-a-string-orig-hash', 'src/tooling-dt3/css-analyzer-factorial-a-string-orig-hash.ts', 'artifacts-dt3-factorial/css-analyzer-a-aot'),
    compilerEvidence('bun-aot-b-string-opt-hash', 'src/tooling-dt3/css-analyzer-factorial-b-string-opt-hash.ts', 'artifacts-dt3-factorial/css-analyzer-b-aot'),
    compilerEvidence('bun-aot-c-byte-orig-hash', 'src/tooling-dt3/css-analyzer-factorial-c-byte-orig-hash.ts', 'artifacts-dt3-factorial/css-analyzer-c-aot'),
    compilerEvidence('bun-aot-d-byte-opt-hash', 'src/tooling-dt3/css-analyzer-factorial-d-byte-opt-hash.ts', 'artifacts-dt3-factorial/css-analyzer-d-aot'),
  ],
};

const output = profile === 'ci'
  ? 'benchmarks/results/ci-aot-oriented-factorial-build.json'
  : 'benchmarks/results/aot-oriented-factorial-build.json';
writeFileSync(join(root, output), `${JSON.stringify(artifact, null, 2)}\n`);
console.log(`wrote ${output}`);

const failed = artifact.builds.some((build) => {
  if (build.exitCode !== undefined) return build.exitCode !== 0;
  return build.compile.exitCode !== 0 || build.guards.exitCode !== 0 || build.allocations.exitCode !== 0;
});
if (failed) process.exitCode = 1;
