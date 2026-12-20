#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, chmodSync } from 'node:fs';
import { cpus, platform as osPlatform, release as osRelease, arch as osArch, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profileName = process.env.DEVELOPMENT_LOOP_PROFILE ?? 'full';
const bunExecutable = process.env.BUN_BIN ?? 'bun';
const repetitions = ({ ci: 6, full: 9 })[profileName];
if (repetitions === undefined) throw new Error(`unknown development-loop profile: ${profileName}`);

function outputPath() {
  const index = process.argv.indexOf('--output');
  if (index !== -1 && process.argv[index + 1] !== undefined) return resolve(root, process.argv[index + 1]);
  return join(root, 'benchmarks/results', profileName === 'ci' ? 'ci-development-loop-economics.json' : 'development-loop-economics.json');
}

const artifactDir = join(root, 'artifacts-dle');
const measureHelper = join(artifactDir, 'measure-process');
if (!existsSync(measureHelper)) throw new Error('missing artifacts-dle/measure-process; run scripts/build-development-loop.mjs first');

const scenarios = [
  {
    id: 'base',
    label: 'unchanged analyzer control',
    typeScript: 'src/tooling-dt3/css-analyzer-factorial-d-byte-opt-hash.ts',
    rust: 'src/tooling-dt3/css-analyzer-factorial.rs',
  },
  {
    id: 'empty-rules',
    label: 'additive empty-rule diagnostic',
    typeScript: 'src/tooling-dle/css-analyzer-ts-empty-rules.ts',
    rust: 'src/tooling-dle/css-analyzer-rust-empty-rules.rs',
  },
  {
    id: 'important-whitespace',
    label: 'modified important-declaration rule',
    typeScript: 'src/tooling-dle/css-analyzer-ts-important-whitespace.ts',
    rust: 'src/tooling-dle/css-analyzer-rust-important-whitespace.rs',
  },
  {
    id: 'text-output',
    label: 'configured text output mode',
    typeScript: 'src/tooling-dle/css-analyzer-ts-text-output.ts',
    rust: 'src/tooling-dle/css-analyzer-rust-text-output.rs',
  },
];

const lanes = [
  { id: 'typescript-jit', label: 'TypeScript checked then executed by Bun JIT' },
  { id: 'typescript-aot', label: 'TypeScript compiled by Bun AOT then executed' },
  { id: 'rust-release', label: 'Rust release binary compiled then executed' },
];

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function quantile(values, q) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}

function summarizeNumbers(values) {
  return {
    count: values.length,
    median: median(values),
    p90: quantile(values, 0.9),
    min: values.length === 0 ? null : Math.min(...values),
    max: values.length === 0 ? null : Math.max(...values),
  };
}

function summarizeSamples(samples) {
  return {
    wallMs: summarizeNumbers(samples.map((sample) => sample.wallMs)),
    userCpuMs: summarizeNumbers(samples.map((sample) => sample.userCpuMs)),
    systemCpuMs: summarizeNumbers(samples.map((sample) => sample.systemCpuMs)),
    totalCpuMs: summarizeNumbers(samples.map((sample) => sample.userCpuMs + sample.systemCpuMs)),
    maxRssKiB: summarizeNumbers(samples.map((sample) => sample.maxRssKiB)),
    exitCodes: [...new Set(samples.map((sample) => sample.exitCode))].sort(),
    stderrHashes: [...new Set(samples.map((sample) => sample.stderrSha256))].sort(),
  };
}

const workRoot = mkdtempSync(join(tmpdir(), 'heavy-world-dle-'));
const measureOutputDir = join(workRoot, 'measure-output');
mkdirSync(measureOutputDir, { recursive: true });
let measureCounter = 0;

function measureProcess(command) {
  const stdoutFile = join(measureOutputDir, `stdout-${measureCounter}.txt`);
  const stderrFile = join(measureOutputDir, `stderr-${measureCounter}.txt`);
  measureCounter += 1;
  const result = spawnSync(measureHelper, [stdoutFile, stderrFile, '--', ...command], { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`measurement helper failed: ${(result.stderr ?? '').slice(-1000)}`);
  const measured = JSON.parse(result.stdout);
  const stdout = readFileSync(stdoutFile, 'utf8');
  const stderr = readFileSync(stderrFile, 'utf8');
  return {
    command,
    exitCode: measured.exitCode,
    signal: measured.signal === 0 ? null : measured.signal,
    stdoutBytes: Buffer.byteLength(stdout, 'utf8'),
    stdoutSha256: sha256(stdout),
    stderrBytes: Buffer.byteLength(stderr, 'utf8'),
    stderrSha256: sha256(stderr),
    stderrTail: stderr.slice(-1000),
    userCpuMs: measured.userCpuMs,
    systemCpuMs: measured.systemCpuMs,
    wallMs: measured.wallMs,
    maxRssKiB: measured.maxRssKiB,
  };
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function scriptCommand(command) {
  return `${command.map(shellQuote).join(' ')} >/dev/null`;
}

function writeScript(name, commands) {
  const path = join(workRoot, `${name}.sh`);
  writeFileSync(path, `#!/bin/sh\nset -eu\n${commands.map(scriptCommand).join('\n')}\n`, { mode: 0o700 });
  chmodSync(path, 0o700);
  return path;
}

function writeRawScript(name, lines) {
  const path = join(workRoot, `${name}.sh`);
  writeFileSync(path, `#!/bin/sh\nset -eu\n${lines.join('\n')}\n`, { mode: 0o700 });
  chmodSync(path, 0o700);
  return path;
}

function fileMetrics(relativePath) {
  const text = readFileSync(join(root, relativePath), 'utf8');
  return {
    path: relativePath,
    bytes: Buffer.byteLength(text, 'utf8'),
    lines: text.split('\n').length - 1,
    sha256: sha256(text),
  };
}

function diffSurface(basePath, evolvedPath) {
  if (basePath === evolvedPath) {
    return { filesChanged: 0, linesAdded: 0, linesDeleted: 0, patchBytes: 0 };
  }
  const patch = spawnSync('git', ['diff', '--no-ext-diff', '--no-index', '--', basePath, evolvedPath], { cwd: root, encoding: 'utf8' });
  const numstat = spawnSync('git', ['diff', '--no-ext-diff', '--no-index', '--numstat', '--', basePath, evolvedPath], { cwd: root, encoding: 'utf8' });
  if (![0, 1].includes(patch.status) || ![0, 1].includes(numstat.status)) {
    throw new Error(`git diff --no-index failed for ${evolvedPath}`);
  }
  const first = (numstat.stdout ?? '').trim().split('\n')[0] ?? '';
  const [added, deleted] = first.split('\t').map((part) => Number.parseInt(part, 10));
  const linesAdded = Number.isFinite(added) ? added : 0;
  const linesDeleted = Number.isFinite(deleted) ? deleted : 0;
  if ((patch.stdout ?? '').length === 0 && (linesAdded > 0 || linesDeleted > 0)) {
    throw new Error(`git diff --no-index produced counts but no patch for ${evolvedPath}`);
  }
  return {
    filesChanged: patch.stdout.length === 0 ? 0 : 1,
    linesAdded,
    linesDeleted,
    patchBytes: Buffer.byteLength(patch.stdout ?? '', 'utf8'),
  };
}

function directRun(command) {
  const result = spawnSync(command[0], command.slice(1), { cwd: root, encoding: 'buffer' });
  return {
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout ?? Buffer.alloc(0),
    stderr: result.stderr ?? Buffer.alloc(0),
  };
}

function diagnosticRun(command) {
  const started = performance.now();
  const result = directRun(command);
  return {
    command,
    wallMs: performance.now() - started,
    exitCode: result.exitCode,
    signal: result.signal,
    stdoutSha256: sha256(result.stdout),
    stderrSha256: sha256(result.stderr),
    stdoutTail: result.stdout.toString('utf8').slice(-2000),
    stderrTail: result.stderr.toString('utf8').slice(-2000),
  };
}

const corpusSmall = join(root, 'fixtures/tooling-economics/actual-css-src-css/typography/lead.css');
for (const required of [corpusSmall, join(root, 'fixtures/tooling-dle/empty-rules.css'), join(root, 'fixtures/tooling-dle/important-whitespace.css')]) {
  if (!existsSync(required)) throw new Error(`missing input ${required}`);
}
const edgeUnterminatedComment = join(workRoot, 'edge-unterminated-comment.css');
const edgeInvalidUtf8 = join(workRoot, 'edge-invalid-utf8.css');
writeFileSync(edgeUnterminatedComment, Buffer.from('.a { color: red; }\n/* unterminated\n', 'latin1'));
writeFileSync(edgeInvalidUtf8, Buffer.from('.a { x: \xff; content: "ok"; }\n', 'latin1'));

const commonInputs = [
  { id: 'actual-small', path: corpusSmall },
  { id: 'empty-rules-feature', path: join(root, 'fixtures/tooling-dle/empty-rules.css') },
  { id: 'important-feature', path: join(root, 'fixtures/tooling-dle/important-whitespace.css') },
  { id: 'edge-unterminated-comment', path: edgeUnterminatedComment },
  { id: 'edge-invalid-utf8', path: edgeInvalidUtf8 },
];

function analyzerCommand(scenario, lane, input, extraArgs = []) {
  const base = lane.id === 'typescript-jit'
    ? [bunExecutable, join(root, scenario.typeScript)]
    : lane.id === 'typescript-aot'
      ? [join(artifactDir, `css-analyzer-${scenario.id}-bun-aot`)]
      : [join(artifactDir, `css-analyzer-${scenario.id}-rust`)];
  return [...base, ...extraArgs, input.path];
}

function contractInvocations(scenario) {
  const invocations = commonInputs.map((input) => ({ id: input.id, input: input.id, extraArgs: [] }));
  if (scenario.id === 'text-output') {
    invocations.push(
      { id: 'empty-rules-feature-text', input: 'empty-rules-feature', extraArgs: ['--format', 'text'] },
      { id: 'important-feature-text', input: 'important-feature', extraArgs: ['--format', 'text'] },
    );
  }
  return invocations.map((invocation) => ({
    ...invocation,
    inputPath: commonInputs.find((input) => input.id === invocation.input).path,
  }));
}

function preparationCommand(scenario, lane) {
  if (lane.id === 'typescript-jit') return [bunExecutable, 'check', '--no-script', scenario.typeScript];
  if (lane.id === 'typescript-aot') return [bunExecutable, 'compile', scenario.typeScript, '--outfile', `artifacts-dle/css-analyzer-${scenario.id}-bun-aot`];
  return ['rustc', '-O', '-C', 'strip=symbols', scenario.rust, '-o', `artifacts-dle/css-analyzer-${scenario.id}-rust`];
}

function runtimeCommands(scenario, lane) {
  return contractInvocations(scenario).map((invocation) => analyzerCommand(scenario, lane, { path: invocation.inputPath }, invocation.extraArgs));
}

function goldenOutputPath(scenario, invocation) {
  return join(workRoot, `golden-${scenario.id}-${invocation.id}.out`);
}

function verifiedRuntimeLines(scenario, lane) {
  return contractInvocations(scenario).flatMap((invocation) => {
    const command = analyzerCommand(scenario, lane, { path: invocation.inputPath }, invocation.extraArgs);
    const actual = join(workRoot, `actual-${scenario.id}-${lane.id}-${invocation.id}.out`);
    return [
      `${command.map(shellQuote).join(' ')} > ${shellQuote(actual)}`,
      `cmp -s ${shellQuote(goldenOutputPath(scenario, invocation))} ${shellQuote(actual)}`,
    ];
  });
}

const artifact = {
  experiment: 'development-loop-economics',
  phase: 'measure',
  generatedAt: new Date().toISOString(),
  profile: profileName,
  repetitions,
  platform: {
    platform: osPlatform(),
    release: osRelease(),
    arch: osArch(),
    cpuCount: cpus().length,
    cpuModel: cpus()[0]?.model ?? null,
  },
  toolchains: {
    bun: (spawnSync(bunExecutable, ['--version'], { encoding: 'utf8' }).stdout ?? '').trim(),
    node: process.version,
    rustc: (spawnSync('rustc', ['--version'], { encoding: 'utf8' }).stdout ?? '').trim(),
  },
  protocol: {
    question: 'What does a small functional evolution cost in the checked/compiled validation loop of equivalent TypeScript and Rust analyzer implementations?',
    lanes: lanes.map((lane) => ({ id: lane.id, label: lane.label })),
    repetitions,
    rotation: 'lane execution order rotates by repetition; repetition counts are multiples of the three lanes',
    operations: {
      preparation: 'typescript-jit runs bun check; typescript-aot runs bun compile; rust-release runs rustc -O',
      contract: 'runtime-only behavioral contract invocations with output verification excluded as a diagnostic',
      combinedLoop: 'preparation followed by runtime invocations and byte-for-byte golden-output comparisons in one measured shell sequence',
    },
    validity: 'warm single-machine development-loop evidence for a dependency-free single-file analyzer; human implementation time is not measured',
  },
  inputs: commonInputs.map((input) => ({ id: input.id, path: input.path, bytes: statSync(input.path).size })),
  errorDetection: {
    scenario: 'empty-rules',
    mutation: 'append a string literal to the numeric emptyRules counter',
    negativeControl: 'intentionally invalid sources are fixtures and are not part of the equivalent analyzer set',
    typeScript: diagnosticRun([bunExecutable, 'check', '--no-script', 'fixtures/tooling-dle/type-errors/css-analyzer-ts-empty-rules-type-error.ts']),
    rust: diagnosticRun(['rustc', '-O', 'fixtures/tooling-dle/type-errors/css-analyzer-rust-empty-rules-type-error.rs', '-o', join(artifactDir, 'invalid-rust-empty-rules')]),
  },
  scenarios: {},
  failures: [],
};

for (const scenario of scenarios) {
  const invocations = contractInvocations(scenario);
  const contractResults = [];
  const contractFailures = [];
  const outputsByInvocation = new Map();
  for (const invocation of invocations) {
    const laneOutputs = {};
    let jsonFacts = null;
    let textOutputSample = null;
    for (const lane of lanes) {
      const command = analyzerCommand(scenario, lane, { path: invocation.inputPath }, invocation.extraArgs);
      const result = directRun(command);
      if (lane.id === lanes[0].id) writeFileSync(goldenOutputPath(scenario, invocation), result.stdout, 'utf8');
      laneOutputs[lane.id] = {
        exitCode: result.exitCode,
        signal: result.signal,
        stdoutBytes: result.stdout.length,
        stdoutSha256: sha256(result.stdout),
        stderrBytes: result.stderr.length,
        stderrSha256: sha256(result.stderr),
      };
      if (lane.id === lanes[0].id) {
        try {
          const parsed = JSON.parse(result.stdout.toString('utf8'));
          jsonFacts = {
            rules: parsed.rules,
            emptyRules: parsed.emptyRules ?? null,
            importantDeclarations: parsed.importantDeclarations,
            parseErrors: parsed.parseErrors,
            structuralHash: parsed.structuralHash,
          };
        } catch {
          jsonFacts = null;
        }
        if (invocation.extraArgs.includes('--format')) textOutputSample = result.stdout.toString('utf8').slice(0, 1000);
      }
      if (result.exitCode !== 0) contractFailures.push(`${scenario.id}/${invocation.id}/${lane.id} exited ${result.exitCode}`);
    }
    const hashes = new Set(Object.values(laneOutputs).map((output) => output.stdoutSha256));
    const exitCodes = new Set(Object.values(laneOutputs).map((output) => output.exitCode));
    if (hashes.size !== 1) contractFailures.push(`${scenario.id}/${invocation.id} stdout differs across lanes`);
    if (exitCodes.size !== 1 || [...exitCodes][0] !== 0) contractFailures.push(`${scenario.id}/${invocation.id} exit codes differ or fail`);
    outputsByInvocation.set(invocation.id, laneOutputs);
    contractResults.push({ id: invocation.id, input: invocation.input, extraArgs: invocation.extraArgs, laneOutputs, jsonFacts, textOutputSample });
  }

  const preparation = Object.fromEntries(lanes.map((lane) => [lane.id, []]));
  const contract = Object.fromEntries(lanes.map((lane) => [lane.id, []]));
  const combinedLoop = Object.fromEntries(lanes.map((lane) => [lane.id, []]));
  const scripts = {};
  for (const lane of lanes) {
    const runtime = runtimeCommands(scenario, lane);
    scripts[lane.id] = {
      contract: writeScript(`${scenario.id}-${lane.id}-contract`, runtime),
      combinedLoop: writeRawScript(`${scenario.id}-${lane.id}-combined`, [scriptCommand(preparationCommand(scenario, lane)), ...verifiedRuntimeLines(scenario, lane)]),
    };
  }

  for (let repetition = 0; repetition < repetitions; repetition += 1) {
    const rotation = repetition % lanes.length;
    const orderedLanes = [...lanes.slice(rotation), ...lanes.slice(0, rotation)];
    for (const [executionOrder, lane] of orderedLanes.entries()) {
      const prepareSample = measureProcess(preparationCommand(scenario, lane));
      prepareSample.repetition = repetition;
      prepareSample.executionOrder = executionOrder;
      preparation[lane.id].push(prepareSample);
      if (prepareSample.exitCode !== 0) artifact.failures.push(`${scenario.id}/${lane.id}/${repetition} preparation failed`);

      const contractSample = measureProcess(['/bin/sh', scripts[lane.id].contract]);
      contractSample.repetition = repetition;
      contractSample.executionOrder = executionOrder;
      contract[lane.id].push(contractSample);
      if (contractSample.exitCode !== 0) artifact.failures.push(`${scenario.id}/${lane.id}/${repetition} contract failed`);

      const combinedSample = measureProcess(['/bin/sh', scripts[lane.id].combinedLoop]);
      combinedSample.repetition = repetition;
      combinedSample.executionOrder = executionOrder;
      combinedLoop[lane.id].push(combinedSample);
      if (combinedSample.exitCode !== 0) artifact.failures.push(`${scenario.id}/${lane.id}/${repetition} combined loop failed`);
    }
  }

  artifact.scenarios[scenario.id] = {
    id: scenario.id,
    label: scenario.label,
    sources: {
      typeScript: fileMetrics(scenario.typeScript),
      rust: fileMetrics(scenario.rust),
    },
    changeSurface: {
      typeScript: diffSurface(scenarios[0].typeScript, scenario.typeScript),
      rust: diffSurface(scenarios[0].rust, scenario.rust),
    },
    dependencyDelta: {
      typeScriptExternalRuntimeDependenciesAdded: [],
      rustExternalCratesAdded: [],
      note: 'Both implementations remain dependency-free outside their standard/runtime built-ins.',
    },
    distribution: {
      typeScriptJitSourceBytes: statSync(join(root, scenario.typeScript)).size,
      typeScriptJitRequiresRuntime: 'Bun or a compatible TypeScript/JavaScript runtime; the source file is not self-contained',
      typeScriptAotExecutableBytes: statSync(join(artifactDir, `css-analyzer-${scenario.id}-bun-aot`)).size,
      rustExecutableBytes: statSync(join(artifactDir, `css-analyzer-${scenario.id}-rust`)).size,
    },
    contract: {
      invocationCount: invocations.length,
      inputCount: commonInputs.length,
      results: contractResults,
      failures: contractFailures,
    },
    operations: {
      preparation: Object.fromEntries(lanes.map((lane) => [lane.id, { samples: preparation[lane.id], summary: summarizeSamples(preparation[lane.id]) }])),
      contract: Object.fromEntries(lanes.map((lane) => [lane.id, { samples: contract[lane.id], summary: summarizeSamples(contract[lane.id]) }])),
      combinedLoop: Object.fromEntries(lanes.map((lane) => [lane.id, { samples: combinedLoop[lane.id], summary: summarizeSamples(combinedLoop[lane.id]) }])),
    },
  };
  artifact.failures.push(...contractFailures);
}

rmSync(workRoot, { recursive: true, force: true });
if (artifact.failures.length > 0) {
  console.error(artifact.failures.join('\n'));
  process.exit(1);
}
const output = outputPath();
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(artifact, null, 2)}\n`);
console.log(`wrote ${output}`);
