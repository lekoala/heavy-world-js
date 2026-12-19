#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { cpus, platform as osPlatform, release as osRelease, arch as osArch, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profileName = process.env.AOT_PROBE_PROFILE ?? 'full';
const profiles = {
  ci: {
    cliRepetitions: 3,
    cliItemCount: 10_000,
    coldRepetitions: 3,
    coldServerItemCount: 10,
    warmupRequests: 50,
    measuredRequests: 240,
    warmRepetitions: 2,
    concurrency: 8,
    serverItemCount: 2_000,
  },
  full: {
    cliRepetitions: 9,
    cliItemCount: 100_000,
    coldRepetitions: 7,
    coldServerItemCount: 10,
    warmupRequests: 150,
    measuredRequests: 600,
    warmRepetitions: 5,
    concurrency: 12,
    serverItemCount: 20_000,
  },
};
const baseProfile = profiles[profileName];
if (baseProfile === undefined) {
  throw new Error(`unknown AOT probe profile: ${profileName}`);
}
const profile = { ...baseProfile };
for (const key of Object.keys(profile)) {
  const envName = `AOT_PROBE_${key.replace(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase()}`;
  if (process.env[envName] !== undefined) {
    const value = Number(process.env[envName]);
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new Error(`${envName} must be a positive safe integer`);
    }
    profile[key] = value;
  }
}

function outputPath() {
  const index = process.argv.indexOf('--output');
  if (index !== -1 && process.argv[index + 1] !== undefined) {
    return resolve(root, process.argv[index + 1]);
  }
  return join(
    root,
    'benchmarks/results',
    profileName === 'ci' ? 'ci-aot-probe.json' : 'aot-probe.json',
  );
}

const cliWorkloads = [
  { id: 'typed', commandKey: 'cliTypedCommand' },
  { id: 'dynamic', commandKey: 'cliDynamicCommand' },
  { id: 'normalized', commandKey: 'cliNormalizedCommand' },
];

const warmEndpoints = [
  { id: 'typed', path: '/summary' },
  { id: 'dynamic', path: '/summary-dynamic' },
  { id: 'normalized', path: '/summary-normalized' },
];

const cells = [
  {
    id: 'node-bundle',
    cliTypedCommand: ['node', join(root, 'dist/cli-typed.js')],
    cliDynamicCommand: ['node', join(root, 'dist/cli-dynamic.js')],
    cliNormalizedCommand: ['node', join(root, 'dist/cli-normalized.js')],
    serverCommand: ['node', join(root, 'dist/server.js')],
  },
  {
    id: 'bun-jit-bundle',
    cliTypedCommand: ['bun', join(root, 'dist/cli-typed.js')],
    cliDynamicCommand: ['bun', join(root, 'dist/cli-dynamic.js')],
    cliNormalizedCommand: ['bun', join(root, 'dist/cli-normalized.js')],
    serverCommand: ['bun', join(root, 'dist/server.js')],
  },
  {
    id: 'bun-aot',
    cliTypedCommand: [join(root, 'artifacts/cli-typed-aot')],
    cliDynamicCommand: [join(root, 'artifacts/cli-dynamic-aot')],
    cliNormalizedCommand: [join(root, 'artifacts/cli-normalized-aot')],
    serverCommand: [join(root, 'artifacts/server-aot')],
  },
];

if (!existsSync(join(root, 'artifacts/measure-process'))) {
  throw new Error('missing measurement helper: artifacts/measure-process; run make build first');
}

for (const cell of cells) {
  for (const commandPart of [...cell.cliTypedCommand, ...cell.cliDynamicCommand, ...cell.cliNormalizedCommand, ...cell.serverCommand]) {
    if (commandPart.includes('/') && !existsSync(commandPart)) {
      throw new Error(`missing build output: ${commandPart}; run make build first`);
    }
  }
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

function median(values) {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function quantile(values, q) {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[index];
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

let measureCounter = 0;
function measureCli(command, itemCount, repetition, extraEnv = {}) {
  const stdoutFile = join(tmpdir(), `heavy-world-js-stdout-${process.pid}-${measureCounter}.txt`);
  const stderrFile = join(tmpdir(), `heavy-world-js-stderr-${process.pid}-${measureCounter}.txt`);
  measureCounter += 1;
  const result = spawnSync(join(root, 'artifacts/measure-process'), [
    stdoutFile,
    stderrFile,
    '--',
    ...command,
  ], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      AOT_ITEM_COUNT: String(itemCount),
      ...extraEnv,
    },
  });

  try {
    if (result.status !== 0) {
      throw new Error(`process measurement failed: ${(result.stderr ?? '').slice(-1000)}`);
    }
    const measured = JSON.parse(result.stdout);
    const stdout = readFileSync(stdoutFile, 'utf8');
    const stderr = readFileSync(stderrFile, 'utf8');
    return {
      repetition,
      exitCode: measured.exitCode,
      signal: measured.signal === 0 ? null : measured.signal,
      stdoutBytes: stdout.length,
      stdoutSha256: sha256(stdout),
      stderrTail: stderr.slice(-1000),
      userCpuMs: measured.userCpuMs,
      systemCpuMs: measured.systemCpuMs,
      maxRssKiB: measured.maxRssKiB,
      wallMs: measured.wallMs,
    };
  } finally {
    for (const path of [stdoutFile, stderrFile]) {
      try {
        unlinkSync(path);
      } catch {
        // Temporary measurement output is diagnostic only.
      }
    }
  }
}

function wait(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function startServer(command, itemCount) {
  const child = spawn(command[0], command.slice(1), {
    cwd: root,
    env: {
      ...process.env,
      PORT: '0',
      AOT_ITEM_COUNT: String(itemCount),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  const port = await new Promise((resolvePromise, rejectPromise) => {
    const timeout = setTimeout(() => {
      rejectPromise(new Error(`server did not report a port; stderr: ${stderr.slice(-1000)}`));
    }, 5_000);

    child.on('exit', (code, signal) => {
      clearTimeout(timeout);
      rejectPromise(new Error(`server exited before listening code=${code} signal=${signal}; stderr: ${stderr.slice(-1000)}`));
    });

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
      const match = stdout.match(/listening (\d+)/);
      if (match !== null) {
        clearTimeout(timeout);
        resolvePromise(Number(match[1]));
      }
    });
  });

  return { child, port, getStderr: () => stderr };
}

async function stopServer(instance) {
  const { child } = instance;
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGTERM');
  }
  const exited = await Promise.race([
    new Promise((resolvePromise) => child.once('exit', () => resolvePromise(true))),
    wait(1_000).then(() => false),
  ]);
  if (!exited && child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await new Promise((resolvePromise) => child.once('exit', resolvePromise));
  }
}

function readProcessUsage(pid) {
  let clockTicks = null;
  let rssKiB = null;
  let hwmKiB = null;
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const closeIndex = stat.lastIndexOf(')');
    const fields = stat.slice(closeIndex + 2).trim().split(/\s+/);
    clockTicks = Number(fields[11]) + Number(fields[12]);
    const status = readFileSync(`/proc/${pid}/status`, 'utf8');
    const rssMatch = status.match(/^VmRSS:\s+(\d+) kB$/m);
    const hwmMatch = status.match(/^VmHWM:\s+(\d+) kB$/m);
    rssKiB = rssMatch === null ? null : Number(rssMatch[1]);
    hwmKiB = hwmMatch === null ? null : Number(hwmMatch[1]);
  } catch {
    // A short-lived process may exit before procfs can be read.
  }
  return { clockTicks, rssKiB, hwmKiB };
}

async function fetchText(port, path) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`);
  const body = await response.text();
  return { status: response.status, body };
}

async function measureCold(cell, itemCount, repetition) {
  const started = performance.now();
  const instance = await startServer(cell.serverCommand, itemCount);
  let result;
  try {
    const response = await fetchText(instance.port, '/summary');
    const firstResponseMs = performance.now() - started;
    const usage = readProcessUsage(instance.child.pid);
    result = {
      repetition,
      status: response.status,
      responseBytes: response.body.length,
      responseSha256: sha256(response.body),
      firstResponseMs,
      rssAfterFirstResponseKiB: usage.rssKiB,
      hwmAfterFirstResponseKiB: usage.hwmKiB,
      stderrTail: instance.getStderr().slice(-1000),
    };
  } finally {
    await stopServer(instance);
  }
  return result;
}

async function runLoad(port, path, totalRequests, concurrency) {
  let nextIndex = 0;
  let completed = 0;
  let errors = 0;
  let canonicalMismatches = 0;
  let firstSha256 = null;
  const latencies = [];
  const started = performance.now();

  async function worker() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= totalRequests) {
        return;
      }
      const requestStarted = performance.now();
      try {
        const response = await fetchText(port, path);
        if (response.status !== 200) {
          errors += 1;
        } else {
          const digest = sha256(response.body);
          if (firstSha256 === null) {
            firstSha256 = digest;
          } else if (digest !== firstSha256) {
            canonicalMismatches += 1;
          }
          latencies.push(performance.now() - requestStarted);
          completed += 1;
        }
      } catch {
        errors += 1;
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const wallMs = performance.now() - started;
  return {
    totalRequests,
    completed,
    errors,
    canonicalMismatches,
    canonicalSha256: firstSha256,
    wallMs,
    throughputPerSecond: wallMs === 0 ? null : completed / (wallMs / 1000),
    latencyMs: summarizeNumbers(latencies),
  };
}

async function measureEndpoint(instance, path, totalRequests) {
  const serverBefore = readProcessUsage(instance.child.pid);
  const harnessCpuBefore = process.cpuUsage();
  const measurement = await runLoad(
    instance.port,
    path,
    totalRequests,
    profile.concurrency,
  );
  const harnessCpuAfter = process.cpuUsage(harnessCpuBefore);
  const serverAfter = readProcessUsage(instance.child.pid);
  const cpuSeconds = serverBefore.clockTicks === null || serverAfter.clockTicks === null
    ? null
    : (serverAfter.clockTicks - serverBefore.clockTicks) / clockTicksPerSecond;

  return {
    ...measurement,
    serverCpuSecondsDuringMeasuredWindow: cpuSeconds,
    serverCpuUtilizationDuringMeasuredWindow: cpuSeconds === null
      ? null
      : cpuSeconds / (measurement.wallMs / 1000),
    harnessCpuSecondsDuringMeasuredWindow: (harnessCpuAfter.user + harnessCpuAfter.system) / 1_000_000,
  };
}

async function measureWarmEndpoint(cell, itemCount, endpoint) {
  const instance = await startServer(cell.serverCommand, itemCount);
  try {
    const warmup = await runLoad(
      instance.port,
      endpoint.path,
      profile.warmupRequests,
      profile.concurrency,
    );
    const measurement = await measureEndpoint(instance, endpoint.path, profile.measuredRequests);
    const usage = readProcessUsage(instance.child.pid);
    return {
      warmup,
      ...measurement,
      rssAfterMeasuredWindowKiB: usage.rssKiB,
      peakRssAfterMeasuredWindowKiB: usage.hwmKiB,
      stderrTail: instance.getStderr().slice(-1000),
    };
  } finally {
    await stopServer(instance);
  }
}

function summarizeCli(samples) {
  return Object.fromEntries(cells.map((cell) => [
    cell.id,
    Object.fromEntries(cliWorkloads.map((workload) => {
      const workloadSamples = samples.filter((sample) => (
        sample.cell === cell.id && sample.workload === workload.id
      ));
      return [
        workload.id,
        {
          wallMs: summarizeNumbers(workloadSamples.map((sample) => sample.wallMs)),
          totalCpuMs: summarizeNumbers(workloadSamples.map((sample) => sample.userCpuMs + sample.systemCpuMs)),
          maxRssKiB: summarizeNumbers(workloadSamples.map((sample) => sample.maxRssKiB)),
          stdoutDigests: [...new Set(workloadSamples.map((sample) => sample.stdoutSha256))],
          failures: workloadSamples.filter((sample) => sample.exitCode !== 0).length,
        },
      ];
    })),
  ]));
}

function summarizeCold(samples) {
  return Object.fromEntries(cells.map((cell) => {
    const cellSamples = samples.filter((sample) => sample.cell === cell.id);
    return [
      cell.id,
      {
        firstResponseMs: summarizeNumbers(cellSamples.map((sample) => sample.firstResponseMs)),
        rssAfterFirstResponseKiB: summarizeNumbers(cellSamples.map((sample) => sample.rssAfterFirstResponseKiB).filter((value) => value !== null)),
        responseDigests: [...new Set(cellSamples.map((sample) => sample.responseSha256))],
        non200Responses: cellSamples.filter((sample) => sample.status !== 200).length,
      },
    ];
  }));
}

function commandOutput(command, args) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8' });
  return {
    exitCode: result.status,
    stdout: (result.stdout ?? '').trim(),
    stderr: (result.stderr ?? '').trim(),
  };
}

const clockTickResult = spawnSync('getconf', ['CLK_TCK'], { encoding: 'utf8' });
const clockTicksPerSecond = Number((clockTickResult.stdout ?? '').trim()) || 100;

const cliSamples = [];
for (let repetition = 0; repetition < profile.cliRepetitions; repetition += 1) {
  const orderedCells = repetition % 2 === 0 ? cells : [...cells].reverse();
  for (const cell of orderedCells) {
    for (const workload of cliWorkloads) {
      cliSamples.push({
        cell: cell.id,
        workload: workload.id,
        ...measureCli(cell[workload.commandKey], profile.cliItemCount, repetition),
      });
    }
  }
}

const negativeControlSamples = [];
for (const cell of cells) {
  for (const workload of cliWorkloads.filter((candidate) => candidate.id !== 'typed')) {
    negativeControlSamples.push({
      cell: cell.id,
      workload: workload.id,
      ...measureCli(cell[workload.commandKey], 1_000, 0, { AOT_CORRUPT_INPUT: '1' }),
    });
  }
}

const coldSamples = [];
for (let repetition = 0; repetition < profile.coldRepetitions; repetition += 1) {
  const orderedCells = repetition % 2 === 0 ? cells : [...cells].reverse();
  for (const cell of orderedCells) {
    coldSamples.push({
      cell: cell.id,
      ...await measureCold(cell, profile.coldServerItemCount, repetition),
    });
  }
}

const warmResults = Object.fromEntries(cells.map((cell) => [
  cell.id,
  {
    measurements: Object.fromEntries(warmEndpoints.map((endpoint) => [
      endpoint.id,
      { samples: [], summary: null },
    ])),
  },
]));

for (let repetition = 0; repetition < profile.warmRepetitions; repetition += 1) {
  const orderedCells = repetition % 2 === 0 ? cells : [...cells].reverse();
  for (const cell of orderedCells) {
    for (const endpoint of warmEndpoints) {
      const sample = await measureWarmEndpoint(cell, profile.serverItemCount, endpoint);
      warmResults[cell.id].measurements[endpoint.id].samples.push({
        repetition,
        ...sample,
      });
    }
  }
}

for (const cell of cells) {
  for (const endpoint of warmEndpoints) {
    const result = warmResults[cell.id].measurements[endpoint.id];
    const samples = result.samples;
    result.summary = {
      throughputPerSecond: summarizeNumbers(samples.map((sample) => sample.throughputPerSecond)),
      latencyMedianMs: summarizeNumbers(samples.map((sample) => sample.latencyMs.median)),
      latencyP90Ms: summarizeNumbers(samples.map((sample) => sample.latencyMs.p90)),
      serverCpuMsPerRequest: summarizeNumbers(samples.map((sample) => (
        sample.serverCpuSecondsDuringMeasuredWindow * 1000 / sample.completed
      ))),
      harnessCpuMsPerRequest: summarizeNumbers(samples.map((sample) => (
        sample.harnessCpuSecondsDuringMeasuredWindow * 1000 / sample.completed
      ))),
      peakRssAfterMeasuredWindowKiB: summarizeNumbers(samples.map((sample) => sample.peakRssAfterMeasuredWindowKiB)),
      canonicalDigests: [...new Set(samples.map((sample) => sample.canonicalSha256))],
      completed: samples.reduce((total, sample) => total + sample.completed, 0),
      errors: samples.reduce((total, sample) => total + sample.errors, 0),
      canonicalMismatches: samples.reduce((total, sample) => total + sample.canonicalMismatches, 0),
    };
  }
}

const artifact = {
  experiment: 'aot-runtime-shift',
  probe: 'feasibility-v1',
  profile: {
    name: profileName,
    ...profile,
  },
  generatedAt: new Date().toISOString(),
  platform: {
    platform: osPlatform(),
    release: osRelease(),
    arch: osArch(),
    cpuCount: cpus().length,
    cpuModel: cpus()[0]?.model ?? null,
  },
  toolchains: {
    node: commandOutput('node', ['--version']),
    bun: commandOutput('bun', ['--version']),
    bunRevision: commandOutput('bun', ['--revision']),
  },
  methodology: {
    sharedBundle: 'Node.js and Bun JIT execute the same minified JavaScript bundle built by bun build --target node.',
    aot: 'The AOT cell executes standalone binaries built by bun compile --production from the TypeScript entrypoints.',
    httpServer: 'All runtimes use the same node:http server, not Bun.serve().',
    typedWorkload: 'The typed workload builds type-stable objects, aggregates integer fields and serializes a small canonical result. It is a favorable but explicit type-stability case, not a general prediction.',
    dynamicWorkload: 'The dynamic workload parses serialized JSON and validates fields through unknown/record types before aggregation. The normalized workload performs the same validation but copies items into typed objects before aggregation. They are guarantee-propagation controls, not directly equivalent to the typed trusted-producer workload.',
    cliTiming: 'A small C wait4 helper measures each CLI child for wall time, CPU and peak RSS; measured wall time starts immediately before forking the workload child. The dynamic CLI includes fixture object construction and serialization before parsing/validation.',
    coldHttpTiming: 'Cold HTTP time starts immediately before spawning the server process and ends after the first complete typed /summary response body.',
    warmHttpTiming: 'Warm HTTP throughput uses a Node.js fetch client against loopback with fixed concurrency after same-endpoint warmup. Typed, dynamic and normalized endpoints are measured in separate fresh-server windows; full-profile repetitions alternate cell order.',
    cpu: 'Server CPU is derived from /proc/pid/stat utime+stime over each measured endpoint window and includes all threads of the server process. Harness CPU is process.cpuUsage() for the same window. CLI CPU is wait4 user+system CPU.',
    memory: 'Peak RSS is Linux VmHWM where available; server peak RSS covers the warmup plus measured window of one freshly started endpoint server. CLI peak RSS is wait4 maximum resident set size.',
  },
  cli: {
    canonicalDigests: Object.fromEntries(cliWorkloads.map((workload) => [
      workload.id,
      [...new Set(cliSamples.filter((sample) => sample.workload === workload.id).map((sample) => sample.stdoutSha256))],
    ])),
    samples: cliSamples,
    summary: summarizeCli(cliSamples),
  },
  negativeControls: {
    description: 'One CLI execution per boundary workload with the first quantity corrupted to a string. Rejection is structural evidence; exact uncaught-error text is not compared.',
    samples: negativeControlSamples,
  },
  httpCold: {
    canonicalDigests: [...new Set(coldSamples.map((sample) => sample.responseSha256))],
    samples: coldSamples,
    summary: summarizeCold(coldSamples),
  },
  httpWarm: warmResults,
};

const target = outputPath();
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, `${JSON.stringify(artifact, null, 2)}\n`);
console.log(`wrote ${target}`);
for (const workload of cliWorkloads) {
  console.log(`cli ${workload.id} canonical digests: ${artifact.cli.canonicalDigests[workload.id].length}`);
}
console.log(`http cold canonical digests: ${artifact.httpCold.canonicalDigests.length}`);
for (const cell of cells) {
  const typed = warmResults[cell.id].measurements.typed.summary;
  const dynamic = warmResults[cell.id].measurements.dynamic.summary;
  const normalized = warmResults[cell.id].measurements.normalized.summary;
  console.log(`${cell.id}: typed=${typed.throughputPerSecond.median?.toFixed(1)} dynamic=${dynamic.throughputPerSecond.median?.toFixed(1)} normalized=${normalized.throughputPerSecond.median?.toFixed(1)} req/s errors=${typed.errors + dynamic.errors + normalized.errors} mismatches=${typed.canonicalMismatches + dynamic.canonicalMismatches + normalized.canonicalMismatches}`);
}
