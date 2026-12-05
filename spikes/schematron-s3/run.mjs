// Spike S3 runner. Usage (from repo root): node spikes/schematron-s3/run.mjs [--sizes=500,2000,8000]
// Bundles the prototype with the XPath engine from packages/core via Vite (SSR) and runs it in Node.
//
// The core evaluator has no XPath variable support yet (`$x` throws "not defined"). Schematron `let`
// needs it, so this runner applies a build-time patch to a COPY of `xpath1Eval.ts` inside the bundle
// (the file in the repository is not modified): the variable case looks up `globalThis.__xpathVars`.
// The ADR describes the real change (an explicit `variables` option on the evaluator).
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build as viteBuild } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, '.spike-dist');
const sizes = (process.argv.find((a) => a.startsWith('--sizes=')) ?? '--sizes=500,2000,8000')
  .slice(8)
  .split(',')
  .map(Number);

const variablePatch = {
  name: 'xpath-variable-patch',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('xpath1Eval.ts')) return null;
    const needle =
      /case 'variable':\s*throw new XPathError\(\s*'XPATH_UNKNOWN_FUNCTION',\s*`Variable \$\$\{expr\.name\} is not defined`,\s*expr\.pos,\s*\);/;
    if (!needle.test(code))
      throw new Error('variable case not found: the evaluator changed, update the patch');
    return code.replace(
      needle,
      `case 'variable': {
        const bound = globalThis.__xpathVars?.get(expr.name);
        if (bound === undefined) {
          throw new XPathError('XPATH_UNKNOWN_FUNCTION', \`Variable $\${expr.name} is not defined\`, expr.pos);
        }
        return bound;
      }`,
    );
  },
};

await viteBuild({
  configFile: false,
  logLevel: 'silent',
  plugins: [variablePatch],
  build: {
    ssr: path.join(here, 'harness.mjs'),
    outDir,
    emptyOutDir: true,
    target: 'node22',
    rollupOptions: { output: { entryFileNames: 'harness.mjs', format: 'es' } },
  },
  ssr: { noExternal: ['saxes'] },
});
const mod = await import(pathToFileURL(path.join(outDir, 'harness.mjs')).href);
console.log(JSON.stringify(mod.runAll(sizes), null, 2));
