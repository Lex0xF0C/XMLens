import { Script } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { buildServiceWorkerSource } from '../vite.config.ts';

describe('buildServiceWorkerSource', () => {
  const source = buildServiceWorkerSource({
    cacheName: 'xmlens-abc123',
    urls: ['./', 'assets/a.js', 'plugins/saxonjs/SaxonJS2.rt.js', 'x/plugins/y.js', 'icon.svg'],
  });

  it('is syntactically valid JavaScript', () => {
    expect(() => new Script(source)).not.toThrow();
  });

  it('never lists plugin files and bypasses them at fetch time', () => {
    const list = JSON.parse(/const PRECACHE = (.*);/.exec(source)?.[1] ?? '[]');
    expect(list).toEqual(['./', 'assets/a.js', 'icon.svg']);
    expect(source).toContain("url.pathname.split('/').includes('plugins')");
  });

  it('only handles same-origin GET requests and prunes old xmlens caches', () => {
    expect(source).toContain('ignoreVary: true');
    expect(source).toContain("request.method !== 'GET'");
    expect(source).toContain('url.origin !== self.location.origin');
    expect(source).toContain("k.startsWith('xmlens-') && k !== CACHE");
  });

  it('rejects unsafe cache names', () => {
    expect(() => buildServiceWorkerSource({ cacheName: 'evil";x', urls: [] })).toThrow();
  });
});
