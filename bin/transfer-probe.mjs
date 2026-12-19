#!/usr/bin/env node
import { fork, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { arch as osArch, cpus, platform as osPlatform, release as osRelease } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchRawOnce } from './lib/raw-http.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const clockTicksPerSecond = 100;

const profiles = {
  ci: {
    coldRepetitions: 3,
    coldItemCount: 10,
    endpoints: {
      empty: { warmupRequests: 500, measuredRequests: 5_000 },
      summary: { warmupRequests: 200, measuredRequests: 1_000 },
    },
    warmRepetitions: 2,
    concurrency: 32,
    clientProcesses: 4,
    warmItemCount: 100,
  },
  full: {
    coldRepetitions: 7,
    coldItemCount: 10,
    endpoints: {
      empty: { warmupRequests: 1_000, measuredRequests: 25_000 },
      summary: { warmupRequests: 500, measuredRequests: 5_000 },
    },
    warmRepetitions: 5,
    concurrency: 32,
    clientProcesses: 4,
    warmItemCount: 1_000,
  },
};

const profileName = process.env.TRANSFER_PROBE_PROFILE ?? 'full';
const profile = profiles[profileName];
if (profile === undefined) {
  throw new Error(`unknown transfer probe profile: ${profileName}`);
}

const implementations = [
  { id: 'native-bun', entry: 'native-server' },
  { id: 'hono', entry: 'hono-server' },
  { id: 'elysia', entry: 'elysia-server' },
];
const buildModes = [
  {
    id: 'direct-ts',
    command: (entry) => ['bun', `src/transfer/${entry}.ts`],
  },
  {
    id: 'bundle',
    command: (entry) => ['bun', `dist-transfer/${entry}.js`],
  },
  {
    id: 'aot',
    command: (entry) => [`artifacts-transfer/${entry}-aot`],
  },
];
const cells = implementations.flatMap((implementation) => buildModes.map((mode) => ({
  id: `${implementation.id}-${mode.id}`,
  implementation: implementation.id,
  buildMode: mode.id,
  serverCommand: mode.command(implementation.entry),
})));

const warmEndpoints = [
  { id: 'empty', path: '/empty' },
  { id: 'summary', path: '/summary' },
];

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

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

function median(values) {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle];
  }
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

function quantile(values, q) {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) {
    return sorted[lower];
  }
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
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

function wait(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function startServer(command, itemCount) {
  const child = spawn(command[0], command.slice(1), {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: '0',
      TRANSFER_ITEM_COUNT: String(itemCount),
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
    }, 10_000);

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

async function measureCold(cell, itemCount, repetition) {
  const started = performance.now();
  const instance = await startServer(cell.serverCommand, itemCount);
  let result;
  try {
    const response = await fetchRawOnce(instance.port, '/summary');
    const firstResponseMs = performance.now() - started;
    const usage = readProcessUsage(instance.child.pid);
    result = {
      cell: cell.id,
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

function waitForClientMessage(child, type) {
  return new Promise((resolvePromise, rejectPromise) => {
    function cleanup() {
      child.off('message', onMessage);
      child.off('exit', onExit);
    }
    function onMessage(message) {
      if (message?.type === 'client-error') {
        cleanup();
        rejectPromise(new Error(`load client failed: ${message.message}`));
        return;
      }
      if (message?.type === type) {
        cleanup();
        resolvePromise(message);
      }
    }
    function onExit(code, signal) {
      cleanup();
      rejectPromise(new Error(`load client exited before ${type}: code=${code} signal=${signal}`));
    }
    child.on('message', onMessage);
    child.once('exit', onExit);
  });
}

async function runDistributedLoad(port, path, totalRequests, concurrency, beforeStart = null) {
  const clientCount = profile.clientProcesses;
  const children = [];
  const completedChildren = new Set();
  const baseRequests = Math.floor(totalRequests / clientCount);
  const baseConcurrency = Math.floor(concurrency / clientCount);
  for (let index = 0; index < clientCount; index += 1) {
    const childRequests = baseRequests + (index < totalRequests % clientCount ? 1 : 0);
    const childConcurrency = baseConcurrency + (index < concurrency % clientCount ? 1 : 0);
    const child = fork(join(root, 'bin/transfer-load-client.mjs'), [
      JSON.stringify({
        port,
        path,
        totalRequests: childRequests,
        concurrency: childConcurrency,
      }),
    ]);
    children.push(child);
  }

  try {
    await Promise.all(children.map((child) => waitForClientMessage(child, 'ready')));
    if (beforeStart !== null) {
      beforeStart();
    }
    const started = performance.now();
    const resultPromises = children.map((child) => waitForClientMessage(child, 'result').then((message) => ({ child, message })));
    for (const child of children) {
      child.send({ type: 'start' });
    }
    const entries = await Promise.all(resultPromises);
    const wallMs = performance.now() - started;
    for (const { child } of entries) {
      completedChildren.add(child);
    }
    const results = entries.map(({ message }) => message.result);
    const completed = results.reduce((total, result) => total + result.completed, 0);
    const errors = results.reduce((total, result) => total + result.errors, 0);
    const digests = [...new Set(results.map((result) => result.canonicalSha256).filter((value) => value !== null))];
    const internalMismatches = results.reduce((total, result) => total + result.canonicalMismatches, 0);
    const crossClientMismatches = Math.max(0, digests.length - 1);
    return {
      totalRequests,
      completed,
      errors,
      canonicalMismatches: internalMismatches + crossClientMismatches,
      canonicalSha256: digests[0] ?? null,
      wallMs,
      throughputPerSecond: wallMs === 0 ? null : completed / (wallMs / 1000),
      latencyMs: {
        count: completed,
        median: median(results.map((result) => result.latencyMs.median).filter((value) => value !== null)),
        p90: median(results.map((result) => result.latencyMs.p90).filter((value) => value !== null)),
        min: Math.min(...results.map((result) => result.latencyMs.min).filter((value) => value !== null)),
        max: Math.max(...results.map((result) => result.latencyMs.max).filter((value) => value !== null)),
      },
      harnessCpuSeconds: results.reduce((total, result) => total + result.harnessCpuSeconds, 0),
      client: `${clientCount}x node-net-keepalive`,
    };
  } finally {
    for (const child of children) {
      if (!completedChildren.has(child) && child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
      }
    }
  }
}

async function measureEndpoint(instance, path, totalRequests) {
  let serverBefore = null;
  const measurement = await runDistributedLoad(
    instance.port,
    path,
    totalRequests,
    profile.concurrency,
    () => {
      serverBefore = readProcessUsage(instance.child.pid);
    },
  );
  const serverAfter = readProcessUsage(instance.child.pid);
  if (serverBefore === null) {
    throw new Error('server CPU baseline was not captured');
  }
  const cpuSeconds = serverBefore.clockTicks === null || serverAfter.clockTicks === null
    ? null
    : (serverAfter.clockTicks - serverBefore.clockTicks) / clockTicksPerSecond;

  return {
    ...measurement,
    serverCpuSecondsDuringMeasuredWindow: cpuSeconds,
    serverCpuUtilizationDuringMeasuredWindow: cpuSeconds === null
      ? null
      : cpuSeconds / (measurement.wallMs / 1000),
    harnessCpuSecondsDuringMeasuredWindow: measurement.harnessCpuSeconds,
  };
}

async function measureWarmEndpoint(cell, itemCount, endpoint, repetition) {
  const instance = await startServer(cell.serverCommand, itemCount);
  try {
    const warmup = await runDistributedLoad(
      instance.port,
      endpoint.path,
      profile.endpoints[endpoint.id].warmupRequests,
      profile.concurrency,
    );
    const measurement = await measureEndpoint(instance, endpoint.path, profile.endpoints[endpoint.id].measuredRequests);
    const usage = readProcessUsage(instance.child.pid);
    return {
      cell: cell.id,
      endpoint: endpoint.id,
      repetition,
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

function summarizeWarmSamples(samples) {
  return {
    throughputPerSecond: summarizeNumbers(samples.map((sample) => sample.throughputPerSecond).filter((value) => value !== null)),
    latencyMedianMs: summarizeNumbers(samples.map((sample) => sample.latencyMs.median).filter((value) => value !== null)),
    latencyP90Ms: summarizeNumbers(samples.map((sample) => sample.latencyMs.p90).filter((value) => value !== null)),
    serverCpuMsPerRequest: summarizeNumbers(samples.map((sample) => (
      sample.serverCpuSecondsDuringMeasuredWindow * 1000 / sample.completed
    )).filter((value) => Number.isFinite(value))),
    harnessCpuMsPerRequest: summarizeNumbers(samples.map((sample) => (
      sample.harnessCpuSecondsDuringMeasuredWindow * 1000 / sample.completed
    )).filter((value) => Number.isFinite(value))),
    serverCpuUtilization: summarizeNumbers(samples.map((sample) => sample.serverCpuUtilizationDuringMeasuredWindow).filter((value) => value !== null)),
    peakRssAfterMeasuredWindowKiB: summarizeNumbers(samples.map((sample) => sample.peakRssAfterMeasuredWindowKiB).filter((value) => value !== null)),
    canonicalDigests: [...new Set(samples.map((sample) => sample.canonicalSha256))],
    completed: samples.reduce((total, sample) => total + sample.completed, 0),
    errors: samples.reduce((total, sample) => total + sample.errors, 0),
    canonicalMismatches: samples.reduce((total, sample) => total + sample.canonicalMismatches, 0),
  };
}

const coldSamples = [];
for (let repetition = 0; repetition < profile.coldRepetitions; repetition += 1) {
  const orderedCells = [...cells.slice(repetition % cells.length), ...cells.slice(0, repetition % cells.length)];
  for (const cell of orderedCells) {
    coldSamples.push(await measureCold(cell, profile.coldItemCount, repetition));
  }
}

const warmSamples = [];
for (let repetition = 0; repetition < profile.warmRepetitions; repetition += 1) {
  const orderedCells = [...cells.slice(repetition % cells.length), ...cells.slice(0, repetition % cells.length)];
  for (const endpoint of warmEndpoints) {
    for (const cell of orderedCells) {
      warmSamples.push(await measureWarmEndpoint(cell, profile.warmItemCount, endpoint, repetition));
    }
  }
}

const warm = Object.fromEntries(cells.map((cell) => [
  cell.id,
  {
    implementation: cell.implementation,
    buildMode: cell.buildMode,
    measurements: Object.fromEntries(warmEndpoints.map((endpoint) => {
      const samples = warmSamples.filter((sample) => sample.cell === cell.id && sample.endpoint === endpoint.id);
      return [
        endpoint.id,
        {
          samples,
          summary: summarizeWarmSamples(samples),
        },
      ];
    })),
  },
]));

const artifact = {
  experiment: 'runtime-shift-transfer',
  probe: 'transfer-v1',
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
  comparedContract: {
    endpoints: warmEndpoints.map((endpoint) => endpoint.path),
    behavior: 'GET /empty and GET /summary return canonical JSON bodies. Other methods and paths are outside the compared contract for this probe.',
    frameworks: 'Hono and Elysia handlers construct equivalent Response objects through the same shared helpers as the native Bun implementation; all implementations are hosted through Bun.serve so framework dispatch is isolated from server-adapter differences.',
  },
  methodology: {
    coldHttpTiming: 'Cold HTTP time starts immediately before spawning the server process and ends after the first complete /summary response body. Cold repetitions rotate cell order.',
    warmHttpTiming: 'Warm HTTP throughput uses four forked Node.js raw TCP keep-alive client processes against loopback with fixed total concurrency after same-endpoint warmup. Client connections are established before each synchronized measurement window. Empty and summary endpoints are measured in separate fresh-server windows; repetitions rotate cell order. Per-client latency summaries are aggregated approximately, not by merging every latency sample.',
    buildModes: 'direct-ts executes TypeScript source with Bun and resolves dependencies from node_modules; bundle executes a minified Bun bundle with Bun; aot executes a standalone bun compile --production executable.',
    cpu: 'Server CPU is derived from /proc/pid/stat utime+stime over each measured endpoint window and includes all threads of the server process. Harness CPU is the sum of process.cpuUsage() reported by the forked client processes for the same window.',
    memory: 'Peak RSS is Linux VmHWM where available; server peak RSS covers the warmup plus measured window of one freshly started endpoint server.',
  },
  httpCold: {
    samples: coldSamples,
    summary: summarizeCold(coldSamples),
    canonicalDigests: [...new Set(coldSamples.map((sample) => sample.responseSha256))],
  },
  httpWarm: warm,
};

const outputIndex = process.argv.indexOf('--output');
const output = outputIndex === -1
  ? join(root, 'benchmarks/results/transfer-probe.json')
  : resolve(process.argv[outputIndex + 1]);
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(artifact, null, 2)}\n`);
console.log(`wrote ${output}`);
console.log(`cold canonical digests: ${artifact.httpCold.canonicalDigests.length}`);
for (const cell of cells) {
  const emptySummary = warm[cell.id].measurements.empty.summary;
  const summarySummary = warm[cell.id].measurements.summary.summary;
  console.log(`${cell.id}: empty=${emptySummary.throughputPerSecond.median?.toFixed(1)} summary=${summarySummary.throughputPerSecond.median?.toFixed(1)} req/s errors=${emptySummary.errors + summarySummary.errors} mismatches=${emptySummary.canonicalMismatches + summarySummary.canonicalMismatches}`);
}
