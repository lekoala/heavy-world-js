#!/usr/bin/env node
import { readFileSync } from 'node:fs';

const [artifactPath] = process.argv.slice(2);
if (artifactPath === undefined) {
  throw new Error('usage: node tests/assert-compiler-provisioning-tax.mjs <artifact>');
}
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));
const failures = [];

function check(condition, message) {
  if (!condition) {
    failures.push(message);
  }
}

check(artifact.schemaVersion === 1, 'schemaVersion must be 1');
check(artifact.environment?.dependencies?.typia === '15.5.0', 'Typia version must be pinned to 15.5.0');
check(artifact.environment?.dependencies?.ttsc === '0.38.5', 'ttsc version must be pinned to 0.38.5');
check(artifact.environment?.bundledGoToolchain?.version?.startsWith('go version go'), 'the bundled Go toolchain version must be recorded');
check(artifact.environment?.bundledGoToolchain?.packageLogicalBytes > 100_000_000, 'the bundled Go toolchain package size must be recorded');
check(Array.isArray(artifact.donor?.keys) && artifact.donor.keys.length === 1, 'exactly one donor plugin key is expected');
check(artifact.donor?.pluginBytes > 30_000_000 && artifact.donor?.pluginBytes < 40_000_000, 'donor plugin cache should be approximately 32 MiB');
check(artifact.donor?.binaryBytes > 30_000_000 && artifact.donor?.binaryBytes < 40_000_000, 'donor plugin binary should be approximately 32 MiB');
check(Array.isArray(artifact.ttscCachePaths?.requiredRoots) && artifact.ttscCachePaths.requiredRoots.some((path) => path.endsWith('/plugins')), 'ttsc cache paths must identify the plugin cache as a required root');
check(Array.isArray(artifact.ttscCachePaths?.acceleratorRoots) && artifact.ttscCachePaths.acceleratorRoots.some((path) => path.endsWith('/go-build')), 'ttsc cache paths must identify the Go build cache as an accelerator root');

check(artifact.scenarios?.projectWarmReference?.exitCodes?.every((code) => code === 0), 'warm reference compiles must exit successfully');
check(artifact.scenarios?.projectWarmReference?.runs?.every((run) => run.sawSourcePluginBuild === false), 'warm reference must reuse the donor plugin');

check(artifact.negativeControls?.bunCacheIsolation?.passed === true, 'the offline empty-cache Bun negative control must pass');
check(artifact.negativeControls?.bunCacheIsolation?.cacheAfter?.files === 0, 'the isolated Bun negative-control cache must remain empty');

for (const [name, scenario] of [
  ['pluginOnlySameProject', artifact.scenarios?.pluginOnlySameProject],
  ['pluginOnlyFreshProject', artifact.scenarios?.pluginOnlyFreshProject],
  ['pluginBinaryOnlyFreshProject', artifact.scenarios?.pluginBinaryOnlyFreshProject],
]) {
  check(scenario !== undefined, `${name} must exist`);
  check(scenario?.exitCodes?.every((code) => code === 0), `${name} compiles must exit successfully`);
  check(scenario?.runs?.every((run) => run.sawSourcePluginBuild === false), `${name} must not report a source plugin build`);
  check(scenario?.cacheAfter?.goBuild?.bytes === 0, `${name} must leave the isolated Go build cache empty`);
  check(
    JSON.stringify(scenario?.pluginKeysBefore) === JSON.stringify(scenario?.pluginKeysAfter),
    `${name} must reuse the donor plugin key rather than publish a second key`,
  );
  check(typeof scenario?.generatedValidatorSha256 === 'string', `${name} must record generated validator identity`);
  check(scenario?.firstWallMs > 0, `${name} must record positive first-use timing`);
  check(
    scenario?.generatedValidatorSha256 === artifact.scenarios?.projectWarmReference?.generatedValidatorSha256,
    `${name} must reproduce the same generated validator as the warm reference`,
  );
}

const binaryOnly = artifact.scenarios?.pluginBinaryOnlyFreshProject;
check(binaryOnly?.seededBinaryBytes === artifact.donor?.binaryBytes, 'binary-only transplant must seed exactly the donor binary size');

const fresh = artifact.scenarios?.pluginOnlyFreshProject;
check(fresh?.install?.exitCode === 0, 'fresh project dependency install must succeed');
check(fresh?.install?.wallMs > 0, 'fresh project install timing must be positive');

const incremental = artifact.scenarios?.incrementalInterfaceEdit;
check(incremental?.baselineCompile?.exitCode === 0, 'incremental baseline compile must succeed');
check(typeof incremental?.baselineHash === 'string', 'incremental baseline output hash must exist');
check(Array.isArray(incremental?.cycles) && incremental.cycles.length >= 1, 'at least one incremental edit cycle is required');
for (const cycle of incremental?.cycles ?? []) {
  check(cycle.editCompile?.exitCode === 0, `cycle ${cycle.cycle} edit compile must succeed`);
  check(cycle.restoreCompile?.exitCode === 0, `cycle ${cycle.cycle} restore compile must succeed`);
  check(cycle.editedHash !== incremental.baselineHash, `cycle ${cycle.cycle} semantic edit must change generated output`);
  check(cycle.restoredHash === incremental.baselineHash, `cycle ${cycle.cycle} restore must reproduce baseline output`);
  check(cycle.editCompile?.wallMs > 0 && cycle.restoreCompile?.wallMs > 0, `cycle ${cycle.cycle} timings must be positive`);
}

const watchMode = incremental?.watchMode;
check(watchMode?.initialStartupMs > 0, 'watch mode initial startup must be measured');
check(watchMode?.sawSourcePluginBuild === false, 'watch mode must reuse the transplanted plugin');
check(Array.isArray(watchMode?.cycles) && watchMode.cycles.length >= 1, 'at least one watch-mode edit cycle is required');
for (const cycle of watchMode?.cycles ?? []) {
  check(cycle.editLatencyMs > 0 && cycle.restoreLatencyMs > 0, `watch cycle ${cycle.cycle} feedback latencies must be positive`);
  check(cycle.editedHash !== incremental.baselineHash, `watch cycle ${cycle.cycle} semantic edit must change generated output`);
  check(cycle.restoredHash === incremental.baselineHash, `watch cycle ${cycle.cycle} restore must reproduce baseline output`);
}

const cold = artifact.scenarios?.trulyColdInstall;
if (artifact.profile === 'full') {
  check(cold?.install?.exitCode === 0, 'full profile cold install must succeed');
  check(cold?.compile?.exitCode === 0, 'full profile cold compile must succeed');
  check(cold?.compile?.sawSourcePluginBuild === true, 'full profile cold compile must report building the source plugin');
  check(cold?.goModuleCache?.bytes > 100_000_000, 'full profile cold compile must download a substantial Go module cache');
  check(cold?.ttscCache?.goBuild?.bytes > 1_000_000_000, 'full profile cold compile must populate the Go build cache');
  check(JSON.stringify(cold?.pluginKeysAfter) === JSON.stringify(artifact.donor?.keys), 'full profile cold compile must reproduce the donor plugin key');
  check(cold?.bunCache?.bytes > 1_000_000, 'full profile install must populate the isolated Bun cache');
  check(cold?.cachePathsAbsentBefore?.bunCache === true, 'full profile must start with an absent isolated Bun cache');
  check(cold?.cachePathsAbsentBefore?.ttscCache === true, 'full profile must start with an absent isolated ttsc cache');
  check(cold?.cachePathsAbsentBefore?.goModuleCache === true, 'full profile must start with an absent isolated Go module cache');
  check(cold?.endToEndWallMs > cold?.compile?.wallMs, 'end-to-end cold timing must include dependency installation');
} else {
  check(cold?.status === 'skipped', 'CI profile must skip the cold install scenario explicitly');
}

if (failures.length > 0) {
  console.error(failures.map((failure) => `- ${failure}`).join('\n'));
  process.exit(1);
}
console.log(`compiler provisioning artifact accepted: ${artifactPath}`);
