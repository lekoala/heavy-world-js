import { statSync } from 'node:fs';
import { resolve } from 'node:path';

const [entrypoint, outdir, pluginMode] = process.argv.slice(2);
if (entrypoint === undefined || outdir === undefined) {
  throw new Error('usage: bun scripts/build-validation-bundle.ts <entrypoint> <outdir> [ark-precompile]');
}

const plugins = [];
if (pluginMode === 'ark-precompile') {
  const { precompile } = await import('@ark/aot/unplugin');
  plugins.push(precompile.bun());
}

const started = performance.now();
const result = await Bun.build({
  entrypoints: [entrypoint],
  outdir,
  target: 'bun',
  minify: true,
  plugins,
});
const wallMs = performance.now() - started;

const outputs = result.outputs.map((output) => ({
  path: output.path,
  bytes: statSync(output.path).size,
  kind: output.kind,
}));

process.stdout.write(`${JSON.stringify({
  success: result.success,
  wallMs,
  outputs,
  logs: result.logs.map((log) => String(log)),
})}\n`);

if (!result.success) {
  process.exit(1);
}
