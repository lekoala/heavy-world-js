#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { connectRawClient, rawRequest } from './lib/raw-http.mjs';

const config = JSON.parse(process.argv[2] ?? '{}');
if (
  typeof config.port !== 'number'
  || typeof config.path !== 'string'
  || typeof config.totalRequests !== 'number'
  || typeof config.concurrency !== 'number'
) {
  throw new Error('invalid load client configuration');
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

async function runLoad(sockets) {
  let nextIndex = 0;
  let completed = 0;
  let errors = 0;
  let canonicalMismatches = 0;
  let firstSha256 = null;
  const latencies = [];
  const started = performance.now();

  async function worker(initialSocket) {
    let socket = initialSocket;
    try {
      while (true) {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= config.totalRequests) {
          return;
        }
        const requestStarted = performance.now();
        try {
          const response = await rawRequest(socket, config.port, config.path);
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
          try {
            socket.destroy();
          } catch {
            // The connection is already broken.
          }
          socket = await connectRawClient(config.port);
        }
      }
    } finally {
      socket.destroy();
    }
  }

  await Promise.all(Array.from({ length: config.concurrency }, (_, workerIndex) => worker(sockets[workerIndex])));
  const wallMs = performance.now() - started;
  return {
    totalRequests: config.totalRequests,
    completed,
    errors,
    canonicalMismatches,
    canonicalSha256: firstSha256,
    wallMs,
    throughputPerSecond: wallMs === 0 ? null : completed / (wallMs / 1000),
    latencyMs: summarizeNumbers(latencies),
  };
}

const sockets = await Promise.all(
  Array.from({ length: config.concurrency }, () => connectRawClient(config.port)),
);

process.on('message', async (message) => {
  if (message?.type !== 'start') {
    return;
  }
  const cpuBefore = process.cpuUsage();
  try {
    const result = await runLoad(sockets);
    const cpuAfter = process.cpuUsage(cpuBefore);
    process.send({
      type: 'result',
      result: {
        ...result,
        harnessCpuSeconds: (cpuAfter.user + cpuAfter.system) / 1_000_000,
      },
    }, () => {
      process.exit(0);
    });
  } catch (error) {
    process.send({
      type: 'client-error',
      message: error instanceof Error ? error.message : String(error),
    }, () => {
      process.exit(1);
    });
  }
});

process.send({ type: 'ready' });
