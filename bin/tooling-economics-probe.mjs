#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, platform as osPlatform, release as osRelease, arch as osArch, tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profileName = process.env.TOOLING_ECONOMICS_PROFILE ?? 'full';
const bunExecutable = process.env.BUN_BIN ?? 'bun';
const profiles = {
  ci: {
    version: 5,
    smallFile: 5,
    project100: 3,
    project1000: 2,
    largeFile: 3,
    pluginSmallFile: 3,
    autofixProject100: 2,
  },
  full: {
    version: 11,
    smallFile: 9,
    project100: 9,
    project1000: 4,
    largeFile: 9,
    pluginSmallFile: 7,
    autofixProject100: 5,
  },
};
const repetitions = profiles[profileName];
if (repetitions === undefined) {
  throw new Error(`unknown tooling economics profile: ${profileName}`);
}

function outputPath() {
  const index = process.argv.indexOf('--output');
  if (index !== -1 && process.argv[index + 1] !== undefined) {
    return resolve(root, process.argv[index + 1]);
  }
  return join(root, 'benchmarks/results', profileName === 'ci' ? 'ci-tooling-economics.json' : 'tooling-economics.json');
}

const measureHelper = join(root, 'artifacts-tooling/measure-process');
for (const required of [measureHelper, join(root, 'artifacts-tooling/stylelint-bytecode'), join(root, 'artifacts-tooling/stylelint-bytecode-esm'), join(root, 'artifacts-tooling/stylelint-aot')]) {
  if (!existsSync(required)) {
    throw new Error(`missing tooling build output: ${required}; run scripts/build-tooling-economics.mjs first`);
  }
}

const corpusRoot = join(root, 'fixtures/tooling-economics/actual-css-src-css');
const stylelintCommonConfig = join(root, 'fixtures/tooling-economics/config/stylelint-common.json');
const stylelintPluginConfig = join(root, 'fixtures/tooling-economics/config/stylelint-plugin.json');
const biomeConfigDir = join(root, 'fixtures/tooling-economics/config');
const biomeBinary = join(root, 'node_modules/@biomejs/cli-linux-x64/biome');

function walkFiles(directory) {
  const result = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      result.push(...walkFiles(path));
    } else if (entry.isFile()) {
      result.push(path);
    }
  }
  return result.sort();
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

function hashTree(directory) {
  const hash = createHash('sha256');
  const files = walkFiles(directory);
  let bytes = 0;
  for (const file of files) {
    const content = readFileSync(file);
    bytes += content.length;
    hash.update(relative(directory, file));
    hash.update('\0');
    hash.update(content);
    hash.update('\0');
  }
  return { fileCount: files.length, bytes, sha256: hash.digest('hex') };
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
    stdoutBytes: summarizeNumbers(samples.map((sample) => sample.stdoutBytes)),
    stderrBytes: summarizeNumbers(samples.map((sample) => sample.stderrBytes)),
    exitCodes: [...new Set(samples.map((sample) => sample.exitCode))].sort(),
    diagnosticCounts: summarizeNumbers(samples.flatMap((sample) => sample.diagnostics?.count === undefined ? [] : [sample.diagnostics.count])),
    processedFiles: summarizeNumbers(samples.flatMap((sample) => sample.diagnostics?.processedFiles === undefined ? [] : [sample.diagnostics.processedFiles])),
    canonicalOutputHashes: [...new Set(samples.flatMap((sample) => sample.diagnostics?.canonicalSha256 === undefined ? [] : [sample.diagnostics.canonicalSha256]))],
    rawStderrHashes: [...new Set(samples.map((sample) => sample.stderrSha256))],
  };
}

const corpusFiles = walkFiles(corpusRoot).filter((file) => file.endsWith('.css'));
const corpusInventory = hashTree(corpusRoot);
if (corpusFiles.length !== 124) {
  throw new Error(`expected 124 copied Actual CSS files, found ${corpusFiles.length}`);
}
const project100Files = corpusFiles.slice(0, 100);
const smallFile = join(corpusRoot, 'typography/lead.css');
if (!existsSync(smallFile)) {
  throw new Error(`missing small-file input: ${smallFile}`);
}

const inputRoot = mkdtempSync(join(tmpdir(), 'heavy-world-tooling-input-'));

function copyProject(files, destination, copies = 1) {
  mkdirSync(destination, { recursive: true });
  for (let copy = 0; copy < copies; copy += 1) {
    files.forEach((file, index) => {
      const relativeName = relative(corpusRoot, file).replaceAll('/', '__');
      const prefix = copies === 1 ? '' : `copy${String(copy).padStart(2, '0')}__`;
      cpSync(file, join(destination, `${prefix}${String(index).padStart(3, '0')}__${relativeName}`));
    });
  }
}

copyProject(project100Files, join(inputRoot, 'project100'));
copyProject(project100Files, join(inputRoot, 'project1000'), 10);
mkdirSync(join(inputRoot, 'measure-output'), { recursive: true });

const importOnlyPattern = /^\s*@import[^;]*;\s*$/gm;
let removedImportCount = 0;
const largeCss = corpusFiles.map((file) => {
  const source = readFileSync(file, 'utf8');
  const withoutImports = source.replace(importOnlyPattern, () => {
    removedImportCount += 1;
    return '';
  });
  return `/* source: ${relative(corpusRoot, file)} */\n${withoutImports}`;
}).join('\n');
writeFileSync(join(inputRoot, 'large.css'), largeCss);

const staticInputs = {
  smallFile,
  project100: join(inputRoot, 'project100'),
  project1000: join(inputRoot, 'project1000'),
  largeFile: join(inputRoot, 'large.css'),
};

const cells = [
  {
    id: 'node-stylelint',
    implementation: 'stylelint',
    command: ['node', join(root, 'node_modules/stylelint/bin/stylelint.mjs')],
  },
  {
    id: 'bun-jit-stylelint',
    implementation: 'stylelint',
    command: [bunExecutable, join(root, 'node_modules/stylelint/bin/stylelint.mjs')],
  },
  {
    id: 'bun-bytecode-stylelint',
    implementation: 'stylelint',
    command: [join(root, 'artifacts-tooling/stylelint-bytecode')],
  },
  {
    id: 'bun-aot-stylelint-allow-disk-code',
    implementation: 'stylelint',
    command: [join(root, 'artifacts-tooling/stylelint-aot')],
  },
  {
    id: 'biome-native-reference',
    implementation: 'biome',
    command: [biomeBinary],
  },
];

function stylelintLintCommand(cell, input, config, extraArgs = []) {
  return [...cell.command, '--config', config, input, '--formatter', 'json', ...extraArgs];
}

function biomeLintCommand(input, extraArgs = []) {
  return [biomeBinary, 'lint', '--config-path', biomeConfigDir, input, '--reporter=json', '--max-diagnostics=none', '--colors=off', ...extraArgs];
}

let measureCounter = 0;
function measureProcess(command, cwd = root) {
  const stdoutFile = join(inputRoot, 'measure-output', `stdout-${measureCounter}.txt`);
  const stderrFile = join(inputRoot, 'measure-output', `stderr-${measureCounter}.txt`);
  measureCounter += 1;
  const result = spawnSync(measureHelper, [stdoutFile, stderrFile, '--', ...command], {
    cwd,
    encoding: 'utf8',
  });
  try {
    if (result.status !== 0) {
      throw new Error(`measurement helper failed: ${(result.stderr ?? '').slice(-1000)}`);
    }
    const measured = JSON.parse(result.stdout);
    const stdout = readFileSync(stdoutFile, 'utf8');
    const stderr = readFileSync(stderrFile, 'utf8');
    return {
      exitCode: measured.exitCode,
      signal: measured.signal === 0 ? null : measured.signal,
      stdout,
      stderr,
      stdoutBytes: Buffer.byteLength(stdout, 'utf8'),
      stdoutSha256: sha256(stdout),
      stderrBytes: Buffer.byteLength(stderr, 'utf8'),
      stderrSha256: sha256(stderr),
      stderrTail: stderr.slice(-1000),
      userCpuMs: measured.userCpuMs,
      systemCpuMs: measured.systemCpuMs,
      maxRssKiB: measured.maxRssKiB,
      wallMs: measured.wallMs,
    };
  } finally {
    for (const file of [stdoutFile, stderrFile]) {
      try {
        rmSync(file, { force: true });
      } catch {
        // Measurement output is diagnostic only.
      }
    }
  }
}


function normalizeDiagnosticSource(source, pathMappings) {
  if (typeof source !== 'string') return source;
  const resolvedSource = resolve(source);
  for (const mapping of pathMappings) {
    const base = resolve(mapping.base);
    if (resolvedSource === base) return mapping.replacement;
    if (resolvedSource.startsWith(`${base}${sep}`)) {
      return `${mapping.replacement}/${relative(base, resolvedSource).split(sep).join('/')}`;
    }
  }
  if (resolvedSource.startsWith(`${inputRoot}${sep}`)) {
    return `<probe-input>/${relative(inputRoot, resolvedSource).split(sep).join('/')}`;
  }
  if (resolvedSource.startsWith(`${root}${sep}`)) {
    return `<repository>/${relative(root, resolvedSource).split(sep).join('/')}`;
  }
  return source;
}

function parseStylelintDiagnostics(measured, pathMappings = []) {
  const text = measured.stderr.trim() !== '' ? measured.stderr : measured.stdout;
  try {
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) return null;
    let count = 0;
    let erroredFiles = 0;
    const rules = {};
    for (const fileResult of parsed) {
      count += fileResult.warnings?.length ?? 0;
      if (fileResult.errored) erroredFiles += 1;
      for (const warning of fileResult.warnings ?? []) {
        rules[warning.rule] = (rules[warning.rule] ?? 0) + 1;
      }
    }
    const canonicalFiles = parsed.map((fileResult) => ({
      source: normalizeDiagnosticSource(fileResult.source, pathMappings),
      errored: fileResult.errored === true,
      warnings: (fileResult.warnings ?? []).map((warning) => ({
        line: warning.line,
        column: warning.column,
        endLine: warning.endLine,
        endColumn: warning.endColumn,
        rule: warning.rule,
        severity: warning.severity,
        text: warning.text,
      })).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
      parseErrors: fileResult.parseErrors ?? [],
      invalidOptionWarnings: fileResult.invalidOptionWarnings ?? [],
    })).sort((left, right) => String(left.source).localeCompare(String(right.source)));
    return {
      format: 'stylelint-json-array',
      processedFiles: parsed.length,
      erroredFiles,
      count,
      rules,
      canonicalSha256: sha256(JSON.stringify(canonicalFiles)),
      canonicalOrderingNote: 'file results and warnings are sorted before hashing because multi-file emission order is scheduler-dependent',
      parseErrors: parsed.reduce((total, fileResult) => total + (fileResult.parseErrors?.length ?? 0), 0),
      invalidOptionWarnings: parsed.reduce((total, fileResult) => total + (fileResult.invalidOptionWarnings?.length ?? 0), 0),
    };
  } catch {
    return null;
  }
}

function parseBiomeDiagnostics(measured) {
  try {
    const parsed = JSON.parse(measured.stdout);
    if (typeof parsed !== 'object' || parsed === null || typeof parsed.summary !== 'object') return null;
    const rules = {};
    for (const diagnostic of parsed.diagnostics ?? []) {
      const category = diagnostic.category ?? 'uncategorized';
      rules[category] = (rules[category] ?? 0) + 1;
    }
    return {
      format: 'biome-json-report',
      processedFiles: (parsed.summary.changed ?? 0) + (parsed.summary.unchanged ?? 0),
      changedFiles: parsed.summary.changed ?? 0,
      unchangedFiles: parsed.summary.unchanged ?? 0,
      count: (parsed.diagnostics ?? []).length,
      errorCount: parsed.summary.errors ?? null,
      warningCount: parsed.summary.warnings ?? null,
      rules,
    };
  } catch {
    return null;
  }
}

function parseVersion(measured) {
  const match = measured.stdout.match(/\d+\.\d+\.\d+/);
  return match?.[0] ?? null;
}

function sampleFor(cell, command, operation, repetition, extra = {}) {
  const measured = measureProcess(command, extra.cwd ?? root);
  const sample = {
    repetition,
    exitCode: measured.exitCode,
    signal: measured.signal,
    wallMs: measured.wallMs,
    userCpuMs: measured.userCpuMs,
    systemCpuMs: measured.systemCpuMs,
    maxRssKiB: measured.maxRssKiB,
    stdoutBytes: measured.stdoutBytes,
    stdoutSha256: measured.stdoutSha256,
    stderrBytes: measured.stderrBytes,
    stderrSha256: measured.stderrSha256,
    stderrTail: measured.stderrTail,
    ...extra.sample,
  };
  if (operation.kind === 'version') {
    sample.version = parseVersion(measured);
  } else if (cell.implementation === 'stylelint') {
    sample.diagnostics = parseStylelintDiagnostics(measured, extra.pathMappings ?? []);
  } else {
    sample.diagnostics = parseBiomeDiagnostics(measured);
  }
  return sample;
}

function commandFor(cell, operation, input) {
  if (operation.kind === 'version') {
    return cell.implementation === 'stylelint' ? [...cell.command, '--version'] : [biomeBinary, '--version'];
  }
  if (cell.implementation === 'stylelint') {
    return stylelintLintCommand(cell, input, operation.config ?? stylelintCommonConfig, operation.fix ? ['--fix'] : []);
  }
  return biomeLintCommand(input, operation.fix ? ['--write'] : []);
}

function materializeAutofixInput(cell, repetition) {
  const directory = join(inputRoot, 'autofix', `${cell.id}-${repetition}`);
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  copyProject(project100Files, directory);
  return directory;
}

function hashIfDirectory(path) {
  try {
    return statSync(path).isDirectory() ? hashTree(path) : null;
  } catch {
    return null;
  }
}

function measureOperation(operation) {
  const result = {
    id: operation.id,
    question: operation.question,
    input: operation.inputDescription,
    equivalence: operation.equivalence,
    expectedFiles: operation.expectedFiles,
    repetitions: repetitions[operation.repetitionKey],
    cells: {},
  };
  const operationCells = operation.includeBiome === false ? cells.filter((cell) => cell.implementation === 'stylelint') : cells;
  for (const cell of operationCells) {
    result.cells[cell.id] = { samples: [] };
  }
  for (let repetition = 1; repetition <= result.repetitions; repetition += 1) {
    for (const cell of operationCells) {
      let input = typeof operation.input === 'function' ? operation.input() : operation.input;
      let outputTree = null;
      if (operation.autofix) {
        input = materializeAutofixInput(cell, repetition);
      }
      const command = commandFor(cell, operation, input);
      const sample = sampleFor(cell, command, operation, repetition, {
        pathMappings: operation.autofix ? [{ base: input, replacement: '<autofix-input>' }] : [],
      });
      if (operation.autofix) {
        outputTree = hashIfDirectory(input);
        sample.outputTree = outputTree;
        rmSync(input, { recursive: true, force: true });
      }
      const diagnostics = sample.diagnostics;
      const expectedFiles = operation.expectedFiles;
      if (operation.kind === 'version') {
        sample.functional = sample.exitCode === 0 && typeof sample.version === 'string';
      } else if (cell.implementation === 'stylelint') {
        sample.functional = diagnostics !== null
          && diagnostics.processedFiles === expectedFiles
          && diagnostics.parseErrors === 0
          && diagnostics.invalidOptionWarnings === 0
          && [0, 1, 2].includes(sample.exitCode);
      } else {
        sample.functional = diagnostics !== null
          && diagnostics.processedFiles === expectedFiles
          && [0, 1].includes(sample.exitCode);
      }
      result.cells[cell.id].samples.push(sample);
    }
  }
  for (const cellResult of Object.values(result.cells)) {
    const functionalSamples = cellResult.samples.filter((sample) => sample.functional);
    cellResult.functional = functionalSamples.length === cellResult.samples.length;
    cellResult.functionalSampleCount = functionalSamples.length;
    cellResult.sampleCount = cellResult.samples.length;
    cellResult.summary = summarizeSamples(functionalSamples);
    if (!cellResult.functional) {
      const failure = cellResult.samples.find((sample) => !sample.functional);
      cellResult.failureEvidence = {
        exitCode: failure.exitCode,
        stderrTail: failure.stderrTail,
        diagnosticsFormat: failure.diagnostics?.format ?? null,
      };
    }
  }
  return result;
}


function measurePluginOperation(operation) {
  const result = {
    id: operation.id,
    question: operation.question,
    input: operation.inputDescription,
    equivalence: operation.equivalence,
    expectedFiles: operation.expectedFiles,
    repetitions: repetitions[operation.repetitionKey],
    pairing: 'common and external-plugin configurations alternate first position within each repetition; reported differences are paired by repetition',
    cells: {},
  };
  const operationCells = cells.filter((cell) => cell.implementation === 'stylelint');
  for (const cell of operationCells) {
    result.cells[cell.id] = {
      commonSamples: [],
      externalPluginSamples: [],
      pairedWallMsDifferences: [],
    };
  }
  for (let repetition = 1; repetition <= result.repetitions; repetition += 1) {
    operationCells.forEach((cell, cellIndex) => {
      const kinds = (repetition + cellIndex) % 2 === 0
        ? ['common', 'externalPlugin']
        : ['externalPlugin', 'common'];
      const pair = {};
      for (const kind of kinds) {
        const config = kind === 'common' ? stylelintCommonConfig : stylelintPluginConfig;
        const command = stylelintLintCommand(cell, staticInputs.smallFile, config);
        const sample = sampleFor(cell, command, operation, repetition);
        sample.configuration = kind;
        const diagnostics = sample.diagnostics;
        sample.functional = diagnostics !== null
          && diagnostics.processedFiles === operation.expectedFiles
          && diagnostics.parseErrors === 0
          && diagnostics.invalidOptionWarnings === 0
          && [0, 1, 2].includes(sample.exitCode);
        pair[kind] = sample;
        result.cells[cell.id][`${kind}Samples`].push(sample);
      }
      if (pair.common.functional && pair.externalPlugin.functional) {
        result.cells[cell.id].pairedWallMsDifferences.push(pair.externalPlugin.wallMs - pair.common.wallMs);
      }
    });
  }
  for (const cellResult of Object.values(result.cells)) {
    const allSamples = [...cellResult.commonSamples, ...cellResult.externalPluginSamples];
    const functionalSamples = allSamples.filter((sample) => sample.functional);
    cellResult.functional = functionalSamples.length === allSamples.length;
    cellResult.functionalSampleCount = functionalSamples.length;
    cellResult.sampleCount = result.repetitions;
    cellResult.processSampleCount = allSamples.length;
    cellResult.commonSummary = summarizeSamples(cellResult.commonSamples.filter((sample) => sample.functional));
    cellResult.externalPluginSummary = summarizeSamples(cellResult.externalPluginSamples.filter((sample) => sample.functional));
    cellResult.pairedWallMsDifference = summarizeNumbers(cellResult.pairedWallMsDifferences);
    if (!cellResult.functional) {
      const failure = allSamples.find((sample) => !sample.functional);
      cellResult.failureEvidence = {
        configuration: failure.configuration,
        exitCode: failure.exitCode,
        stderrTail: failure.stderrTail,
        diagnosticsFormat: failure.diagnostics?.format ?? null,
      };
    }
  }
  return result;
}

function bytecodeAdmissionEvidence() {
  function run(executable) {
    const result = spawnSync(join(root, executable), ['--version'], {
      cwd: root,
      encoding: 'utf8',
    });
    return {
      executable,
      exitCode: result.status,
      stdoutTail: (result.stdout ?? '').slice(-300),
      stderrTail: (result.stderr ?? '').slice(-700),
    };
  }
  return {
    question: 'Does a simple module-format repair make the bytecode Stylelint artifact executable?',
    directCandidate: run('artifacts-tooling/stylelint-bytecode'),
    esmWithPackageAsset: run('artifacts-tooling/stylelint-bytecode-esm'),
    interpretationBoundary: 'This is an admission probe only. It does not prove that no legitimate compiler flag, asset layout or upstream packaging change can make bytecode work.',
  };
}

function isolationProbe() {
  const isolatedRoot = join(inputRoot, 'isolation');
  const isolatedInput = join(isolatedRoot, 'input');
  mkdirSync(isolatedInput, { recursive: true });
  cpSync(stylelintCommonConfig, join(isolatedInput, 'stylelint-common.json'));
  cpSync(stylelintPluginConfig, join(isolatedInput, 'stylelint-plugin.json'));
  cpSync(smallFile, join(isolatedInput, 'small.css'));
  const executable = join(isolatedRoot, 'stylelint-aot');
  cpSync(join(root, 'artifacts-tooling/stylelint-aot'), executable);
  function run(config) {
    const result = spawnSync(executable, [
      '--config', join(isolatedInput, config),
      join(isolatedInput, 'small.css'),
      '--formatter', 'json',
    ], {
      cwd: isolatedRoot,
      encoding: 'utf8',
    });
    return {
      exitCode: result.status,
      stdoutTail: (result.stdout ?? '').slice(-500),
      stderrTail: (result.stderr ?? '').slice(-1000),
    };
  }
  return {
    question: 'Does the AOT executable still work when neither the corpus nor its configuration can resolve packages from the repository node_modules directory?',
    commonRulesWithoutRepositoryModules: run('stylelint-common.json'),
    externalPluginWithoutRepositoryModules: run('stylelint-plugin.json'),
    interpretationBoundary: 'This probes local Linux x86_64 admission feasibility only. It does not establish an official, secure or portable plugin distribution mechanism.',
  };
}

const operations = [
  {
    id: 'version',
    kind: 'version',
    repetitionKey: 'version',
    question: 'What does minimal CLI startup cost before useful lint work?',
    input: null,
    inputDescription: 'stylelint --version or biome --version',
    expectedFiles: 0,
    equivalence: 'Version output verifies executable admission only; it is not lint-output equivalence.',
  },
  {
    id: 'small-file',
    kind: 'lint',
    repetitionKey: 'smallFile',
    question: 'What does interactive feedback cost on one small component file?',
    input: staticInputs.smallFile,
    inputDescription: 'fixtures/tooling-economics/actual-css-src-css/typography/lead.css',
    expectedFiles: 1,
    equivalence: 'The same twenty conceptually mapped lint rules are enabled. Diagnostic identity is not claimed because rule implementations and CSS conformance databases differ.',
  },
  {
    id: 'project100',
    kind: 'lint',
    repetitionKey: 'project100',
    question: 'What does a small project-wide lint run cost?',
    input: staticInputs.project100,
    inputDescription: 'the first 100 lexicographically sorted copied Actual CSS files, flattened into a temporary directory',
    expectedFiles: 100,
    equivalence: 'Same input files and conceptually mapped rules; diagnostic counts are evidence of output difference, not correctness proof.',
  },
  {
    id: 'project1000',
    kind: 'lint',
    repetitionKey: 'project1000',
    question: 'How does the cost change when project traversal and parsing scale to 1000 files?',
    input: staticInputs.project1000,
    inputDescription: 'ten deterministic copies of the project100 input, producing 1000 CSS files',
    expectedFiles: 1000,
    equivalence: 'Same generated file tree and conceptually mapped rules; repeated copies are a scaling input, not a claim about a real 1000-file application.',
  },
  {
    id: 'large-file',
    kind: 'lint',
    repetitionKey: 'largeFile',
    question: 'What dominates when parsing and AST traversal are concentrated in one large CSS file?',
    input: staticInputs.largeFile,
    inputDescription: 'one generated concatenation of the copied Actual CSS tree with top-level @import lines removed',
    expectedFiles: 1,
    equivalence: 'A derived parsing workload, not a naturally authored single file. The import removal count is disclosed.',
  },
  {
    id: 'plugin-small-file',
    kind: 'lint',
    repetitionKey: 'pluginSmallFile',
    question: 'What does external plugin loading cost in the Stylelint runtime-substitution cells?',
    input: staticInputs.smallFile,
    inputDescription: 'the same small CSS file with stylelint-order enabled in addition to the common rules',
    expectedFiles: 1,
    includeBiome: false,
    config: stylelintPluginConfig,
    equivalence: 'Stylelint-only extensibility probe. Biome has no equivalent external CSS plugin mechanism in this configuration and is intentionally absent.',
  },
  {
    id: 'autofix-project100',
    kind: 'lint',
    repetitionKey: 'autofixProject100',
    question: 'What is the cost of a lint pass that is allowed to transform and rewrite files?',
    input: null,
    inputDescription: 'a fresh copy of project100 for every measured process',
    expectedFiles: 100,
    autofix: true,
    fix: true,
    equivalence: 'Not semantically equivalent: in the selected rule subset Stylelint fixes at least duplicate properties, while Biome 2.6.11 reports no safe fix for those diagnostics. The operation isolates rewrite orchestration cost but must not be read as equivalent autofix coverage.',
  },
];

const startedAt = new Date().toISOString();
const operationResults = {};
for (const operation of operations) {
  operationResults[operation.id] = operation.id === 'plugin-small-file' ? measurePluginOperation(operation) : measureOperation(operation);
}

const buildArtifactPath = join(root, 'benchmarks/results', profileName === 'ci' ? 'ci-tooling-economics-build.json' : 'tooling-economics-build.json');
const buildArtifact = existsSync(buildArtifactPath) ? JSON.parse(readFileSync(buildArtifactPath, 'utf8')) : null;

const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const artifact = {
  experiment: 'developer-tooling-economics-dt1',
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  startedAt,
  profile: profileName,
  researchQuestion: 'Can existing JavaScript CSS tooling be accelerated by substituting Node.js with Bun JIT, Bun bytecode or Bun AOT, and how much of the gap with a native Rust tool remains?',
  validityPerimeter: 'Linux x86_64, one machine, pinned Stylelint/Biome versions, one copied Actual CSS revision, mapped lint-rule subset, short-lived CLI processes. This is level 1/early level 2 tooling evidence, not a general ranking of linters or languages.',
  platform: {
    platform: osPlatform(),
    release: osRelease(),
    arch: osArch(),
    cpuCount: cpus().length,
    cpuModel: cpus()[0]?.model ?? null,
  },
  toolchains: {
    node: process.version,
    bun: (spawnSync(bunExecutable, ['--version'], { encoding: 'utf8' }).stdout ?? '').trim(),
    stylelint: packageJson.devDependencies.stylelint,
    biome: packageJson.devDependencies['@biomejs/biome'],
    stylelintOrder: packageJson.devDependencies['stylelint-order'],
  },
  corpus: {
    sourceRepository: 'https://github.com/lekoala/actual-css',
    sourceRevision: '985807759ebaddebbb7fccdc0a62cb5fa9c1eeb1',
    copiedPath: 'src/css',
    license: 'MIT',
    cssFileCount: corpusInventory.fileCount,
    bytes: corpusInventory.bytes,
    sha256: corpusInventory.sha256,
    smallFileBytes: statSync(smallFile).size,
    project100FileCount: project100Files.length,
    project1000FileCount: 1000,
    largeFileBytes: statSync(staticInputs.largeFile).size,
    largeFileRemovedImportCount: removedImportCount,
  },
  ruleMapping: {
    note: 'The mapping is conceptual rather than proof of identical semantics. Diagnostics counts are reported separately per implementation.',
    pairs: [
      ['at-rule-no-unknown', 'suspicious/noUnknownAtRules'],
      ['block-no-empty', 'suspicious/noEmptyBlock'],
      ['declaration-block-no-duplicate-custom-properties', 'suspicious/noDuplicateCustomProperties'],
      ['declaration-block-no-duplicate-properties', 'suspicious/noDuplicateProperties'],
      ['declaration-block-no-shorthand-property-overrides', 'suspicious/noShorthandPropertyOverrides'],
      ['font-family-no-duplicate-names', 'suspicious/noDuplicateFontNames'],
      ['function-linear-gradient-no-nonstandard-direction', 'correctness/noInvalidDirectionInLinearGradient'],
      ['keyframe-block-no-duplicate-selectors', 'suspicious/noDuplicateSelectorsKeyframeBlock'],
      ['keyframe-declaration-no-important', 'suspicious/noImportantInKeyframe'],
      ['media-feature-name-no-unknown', 'correctness/noUnknownMediaFeatureName'],
      ['no-descending-specificity', 'style/noDescendingSpecificity'],
      ['no-duplicate-at-import-rules', 'suspicious/noDuplicateAtImportRules'],
      ['no-duplicate-selectors', 'suspicious/noDuplicateSelectors'],
      ['no-invalid-position-at-import-rule', 'correctness/noInvalidPositionAtImportRule'],
      ['no-irregular-whitespace', 'suspicious/noIrregularWhitespace'],
      ['property-no-unknown', 'correctness/noUnknownProperty'],
      ['selector-pseudo-class-no-unknown', 'correctness/noUnknownPseudoClass'],
      ['selector-pseudo-element-no-unknown', 'correctness/noUnknownPseudoElement'],
      ['selector-type-no-unknown', 'correctness/noUnknownTypeSelector'],
      ['unit-no-unknown', 'correctness/noUnknownUnit'],
    ],
  },
  cells: cells.map((cell) => ({ id: cell.id, implementation: cell.implementation, command: cell.command })),
  build: buildArtifact,
  bytecodeAdmissionEvidence: bytecodeAdmissionEvidence(),
  distributionEvidence: isolationProbe(),
  operations: operationResults,
};

mkdirSync(dirname(outputPath()), { recursive: true });
writeFileSync(outputPath(), `${JSON.stringify(artifact, null, 2)}\n`);
rmSync(inputRoot, { recursive: true, force: true });
console.log(`wrote ${relative(root, outputPath())}`);
