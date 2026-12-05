// Spike S4 runner. Usage (from repo root):
//   npm ci --prefix spikes/wasm-xsd            # isolated install of the two candidates
//   node spikes/wasm-xsd/run.mjs [--json] [--sizes=1,5,10] [--repeats=15] [--scale=0,25,100]
// Each candidate runs in its own Node child process so RSS numbers are not mixed.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build as viteBuild } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, '.spike-dist');
const bundlePath = path.join(outDir, 'harness.mjs');
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const nums = (text) =>
  text
    .split(',')
    .map((v) => Number(v.trim()))
    .filter((v) => Number.isFinite(v) && v >= 0);

if (argv.includes('--child')) {
  const mod = await import(pathToFileURL(bundlePath).href);
  const report = await mod.runCandidate({
    candidate: arg('candidate', 'libxml2-wasm'),
    bigSizesMiB: nums(arg('sizes', '1,5,10')),
    repeats: Number(arg('repeats', '15')),
    scaleFiles: nums(arg('scale', '0,25,100')),
  });
  process.stdout.write(`\n@@REPORT@@${JSON.stringify(report)}\n`);
} else {
  await viteBuild({
    configFile: false,
    logLevel: 'silent',
    ssr: { external: ['libxml2-wasm', 'xmllint-wasm'] },
    build: {
      ssr: path.join(here, 'harness.ts'),
      outDir,
      emptyOutDir: true,
      rollupOptions: { output: { entryFileNames: 'harness.mjs' } },
    },
  });
  const reports = [];
  for (const candidate of ['libxml2-wasm', 'xmllint-wasm']) {
    const child = spawnSync(
      process.execPath,
      [fileURLToPath(import.meta.url), '--child', `--candidate=${candidate}`, ...argv],
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
    );
    const marker = (child.stdout ?? '').split('@@REPORT@@')[1];
    if (!marker) {
      console.error(`${candidate}: no report\n${child.stdout}\n${child.stderr}`);
      process.exitCode = 1;
      continue;
    }
    reports.push(JSON.parse(marker));
  }
  console.log(
    JSON.stringify(
      {
        node: process.version,
        platform: `${process.platform}-${process.arch}`,
        reports,
      },
      null,
      2,
    ),
  );
}
