#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { arch as osArch, cpus, platform as osPlatform, release as osRelease } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bun = process.env.BUN_BIN ?? 'bun';
const profileName = process.env.COMPILER_PROVISIONING_PROFILE ?? 'full';
const profiles = {
  ci: { repetitions: 2, incrementalCycles: 1, measureColdInstall: false },
  full: { repetitions: 4, incrementalCycles: 2, measureColdInstall: true },
};
const profile = profiles[profileName];
if (profile === undefined) {
  throw new Error(`unknown compiler provisioning profile: ${profileName}`);
}

const outputIndex = process.argv.indexOf('--output');
const outputPath = outputIndex === -1 ? null : process.argv[outputIndex + 1];

function median(values) {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function run(command, args, options = {}) {
  const started = performance.now();
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, ...(options.env ?? {}) },
  });
  return {
    command: [command, ...args],
    cwd: options.cwd ?? root,
    wallMs: performance.now() - started,
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function requireSuccess(result, label) {
  if (result.exitCode !== 0) {
    throw new Error(`${label} failed with exit ${result.exitCode}: ${result.stderr.slice(-2000)}`);
  }
}

function makeRemovable(path) {
  if (!existsSync(path)) {
    return;
  }
  chmodSync(path, 0o755);
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) {
      makeRemovable(child);
    }
  }
}

function directoryStats(path) {
  if (!existsSync(path)) {
    return { path, bytes: 0, files: 0 };
  }
  let bytes = 0;
  let files = 0;
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const child = join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(child);
      } else if (entry.isFile()) {
        bytes += statSync(child).size;
        files += 1;
      }
    }
  };
  visit(path);
  return { path, bytes, files };
}

function cacheStats(path) {
  return {
    ...directoryStats(path),
    plugins: directoryStats(join(path, 'plugins')),
    goBuild: directoryStats(join(path, 'go-build')),
  };
}

function resultEvidence(result) {
  return {
    wallMs: result.wallMs,
    exitCode: result.exitCode,
    signal: result.signal,
    sawSourcePluginBuild: result.stderr.includes('building source plugin'),
    stderrTail: result.stderr.slice(-1000),
    stdoutTail: result.stdout.slice(-1000),
  };
}

function summarizeRuns(label, runs, extra = {}) {
  return {
    label,
    runs: runs.map(resultEvidence),
    firstWallMs: runs[0]?.wallMs ?? null,
    subsequentMedianWallMs: median(runs.slice(1).map((entry) => entry.wallMs)),
    medianWallMs: median(runs.map((entry) => entry.wallMs)),
    exitCodes: runs.map((entry) => entry.exitCode),
    ...extra,
  };
}

function sha256File(path) {
  return existsSync(path)
    ? createHash('sha256').update(readFileSync(path)).digest('hex')
    : null;
}

function installedPackageVersion(projectRoot, name) {
  try {
    return JSON.parse(readFileSync(join(projectRoot, 'node_modules', name, 'package.json'), 'utf8')).version ?? null;
  } catch {
    return null;
  }
}

function pluginKeys(pluginsRoot) {
  if (!existsSync(pluginsRoot)) {
    return [];
  }
  return readdirSync(pluginsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^[0-9a-f]{32}$/.test(entry.name))
    .map((entry) => entry.name)
    .sort();
}

function ensureDonorPlugin() {
  const cacheRoot = join(root, 'node_modules/.cache/ttsc');
  const pluginsRoot = join(cacheRoot, 'plugins');
  const preparationRuns = [];
  if (pluginKeys(pluginsRoot).length === 0) {
    const result = run(join(root, 'node_modules/.bin/ttsc'), ['-p', 'tsconfig.typia.json']);
    preparationRuns.push(resultEvidence(result));
    requireSuccess(result, 'donor ttsc preparation');
  }
  const keys = pluginKeys(pluginsRoot);
  if (keys.length === 0) {
    throw new Error('no ttsc source-plugin cache entry found after donor preparation');
  }
  return {
    cacheRoot,
    pluginsRoot,
    keys,
    preparationRuns,
    pluginBytes: directoryStats(pluginsRoot).bytes,
    binaryBytes: statSync(join(pluginsRoot, keys[0], 'plugin')).size,
    cacheBytesBefore: directoryStats(cacheRoot).bytes,
  };
}

function copyPluginCache(donor, destinationCacheRoot) {
  mkdirSync(destinationCacheRoot, { recursive: true });
  cpSync(donor.pluginsRoot, join(destinationCacheRoot, 'plugins'), { recursive: true });
}

function copyPluginBinaryOnly(donor, destinationCacheRoot) {
  const key = donor.keys[0];
  const destination = join(destinationCacheRoot, 'plugins', key);
  mkdirSync(destination, { recursive: true });
  cpSync(join(donor.pluginsRoot, key, 'plugin'), join(destination, 'plugin'));
}

function compileTypia(projectRoot, cacheRoot, extraEnv = {}) {
  mkdirSync(cacheRoot, { recursive: true });
  return run(join(projectRoot, 'node_modules/.bin/ttsc'), ['-p', 'tsconfig.typia.json'], {
    cwd: projectRoot,
    env: {
      TTSC_CACHE_DIR: cacheRoot,
      TTSC_GO_CACHE_DIR: join(cacheRoot, 'go-build'),
      ...extraEnv,
    },
  });
}

function compileSeries(label, projectRoot, cacheRoot, repetitions, extraEnv = {}) {
  const runs = [];
  for (let index = 0; index < repetitions; index += 1) {
    runs.push(compileTypia(projectRoot, cacheRoot, extraEnv));
  }
  for (const result of runs) {
    requireSuccess(result, label);
  }
  return summarizeRuns(label, runs, {
    cacheAfter: cacheStats(cacheRoot),
    generatedValidatorSha256: sha256File(join(projectRoot, 'generated-validation/ttsc/type-validation/lifecycle/implementations/typia-generated.js')),
  });
}

function cloneProject(parent, name) {
  const projectRoot = join(parent, name);
  const clone = run('git', ['clone', '--quiet', '--depth', '1', '--no-hardlinks', root, projectRoot]);
  requireSuccess(clone, `git clone ${name}`);
  return projectRoot;
}

function installDependencies(projectRoot, extraArgs = []) {
  return run(bun, ['install', '--frozen-lockfile', ...extraArgs], { cwd: projectRoot });
}

function measureProjectWarm() {
  const cacheRoot = join(root, 'node_modules/.cache/ttsc');
  return compileSeries('project-warm-reference', root, cacheRoot, profile.repetitions);
}

function measurePluginOnlySameProject(donor, tempRoot) {
  const cacheRoot = join(tempRoot, 'same-project-cache');
  copyPluginCache(donor, cacheRoot);
  const beforeKeys = pluginKeys(join(cacheRoot, 'plugins'));
  const result = compileSeries('plugin-only-transplant-same-project', root, cacheRoot, profile.repetitions);
  return {
    ...result,
    pluginKeysBefore: beforeKeys,
    pluginKeysAfter: pluginKeys(join(cacheRoot, 'plugins')),
    seededBytes: directoryStats(join(cacheRoot, 'plugins')).bytes,
  };
}

function measureFreshProjectPluginTransplant(donor, tempRoot) {
  const parent = mkdtempSync(join(tempRoot, 'fresh-transplant-'));
  const projectRoot = cloneProject(parent, 'project');
  const install = installDependencies(projectRoot, ['--offline']);
  requireSuccess(install, 'fresh transplant bun install');
  const cacheRoot = join(projectRoot, 'node_modules/.cache/ttsc');
  copyPluginCache(donor, cacheRoot);
  const beforeKeys = pluginKeys(join(cacheRoot, 'plugins'));
  const result = compileSeries('plugin-only-transplant-fresh-project', projectRoot, cacheRoot, profile.repetitions);
  return {
    install: resultEvidence(install),
    ...result,
    projectRootWasTemporary: true,
    pluginKeysBefore: beforeKeys,
    pluginKeysAfter: pluginKeys(join(cacheRoot, 'plugins')),
    nodeModulesBytes: directoryStats(join(projectRoot, 'node_modules')).bytes,
  };
}

function measureBinaryOnlyFreshProject(donor, tempRoot) {
  const parent = mkdtempSync(join(tempRoot, 'binary-only-fresh-'));
  const projectRoot = cloneProject(parent, 'project');
  const install = installDependencies(projectRoot, ['--offline']);
  requireSuccess(install, 'binary-only fresh bun install');
  const cacheRoot = join(projectRoot, 'node_modules/.cache/ttsc');
  copyPluginBinaryOnly(donor, cacheRoot);
  const beforeKeys = pluginKeys(join(cacheRoot, 'plugins'));
  const result = compileSeries('plugin-binary-only-fresh-project', projectRoot, cacheRoot, profile.repetitions);
  return {
    install: resultEvidence(install),
    ...result,
    projectRootWasTemporary: true,
    pluginKeysBefore: beforeKeys,
    pluginKeysAfter: pluginKeys(join(cacheRoot, 'plugins')),
    seededBinaryBytes: statSync(join(cacheRoot, 'plugins', donor.keys[0], 'plugin')).size,
  };
}

function startWatch(projectRoot, cacheRoot) {
  const child = spawn(join(projectRoot, 'node_modules/.bin/ttsc'), [
    '-p',
    'tsconfig.typia.json',
    '--watch',
    '--preserveWatchOutput',
  ], {
    cwd: projectRoot,
    env: {
      ...process.env,
      TTSC_CACHE_DIR: cacheRoot,
      TTSC_GO_CACHE_DIR: join(cacheRoot, 'go-build'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output = { stdout: '', stderr: '' };
  child.stdout.on('data', (chunk) => {
    output.stdout = `${output.stdout}${chunk}`;
  });
  child.stderr.on('data', (chunk) => {
    output.stderr = `${output.stderr}${chunk}`;
  });
  return { child, output };
}

function countOccurrences(text, token) {
  return text.split(token).length - 1;
}

async function waitForWatchCondition(label, predicate, timeoutMs = 15_000) {
  const started = performance.now();
  while (performance.now() - started < timeoutMs) {
    if (predicate()) {
      return performance.now() - started;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 25));
  }
  throw new Error(`${label} timed out after ${timeoutMs} ms`);
}

async function stopWatch(child) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  child.kill('SIGTERM');
  await Promise.race([
    new Promise((resolveWait) => child.once('exit', resolveWait)),
    new Promise((resolveWait) => setTimeout(resolveWait, 3_000)),
  ]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await Promise.race([
      new Promise((resolveWait) => child.once('exit', resolveWait)),
      new Promise((resolveWait) => setTimeout(resolveWait, 1_000)),
    ]);
  }
}

async function measureWatchModeEdits(projectRoot, cacheRoot, sourcePath, generatedPath, originalSource, editedSource, baselineHash) {
  const watch = startWatch(projectRoot, cacheRoot);
  const completionToken = 'watch build complete';
  const cycles = [];
  let initialStartupMs = null;
  try {
    initialStartupMs = await waitForWatchCondition(
      'initial ttsc watch build',
      () => countOccurrences(watch.output.stdout, completionToken) >= 1,
    );
    for (let cycle = 0; cycle < profile.incrementalCycles; cycle += 1) {
      const completionsBeforeEdit = countOccurrences(watch.output.stdout, completionToken);
      writeFileSync(sourcePath, editedSource);
      const editLatencyMs = await waitForWatchCondition(
        `watch semantic edit ${cycle + 1}`,
        () => countOccurrences(watch.output.stdout, completionToken) > completionsBeforeEdit
          && sha256File(generatedPath) !== baselineHash,
      );
      const editedHash = sha256File(generatedPath);

      const completionsBeforeRestore = countOccurrences(watch.output.stdout, completionToken);
      writeFileSync(sourcePath, originalSource);
      const restoreLatencyMs = await waitForWatchCondition(
        `watch restore ${cycle + 1}`,
        () => countOccurrences(watch.output.stdout, completionToken) > completionsBeforeRestore
          && sha256File(generatedPath) === baselineHash,
      );

      cycles.push({
        cycle: cycle + 1,
        editLatencyMs,
        editedHash,
        restoreLatencyMs,
        restoredHash: sha256File(generatedPath),
      });
    }
  } finally {
    await stopWatch(watch.child);
    writeFileSync(sourcePath, originalSource);
  }
  return {
    label: 'watch-mode-interface-edit-feedback',
    meaning: 'ttsc --watch feedback latency after a semantic Typia interface edit; includes filesystem-watch notification/debounce and up to 25 ms polling quantization',
    initialStartupMs,
    cycles,
    stdoutTail: watch.output.stdout.slice(-1000),
    stderrTail: watch.output.stderr.slice(-1000),
    sawSourcePluginBuild: watch.output.stderr.includes('building source plugin'),
  };
}

async function measureIncrementalEdits(donor, tempRoot) {
  const parent = mkdtempSync(join(tempRoot, 'incremental-'));
  const projectRoot = cloneProject(parent, 'project');
  const install = installDependencies(projectRoot, ['--offline']);
  requireSuccess(install, 'incremental bun install');
  const cacheRoot = join(projectRoot, 'node_modules/.cache/ttsc');
  copyPluginCache(donor, cacheRoot);

  const sourcePath = join(projectRoot, 'src/type-validation/lifecycle/implementations/typia-generated.ts');
  const generatedPath = join(projectRoot, 'generated-validation/ttsc/type-validation/lifecycle/implementations/typia-generated.js');
  const originalSource = readFileSync(sourcePath, 'utf8');
  const editedSource = originalSource.replace('tags.MaxLength<200>', 'tags.MaxLength<201>');
  if (editedSource === originalSource) {
    throw new Error('could not create the Typia semantic edit fixture');
  }

  const cycles = [];
  let baselineCompile = null;
  try {
    baselineCompile = compileTypia(projectRoot, cacheRoot);
    requireSuccess(baselineCompile, 'incremental baseline compile');
    const baselineHash = sha256File(generatedPath);
    for (let cycle = 0; cycle < profile.incrementalCycles; cycle += 1) {
      writeFileSync(sourcePath, editedSource);
      const editCompile = compileTypia(projectRoot, cacheRoot);
      requireSuccess(editCompile, `incremental edit compile ${cycle + 1}`);
      const editedHash = sha256File(generatedPath);

      writeFileSync(sourcePath, originalSource);
      const restoreCompile = compileTypia(projectRoot, cacheRoot);
      requireSuccess(restoreCompile, `incremental restore compile ${cycle + 1}`);
      const restoredHash = sha256File(generatedPath);

      cycles.push({
        cycle: cycle + 1,
        editCompile: resultEvidence(editCompile),
        editedHash,
        restoreCompile: resultEvidence(restoreCompile),
        restoredHash,
      });
    }
    const watchMode = await measureWatchModeEdits(
      projectRoot,
      cacheRoot,
      sourcePath,
      generatedPath,
      originalSource,
      editedSource,
      baselineHash,
    );
    return {
      label: 'incremental-interface-edit-regeneration',
      meaning: 'one-shot ttsc regeneration after a semantic Typia interface edit, using the transplanted plugin cache, plus a separate ttsc --watch feedback measurement',
      baselineCompile: resultEvidence(baselineCompile),
      baselineHash,
      cycles,
      watchMode,
      cacheAfter: cacheStats(cacheRoot),
    };
  } finally {
    writeFileSync(sourcePath, originalSource);
  }
}

function measureBunCacheIsolationControl(tempRoot) {
  const parent = mkdtempSync(join(tempRoot, 'bun-cache-control-'));
  const projectRoot = join(parent, 'project');
  const cacheRoot = join(parent, 'empty-cache');
  mkdirSync(projectRoot, { recursive: true });
  mkdirSync(cacheRoot, { recursive: true });
  cpSync(join(root, 'package.json'), join(projectRoot, 'package.json'));
  cpSync(join(root, 'bun.lock'), join(projectRoot, 'bun.lock'));

  const result = run(bun, ['install', '--frozen-lockfile', '--offline', '--cache-dir', cacheRoot], { cwd: projectRoot });
  const cacheAfter = directoryStats(cacheRoot);
  return {
    label: 'empty-isolated-bun-cache-offline-negative-control',
    meaning: 'an offline install with an explicitly empty isolated Bun cache must fail rather than silently falling back to the host-global Bun cache',
    exitCode: result.exitCode,
    stderrTail: result.stderr.slice(-1000),
    cacheAfter,
    passed: result.exitCode !== 0 && cacheAfter.files === 0 && result.stderr.includes('not in the cache'),
  };
}

function measureTrulyColdInstall(tempRoot) {
  const parent = mkdtempSync(join(tempRoot, 'truly-cold-'));
  const projectRoot = cloneProject(parent, 'project');
  const bunCache = join(parent, 'empty-bun-cache');
  const ttscCache = join(parent, 'empty-ttsc-cache');
  const goModuleCache = join(parent, 'empty-go-module-cache');
  const goPath = join(parent, 'empty-go-path');

  const cachePathsAbsentBefore = {
    bunCache: !existsSync(bunCache),
    ttscCache: !existsSync(ttscCache),
    goModuleCache: !existsSync(goModuleCache),
    goPath: !existsSync(goPath),
  };
  const install = installDependencies(projectRoot, ['--cache-dir', bunCache]);
  requireSuccess(install, 'truly cold bun install');
  const compile = compileTypia(projectRoot, ttscCache, {
    GOMODCACHE: goModuleCache,
    GOPATH: goPath,
  });
  requireSuccess(compile, 'truly cold ttsc compile');

  const stats = {
    install: resultEvidence(install),
    compile: resultEvidence(compile),
    cachePathsAbsentBefore,
    bunCache: directoryStats(bunCache),
    nodeModules: directoryStats(join(projectRoot, 'node_modules')),
    ttscCache: cacheStats(ttscCache),
    pluginKeysAfter: pluginKeys(join(ttscCache, 'plugins')),
    goModuleCache: directoryStats(goModuleCache),
    goPath: directoryStats(goPath),
    endToEndWallMs: install.wallMs + compile.wallMs,
    meaning: 'single-shot end-to-end cold environment for this repository: fresh source copy, empty Bun install cache, empty ttsc cache, empty Go build cache and empty Go module cache; network timing is environment-dependent',
  };
  return stats;
}

function cachePathsEvidence(projectRoot) {
  const result = run(join(projectRoot, 'node_modules/.bin/ttsc'), ['cache', 'paths', '--json'], { cwd: projectRoot });
  requireSuccess(result, 'ttsc cache paths');
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`ttsc cache paths returned invalid JSON: ${error.message}`);
  }
}

function bundledGoToolchainInfo(projectRoot = root) {
  const platformPackage = `@ttsc/${process.platform}-${process.arch}`;
  const packageRoot = join(projectRoot, 'node_modules', '@ttsc', `${process.platform}-${process.arch}`);
  const executable = process.platform === 'win32' ? 'go.exe' : 'go';
  const binary = join(packageRoot, 'bin', 'go', 'bin', executable);
  if (!existsSync(binary)) {
    return null;
  }
  const version = run(binary, ['version'], { cwd: projectRoot });
  return {
    package: platformPackage,
    version: version.exitCode === 0 ? version.stdout.trim() : null,
    packageLogicalBytes: directoryStats(packageRoot).bytes,
  };
}

function environment() {
  return {
    platform: `${osPlatform()} ${osArch()} ${osRelease()}`,
    logicalCpus: cpus().length,
    node: process.version,
    bun: run(bun, ['--version']).stdout.trim(),
    bundledGoToolchain: bundledGoToolchainInfo(),
    dependencies: {
      typia: installedPackageVersion(root, 'typia'),
      ttsc: installedPackageVersion(root, 'ttsc'),
      typescript: installedPackageVersion(root, 'typescript'),
    },
  };
}

const tempRoot = mkdtempSync('/tmp/heavy-world-js-provisioning-');
try {
  const donor = ensureDonorPlugin();
  const freshTransplant = measureFreshProjectPluginTransplant(donor, tempRoot);
  const binaryOnlyFresh = measureBinaryOnlyFreshProject(donor, tempRoot);
  const incremental = await measureIncrementalEdits(donor, tempRoot);
  const artifact = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    profile: profileName,
    environment: environment(),
    ttscCachePaths: cachePathsEvidence(root),
    methodology: [
      'all compile cells execute the same pinned ttsc -p tsconfig.typia.json command against the same committed Typia validation project shape',
      'plugin transplant scenarios copy either the ttsc plugins cache tree or only the keyed plugin executable; they do not copy the Go build cache, answers, descriptors or identities caches',
      'fresh-project scenarios use a git clone of the measured HEAD so a cache key that is tied to the original project path cannot accidentally pass undetected',
      'sawSourcePluginBuild is structural evidence from ttsc stderr; its absence with a zero/small Go build cache indicates cache admission rather than recompilation',
      'manual cache transplantation is a cache-admission feasibility measurement, not evidence of an official signed or otherwise supported distribution channel',
      'cache byte counts are logical file bytes, not additive disk-block measurements; Bun cache and node_modules hard links must not be summed as disk usage',
      'non-cold fresh-project dependency installs use bun --offline after the repository installation so CI probe cells do not need registry access',
      'an offline install against an explicitly empty isolated Bun cache must fail; this negative control detects silent fallback to the host-global cache',
      'the truly cold install measurement is a single-shot network-dependent probe and is not a stable benchmark of registry or module-proxy throughput',
    ],
    donor: {
      keys: donor.keys,
      pluginBytes: donor.pluginBytes,
      binaryBytes: donor.binaryBytes,
      preparationRuns: donor.preparationRuns,
    },
    negativeControls: {
      bunCacheIsolation: measureBunCacheIsolationControl(tempRoot),
    },
    scenarios: {
      projectWarmReference: measureProjectWarm(),
      pluginOnlySameProject: measurePluginOnlySameProject(donor, tempRoot),
      pluginOnlyFreshProject: freshTransplant,
      pluginBinaryOnlyFreshProject: binaryOnlyFresh,
      incrementalInterfaceEdit: incremental,
      trulyColdInstall: profile.measureColdInstall
        ? measureTrulyColdInstall(tempRoot)
        : {
            status: 'skipped',
            reason: 'CI profile avoids a multi-minute network-dependent compile and a multi-GiB temporary Go cache',
          },
    },
  };

  const json = `${JSON.stringify(artifact, null, 2)}\n`;
  if (outputPath !== null && outputPath !== undefined) {
    mkdirSync(dirname(resolve(outputPath)), { recursive: true });
    writeFileSync(resolve(outputPath), json);
  } else {
    process.stdout.write(json);
  }
} finally {
  if (process.env.COMPILER_PROVISIONING_KEEP_TMP !== '1') {
    makeRemovable(tempRoot);
    rmSync(tempRoot, { recursive: true, force: true });
  } else {
    console.error(`temporary provisioning workspace retained: ${tempRoot}`);
  }
}
