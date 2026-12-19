#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bun = process.env.BUN_BIN ?? 'bun';
const node = process.env.NODE_BIN ?? 'node';

function commandOutput(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
  });
  return {
    exitCode: result.status,
    stdout: (result.stdout ?? '').trim(),
    stderr: (result.stderr ?? '').trim(),
  };
}

function executableInfo(command) {
  const result = spawnSync('which', [command], {
    cwd: root,
    encoding: 'utf8',
  });
  const path = (result.stdout ?? '').trim();
  let bytes = null;
  if (path !== '') {
    try {
      bytes = statSync(path).size;
    } catch {
      bytes = null;
    }
  }
  return { path: path === '' ? null : path, bytes };
}

function runBuild(id, args, outputs) {
  const started = performance.now();
  const result = spawnSync(bun, args, {
    cwd: root,
    encoding: 'utf8',
  });
  const wallMs = performance.now() - started;
  const stdout = result.stdout ?? '';
  const reportedPhasesMs = Object.fromEntries(
    [...stdout.matchAll(/\[(\d+(?:\.\d+)?)ms\]\s+(bundle|check|compile)\s/g)]
      .map((match) => [match[2], Number(match[1])]),
  );
  return {
    id,
    command: [bun, ...args],
    wallMs,
    reportedPhasesMs,
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: stdout.slice(-4000),
    stderrTail: (result.stderr ?? '').slice(-4000),
    outputs: outputs.map((path) => {
      const absolutePath = join(root, path);
      let bytes = null;
      try {
        bytes = statSync(absolutePath).size;
      } catch {
        bytes = null;
      }
      return { path, bytes };
    }),
  };
}

function runExplain(id, entrypoint, output) {
  const result = spawnSync(bun, [
    'check',
    '--no-script',
    '--aot',
    '--explain=json',
    entrypoint,
  ], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.status === 0) {
    writeFileSync(join(root, output), result.stdout ?? '');
  }
  return {
    id,
    command: [bun, 'check', '--no-script', '--aot', '--explain=json', entrypoint],
    exitCode: result.status,
    output,
    stdoutBytes: (result.stdout ?? '').length,
    stderrTail: (result.stderr ?? '').slice(-1000),
  };
}

function compileMeasurementHelper() {
  const started = performance.now();
  const args = [
    '-O2',
    '-Wall',
    '-Wextra',
    '-Werror',
    '-o',
    'artifacts/measure-process',
    'scripts/measure-process.c',
  ];
  const result = spawnSync('cc', args, {
    cwd: root,
    encoding: 'utf8',
  });
  let bytes = null;
  try {
    bytes = statSync(join(root, 'artifacts/measure-process')).size;
  } catch {
    bytes = null;
  }
  return {
    id: 'measure-process-helper',
    command: ['cc', ...args],
    wallMs: performance.now() - started,
    exitCode: result.status,
    stdoutTail: (result.stdout ?? '').slice(-1000),
    stderrTail: (result.stderr ?? '').slice(-1000),
    output: 'artifacts/measure-process',
    bytes,
  };
}

rmSync(join(root, 'dist'), { recursive: true, force: true });
rmSync(join(root, 'artifacts'), { recursive: true, force: true });
mkdirSync(join(root, 'dist'), { recursive: true });
mkdirSync(join(root, 'artifacts'), { recursive: true });
mkdirSync(join(root, 'benchmarks/results'), { recursive: true });

const measurementHelper = compileMeasurementHelper();

const builds = [
  runBuild(
    'shared-node-bundle',
    [
      'build',
      'src/workloads/cli-typed.ts',
      'src/workloads/cli-dynamic.ts',
      'src/workloads/cli-normalized.ts',
      'src/workloads/server.ts',
      '--outdir',
      'dist',
      '--target',
      'node',
      '--minify',
    ],
    ['dist/cli-typed.js', 'dist/cli-dynamic.js', 'dist/cli-normalized.js', 'dist/server.js'],
  ),
  runBuild(
    'bun-aot-cli',
    [
      'compile',
      '--production',
      'src/workloads/cli-typed.ts',
      '--outfile',
      'artifacts/cli-typed-aot',
    ],
    ['artifacts/cli-typed-aot'],
  ),
  runBuild(
    'bun-aot-cli-dynamic',
    [
      'compile',
      '--production',
      'src/workloads/cli-dynamic.ts',
      '--outfile',
      'artifacts/cli-dynamic-aot',
    ],
    ['artifacts/cli-dynamic-aot'],
  ),
  runBuild(
    'bun-aot-cli-normalized',
    [
      'compile',
      '--production',
      'src/workloads/cli-normalized.ts',
      '--outfile',
      'artifacts/cli-normalized-aot',
    ],
    ['artifacts/cli-normalized-aot'],
  ),
  runBuild(
    'bun-aot-server',
    [
      'compile',
      '--production',
      'src/workloads/server.ts',
      '--outfile',
      'artifacts/server-aot',
    ],
    ['artifacts/server-aot'],
  ),
];

const explanations = [
  runExplain('bun-aot-cli', 'src/workloads/cli-typed.ts', 'benchmarks/results/cli-typed-aot-explain.jsonl'),
  runExplain('bun-aot-cli-dynamic', 'src/workloads/cli-dynamic.ts', 'benchmarks/results/cli-dynamic-aot-explain.jsonl'),
  runExplain('bun-aot-cli-normalized', 'src/workloads/cli-normalized.ts', 'benchmarks/results/cli-normalized-aot-explain.jsonl'),
  runExplain('bun-aot-server', 'src/workloads/server.ts', 'benchmarks/results/server-aot-explain.jsonl'),
];

const artifact = {
  experiment: 'aot-runtime-shift',
  phase: 'build',
  generatedAt: new Date().toISOString(),
  platform: {
    platform: process.platform,
    arch: process.arch,
    cpuCount: cpus().length,
  },
  toolchains: {
    node: commandOutput(node, ['--version']),
    bun: commandOutput(bun, ['--version']),
    bunRevision: commandOutput(bun, ['--revision']),
    nodeExecutable: executableInfo(node),
    bunExecutable: executableInfo(bun),
  },
  measurementHelper,
  builds,
  explanations,
};

writeFileSync(
  join(root, 'benchmarks/results/aot-build.json'),
  `${JSON.stringify(artifact, null, 2)}\n`,
);

const failed = builds.filter((build) => build.exitCode !== 0 || build.outputs.some((output) => output.bytes === null));
for (const build of builds) {
  const outputs = build.outputs.map((output) => `${output.path}=${output.bytes ?? 'missing'} bytes`).join(', ');
  console.log(`${build.id}: exit=${build.exitCode} wall=${build.wallMs.toFixed(1)}ms ${outputs}`);
}

const failedExplanations = explanations.filter((explanation) => explanation.exitCode !== 0 || explanation.stdoutBytes === 0);
const helperFailed = measurementHelper.exitCode !== 0 || measurementHelper.bytes === null;
if (helperFailed || failed.length > 0 || failedExplanations.length > 0) {
  if (helperFailed) {
    console.error('measurement helper build failed');
  }
  if (failed.length > 0) {
    console.error(`build failed: ${failed.map((build) => build.id).join(', ')}`);
  }
  if (failedExplanations.length > 0) {
    console.error(`AOT explanation failed: ${failedExplanations.map((explanation) => explanation.id).join(', ')}`);
  }
  process.exit(1);
}
