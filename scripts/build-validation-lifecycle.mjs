#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { arch as osArch, cpus, platform as osPlatform, release as osRelease } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bun = process.env.BUN_BIN ?? 'bun';
const ttsc = join(root, 'node_modules/.bin/ttsc');
const profileName = process.env.VALIDATION_BUILD_PROFILE ?? 'full';
const profiles = {
  ci: { checkRepetitions: 1, bundleRepetitions: 1, aotRepetitions: 1, measureTypiaCold: false },
  full: { checkRepetitions: 3, bundleRepetitions: 3, aotRepetitions: 3, measureTypiaCold: true },
};
const profile = profiles[profileName];
if (profile === undefined) {
  throw new Error(`unknown validation build profile: ${profileName}`);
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
    plugin: 'ark-precompile',
    unsupportedDirectReason: 'direct TypeScript execution cannot apply the @ark/aot bundler transform',
  },
  {
    id: 'typia-generated',
    direct: false,
    entry: 'src/type-validation/lifecycle/entries/typia-generated.ts',
    bundleInput: 'generated-validation/ttsc/type-validation/lifecycle/entries/typia-generated.js',
    prerequisite: 'ttsc',
    unsupportedDirectReason: 'untransformed typia.createValidateEquals is a configuration error at runtime',
  },
];

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function outputInfo(path) {
  const absolute = join(root, path);
  return existsSync(absolute) ? { path, bytes: statSync(absolute).size } : { path, bytes: null };
}

function directorySizeBytes(path) {
  if (!existsSync(path)) {
    return 0;
  }
  let total = 0;
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) {
      total += directorySizeBytes(child);
    } else if (entry.isFile()) {
      total += statSync(child).size;
    }
  }
  return total;
}

function cacheFootprint(path) {
  return {
    path,
    bytes: directorySizeBytes(path),
    pluginBytes: directorySizeBytes(join(path, 'plugins')),
    goBuildBytes: directorySizeBytes(join(path, 'go-build')),
  };
}

function run(command, args, options = {}) {
  const started = performance.now();
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, ...(options.env ?? {}) },
  });
  return {
    command: [command, ...args],
    wallMs: performance.now() - started,
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function summarizeRuns(id, runs, extra = {}) {
  const last = runs.at(-1) ?? {};
  return {
    id,
    repetitions: runs.map((runResult) => ({
      wallMs: runResult.wallMs,
      innerWallMs: runResult.innerWallMs ?? null,
      exitCode: runResult.exitCode,
      signal: runResult.signal,
    })),
    wallMs: median(runs.map((runResult) => runResult.wallMs)),
    innerWallMs: runs.some((runResult) => Number.isFinite(runResult.innerWallMs))
      ? median(runs.filter((runResult) => Number.isFinite(runResult.innerWallMs)).map((runResult) => runResult.innerWallMs))
      : null,
    exitCode: last.exitCode ?? null,
    cache: last.cache ?? null,
    stderrTail: (last.stderr ?? '').slice(-1000),
    stdoutTail: (last.stdout ?? '').slice(-1000),
    ...extra,
  };
}

function installedPackageVersion(name) {
  try {
    return JSON.parse(readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8')).version ?? null;
  } catch {
    return null;
  }
}

function compileMeasureHelper() {
  mkdirSync(join(root, 'artifacts'), { recursive: true });
  const output = join(root, 'artifacts/measure-process');
  if (!existsSync(output)) {
    const result = run('cc', ['-O2', '-Wall', '-Wextra', '-o', output, 'scripts/measure-process.c']);
    if (result.exitCode !== 0) {
      throw new Error(`measure helper compilation failed: ${result.stderr}`);
    }
  }
  return outputInfo('artifacts/measure-process');
}

function typecheckEntries() {
  return implementations.map((implementation) => {
    const runs = [];
    for (let repetition = 0; repetition < profile.checkRepetitions; repetition += 1) {
      const result = run(bun, ['check', '--no-script', implementation.entry]);
      runs.push(result);
    }
    return summarizeRuns(`bun-check-${implementation.id}`, runs, {
      implementation: implementation.id,
      feedbackMeaning: implementation.id === 'typia-generated'
        ? 'Bun typechecking alone does not prove that the Typia transformer was applied; ttsc generation is the relevant feedback path'
        : 'Bun typechecking feedback for this entry and its import graph',
    });
  });
}

function compileTypia(cold) {
  const env = {};
  let cacheMeaning = 'project ttsc cache';
  if (cold) {
    const coldDir = `/tmp/heavy-world-js-ttsc-cold-${process.pid}`;
    rmSync(coldDir, { recursive: true, force: true });
    env.TTSC_CACHE_DIR = coldDir;
    env.TTSC_GO_CACHE_DIR = `${coldDir}/go-build`;
    cacheMeaning = 'intentionally empty isolated TTSC_CACHE_DIR and TTSC_GO_CACHE_DIR; the host Go module cache is not isolated';
  }
  const result = run(ttsc, ['-p', 'tsconfig.typia.json'], { env });
  const cache = cold ? cacheFootprint(env.TTSC_CACHE_DIR) : cacheFootprint(join(root, 'node_modules/.cache/ttsc'));
  if (cold) {
    rmSync(env.TTSC_CACHE_DIR, { recursive: true, force: true });
  }
  return { ...result, cacheMeaning, cache };
}

function buildTypiaGenerated() {
  const pluginCachePresentBefore = existsSync(join(root, 'node_modules/.cache/ttsc/plugins'));
  const coldRuns = [];
  if (profile.measureTypiaCold) {
    coldRuns.push(compileTypia(true));
  }
  const warmRuns = [];
  for (let repetition = 0; repetition < profile.bundleRepetitions; repetition += 1) {
    warmRuns.push(compileTypia(false));
  }
  const last = warmRuns.at(-1);
  if (last?.exitCode !== 0) {
    throw new Error(`ttsc typia generation failed: ${last?.stderr ?? ''}`);
  }
  return {
    pluginCachePresentBefore,
    cold: coldRuns.length === 0 ? null : summarizeRuns('typia-ttsc-cold-plugin-cache', coldRuns, {
      meaning: 'first native Typia transformer construction with intentionally empty ttsc and Go build caches; the host Go module cache is not isolated',
    }),
    warm: summarizeRuns('typia-ttsc-project-generation', warmRuns, {
      meaning: 'ttsc project compile and validator generation with the project plugin cache already present',
      generatedEntry: outputInfo('generated-validation/ttsc/type-validation/lifecycle/entries/typia-generated.js'),
      generatedValidator: outputInfo('generated-validation/ttsc/type-validation/lifecycle/implementations/typia-generated.js'),
    }),
  };
}

function buildBundles() {
  return implementations.map((implementation) => {
    const input = implementation.bundleInput ?? implementation.entry;
    const runs = [];
    for (let repetition = 0; repetition < profile.bundleRepetitions; repetition += 1) {
      const args = ['scripts/build-validation-bundle.ts', input, 'dist-validation'];
      if (implementation.plugin !== undefined) {
        args.push(implementation.plugin);
      }
      const result = run(bun, args);
      try {
        const payload = JSON.parse(result.stdout.trim().split('\n').at(-1) ?? '{}');
        result.innerWallMs = payload.wallMs;
        result.bundleOutputs = payload.outputs;
        result.buildLogs = payload.logs;
      } catch {
        result.bundleOutputs = [];
        result.buildLogs = [];
      }
      runs.push(result);
    }
    const last = runs.at(-1);
    if (last?.exitCode !== 0) {
      throw new Error(`bundle failed for ${implementation.id}: ${last?.stderr ?? ''}`);
    }
    return summarizeRuns(`bundle-${implementation.id}`, runs, {
      implementation: implementation.id,
      input,
      plugin: implementation.plugin ?? null,
      outputs: (last.bundleOutputs ?? []).map((output) => ({
        ...output,
        path: output.path.replace(`${root}/`, ''),
      })),
    });
  });
}

function compileAot() {
  return implementations.map((implementation) => {
    const input = `dist-validation/${implementation.id}.js`;
    const output = `artifacts-validation/${implementation.id}`;
    const runs = [];
    for (let repetition = 0; repetition < profile.aotRepetitions; repetition += 1) {
      runs.push(run(bun, ['compile', '--production', input, '--outfile', output]));
    }
    const last = runs.at(-1);
    if (last?.exitCode !== 0) {
      throw new Error(`AOT compile failed for ${implementation.id}: ${last?.stderr ?? ''}`);
    }
    return summarizeRuns(`aot-${implementation.id}`, runs, {
      implementation: implementation.id,
      input,
      output: outputInfo(output),
    });
  });
}

function explainBundles() {
  return implementations.map((implementation) => {
    const input = `dist-validation/${implementation.id}.js`;
    const output = profileName === 'ci'
      ? `benchmarks/results/ci-validation-${implementation.id}-explain.txt`
      : `benchmarks/results/validation-${implementation.id}-explain.txt`;
    const result = run(bun, ['check', '--no-script', '--aot', '--explain=json', input]);
    const lines = result.stdout.split('\n').filter((line) => line.trim() !== '');
    const warningCount = lines.filter((line) => line.includes(': warning TS')).length;
    const jsonLines = lines.filter((line) => line.startsWith('{'));
    let summary = null;
    const compactLines = [];
    if (jsonLines.length > 0) {
      try {
        summary = JSON.parse(jsonLines[0]);
        compactLines.push(jsonLines[0]);
        for (const line of jsonLines.slice(1, 21)) {
          const cause = JSON.parse(line);
          delete cause.source;
          delete cause.types;
          if (Array.isArray(cause.uses)) {
            cause.uses = cause.uses.slice(0, 10);
          }
          compactLines.push(JSON.stringify(cause));
        }
      } catch {
        summary = null;
      }
    }
    if (result.exitCode === 0 && compactLines.length > 0) {
      writeFileSync(join(root, output), `${compactLines.join('\n')}\n`);
    }
    return {
      implementation: implementation.id,
      input,
      output: result.exitCode === 0 && compactLines.length > 0 ? output : null,
      exitCode: result.exitCode,
      wallMs: result.wallMs,
      causes: summary?.causes ?? null,
      accesses: summary?.accesses ?? null,
      calls: summary?.calls ?? null,
      warningCount,
      explanationOutput: 'compact JSONL summary plus at most twenty causes, with long source excerpts and type detail omitted',
      stderrTail: result.stderr.slice(-500),
    };
  });
}

compileMeasureHelper();
rmSync(join(root, 'generated-validation'), { recursive: true, force: true });
rmSync(join(root, 'dist-validation'), { recursive: true, force: true });
rmSync(join(root, 'artifacts-validation'), { recursive: true, force: true });
mkdirSync(join(root, 'dist-validation'), { recursive: true });
mkdirSync(join(root, 'artifacts-validation'), { recursive: true });
mkdirSync(join(root, 'benchmarks/results'), { recursive: true });

const packageManifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const typechecks = typecheckEntries();
const typiaGeneration = buildTypiaGenerated();
const bundles = buildBundles();
const aotBuilds = compileAot();
const explanations = explainBundles();

const artifact = {
  experiment: 'type-validation-lifecycle',
  phase: 'build',
  generatedAt: new Date().toISOString(),
  profile: profileName,
  platform: {
    platform: osPlatform(),
    release: osRelease(),
    arch: osArch(),
    cpuCount: cpus().length,
    cpuModel: cpus()[0]?.model ?? null,
  },
  toolchains: {
    bun: run(bun, ['--version']).stdout.trim(),
    bunRevision: run(bun, ['--revision']).stdout.trim(),
    ttsc: packageManifest.devDependencies.ttsc,
    typescript: packageManifest.devDependencies.typescript,
  },
  dependencies: {
    '@sinclair/typebox': packageManifest.dependencies['@sinclair/typebox'],
    arktype: packageManifest.dependencies.arktype,
    typia: packageManifest.dependencies.typia,
    valibot: packageManifest.dependencies.valibot,
    zod: packageManifest.dependencies.zod,
    '@ark/aot': packageManifest.devDependencies['@ark/aot'],
  },
  installedDependencyVersions: {
    '@typia/interface': installedPackageVersion('@typia/interface'),
    '@typescript/typescript-linux-x64': installedPackageVersion('@typescript/typescript-linux-x64'),
  },
  implementations: implementations.map((implementation) => ({
    id: implementation.id,
    directTypeScriptSupported: implementation.direct,
    unsupportedDirectReason: implementation.unsupportedDirectReason ?? null,
    entry: implementation.entry,
    bundleInput: implementation.bundleInput ?? implementation.entry,
  })),
  typechecks,
  typiaGeneration,
  bundles,
  aotBuilds,
  explanations,
  measurementHelper: compileMeasureHelper(),
  methodologicalNotes: [
    'bundle and AOT inputs are the per-validator entrypoints so each artifact carries only that validator implementation and the shared measurement harness',
    'bundle innerWallMs is the Bun.build API call, while wallMs is the enclosing one-shot helper command; the inner value is the marginal validator-specific build cost and the outer value includes constant harness startup',
    'application AOT compilation consumes the already bundled artifact; ArkType validator precompilation and Typia validator generation occur before that application compilation step',
    'Bun --explain is run on the exact bundled input consumed by application AOT compilation, so its causes describe compiler-visible residual work rather than the original TypeScript source graph',
    'a true static call graph is not reconstructed in this probe; Bun compiler causes and runtime CPU profiles are recorded as separate structural/observational evidence',
  ],
};

const buildOutput = profileName === 'ci'
  ? 'benchmarks/results/ci-type-validation-lifecycle-build.json'
  : 'benchmarks/results/type-validation-lifecycle-build.json';
writeFileSync(
  join(root, buildOutput),
  `${JSON.stringify(artifact, null, 2)}\n`,
);
