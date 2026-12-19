#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { arch as osArch, cpus, platform as osPlatform, release as osRelease } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const measureProcess = join(root, 'artifacts/measure-process');
const profiles = {
  ci: {
    coldRepetitions: 3,
    measureRepetitions: 2,
    warmupIterations: 100,
    measuredIterations: 2_000,
    profileWarmIterations: 5_000,
  },
  full: {
    coldRepetitions: 7,
    measureRepetitions: 3,
    warmupIterations: 1_000,
    measuredIterations: 50_000,
    profileWarmIterations: 50_000,
  },
};
const profileName = process.env.VALIDATION_PROBE_PROFILE ?? 'full';
const profile = profiles[profileName];
if (profile === undefined) {
  throw new Error(`unknown validation lifecycle profile: ${profileName}`);
}

const implementations = [
  { id: 'typescript-control', direct: true, entry: 'src/type-validation/lifecycle/entries/typescript-control.ts' },
  { id: 'structured-clone-control', direct: true, entry: 'src/type-validation/lifecycle/entries/structured-clone-control.ts' },
  { id: 'typebox-runtime', direct: true, entry: 'src/type-validation/lifecycle/entries/typebox-runtime.ts' },
  { id: 'typebox-compiled', direct: true, entry: 'src/type-validation/lifecycle/entries/typebox-compiled.ts' },
  { id: 'zod-runtime', direct: true, entry: 'src/type-validation/lifecycle/entries/zod-runtime.ts' },
  { id: 'valibot-runtime', direct: true, entry: 'src/type-validation/lifecycle/entries/valibot-runtime.ts' },
  { id: 'arktype-runtime', direct: true, entry: 'src/type-validation/lifecycle/entries/arktype-runtime.ts' },
  {
    id: 'arktype-precompiled',
    direct: false,
    entry: 'src/type-validation/lifecycle/entries/arktype-precompiled.ts',
    unsupportedDirectReason: 'direct TypeScript execution cannot apply the @ark/aot bundler transform',
  },
  {
    id: 'typia-generated',
    direct: false,
    entry: 'src/type-validation/lifecycle/entries/typia-generated.ts',
    unsupportedDirectReason: 'untransformed typia.createValidateEquals is a configuration error at runtime',
  },
];

const buildModes = [
  {
    id: 'direct-ts',
    supported: (implementation) => implementation.direct,
    command: (implementation) => ['bun', implementation.entry],
  },
  {
    id: 'bundle',
    supported: () => true,
    command: (implementation) => ['bun', `dist-validation/${implementation.id}.js`],
  },
  {
    id: 'aot',
    supported: () => true,
    command: (implementation) => [`artifacts-validation/${implementation.id}`],
  },
];

const cells = implementations.flatMap((implementation) => buildModes.map((mode) => ({
  id: `${implementation.id}-${mode.id}`,
  implementation: implementation.id,
  buildMode: mode.id,
  supported: mode.supported(implementation),
  unsupportedReason: mode.supported(implementation) ? null : implementation.unsupportedDirectReason,
  command: mode.supported(implementation) ? mode.command(implementation) : null,
})));

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function quantile(values, q) {
  const sorted = [...values].sort((left, right) => left - right);
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return lower === upper ? sorted[lower] : sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

function summarize(values) {
  return {
    count: values.length,
    median: median(values),
    p90: quantile(values, 0.9),
    min: Math.min(...values),
    max: Math.max(...values),
  };
}

function parseLastJson(text) {
  const lines = text.trim().split('\n').filter((line) => line.trim() !== '');
  return JSON.parse(lines.at(-1));
}

function runMeasured(cell, mode, extraEnv = {}) {
  const stdoutPath = join(root, 'artifacts-validation', `${cell.id}-${mode}.stdout`);
  const stderrPath = join(root, 'artifacts-validation', `${cell.id}-${mode}.stderr`);
  const result = spawnSync(measureProcess, [stdoutPath, stderrPath, '--', ...cell.command], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      LIFECYCLE_MODE: mode,
      LIFECYCLE_WARMUP_ITERATIONS: String(profile.warmupIterations),
      LIFECYCLE_MEASURED_ITERATIONS: String(profile.measuredIterations),
      LIFECYCLE_PROFILE_WARM_ITERATIONS: String(profile.profileWarmIterations),
      ...extraEnv,
    },
  });
  if (result.error !== undefined) {
    throw result.error;
  }
  const processMeasurement = parseLastJson(result.stdout ?? '');
  const stderr = readFileSync(stderrPath, 'utf8');
  let payload = null;
  let payloadError = null;
  try {
    payload = parseLastJson(readFileSync(stdoutPath, 'utf8'));
  } catch (error) {
    payloadError = error instanceof Error ? error.message : String(error);
  }
  return {
    process: processMeasurement,
    payload,
    payloadError,
    stderrTail: stderr.slice(-1000),
  };
}

function requirePayload(result, cell, mode) {
  if (result.payload === null) {
    throw new Error(`missing child payload for ${cell.id} ${mode}: ${result.payloadError}; stderr=${result.stderrTail}`);
  }
  if (result.process.exitCode !== 0) {
    throw new Error(`child failed for ${cell.id} ${mode}: exit=${result.process.exitCode}; stderr=${result.stderrTail}`);
  }
  return result.payload;
}

function measureCorrectness(cell) {
  const result = runMeasured(cell, 'correctness');
  const payload = requirePayload(result, cell, 'correctness');
  const mismatches = payload.results.filter((entry) => !entry.matchesExpected);
  return {
    mismatches: mismatches.map((entry) => entry.id),
    mismatchCount: mismatches.length,
    resultCount: payload.results.length,
    inputDomainMeaning: payload.inputDomainMeaning,
    schemaPrepareMs: payload.schemaPrepareMs,
  };
}

function measureCold(cell) {
  const repetitions = [];
  for (let repetition = 0; repetition < profile.coldRepetitions; repetition += 1) {
    const result = runMeasured(cell, 'startup');
    const payload = requirePayload(result, cell, 'startup');
    repetitions.push({
      repetition,
      wallMs: result.process.wallMs,
      userCpuMs: result.process.userCpuMs,
      systemCpuMs: result.process.systemCpuMs,
      maxRssKiB: result.process.maxRssKiB,
      schemaPrepareMs: payload.schemaPrepareMs,
      heapBytes: payload.memory.heapUsed,
      rssBytes: payload.memory.rss,
    });
  }
  return {
    repetitions,
    summary: {
      wallMs: summarize(repetitions.map((entry) => entry.wallMs)),
      maxRssKiB: summarize(repetitions.map((entry) => entry.maxRssKiB)),
      schemaPrepareMs: summarize(repetitions.map((entry) => entry.schemaPrepareMs)),
    },
  };
}

function measureWarm(cell) {
  const repetitions = [];
  for (let repetition = 0; repetition < profile.measureRepetitions; repetition += 1) {
    const result = runMeasured(cell, 'measure');
    const payload = requirePayload(result, cell, 'measure');
    const firstInvalidResult = runMeasured(cell, 'first-invalid');
    const firstInvalidPayload = requirePayload(firstInvalidResult, cell, 'first-invalid');
    repetitions.push({
      repetition,
      process: result.process,
      schemaPrepareMs: payload.schemaPrepareMs,
      inputMeaning: payload.inputMeaning,
      first: payload.first,
      afterFirstValid: payload.afterFirstValid,
      independentFirstInvalid: {
        process: firstInvalidResult.process,
        schemaPrepareMs: firstInvalidPayload.schemaPrepareMs,
        inputMeaning: firstInvalidPayload.inputMeaning,
        result: firstInvalidPayload.first,
      },
      warm: payload.warm,
      memory: payload.memory,
    });
  }
  return {
    repetitions,
    summary: {
      wallMs: summarize(repetitions.map((entry) => entry.process.wallMs)),
      maxRssKiB: summarize(repetitions.map((entry) => entry.process.maxRssKiB)),
      schemaPrepareMs: summarize(repetitions.map((entry) => entry.schemaPrepareMs)),
      firstValidMs: summarize(repetitions.map((entry) => entry.first.valid.ms)),
      firstInvalidMs: summarize(repetitions.map((entry) => entry.independentFirstInvalid.result.ms)),
      warmValidNs: summarize(repetitions.map((entry) => entry.warm.valid.nsPerValidation)),
      warmInvalidNs: summarize(repetitions.map((entry) => entry.warm.invalid.nsPerValidation)),
    },
  };
}

function tierBreakdown(bytecodes) {
  const tiers = {};
  for (const match of bytecodes.matchAll(/^(LLInt|Baseline|DFG|FTL|AOT|js builtin|Unknown Executable):\s+(\d+)\s+\((\d+(?:\.\d+)?)%\)$/gm)) {
    tiers[match[1]] = { samples: Number(match[2]), percent: Number(match[3]) };
  }
  const total = bytecodes.match(/Total samples:\s*(\d+)/);
  return {
    totalSamples: total === null ? null : Number(total[1]),
    tiers,
  };
}

function topFunctions(functionsText) {
  return functionsText
    .split('\n')
    .map((line) => line.match(/^\s+(\d+)\s+'([^']+)'/))
    .filter((match) => match !== null)
    .slice(0, 8)
    .map((match) => ({ samples: Number(match[1]), symbol: match[2] }));
}

function measureProfiles(cell) {
  const result = runMeasured(cell, 'profile');
  const payload = requirePayload(result, cell, 'profile');
  return {
    sampling: payload.sampling,
    profiles: payload.profiles.map((entry) => {
      if (!entry.available) {
        return { label: entry.label, available: false, reason: entry.reason };
      }
      return {
        label: entry.label,
        available: true,
        functions: topFunctions(entry.result.functions ?? ''),
        bytecodeTiers: tierBreakdown(entry.result.bytecodes ?? ''),
      };
    }),
    observedValues: payload.observedValues,
  };
}

mkdirSync(join(root, 'benchmarks/results'), { recursive: true });

const measuredCells = [];
for (const cell of cells) {
  if (!cell.supported) {
    measuredCells.push({
      ...cell,
      command: null,
      supported: false,
      unsupportedReason: cell.unsupportedReason,
    });
    continue;
  }
  const correctness = measureCorrectness(cell);
  const cold = measureCold(cell);
  const warm = measureWarm(cell);
  const profiles = cell.buildMode === 'bundle' ? null : measureProfiles(cell);
  measuredCells.push({
    ...cell,
    correctness,
    cold,
    warm,
    profiles,
  });
}

const artifact = {
  experiment: 'type-validation-lifecycle',
  phase: 'runtime-measurement',
  generatedAt: new Date().toISOString(),
  profile: profileName,
  evidenceLevel: 1,
  platform: {
    platform: osPlatform(),
    release: osRelease(),
    arch: osArch(),
    cpuCount: cpus().length,
    cpuModel: cpus()[0]?.model ?? null,
  },
  configuration: profile,
  methodology: {
    inputDomain: 'validation timing uses JSON-compatible T1 inputs serialized then parsed once per measured process; warm validation reuses that object graph and excludes JSON parsing. Correctness uses the full JavaScript object corpus, including present undefined cases. First-invalid timing is measured in an independent process so it is not affected by a prior valid validation.',
    measurementBoundary: 'uninstrumented wall/CPU/RSS timings are separate from bun:jsc sampled CPU profile runs; profile output is observational evidence and is never mixed into the timing summaries',
    callgraphBoundary: 'no static call graph reconstruction is claimed. Bun compiler explain output is recorded in the build artifact as compiler-visible structure; sampled runtime profiles record executed hot functions and JavaScriptCore tiers.',
    correctnessBoundary: 'acceptance agreement is a correctness control, not a claim of identical diagnostics, copying, identity preservation or downstream guarantees',
    guaranteeBoundary: 'measurements are idiomatic validator executions. Invalid-input timings include the implementation path needed by this harness to obtain an error count, so they are diagnostic-inclusive but not diagnostically equivalent across libraries. structured-clone-control isolates deep-copy work as a normalization-cost reference; combined validate-then-copy strategies are not claimed to be measured by addition alone',
  },
  cells: measuredCells,
};

const outputPath = process.argv.includes('--output')
  ? process.argv[process.argv.indexOf('--output') + 1]
  : 'benchmarks/results/type-validation-lifecycle.json';
writeFileSync(join(root, outputPath), `${JSON.stringify(artifact, null, 2)}\n`);
