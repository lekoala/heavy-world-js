#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, platform as osPlatform, release as osRelease, arch as osArch, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profileName = process.env.AOT_ORIENTED_PROFILE ?? 'full';
const bunExecutable = process.env.BUN_BIN ?? 'bun';
const repetitions = ({ ci: 5, full: 11 })[profileName];
if (repetitions === undefined) throw new Error(`unknown AOT-oriented profile: ${profileName}`);

function outputPath() {
  const index = process.argv.indexOf('--output');
  if (index !== -1 && process.argv[index + 1] !== undefined) return resolve(root, process.argv[index + 1]);
  return join(root, 'benchmarks/results', profileName === 'ci' ? 'ci-aot-oriented-design.json' : 'aot-oriented-design.json');
}

const measureHelper = join(root, 'artifacts-dt3/measure-process');
const requiredArtifacts = [
  measureHelper,
  join(root, 'artifacts-dt3/css-analyzer-js-aot'),
  join(root, 'artifacts-dt3/css-analyzer-ts-aot'),
  join(root, 'artifacts-dt3/css-analyzer-opt-aot'),
  join(root, 'artifacts-dt3/css-analyzer-rust'),
];
for (const required of requiredArtifacts) {
  if (!existsSync(required)) throw new Error(`missing DT3 build output: ${required}; run scripts/build-aot-oriented-design.mjs first`);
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

const inputRoot = mkdtempSync(join(tmpdir(), 'heavy-world-dt3-input-'));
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
    id: 'node-js-idiomatic',
    implementation: 'javascript-idiomatic',
    runtimeMode: 'node-jit',
    command: ['node', join(root, 'src/tooling-dt3/css-analyzer-idiomatic.js')],
  },
  {
    id: 'bun-jit-js-idiomatic',
    implementation: 'javascript-idiomatic',
    runtimeMode: 'bun-jit',
    command: [bunExecutable, join(root, 'src/tooling-dt3/css-analyzer-idiomatic.js')],
  },
  {
    id: 'bun-jit-ts-typed',
    implementation: 'typescript-typed',
    runtimeMode: 'bun-jit',
    command: [bunExecutable, join(root, 'src/tooling-dt3/css-analyzer-typed.ts')],
  },
  {
    id: 'bun-jit-ts-optimized',
    implementation: 'typescript-compiler-guided',
    runtimeMode: 'bun-jit',
    command: [bunExecutable, join(root, 'src/tooling-dt3/css-analyzer-optimized.ts')],
  },
  {
    id: 'bun-aot-js-idiomatic',
    implementation: 'javascript-idiomatic',
    runtimeMode: 'bun-aot',
    command: [join(root, 'artifacts-dt3/css-analyzer-js-aot')],
  },
  {
    id: 'bun-aot-ts-typed',
    implementation: 'typescript-typed',
    runtimeMode: 'bun-aot',
    command: [join(root, 'artifacts-dt3/css-analyzer-ts-aot')],
  },
  {
    id: 'bun-aot-ts-optimized',
    implementation: 'typescript-compiler-guided',
    runtimeMode: 'bun-aot',
    command: [join(root, 'artifacts-dt3/css-analyzer-opt-aot')],
  },
  {
    id: 'rust-release',
    implementation: 'rust-idiomatic-release',
    runtimeMode: 'native-release',
    command: [join(root, 'artifacts-dt3/css-analyzer-rust')],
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
    for (const cell of cells) {
      const command = [...cell.command, operation.kind === 'version' ? '--version' : operation.input];
      const sample = measureProcess(command);
      sample.repetition = repetition;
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

const buildArtifactPath = join(root, 'benchmarks/results', profileName === 'ci' ? 'ci-aot-oriented-design-build.json' : 'aot-oriented-design-build.json');
const buildArtifact = existsSync(buildArtifactPath) ? JSON.parse(readFileSync(buildArtifactPath, 'utf8')) : null;

const artifact = {
  experiment: 'developer-tooling-economics-dt3',
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  startedAt,
  profile: profileName,
  researchQuestion: 'At genuinely equivalent algorithm and output, what difference remains between TypeScript designed for Bun AOT and an equivalent Rust implementation?',
  validityPerimeter: 'Linux x86_64, one machine, one hand-written CSS structural analyzer, the pinned copied Actual CSS corpus, short-lived CLI processes, Bun 1.5.0, Node 24, Rust release compilation. This is level 1 implementation evidence, not a general language ranking or a complete CSS parser comparison.',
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
    { id: 'javascript-idiomatic', source: 'src/tooling-dt3/css-analyzer-idiomatic.js', note: 'string scanner with chunk slicing, ordinary JavaScript object graph' },
    { id: 'typescript-typed', source: 'src/tooling-dt3/css-analyzer-typed.ts', note: 'the same string scanner with explicit structural types' },
    { id: 'typescript-compiler-guided', source: 'src/tooling-dt3/css-analyzer-optimized.ts', note: 'byte-oriented input scanner and numeric conversion changes informed by bun compile explain output' },
    { id: 'rust-idiomatic-release', source: 'src/tooling-dt3/css-analyzer.rs', note: 'idiomatic byte-slice Rust release implementation' },
  ],
  equivalenceContract: 'For every analysis workload, all functional cells must exit 0 and produce byte-identical stdout JSON, including the same structuralHash. Version output verifies executable admission only. Equivalent output does not prove equivalent parser conformance beyond this workload.',
  cells: cells.map((cell) => ({ id: cell.id, implementation: cell.implementation, runtimeMode: cell.runtimeMode, command: cell.command })),
  build: buildArtifact,
  operations: operationResults,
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

const finalOutputPath = outputPath();
mkdirSync(dirname(finalOutputPath), { recursive: true });
const temporaryOutputPath = join(dirname(finalOutputPath), `.${process.pid}-${Date.now()}-aot-oriented-design.json.tmp`);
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
