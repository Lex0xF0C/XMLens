import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

export const AISTUDIO_ASSETS_DIR = 'public/assets/aistudio';

function toPosixPath(value) {
  return value.replace(/\\/g, '/');
}

function resolveAssetsDir(rootDir) {
  return join(rootDir, 'public', 'assets', 'aistudio');
}

function collectLocalEntries(rootDir, currentDir, results) {
  const entries = readdirSync(currentDir);
  for (const entry of entries) {
    const fullPath = join(currentDir, entry);
    const stat = lstatSync(fullPath);
    if (stat.isDirectory()) {
      const nestedCountBefore = results.length;
      collectLocalEntries(rootDir, fullPath, results);
      if (results.length === nestedCountBefore) {
        results.push(toPosixPath(relative(rootDir, fullPath)));
      }
    } else {
      results.push(toPosixPath(relative(rootDir, fullPath)));
    }
  }
}

/**
 * Lists all leftover files (or empty subdirectories) under `public/assets/aistudio`.
 * @param {string} rootDir
 * @returns {string[]}
 */
export function listLeftoverAiStudioAssets(rootDir) {
  const targetDir = resolveAssetsDir(rootDir);
  if (!existsSync(targetDir)) {
    return [];
  }
  const results = [];
  collectLocalEntries(rootDir, targetDir, results);
  return results.sort();
}

/**
 * Lists any git-tracked entries under `public/assets/aistudio`.
 * @param {string} rootDir
 * @returns {string[]}
 */
export function listTrackedAiStudioAssets(rootDir) {
  const stdout = execFileSync('git', ['ls-files', '-z', AISTUDIO_ASSETS_DIR], {
    cwd: rootDir,
    encoding: 'utf8',
  });
  return stdout
    .split('\0')
    .filter((entry) => entry.length > 0)
    .map(toPosixPath)
    .sort();
}

/**
 * Removes all leftover files and subdirectories inside `public/assets/aistudio`
 * while leaving the directory itself ready for future AI Studio attachments.
 * @param {string} rootDir
 * @returns {{ removed: string[] }}
 */
export function cleanAiStudioAssets(rootDir) {
  const targetDir = resolveAssetsDir(rootDir);
  if (!existsSync(targetDir)) {
    return { removed: [] };
  }
  const removed = listLeftoverAiStudioAssets(rootDir);
  for (const entry of readdirSync(targetDir)) {
    rmSync(join(targetDir, entry), { recursive: true, force: true });
  }
  return { removed };
}

/**
 * Checks for leftover or tracked files under `public/assets/aistudio`.
 * @param {{
 *   rootDir: string,
 *   isCi?: boolean,
 *   trackedFiles?: readonly string[]
 * }} options
 * @returns {string[]}
 */
export function findAiStudioAssetViolations({ rootDir, isCi = false, trackedFiles }) {
  const paths = new Set(listLeftoverAiStudioAssets(rootDir));
  if (isCi) {
    const tracked = trackedFiles ?? listTrackedAiStudioAssets(rootDir);
    for (const file of tracked) {
      paths.add(toPosixPath(file));
    }
  }
  return [...paths].sort();
}

/**
 * CLI entrypoint for checking (`--check` / default) or cleaning (`--clean`)
 * leftover files under `public/assets/aistudio`.
 * @param {readonly string[]} argv
 * @param {string} rootDir
 * @param {NodeJS.ProcessEnv} env
 * @returns {number}
 */
export function runCli(argv = process.argv.slice(2), rootDir = process.cwd(), env = process.env) {
  if (argv.includes('--clean')) {
    const { removed } = cleanAiStudioAssets(rootDir);
    if (removed.length === 0) {
      console.log(`AI Studio asset cleanup: no leftover files found in ${AISTUDIO_ASSETS_DIR}/.`);
    } else {
      console.log(`AI Studio asset cleanup: removed ${removed.length} leftover entry/entries:`);
      for (const path of removed) {
        console.log(`  - ${path}`);
      }
    }
    return 0;
  }

  const violations = findAiStudioAssetViolations({
    rootDir,
    isCi: env.GITHUB_ACTIONS === 'true',
  });

  if (violations.length > 0) {
    console.error(`Leftover AI Studio attachment(s) found in ${AISTUDIO_ASSETS_DIR}/:`);
    for (const path of violations) {
      console.error(`  - ${path}`);
    }
    console.error(
      `Run "npm run aistudio:clean" (or delete these files) so temporary paste artifacts are not synced or committed.`,
    );
    return 1;
  }

  console.log(`AI Studio asset check passed: ${AISTUDIO_ASSETS_DIR}/ is clean.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runCli();
}
