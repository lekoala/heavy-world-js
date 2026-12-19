#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { arch as osArch, cpus, platform as osPlatform, release as osRelease } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bun = process.env.BUN_BIN ?? 'bun';
const entries = ['native-server', 'hono-server', 'elysia-server'];
const packageManifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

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

function outputInfo(path) {
  let bytes = null;
  try {
    bytes = statSync(join(root, path)).size;
  } catch {
    bytes = null;
  }
  return { path, bytes };
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function summarizeBuild(id, results) {
  const last = results.at(-1);
  const reportedPhasesMs = {};
  for (const phase of ['bundle', 'check', 'compile']) {
    const values = results
      .map((result) => result.reportedPhasesMs[phase])
      .filter((value) => Number.isFinite(value));
    if (values.length > 0) {
      reportedPhasesMs[phase] = median(values);
    }
  }
  return {
    ...last,
    wallMs: median(results.map((result) => result.wallMs)),
    reportedPhasesMs,
    repetitions: results.map((result) => ({
      wallMs: result.wallMs,
      reportedPhasesMs: result.reportedPhasesMs,
      exitCode: result.exitCode,
      signal: result.signal,
    })),
  };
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
    outputs: outputs.map(outputInfo),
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
    maxBuffer: 32 * 1024 * 1024,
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

rmSync(join(root, 'dist-transfer'), { recursive: true, force: true });
rmSync(join(root, 'artifacts-transfer'), { recursive: true, force: true });
mkdirSync(join(root, 'dist-transfer'), { recursive: true });
mkdirSync(join(root, 'artifacts-transfer'), { recursive: true });
mkdirSync(join(root, 'benchmarks/results'), { recursive: true });

const entrypoints = entries.map((entry) => `src/transfer/${entry}.ts`);
const bundleOutputs = entries.map((entry) => `dist-transfer/${entry}.js`);

const configuredBuildRepetitions = Number(process.env.TRANSFER_BUILD_REPETITIONS ?? '3');
const buildRepetitions = Number.isSafeInteger(configuredBuildRepetitions) && configuredBuildRepetitions > 0
  ? configuredBuildRepetitions
  : 3;
const bundleResults = [];
const aotResults = Object.fromEntries(entries.map((entry) => [entry, []]));
for (let repetition = 0; repetition < buildRepetitions; repetition += 1) {
  bundleResults.push(runBuild(
    'transfer-bundles',
    [
      'build',
      ...entrypoints,
      '--outdir',
      'dist-transfer',
      '--target',
      'bun',
      '--minify',
    ],
    bundleOutputs,
  ));
  const orderedEntries = [
    ...entries.slice(repetition % entries.length),
    ...entries.slice(0, repetition % entries.length),
  ];
  for (const entry of orderedEntries) {
    aotResults[entry].push(runBuild(
      `transfer-aot-${entry}`,
      [
        'compile',
        '--production',
        `src/transfer/${entry}.ts`,
        '--outfile',
        `artifacts-transfer/${entry}-aot`,
      ],
      [`artifacts-transfer/${entry}-aot`],
    ));
  }
}

const builds = [
  summarizeBuild('transfer-bundles', bundleResults),
  ...entries.map((entry) => summarizeBuild(`transfer-aot-${entry}`, aotResults[entry])),
];

const explanations = entries.map((entry) => runExplain(
  `transfer-aot-${entry}`,
  `src/transfer/${entry}.ts`,
  `benchmarks/results/transfer-${entry}-explain.jsonl`,
));

const artifact = {
  experiment: 'runtime-shift-transfer',
  phase: 'build',
  generatedAt: new Date().toISOString(),
  buildRepetitions,
  platform: {
    platform: osPlatform(),
    release: osRelease(),
    arch: osArch(),
    cpuCount: cpus().length,
    cpuModel: cpus()[0]?.model ?? null,
  },
  toolchains: {
    bun: commandOutput(bun, ['--version']),
    bunRevision: commandOutput(bun, ['--revision']),
    bunExecutable: executableInfo(bun),
  },
  dependencies: {
    elysia: packageManifest.dependencies.elysia,
    hono: packageManifest.dependencies.hono,
  },
  builds,
  explanations,
};

writeFileSync(
  join(root, 'benchmarks/results/transfer-build.json'),
  `${JSON.stringify(artifact, null, 2)}\n`,
);

const failed = builds.filter((build) => build.exitCode !== 0
  || build.repetitions.some((repetition) => repetition.exitCode !== 0)
  || build.outputs.some((output) => output.bytes === null));
for (const build of builds) {
  const outputs = build.outputs.map((output) => `${output.path}=${output.bytes ?? 'missing'} bytes`).join(', ');
  console.log(`${build.id}: exit=${build.exitCode} wall=${build.wallMs.toFixed(1)}ms ${outputs}`);
}

const failedExplanations = explanations.filter((explanation) => explanation.exitCode !== 0 || explanation.stdoutBytes === 0);
if (failed.length > 0 || failedExplanations.length > 0) {
  if (failed.length > 0) {
    console.error(`build failed: ${failed.map((build) => build.id).join(', ')}`);
  }
  if (failedExplanations.length > 0) {
    console.error(`AOT explanation failed: ${failedExplanations.map((explanation) => explanation.id).join(', ')}`);
  }
  process.exit(1);
}
