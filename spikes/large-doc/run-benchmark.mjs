import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build as viteBuild } from 'vite';

const DEFAULT_SIZES = [1, 2, 5, 10];
const DEFAULT_SHAPES = ['flat', 'medium-depth', 'realistic-akn-cjk'];

const workspaceRoot = process.cwd();
const scriptPath = fileURLToPath(import.meta.url);
const entryPoint = path.join(workspaceRoot, 'spikes', 'large-doc', 'benchmark.ts');

const argv = process.argv.slice(2);
const sizesArg = argv.find((arg) => arg.startsWith('--sizes='));
const shapesArg = argv.find((arg) => arg.startsWith('--shapes='));
const bundleArg = argv.find((arg) => arg.startsWith('--bundle='));
const isolateMode = argv.includes('--isolate');
const childMode = argv.includes('--child');
const jsonMode = argv.includes('--json');

const targetMibSizes = sizesArg
  ? sizesArg
      .slice('--sizes='.length)
      .split(',')
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isFinite(value) && value > 0)
  : DEFAULT_SIZES;

const shapes = shapesArg
  ? shapesArg
      .slice('--shapes='.length)
      .split(',')
      .map((value) => value.trim())
      .filter((value) => value.length > 0)
  : DEFAULT_SHAPES;

const cpus = os.cpus();
const envInfo = {
  node: process.version,
  platform: os.platform(),
  release: os.release(),
  arch: os.arch(),
  cpuCount: cpus.length,
  cpuModel: cpus[0]?.model ?? 'unknown',
  totalMemMiB: Math.round(os.totalmem() / (1024 * 1024)),
};

const TABLE_HEADER =
  'shape | targetMiB | utf8Bytes | utf16Chars | wf_ms (elems) | outline_ms (nodes,maxD,trunc) | stats_ms (elems,trunc) | xpath_ms (segs) | xpath_outline_ms (segs) | sig_ms (len) | format_ms (ok,outChars,ratio,coreLimit) | treemap_ms (tiles,omitted)';

const formatRowLine = (r) =>
  [
    r.shape,
    r.targetMib,
    r.utf8Bytes,
    r.utf16Chars,
    `${r.wellFormedness.medianMs.toFixed(1)} (${r.wellFormedness.elementCount})`,
    `${r.buildOutline.medianMs.toFixed(1)} (${r.buildOutline.nodeCount},${r.buildOutline.maxDepth},${r.buildOutline.truncated})`,
    `${r.computeXmlStats.medianMs.toFixed(1)} (${r.computeXmlStats.elementCount},${r.computeXmlStats.truncated})`,
    `${r.getXPathAtOffset.medianMs.toFixed(1)} (${r.getXPathAtOffset.segmentCount})`,
    `${r.getXPathFromOutline.medianMs.toFixed(3)} (${r.getXPathFromOutline.segmentCount})`,
    `${r.outlineSourceSignature.medianMs.toFixed(3)} (${r.outlineSourceSignature.length})`,
    `${r.formatXml.medianMs.toFixed(1)} (${r.formatXml.ok},${r.formatXml.outputChars},${r.formatXml.expansionRatio}x,${r.formatXml.coreLimitReached})`,
    `${r.buildTreemapLayout.medianMs.toFixed(1)} (${r.buildTreemapLayout.terminalTileCount},${r.buildTreemapLayout.omittedCount})`,
  ].join(' | ');

async function buildBenchmarkBundle(outDir) {
  mkdirSync(outDir, { recursive: true });
  await viteBuild({
    configFile: false,
    logLevel: 'silent',
    build: {
      ssr: entryPoint,
      outDir,
      emptyOutDir: true,
      rollupOptions: {
        output: {
          entryFileNames: 'large-doc-benchmark.mjs',
        },
      },
    },
  });
  return path.join(outDir, 'large-doc-benchmark.mjs');
}

if (childMode) {
  if (!bundleArg) {
    throw new Error('--child requires --bundle=<path>');
  }
  const bundlePath = bundleArg.slice('--bundle='.length);
  const mod = await import(pathToFileURL(bundlePath).href);
  const rows = mod.runLargeDocBenchmarks({
    targetMibSizes,
    shapes,
    warmupRuns: 1,
    measuredRuns: 5,
    now: () => performance.now(),
  });
  if (jsonMode) {
    console.log(JSON.stringify({ envInfo, rows }));
  } else {
    for (const row of rows) {
      console.log(formatRowLine(row));
    }
  }
} else {
  const outDir = path.join(workspaceRoot, `.spike-dist-${process.pid}`);
  try {
    const outFile = await buildBenchmarkBundle(outDir);

    if (isolateMode) {
      if (!jsonMode) {
        console.log('Mode: isolated (1 fresh Node process per shape/size)');
        console.log('Environment:', JSON.stringify(envInfo));
        console.log('');
        console.log(TABLE_HEADER);
      }

      const collectedRows = [];
      for (const mib of targetMibSizes) {
        for (const shape of shapes) {
          const childArgs = [
            scriptPath,
            '--child',
            `--bundle=${outFile}`,
            `--sizes=${mib}`,
            `--shapes=${shape}`,
            ...(jsonMode ? ['--json'] : []),
          ];
          const res = spawnSync(process.execPath, childArgs, {
            cwd: workspaceRoot,
            encoding: 'utf8',
          });
          if (res.status !== 0) {
            throw new Error(
              `Isolated benchmark child failed for ${shape} ${mib} MiB (exit=${res.status}): ${res.stderr || res.stdout}`,
            );
          }
          if (jsonMode) {
            const parsed = JSON.parse(res.stdout.trim());
            collectedRows.push(...parsed.rows);
          } else {
            process.stdout.write(res.stdout);
          }
        }
      }

      if (jsonMode) {
        console.log(JSON.stringify({ envInfo, isolated: true, rows: collectedRows }, null, 2));
      }
    } else {
      const mod = await import(pathToFileURL(outFile).href);
      if (!jsonMode) {
        console.log('Mode: single-process');
        console.log('Environment:', JSON.stringify(envInfo));
        console.log('');
        console.log(TABLE_HEADER);
      }

      const rows = mod.runLargeDocBenchmarks({
        targetMibSizes,
        shapes,
        warmupRuns: 1,
        measuredRuns: 5,
        now: () => performance.now(),
        onRow: jsonMode ? undefined : (row) => console.log(formatRowLine(row)),
      });

      if (jsonMode) {
        console.log(JSON.stringify({ envInfo, isolated: false, rows }, null, 2));
      }
    }
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}
