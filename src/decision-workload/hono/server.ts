import { createDecisionApp } from './app';

const port = Number(process.env.DECISION_WORKLOAD_PORT ?? 0);
const dbPath = process.env.DECISION_WORKLOAD_DB ?? ':memory:';
const app = createDecisionApp(dbPath);
const server = Bun.serve({
  hostname: '127.0.0.1',
  port,
  fetch: app.fetch,
});

console.log(JSON.stringify({ ready: true, port: server.port, dbPath }));

async function shutdown(): Promise<void> {
  server.stop(true);
  app.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
