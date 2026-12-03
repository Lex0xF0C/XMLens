import { mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const workspaceRoot = process.cwd();
const entryPoint = path.join(workspaceRoot, 'spikes', 'large-doc', 'benchmark.ts');
const outDir = path.join(workspaceRoot, '.spike-dist');
const outFile = path.join(outDir, 'large-doc-benchmark.mjs');

mkdirSync(outDir, { recursive: true });

try {
  await build({
    entryPoints: [entryPoint],
    outfile: outFile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    logLevel: 'silent',
  });

  const mod = await import(pathToFileURL(outFile).href);
  const runLargeDocBenchmarks = mod.runLargeDocBenchmarks;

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

  const sizesArg = process.argv.find((arg) => arg.startsWith('--sizes='));
  const shapesArg = process.argv.find((arg) => arg.startsWith('--shapes='));
  const targetMibSizes = sizesArg
    ? sizesArg
        .slice('--sizes='.length)
        .split(',')
        .map((value) => Number(value.trim()))
        .filter((value) => Number.isFinite(value) && value > 0)
    : undefined;
  const shapes = shapesArg
    ? shapesArg
        .slice('--shapes='.length)
        .split(',')
        .map((value) => value.trim())
        .filter((value) => value.length > 0)
    : undefined;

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
      `${r.formatXml.medianMs.toFixed(1)} (${r.formatXml.ok},${r.formatXml.outputChars},${r.formatXml.expansionRatio}x,${r.formatXml.coreLimitReached})`,
      `${r.buildTreemapLayout.medianMs.toFixed(1)} (${r.buildTreemapLayout.terminalTileCount},${r.buildTreemapLayout.omittedCount})`,
    ].join(' | ');

  const jsonMode = process.argv.includes('--json');
  if (!jsonMode) {
    console.log('Environment:', JSON.stringify(envInfo));
    console.log('');
    console.log(
      'shape | targetMiB | utf8Bytes | utf16Chars | wf_ms (elems) | outline_ms (nodes,maxD,trunc) | stats_ms (elems,trunc) | xpath_ms (segs) | format_ms (ok,outChars,ratio,coreLimit) | treemap_ms (tiles,omitted)',
    );
  }

  const rows = runLargeDocBenchmarks({
    ...(targetMibSizes && targetMibSizes.length > 0 ? { targetMibSizes } : {}),
    ...(shapes && shapes.length > 0 ? { shapes } : {}),
    warmupRuns: 1,
    measuredRuns: 5,
    now: () => performance.now(),
    onRow: jsonMode ? undefined : (row) => console.log(formatRowLine(row)),
  });

  if (jsonMode) {
    console.log(JSON.stringify({ envInfo, rows }, null, 2));
  }
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
