import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanAiStudioAssets,
  findAiStudioAssetViolations,
  listLeftoverAiStudioAssets,
  runCli,
} from './check-aistudio-assets.mjs';

const tempRoots = [];

function createTempRoot() {
  const dir = mkdtempSync(join(tmpdir(), 'xmlens-aistudio-assets-'));
  tempRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('check-aistudio-assets', () => {
  it('passes when public/assets/aistudio does not exist or is empty', () => {
    const root = createTempRoot();
    expect(listLeftoverAiStudioAssets(root)).toEqual([]);
    expect(findAiStudioAssetViolations({ rootDir: root })).toEqual([]);
    expect(runCli([], root, {})).toBe(0);

    mkdirSync(join(root, 'public', 'assets', 'aistudio'), { recursive: true });
    expect(listLeftoverAiStudioAssets(root)).toEqual([]);
    expect(runCli([], root, {})).toBe(0);
  });

  it('detects leftover paste files and nested entries and fails check mode', () => {
    const root = createTempRoot();
    const assetsDir = join(root, 'public', 'assets', 'aistudio');
    mkdirSync(join(assetsDir, 'nested'), { recursive: true });
    writeFileSync(join(assetsDir, 'Paste_November_29__2026_-_5_01PM_9d80a419'), 'log data');
    writeFileSync(join(assetsDir, 'nested', 'extra.txt'), 'nested');

    expect(listLeftoverAiStudioAssets(root)).toEqual([
      'public/assets/aistudio/Paste_November_29__2026_-_5_01PM_9d80a419',
      'public/assets/aistudio/nested/extra.txt',
    ]);
    expect(runCli([], root, {})).toBe(1);
  });

  it('cleans leftover files and nested directories while keeping public/assets/aistudio empty', () => {
    const root = createTempRoot();
    const assetsDir = join(root, 'public', 'assets', 'aistudio');
    mkdirSync(join(assetsDir, 'nested'), { recursive: true });
    writeFileSync(join(assetsDir, 'Paste_1'), 'first');
    writeFileSync(join(assetsDir, 'nested', 'Paste_2'), 'second');

    const { removed } = cleanAiStudioAssets(root);
    expect(removed).toEqual([
      'public/assets/aistudio/Paste_1',
      'public/assets/aistudio/nested/Paste_2',
    ]);
    expect(existsSync(assetsDir)).toBe(true);
    expect(listLeftoverAiStudioAssets(root)).toEqual([]);
    expect(runCli([], root, {})).toBe(0);
  });

  it('returns exit code 0 when --clean runs on an already clean directory', () => {
    const root = createTempRoot();
    mkdirSync(join(root, 'public', 'assets', 'aistudio'), { recursive: true });

    expect(runCli(['--clean'], root, {})).toBe(0);
    expect(listLeftoverAiStudioAssets(root)).toEqual([]);
  });

  it('flags tracked CI paths even if missing on local disk', () => {
    const root = createTempRoot();
    const violations = findAiStudioAssetViolations({
      rootDir: root,
      isCi: true,
      trackedFiles: ['public/assets/aistudio/Paste_tracked'],
    });
    expect(violations).toEqual(['public/assets/aistudio/Paste_tracked']);
  });
});
