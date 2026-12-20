#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, platform as osPlatform, release as osRelease, arch as osArch } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profile = process.env.TOOLING_ECONOMICS_PROFILE === 'ci' ? 'ci' : 'full';
const bun = process.env.BUN_BIN ?? 'bun';

function run(command, args) {
  const started = performance.now();
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
  });
  return {
    command: [command, ...args],
    wallMs: performance.now() - started,
    exitCode: result.status,
    signal: result.signal,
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

rmSync(join(root, 'artifacts-tooling'), { recursive: true, force: true });
mkdirSync(join(root, 'artifacts-tooling'), { recursive: true });
mkdirSync(join(root, 'benchmarks/results'), { recursive: true });

const helper = run('cc', [
  '-O2',
  '-Wall',
  '-Wextra',
  '-Werror',
  '-o',
  'artifacts-tooling/measure-process',
  'scripts/measure-process.c',
]);

const bytecode = run(bun, [
  'build',
  '--compile',
  '--bytecode',
  'node_modules/stylelint/bin/stylelint.mjs',
  '--outfile',
  'artifacts-tooling/stylelint-bytecode',
]);

const bytecodeEsm = run(bun, [
  'build',
  '--compile',
  '--bytecode',
  '--format=esm',
  '--asset=node_modules/stylelint/package.json',
  'node_modules/stylelint/bin/stylelint.mjs',
  '--outfile',
  'artifacts-tooling/stylelint-bytecode-esm',
]);

const aot = run(bun, [
  'compile',
  'node_modules/stylelint/bin/stylelint.mjs',
  '--aot-allow-code-from-disk',
  '--outfile',
  'artifacts-tooling/stylelint-aot',
]);

const artifact = {
  experiment: 'developer-tooling-economics-dt1',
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
  },
  builds: [
    { id: 'measure-process-helper', ...helper, outputs: [fileInfo('artifacts-tooling/measure-process')] },
    { id: 'stylelint-bytecode', ...bytecode, outputs: [fileInfo('artifacts-tooling/stylelint-bytecode')] },
    { id: 'stylelint-bytecode-esm-package-asset', ...bytecodeEsm, outputs: [fileInfo('artifacts-tooling/stylelint-bytecode-esm')] },
    { id: 'stylelint-aot-allow-disk-code', ...aot, outputs: [fileInfo('artifacts-tooling/stylelint-aot')] },
  ],
};

const output = profile === 'ci'
  ? 'benchmarks/results/ci-tooling-economics-build.json'
  : 'benchmarks/results/tooling-economics-build.json';
writeFileSync(join(root, output), `${JSON.stringify(artifact, null, 2)}\n`);
console.log(`wrote ${output}`);

if (helper.exitCode !== 0 || bytecode.exitCode !== 0 || bytecodeEsm.exitCode !== 0 || aot.exitCode !== 0) {
  process.exitCode = 1;
}
