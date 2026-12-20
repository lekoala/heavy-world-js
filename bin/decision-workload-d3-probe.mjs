#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ci = process.argv.includes('--ci');
const typecheckRepetitions = Number(process.env.D3_TYPECHECK_REPETITIONS ?? (ci ? 3 : 31));
const contractRepetitions = ci ? 2 : 3;
const artifactArgument = process.argv.includes('--artifact')
  ? process.argv[process.argv.indexOf('--artifact') + 1]
  : join(root, `benchmarks/results/${ci ? 'ci-' : ''}decision-workload-d3-evolution-economics.json`);
if (!artifactArgument) {
  throw new Error('artifact path is required');
}
const artifactPath = resolve(root, artifactArgument);
const only = process.argv.find((argument) => argument.startsWith('--only='))?.slice('--only='.length);

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

const patchesRoot = 'experiments/decision-workload/d3-patches';
const cells = [
  ...['native', 'hono', 'elysia', 'itty-routing', 'typebox-validation', 'kita-rendering', 'drizzle-persistence'].map((variant) => ({
    id: `delete-order:${variant}`,
    scenario: 'delete-order',
    variant,
    patch: `${patchesRoot}/delete-order/${variant}.patch`,
    contractScenario: 'delete-order',
  })),
  ...['native', 'hono', 'elysia'].map((variant) => ({
    id: `contextual-permission:${variant}`,
    scenario: 'contextual-permission',
    variant,
    patch: `${patchesRoot}/contextual-permission/shared-sql.patch`,
    contractScenario: 'contextual-permission',
  })),
  ...['native', 'hono', 'elysia', 'typebox-validation', 'kita-rendering'].map((variant) => ({
    id: `optional-customer-email:${variant}`,
    scenario: 'optional-customer-email',
    variant,
    patch: `${patchesRoot}/optional-customer-email/${variant}.patch`,
    contractScenario: 'optional-customer-email',
  })),
  ...['native', 'drizzle-persistence', 'kita-rendering'].map((variant) => ({
    id: `status-history:${variant}`,
    scenario: 'status-history',
    variant,
    patch: `${patchesRoot}/status-history/${variant}.patch`,
    contractScenario: 'status-history',
  })),
  ...['native', 'drizzle-persistence', 'kita-rendering'].map((variant) => ({
    id: `sku-filter:${variant}`,
    scenario: 'sku-filter',
    variant,
    patch: `${patchesRoot}/sku-filter/${variant}.patch`,
    contractScenario: 'sku-filter',
  })),
  {
    id: 'dependency-update:hono',
    scenario: 'dependency-update',
    variant: 'hono',
    patch: `${patchesRoot}/dependency-update/hono.patch`,
    contractScenario: 'dependency-update',
    dependencyUpdate: { package: 'hono', from: '4.13.24', to: '5.0.3', kind: 'major' },
  },
  {
    id: 'dependency-update:hono-valibot',
    scenario: 'dependency-update',
    variant: 'hono',
    patch: `${patchesRoot}/dependency-update/hono-valibot.patch`,
    contractScenario: 'dependency-update',
    dependencyUpdate: { package: 'valibot', from: '1.5.0', to: '1.6.0', kind: 'minor' },
  },
  {
    id: 'dependency-update:elysia',
    scenario: 'dependency-update',
    variant: 'elysia',
    patch: `${patchesRoot}/dependency-update/elysia.patch`,
    contractScenario: 'dependency-update',
    dependencyUpdate: { package: 'elysia', from: '1.4.32', to: '1.4.34', kind: 'patch' },
  },
];

function boundaryFor(path) {
  if (path === 'package.json' || path === 'bun.lock') return 'dependency-manifest';
  if (path.includes('/app.ts') || path.includes('/server.ts')) return 'composition';
  if (path.includes('/validation.ts') || path.includes('/order-candidate.ts') || path.includes('/order-form.ts')) return 'validation';
  if (path.includes('/views.ts') || path.includes('/views.tsx')) return 'rendering';
  if (path.includes('/store.ts') || path.includes('/schema.ts')) return 'persistence';
  if (path.includes('/types.ts')) return 'shared-contract';
  return 'support';
}

function parsePatchSurface(patchText) {
  const files = [];
  const byBoundary = {};
  let currentFile = null;
  let current = null;
  function finish() {
    if (!currentFile || !current) return;
    files.push({ path: currentFile, boundary: boundaryFor(currentFile), ...current });
    const boundary = boundaryFor(currentFile);
    byBoundary[boundary] ??= { files: 0, addedLines: 0, deletedLines: 0 };
    byBoundary[boundary].files += 1;
    byBoundary[boundary].addedLines += current.addedLines;
    byBoundary[boundary].deletedLines += current.deletedLines;
  }
  for (const line of patchText.split('\n')) {
    if (line.startsWith('diff --git ')) {
      finish();
      const match = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
      currentFile = match ? match[2] : 'unknown';
      current = { addedLines: 0, deletedLines: 0 };
      continue;
    }
    if (!current || line.startsWith('+++') || line.startsWith('---')) {
      continue;
    }
    if (line.startsWith('+') && line.slice(1).trim().length > 0) {
      current.addedLines += 1;
    } else if (line.startsWith('-') && line.slice(1).trim().length > 0) {
      current.deletedLines += 1;
    }
  }
  finish();
  return {
    filesChanged: files.length,
    addedLines: files.reduce((sum, file) => sum + file.addedLines, 0),
    deletedLines: files.reduce((sum, file) => sum + file.deletedLines, 0),
    patchBytes: Buffer.byteLength(patchText, 'utf8'),
    files,
    byBoundary,
  };
}

function run(command, args, cwd, timeout = 60000) {
  const started = performance.now();
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    timeout,
    env: { ...process.env, CI: '1' },
  });
  return {
    wallMs: performance.now() - started,
    exitCode: result.status,
    signal: result.signal,
    stdoutTail: (result.stdout ?? '').slice(-1200),
    stderrTail: (result.stderr ?? '').slice(-1200),
  };
}

function prepareWorkspace(cell) {
  const workspace = mkdtempSync(join(tmpdir(), `d3-${cell.scenario}-`));
  cpSync(join(root, 'src'), join(workspace, 'src'), { recursive: true });
  mkdirSync(join(workspace, 'tests'), { recursive: true });
  copyFileSync(join(root, 'tests/decision-workload-d3-contract.mjs'), join(workspace, 'tests/decision-workload-d3-contract.mjs'));
  for (const file of ['package.json', 'bun.lock', 'tsconfig.json']) {
    copyFileSync(join(root, file), join(workspace, file));
  }
  return workspace;
}

function applyPatch(cell, workspace, reverse = false) {
  const patchPath = join(root, cell.patch);
  const direction = reverse ? '-R' : null;
  const checkArguments = ['apply', '--check', ...(direction ? [direction] : []), patchPath];
  const check = run('git', checkArguments, workspace);
  if (check.exitCode !== 0) {
    throw new Error(`${cell.id} patch does not apply cleanly${reverse ? ' in reverse' : ''}: ${check.stderrTail}`);
  }
  const applied = run('git', ['apply', ...(direction ? [direction] : []), patchPath], workspace);
  if (applied.exitCode !== 0) {
    throw new Error(`${cell.id} patch application failed${reverse ? ' in reverse' : ''}: ${applied.stderrTail}`);
  }
}

function measureSingleTypecheck(workspace, variant) {
  const sample = run('bun', ['check', '--no-script', `src/decision-workload/${variant}/server.ts`], workspace, 60000);
  if (sample.exitCode !== 0) {
    throw new Error(`${variant} typecheck failed: ${sample.stderrTail || sample.stdoutTail}`);
  }
  return sample;
}

function measureRepeatedTypecheck(workspace, variant) {
  const samples = [];
  for (let index = 0; index < typecheckRepetitions; index += 1) {
    samples.push(measureSingleTypecheck(workspace, variant));
  }
  return {
    repetitions: samples.length,
    samplesMs: samples.map((sample) => sample.wallMs),
    medianMs: median(samples.map((sample) => sample.wallMs)),
    exitCodes: [...new Set(samples.map((sample) => sample.exitCode))],
  };
}

function pairedTypecheckResult(cell, baseline, evolved, design, order) {
  const paired = design === 'paired-interleaved-reverse-patch';
  const pairDeltasMs = paired ? evolved.samplesMs.map((sample, index) => sample - baseline.samplesMs[index]) : null;
  return {
    design,
    order,
    repetitions: typecheckRepetitions,
    baselineSamplesMs: baseline.samplesMs,
    evolvedSamplesMs: evolved.samplesMs,
    baselineMedianMs: baseline.medianMs,
    evolvedMedianMs: evolved.medianMs,
    medianMs: evolved.medianMs,
    pairDeltasMs,
    deltaMs: pairDeltasMs ? median(pairDeltasMs) : evolved.medianMs - baseline.medianMs,
    exitCodes: [...new Set([...baseline.exitCodes, ...evolved.exitCodes])],
  };
}

function measurePairedTypechecks(cell, workspace) {
  const baselineFirst = Number.parseInt(sha256(cell.id).slice(0, 2), 16) % 2 === 0;
  const baselineSamples = [];
  const evolvedSamples = [];
  for (let index = 0; index < typecheckRepetitions; index += 1) {
    if (baselineFirst) {
      baselineSamples.push(measureSingleTypecheck(workspace, cell.variant));
      applyPatch(cell, workspace);
      evolvedSamples.push(measureSingleTypecheck(workspace, cell.variant));
      applyPatch(cell, workspace, true);
    } else {
      applyPatch(cell, workspace);
      evolvedSamples.push(measureSingleTypecheck(workspace, cell.variant));
      applyPatch(cell, workspace, true);
      baselineSamples.push(measureSingleTypecheck(workspace, cell.variant));
    }
  }
  const summarize = (samples) => ({
    repetitions: samples.length,
    samplesMs: samples.map((sample) => sample.wallMs),
    medianMs: median(samples.map((sample) => sample.wallMs)),
    exitCodes: [...new Set(samples.map((sample) => sample.exitCode))],
  });
  return pairedTypecheckResult(
    cell.id,
    summarize(baselineSamples),
    summarize(evolvedSamples),
    'paired-interleaved-reverse-patch',
    baselineFirst ? 'baseline-first' : 'evolved-first',
  );
}

function measureCell(cell) {
  const workspace = prepareWorkspace(cell);
  try {
    symlinkSync(join(root, 'node_modules'), join(workspace, 'node_modules'), 'dir');
    let install = null;
    let typecheck;
    if (cell.dependencyUpdate) {
      const baseline = measureRepeatedTypecheck(workspace, cell.variant);
      unlinkSync(join(workspace, 'node_modules'));
      applyPatch(cell, workspace);
      install = run('bun', ['install', '--frozen-lockfile', '--ignore-scripts'], workspace, 120000);
      if (install.exitCode !== 0) {
        throw new Error(`${cell.id} dependency installation failed: ${install.stderrTail}`);
      }
      const installedPackage = JSON.parse(readFileSync(join(workspace, 'node_modules', cell.dependencyUpdate.package, 'package.json'), 'utf8'));
      if (installedPackage.version !== cell.dependencyUpdate.to) {
        throw new Error(`${cell.id} installed ${cell.dependencyUpdate.package} ${installedPackage.version}, expected ${cell.dependencyUpdate.to}`);
      }
      install.installedVersion = installedPackage.version;
      const evolved = measureRepeatedTypecheck(workspace, cell.variant);
      typecheck = pairedTypecheckResult(cell.id, baseline, evolved, 'sequential-before-after-install', 'baseline-first');
    } else {
      typecheck = measurePairedTypechecks(cell, workspace);
      applyPatch(cell, workspace);
    }

    const contractSamples = [];
    for (let index = 0; index < contractRepetitions; index += 1) {
      const contract = run('node', ['tests/decision-workload-d3-contract.mjs', `--scenario=${cell.contractScenario}`, `--variant=${cell.variant}`], workspace, 90000);
      if (contract.exitCode !== 0) {
        throw new Error(`${cell.id} scenario contract failed: ${contract.stderrTail || contract.stdoutTail}`);
      }
      contractSamples.push({ wallMs: contract.wallMs, exitCode: contract.exitCode, outputTail: contract.stdoutTail });
    }

    const patchText = readFileSync(join(root, cell.patch), 'utf8');
    return {
      id: cell.id,
      scenario: cell.scenario,
      variant: cell.variant,
      patch: cell.patch,
      patchSha256: sha256(patchText),
      dependencyUpdate: cell.dependencyUpdate ?? null,
      surface: parsePatchSurface(patchText),
      validation: {
        install: install ? { wallMs: install.wallMs, exitCode: install.exitCode, installedVersion: install.installedVersion } : null,
        typecheck,
        contract: {
          repetitions: contractSamples.length,
          samplesMs: contractSamples.map((sample) => sample.wallMs),
          medianMs: median(contractSamples.map((sample) => sample.wallMs)),
          exitCodes: [...new Set(contractSamples.map((sample) => sample.exitCode))],
          outputTail: contractSamples.at(-1)?.outputTail ?? '',
        },
      },
    };
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

const selectedCells = only ? cells.filter((cell) => cell.id === only) : cells;
if (selectedCells.length === 0) {
  throw new Error(`unknown D3 cell: ${only}`);
}
if (only && existsSync(artifactPath) && !process.argv.includes('--force')) {
  throw new Error(`refusing to overwrite ${artifactPath} with a partial --only artifact; use --force or a temporary artifact path`);
}

const results = [];
for (const cell of selectedCells) {
  console.log(`measuring ${cell.id}`);
  results.push(measureCell(cell));
}

const artifact = {
  schemaVersion: 1,
  artifact: 'decision-workload-d3-evolution-economics',
  generatedAt: new Date().toISOString(),
  profile: ci ? 'ci' : 'full',
  runtime: {
    bunVersion: spawnSync('bun', ['--version'], { encoding: 'utf8' }).stdout.trim(),
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    logicalCpus: cpus().length,
  },
  measurementNote: 'independent scenario patches are applied to clean temporary copies of the post-D2 Decision Workload; patch surface, paired before/after typecheck wall time, dependency-install wall time where applicable and repeated scenario-contract wall time are recorded separately; patch surface is not human productivity evidence, and no cross-scenario throughput ranking is made because evolved applications intentionally perform different work',
  stableDependencyVersionsAtMeasurement: {
    'itty-router': '5.0.24',
    '@sinclair/typebox': '0.34.52',
    '@kitajs/html': '5.0.1',
    'drizzle-orm': '0.45.4',
  },
  cells: results,
};

mkdirSync(dirname(artifactPath), { recursive: true });
writeFileSync(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`);
console.log(`wrote ${artifactPath}`);
