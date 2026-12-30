import { describe, expect, it } from 'vitest';
import {
  BRACEGLASS_RELATIVE_URL,
  buildBraceglassOpenMessage,
  handoffDocumentName,
  isBraceglassReady,
  sendToBraceglass,
  type BraceglassOpenMessage,
  type HandoffHost,
  type HandoffMessageEvent,
} from './braceglassHandoff';

const ORIGIN = 'https://example.test';

interface FakeTarget {
  readonly posted: { message: BraceglassOpenMessage; targetOrigin: string }[];
  throwOnPost: boolean;
}

function createFakeHost(options: { blocked?: boolean } = {}) {
  const listeners = new Set<(event: HandoffMessageEvent) => void>();
  const timers = new Map<number, () => void>();
  let nextTimer = 1;
  const openedUrls: string[] = [];
  const targetWindow = { name: 'braceglass' };
  const target: FakeTarget = { posted: [], throwOnPost: false };
  const host: HandoffHost = {
    origin: ORIGIN,
    open: (url) => {
      openedUrls.push(url);
      if (options.blocked) {
        return null;
      }
      return {
        postMessage: (message, targetOrigin) => {
          if (target.throwOnPost) {
            throw new Error('gone');
          }
          target.posted.push({ message, targetOrigin });
        },
        isSource: (source) => source === targetWindow,
      };
    },
    addMessageListener: (listener) => listeners.add(listener),
    removeMessageListener: (listener) => listeners.delete(listener),
    setTimeout: (callback) => {
      const id = nextTimer++;
      timers.set(id, callback);
      return id;
    },
    clearTimeout: (handle) => timers.delete(handle as number),
  };
  return {
    host,
    target,
    targetWindow,
    openedUrls,
    listeners,
    timers,
    dispatch: (event: HandoffMessageEvent) => {
      for (const listener of [...listeners]) {
        listener(event);
      }
    },
    fireTimers: () => {
      for (const callback of [...timers.values()]) {
        callback();
      }
    },
  };
}

describe('handoffDocumentName', () => {
  it('uses the file name, the last path segment, or untitled.xml', () => {
    expect(handoffDocumentName('catalog.xml')).toBe('catalog.xml');
    expect(handoffDocumentName('dir/sub\\law.xml')).toBe('law.xml');
    expect(handoffDocumentName(null)).toBe('untitled.xml');
    expect(handoffDocumentName('  ')).toBe('untitled.xml');
  });

  it('shortens long names to 255 characters and keeps the extension', () => {
    const name = handoffDocumentName(`${'a'.repeat(300)}.xml`);
    expect(name).toHaveLength(255);
    expect(name.endsWith('.xml')).toBe(true);
  });
});

describe('message helpers', () => {
  it('builds a version 1 XML message with the JsonML mapping', () => {
    expect(buildBraceglassOpenMessage('a.xml', '<a/>')).toEqual({
      type: 'braceglass:open',
      version: 1,
      name: 'a.xml',
      mediaType: 'application/xml',
      text: '<a/>',
      mapping: 'jsonml',
    });
  });

  it('recognizes only the version 1 ready message', () => {
    expect(isBraceglassReady({ type: 'braceglass:ready', version: 1 })).toBe(true);
    expect(isBraceglassReady({ type: 'braceglass:ready', version: 2 })).toBe(false);
    expect(isBraceglassReady({ type: 'other', version: 1 })).toBe(false);
    expect(isBraceglassReady(null)).toBe(false);
    expect(isBraceglassReady('braceglass:ready')).toBe(false);
  });
});

describe('sendToBraceglass', () => {
  const message = buildBraceglassOpenMessage('a.xml', '<a/>');

  it('opens Braceglass and posts the document to its own origin once it is ready', async () => {
    const fake = createFakeHost();
    const result = sendToBraceglass(fake.host, message);
    expect(fake.openedUrls).toEqual([BRACEGLASS_RELATIVE_URL]);
    fake.dispatch({
      origin: ORIGIN,
      source: fake.targetWindow,
      data: { type: 'braceglass:ready', version: 1 },
    });
    await expect(result).resolves.toEqual({ kind: 'sent', name: 'a.xml' });
    expect(fake.target.posted).toEqual([{ message, targetOrigin: ORIGIN }]);
    expect(fake.listeners.size).toBe(0);
    expect(fake.timers.size).toBe(0);
  });

  it('ignores messages from other origins, other windows, and other types', async () => {
    const fake = createFakeHost();
    const result = sendToBraceglass(fake.host, message);
    const ready = { type: 'braceglass:ready', version: 1 };
    fake.dispatch({ origin: 'https://evil.test', source: fake.targetWindow, data: ready });
    fake.dispatch({ origin: ORIGIN, source: { name: 'other' }, data: ready });
    fake.dispatch({ origin: ORIGIN, source: fake.targetWindow, data: { type: 'x', version: 1 } });
    expect(fake.target.posted).toHaveLength(0);
    fake.fireTimers();
    await expect(result).resolves.toEqual({ kind: 'no-answer' });
    expect(fake.listeners.size).toBe(0);
  });

  it('reports a blocked window without listening', async () => {
    const fake = createFakeHost({ blocked: true });
    await expect(sendToBraceglass(fake.host, message)).resolves.toEqual({ kind: 'blocked' });
    expect(fake.listeners.size).toBe(0);
  });

  it('refuses text that Braceglass would reject, before opening a window', async () => {
    const fake = createFakeHost();
    const big = { ...message, text: { length: 128 * 1024 * 1024 + 1 } as unknown as string };
    await expect(sendToBraceglass(fake.host, big)).resolves.toEqual({ kind: 'too-large' });
    expect(fake.openedUrls).toHaveLength(0);
  });

  it('reports no answer when the window cannot be posted to', async () => {
    const fake = createFakeHost();
    fake.target.throwOnPost = true;
    const result = sendToBraceglass(fake.host, message);
    fake.dispatch({
      origin: ORIGIN,
      source: fake.targetWindow,
      data: { type: 'braceglass:ready', version: 1 },
    });
    await expect(result).resolves.toEqual({ kind: 'no-answer' });
  });
});
