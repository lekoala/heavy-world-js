#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, platform as osPlatform, release as osRelease, arch as osArch, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profileName = process.env.AOT_FACTORIAL_PROFILE ?? 'full';
const bunExecutable = process.env.BUN_BIN ?? 'bun';
const repetitions = ({ ci: 9, full: 18 })[profileName];
if (repetitions === undefined) throw new Error(`unknown AOT factorial profile: ${profileName}`);

function outputPath() {
  const index = process.argv.indexOf('--output');
  if (index !== -1 && process.argv[index + 1] !== undefined) return resolve(root, process.argv[index + 1]);
  return join(root, 'benchmarks/results', profileName === 'ci' ? 'ci-aot-oriented-factorial.json' : 'aot-oriented-factorial.json');
}

const measureHelper = join(root, 'artifacts-dt3-factorial/measure-process');
const requiredArtifacts = [
  measureHelper,
  join(root, 'artifacts-dt3-factorial/css-analyzer-a-aot'),
  join(root, 'artifacts-dt3-factorial/css-analyzer-b-aot'),
  join(root, 'artifacts-dt3-factorial/css-analyzer-c-aot'),
  join(root, 'artifacts-dt3-factorial/css-analyzer-d-aot'),
  join(root, 'artifacts-dt3-factorial/css-analyzer-rust'),
];
for (const required of requiredArtifacts) {
  if (!existsSync(required)) throw new Error(`missing DT3 build output: ${required}; run scripts/build-aot-oriented-factorial.mjs first`);
}

function walkFiles(directory) {
  const result = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...walkFiles(path));
    else if (entry.isFile()) result.push(path);
  }
  return result.sort();
}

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
    stdoutBytes: summarizeNumbers(samples.map((sample) => sample.stdoutBytes)),
    stderrBytes: summarizeNumbers(samples.map((sample) => sample.stderrBytes)),
    exitCodes: [...new Set(samples.map((sample) => sample.exitCode))].sort(),
    stdoutHashes: [...new Set(samples.map((sample) => sample.stdoutSha256))],
    structuralHashes: [...new Set(samples.flatMap((sample) => sample.structuralHash === undefined ? [] : [sample.structuralHash]))],
  };
}

const corpusRoot = join(root, 'fixtures/tooling-economics/actual-css-src-css');
const corpusFiles = walkFiles(corpusRoot).filter((file) => file.endsWith('.css'));
if (corpusFiles.length !== 124) throw new Error(`expected 124 copied Actual CSS files, found ${corpusFiles.length}`);

const inputRoot = mkdtempSync(join(tmpdir(), 'heavy-world-dt3-factorial-input-'));
mkdirSync(join(inputRoot, 'measure-output'), { recursive: true });
const corpusBytes = corpusFiles.map((file) => `${readFileSync(file, 'utf8')}\n`).join('');
writeFileSync(join(inputRoot, 'actual-corpus.css'), corpusBytes);
writeFileSync(join(inputRoot, 'actual-corpus-x4.css'), corpusBytes.repeat(4));
writeFileSync(join(inputRoot, 'edge-unterminated-comment.css'), Buffer.from('.a { color: red; }\n/* unterminated\n', 'latin1'));
writeFileSync(join(inputRoot, 'edge-unterminated-string.css'), Buffer.from('.a { content: "unclosed; color: red; }\n', 'latin1'));
writeFileSync(join(inputRoot, 'edge-invalid-utf8.css'), Buffer.from('.a { x: \xff; content: "ok"; }\n', 'latin1'));

const smallFile = join(corpusRoot, 'typography/lead.css');
if (!existsSync(smallFile)) throw new Error(`missing small-file input: ${smallFile}`);

const inputs = {
  smallFile,
  corpus: join(inputRoot, 'actual-corpus.css'),
  corpusX4: join(inputRoot, 'actual-corpus-x4.css'),
  edgeUnterminatedComment: join(inputRoot, 'edge-unterminated-comment.css'),
  edgeUnterminatedString: join(inputRoot, 'edge-unterminated-string.css'),
  edgeInvalidUtf8: join(inputRoot, 'edge-invalid-utf8.css'),
};

const cells = [
  {
    id: 'bun-jit-a-string-orig-hash',
    implementation: 'a-string-orig-hash',
    runtimeMode: 'bun-jit',
    command: [bunExecutable, join(root, 'src/tooling-dt3/css-analyzer-factorial-a-string-orig-hash.ts')],
  },
  {
    id: 'bun-jit-b-string-opt-hash',
    implementation: 'b-string-opt-hash',
    runtimeMode: 'bun-jit',
    command: [bunExecutable, join(root, 'src/tooling-dt3/css-analyzer-factorial-b-string-opt-hash.ts')],
  },
  {
    id: 'bun-jit-c-byte-orig-hash',
    implementation: 'c-byte-orig-hash',
    runtimeMode: 'bun-jit',
    command: [bunExecutable, join(root, 'src/tooling-dt3/css-analyzer-factorial-c-byte-orig-hash.ts')],
  },
  {
    id: 'bun-jit-d-byte-opt-hash',
    implementation: 'd-byte-opt-hash',
    runtimeMode: 'bun-jit',
    command: [bunExecutable, join(root, 'src/tooling-dt3/css-analyzer-factorial-d-byte-opt-hash.ts')],
  },
  {
    id: 'bun-aot-a-string-orig-hash',
    implementation: 'a-string-orig-hash',
    runtimeMode: 'bun-aot',
    command: [join(root, 'artifacts-dt3-factorial/css-analyzer-a-aot')],
  },
  {
    id: 'bun-aot-b-string-opt-hash',
    implementation: 'b-string-opt-hash',
    runtimeMode: 'bun-aot',
    command: [join(root, 'artifacts-dt3-factorial/css-analyzer-b-aot')],
  },
  {
    id: 'bun-aot-c-byte-orig-hash',
    implementation: 'c-byte-orig-hash',
    runtimeMode: 'bun-aot',
    command: [join(root, 'artifacts-dt3-factorial/css-analyzer-c-aot')],
  },
  {
    id: 'bun-aot-d-byte-opt-hash',
    implementation: 'd-byte-opt-hash',
    runtimeMode: 'bun-aot',
    command: [join(root, 'artifacts-dt3-factorial/css-analyzer-d-aot')],
  },
  {
    id: 'rust-release',
    implementation: 'rust-idiomatic-release',
    runtimeMode: 'native-release',
    command: [join(root, 'artifacts-dt3-factorial/css-analyzer-rust')],
  },
];

let measureCounter = 0;
function measureProcess(command) {
  const stdoutFile = join(inputRoot, 'measure-output', `stdout-${measureCounter}.txt`);
  const stderrFile = join(inputRoot, 'measure-output', `stderr-${measureCounter}.txt`);
  measureCounter += 1;
  const result = spawnSync(measureHelper, [stdoutFile, stderrFile, '--', ...command], { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`measurement helper failed: ${(result.stderr ?? '').slice(-1000)}`);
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
    wallMs: measured.wallMs,
    maxRssKiB: measured.maxRssKiB,
  };
}

function contractFailure(sample, kind) {
  if (sample.exitCode !== 0) return `exit code ${sample.exitCode}`;
  if (kind === 'version') {
    if (sample.stdout.trim() !== '0.1.0') return `unexpected version output ${JSON.stringify(sample.stdout)}`;
    return null;
  }
  try {
    const parsed = JSON.parse(sample.stdout);
    if (parsed.version !== 1) return 'summary version is not 1';
    if (typeof parsed.structuralHash !== 'string' || !/^[0-9a-f]{8}$/.test(parsed.structuralHash)) return 'missing fixed-width structural hash';
    sample.structuralHash = parsed.structuralHash;
    sample.summary = parsed;
    return null;
  } catch (error) {
    return `invalid JSON summary: ${error.message}`;
  }
}

const operations = [
  {
    id: 'version',
    kind: 'version',
    question: 'What does minimal CLI startup cost before useful analysis work?',
    inputDescription: '--version',
  },
  {
    id: 'small-file',
    kind: 'analyze',
    input: inputs.smallFile,
    inputDescription: 'fixtures/tooling-economics/actual-css-src-css/typography/lead.css',
    question: 'What does one small interactive analysis invocation cost?',
  },
  {
    id: 'corpus',
    kind: 'analyze',
    input: inputs.corpus,
    inputDescription: 'a deterministic concatenation of all 124 copied Actual CSS files, with one newline separator per file',
    question: 'What does a realistic half-megabyte parsing workload cost?',
  },
  {
    id: 'edge-unterminated-comment',
    kind: 'analyze',
    input: inputs.edgeUnterminatedComment,
    inputDescription: 'a generated 35-byte input ending inside an unterminated comment',
    question: 'Is unterminated-comment parse-error accounting equivalent?',
  },
  {
    id: 'edge-unterminated-string',
    kind: 'analyze',
    input: inputs.edgeUnterminatedString,
    inputDescription: 'a generated 39-byte input ending inside an unterminated string',
    question: 'Is unterminated-string parse-error accounting equivalent?',
  },
  {
    id: 'edge-invalid-utf8',
    kind: 'analyze',
    input: inputs.edgeInvalidUtf8,
    inputDescription: 'a generated 28-byte input with one invalid UTF-8 byte inside a declaration value',
    question: 'Is lossy UTF-8 decoding equivalent before hashing and output?',
  },
  {
    id: 'corpus-x4',
    kind: 'analyze',
    input: inputs.corpusX4,
    inputDescription: 'four deterministic repetitions of the concatenated corpus',
    question: 'What remains when parsing and allocation work dominates startup?',
  },
];

const startedAt = new Date().toISOString();
const operationResults = {};
for (const operation of operations) {
  const cellResults = {};
  for (const cell of cells) {
    cellResults[cell.id] = {
      cell: cell.id,
      samples: [],
      failures: [],
    };
  }
  for (let repetition = 0; repetition < repetitions; repetition += 1) {
    const rotation = repetition % cells.length;
    const orderedCells = [...cells.slice(rotation), ...cells.slice(0, rotation)];
    for (const [executionOrder, cell] of orderedCells.entries()) {
      const command = [...cell.command, operation.kind === 'version' ? '--version' : operation.input];
      const sample = measureProcess(command);
      sample.repetition = repetition;
      sample.executionOrder = executionOrder;
      const failure = contractFailure(sample, operation.kind);
      if (failure !== null) {
        sample.contractFailure = failure;
        cellResults[cell.id].failures.push({ repetition, failure, stderrTail: sample.stderrTail, stdoutTail: sample.stdout.slice(-1000), exitCode: sample.exitCode });
      }
      cellResults[cell.id].samples.push(sample);
    }
  }
  for (const cellResult of Object.values(cellResults)) {
    cellResult.sampleCount = cellResult.samples.length;
    cellResult.functionalSampleCount = cellResult.samples.filter((sample) => sample.contractFailure === undefined).length;
    cellResult.functional = cellResult.functionalSampleCount === cellResult.sampleCount;
    cellResult.summary = summarizeSamples(cellResult.samples.filter((sample) => sample.contractFailure === undefined));
    delete cellResult.failures;
  }
  operationResults[operation.id] = {
    ...operation,
    repetitions,
    inputBytes: operation.input === undefined ? null : statSync(operation.input).size,
    cells: cellResults,
  };
}

function factorialCellId(runtimeMode, variant) {
  return `${runtimeMode}-${variant}`;
}

function summarizeContrast(values) {
  return {
    ...summarizeNumbers(values),
    negativeCount: values.filter((value) => value < 0).length,
    positiveCount: values.filter((value) => value > 0).length,
  };
}

const factorialEffects = {};
for (const operationId of ['corpus', 'corpus-x4']) {
  const operation = operationResults[operationId];
  factorialEffects[operationId] = {};
  for (const runtimeMode of ['bun-jit', 'bun-aot']) {
    const ids = {
      a: factorialCellId(runtimeMode, 'a-string-orig-hash'),
      b: factorialCellId(runtimeMode, 'b-string-opt-hash'),
      c: factorialCellId(runtimeMode, 'c-byte-orig-hash'),
      d: factorialCellId(runtimeMode, 'd-byte-opt-hash'),
    };
    const samples = Object.fromEntries(Object.entries(ids).map(([key, cellId]) => [
      key,
      new Map(operation.cells[cellId].samples.map((sample) => [sample.repetition, sample])),
    ]));
    const repetitionsPresent = [...samples.a.keys()].filter((repetition) => samples.b.has(repetition) && samples.c.has(repetition) && samples.d.has(repetition)).sort((left, right) => left - right);
    const metricResults = {};
    for (const metric of ['wallMs', 'totalCpuMs', 'maxRssKiB']) {
      const valueOf = (key, repetition) => {
        const sample = samples[key].get(repetition);
        return metric === 'totalCpuMs' ? sample.userCpuMs + sample.systemCpuMs : sample[metric];
      };
      const contrasts = {
        hashMainEffect: [],
        representationMainEffect: [],
        interactionDifferenceInDifferences: [],
        combinedMinusBaseline: [],
      };
      for (const repetition of repetitionsPresent) {
        const a = valueOf('a', repetition);
        const b = valueOf('b', repetition);
        const c = valueOf('c', repetition);
        const d = valueOf('d', repetition);
        contrasts.hashMainEffect.push(((b - a) + (d - c)) / 2);
        contrasts.representationMainEffect.push(((c - a) + (d - b)) / 2);
        contrasts.interactionDifferenceInDifferences.push((d - c) - (b - a));
        contrasts.combinedMinusBaseline.push(d - a);
      }
      metricResults[metric] = Object.fromEntries(Object.entries(contrasts).map(([contrast, values]) => [contrast, summarizeContrast(values)]));
    }
    factorialEffects[operationId][runtimeMode] = {
      definition: 'Per repetition: hashMainEffect=((B-A)+(D-C))/2; representationMainEffect=((C-A)+(D-B))/2; interactionDifferenceInDifferences=(D-C)-(B-A); combinedMinusBaseline=D-A. Negative cost deltas favor the optimized/changed representation, except interaction, where negative means reinforcement and positive means neutralization.',
      cells: ids,
      repetitionCount: repetitionsPresent.length,
      metrics: metricResults,
    };
  }
}

function hashDiagnosticFailure(sample) {
  if (sample.exitCode !== 0) return `exit code ${sample.exitCode}`;
  try {
    const parsed = JSON.parse(sample.stdout);
    if (parsed.version !== 1) return 'summary version is not 1';
    if (parsed.structuralHash !== 'disabled') return `unexpected structural hash ${JSON.stringify(parsed.structuralHash)}`;
    return null;
  } catch (error) {
    return `invalid JSON summary: ${error.message}`;
  }
}

const hashCostDiagnostics = {
  question: 'How much of the corpus-x4 process cost comes from the structural hashing traversal introduced for equivalence checking?',
  input: inputs.corpusX4,
  inputBytes: statSync(inputs.corpusX4).size,
  repetitions,
  pairs: [],
  cells: {},
};
for (const cell of cells) {
  hashCostDiagnostics.cells[cell.id] = {
    cell: cell.id,
    withHash: [],
    withoutHash: [],
    deltas: {
      wallMs: [],
      userCpuMs: [],
      systemCpuMs: [],
      totalCpuMs: [],
      maxRssKiB: [],
    },
  };
}
const stableCellIndexes = new Map(cells.map((cell, index) => [cell.id, index]));
for (let repetition = 0; repetition < repetitions; repetition += 1) {
  const rotation = repetition % cells.length;
  const orderedCells = [...cells.slice(rotation), ...cells.slice(0, rotation)];
  for (const [executionOrder, cell] of orderedCells.entries()) {
    const withHashCommand = [...cell.command, inputs.corpusX4];
    const withoutHashCommand = [...cell.command, '--no-hash', inputs.corpusX4];
    const noHashFirst = (repetition + stableCellIndexes.get(cell.id)) % 2 === 1;
    const first = measureProcess(noHashFirst ? withoutHashCommand : withHashCommand);
    const second = measureProcess(noHashFirst ? withHashCommand : withoutHashCommand);
    const withHash = noHashFirst ? second : first;
    const withoutHash = noHashFirst ? first : second;
    withHash.repetition = repetition;
    withHash.executionOrder = executionOrder;
    withoutHash.repetition = repetition;
    withoutHash.executionOrder = executionOrder;
    const pair = {
      repetition,
      executionOrder,
      noHashFirst,
      cell: cell.id,
      wallMsDelta: withHash.wallMs - withoutHash.wallMs,
      userCpuMsDelta: withHash.userCpuMs - withoutHash.userCpuMs,
      systemCpuMsDelta: withHash.systemCpuMs - withoutHash.systemCpuMs,
      totalCpuMsDelta: (withHash.userCpuMs + withHash.systemCpuMs) - (withoutHash.userCpuMs + withoutHash.systemCpuMs),
      maxRssKiBDelta: withHash.maxRssKiB - withoutHash.maxRssKiB,
    };
    hashCostDiagnostics.pairs.push(pair);
    const cellResult = hashCostDiagnostics.cells[cell.id];
    cellResult.withHash.push(withHash);
    cellResult.withoutHash.push(withoutHash);
    cellResult.deltas.wallMs.push(pair.wallMsDelta);
    cellResult.deltas.userCpuMs.push(pair.userCpuMsDelta);
    cellResult.deltas.systemCpuMs.push(pair.systemCpuMsDelta);
    cellResult.deltas.totalCpuMs.push(pair.totalCpuMsDelta);
    cellResult.deltas.maxRssKiB.push(pair.maxRssKiBDelta);
  }
}
const hashDiagnosticContractFailures = [];
for (const [cellId, cellResult] of Object.entries(hashCostDiagnostics.cells)) {
  for (const sample of cellResult.withoutHash) {
    const failure = hashDiagnosticFailure(sample);
    if (failure !== null) hashDiagnosticContractFailures.push(`${cellId} no-hash diagnostic failed: ${failure}`);
  }
  for (const sample of cellResult.withHash) {
    const failure = contractFailure(sample, 'analyze');
    if (failure !== null) hashDiagnosticContractFailures.push(`${cellId} hash diagnostic baseline failed: ${failure}`);
  }
  cellResult.withHashSummary = summarizeSamples(cellResult.withHash);
  cellResult.withoutHashSummary = summarizeSamples(cellResult.withoutHash);
  cellResult.deltaSummary = Object.fromEntries(Object.entries(cellResult.deltas).map(([metric, values]) => [metric, summarizeNumbers(values)]));
}

const buildArtifactPath = join(root, 'benchmarks/results', profileName === 'ci' ? 'ci-aot-oriented-factorial-build.json' : 'aot-oriented-factorial-build.json');
const buildArtifact = existsSync(buildArtifactPath) ? JSON.parse(readFileSync(buildArtifactPath, 'utf8')) : null;

const artifact = {
  experiment: 'developer-tooling-economics-dt3-factorial',
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  startedAt,
  profile: profileName,
  researchQuestion: 'Which parts of the DT3 compiler-guided TypeScript improvement come from hash specialization, byte representation, or their interaction?',
  validityPerimeter: 'Linux x86_64, one machine, one hand-written CSS structural analyzer, the pinned copied Actual CSS corpus, short-lived CLI processes, Bun 1.5.0 and Rust release compilation. This is a narrow factorial extension of DT3, not a general language ranking or a complete CSS parser comparison.',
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
    rustc: (spawnSync('rustc', ['--version'], { encoding: 'utf8' }).stdout ?? '').trim(),
  },
  corpus: {
    sourceRepository: 'https://github.com/lekoala/actual-css',
    sourceRevision: '985807759ebaddebbb7fccdc0a62cb5fa9c1eeb1',
    copiedPath: 'src/css',
    license: 'MIT',
    cssFileCount: corpusFiles.length,
    concatenatedBytes: statSync(inputs.corpus).size,
    concatenatedX4Bytes: statSync(inputs.corpusX4).size,
    edgeUnterminatedCommentBytes: statSync(inputs.edgeUnterminatedComment).size,
    edgeUnterminatedStringBytes: statSync(inputs.edgeUnterminatedString).size,
    edgeInvalidUtf8Bytes: statSync(inputs.edgeInvalidUtf8).size,
    smallFileBytes: statSync(smallFile).size,
  },
  implementations: [
    { id: 'a-string-orig-hash', source: 'src/tooling-dt3/css-analyzer-factorial-a-string-orig-hash.ts', representation: 'string scanner', hash: 'original' },
    { id: 'b-string-opt-hash', source: 'src/tooling-dt3/css-analyzer-factorial-b-string-opt-hash.ts', representation: 'string scanner', hash: 'compiler-guided numeric loops' },
    { id: 'c-byte-orig-hash', source: 'src/tooling-dt3/css-analyzer-factorial-c-byte-orig-hash.ts', representation: 'byte-oriented scanner', hash: 'original' },
    { id: 'd-byte-opt-hash', source: 'src/tooling-dt3/css-analyzer-factorial-d-byte-opt-hash.ts', representation: 'byte-oriented scanner', hash: 'compiler-guided numeric loops' },
    { id: 'rust-idiomatic-release', source: 'src/tooling-dt3/css-analyzer-factorial.rs', note: 'external native reference, not part of the factorial design' },
  ],
  equivalenceContract: 'For every primary analysis workload, all functional cells must exit 0 and produce byte-identical stdout JSON, including the same structuralHash. Version output verifies executable admission only. Equivalent output does not prove equivalent parser conformance beyond this workload. Hash-cost diagnostics intentionally use disabled structural hashes and are interpreted separately.',
  cells: cells.map((cell) => ({ id: cell.id, implementation: cell.implementation, runtimeMode: cell.runtimeMode, command: cell.command })),
  build: buildArtifact,
  measurementOrder: 'Within every operation, cell execution order rotates by repetition; repetition counts are multiples of the nine cells so rotation positions balance, and samples record executionOrder. The corpus-x4 hash diagnostic repeats the same rotation and alternates hash/no-hash order within each paired repetition.',
  operations: operationResults,
  factorialEffects,
  hashCostDiagnostics,
};

const contractFailures = [];
for (const operation of Object.values(operationResults)) {
  for (const [cellId, cellResult] of Object.entries(operation.cells)) {
    if (!cellResult.functional) contractFailures.push(`${operation.id}/${cellId} did not satisfy its process/output contract`);
  }
  if (operation.kind === 'analyze') {
    const hashes = new Set(Object.values(operation.cells).flatMap((cellResult) => cellResult.summary.stdoutHashes));
    if (hashes.size !== 1) contractFailures.push(`${operation.id} produced ${hashes.size} distinct stdout hashes across cells`);
  }
}
contractFailures.push(...hashDiagnosticContractFailures);
const noHashStdoutHashes = new Set(Object.values(hashCostDiagnostics.cells).flatMap((cellResult) => cellResult.withoutHashSummary.stdoutHashes));
if (noHashStdoutHashes.size !== 1) contractFailures.push(`hash diagnostic produced ${noHashStdoutHashes.size} distinct no-hash stdout hashes across cells`);
const diagnosticHashStdoutHashes = new Set(Object.values(hashCostDiagnostics.cells).flatMap((cellResult) => cellResult.withHashSummary.stdoutHashes));
if (diagnosticHashStdoutHashes.size !== 1) contractFailures.push(`hash diagnostic produced ${diagnosticHashStdoutHashes.size} distinct structural-hash stdout hashes across cells`);

const finalOutputPath = outputPath();
mkdirSync(dirname(finalOutputPath), { recursive: true });
const temporaryOutputPath = join(dirname(finalOutputPath), `.${process.pid}-${Date.now()}-aot-oriented-factorial.json.tmp`);
writeFileSync(temporaryOutputPath, `${JSON.stringify(artifact, null, 2)}\n`);
if (contractFailures.length > 0) {
  rmSync(temporaryOutputPath, { force: true });
  rmSync(inputRoot, { recursive: true, force: true });
  console.error(`refusing to replace benchmark evidence because the output contract failed:\n- ${contractFailures.join('\n- ')}`);
  process.exit(1);
}
renameSync(temporaryOutputPath, finalOutputPath);
rmSync(inputRoot, { recursive: true, force: true });
console.log(`wrote ${relative(root, finalOutputPath)}`);
