/**
 * Hands the active document to Braceglass, the sister JSON tool served from the same origin
 * (ADR-0027). Protocol version 1 is defined by Braceglass in its `docs/handoff.md`:
 *
 * 1. open `../Braceglass/#receive` in a new window that keeps `window.opener`;
 * 2. wait for `{ type: 'braceglass:ready', version: 1 }` from that window;
 * 3. answer with one `braceglass:open` message carrying the text.
 *
 * Both messages are restricted to this page's own origin, so the text never leaves the browser and
 * never appears in a URL. This module is DOM-free apart from the small window surface it is given,
 * so it can be unit-tested with fakes.
 */

/** Where Braceglass lives relative to the XMLens page (sibling project on the same Pages site). */
export const BRACEGLASS_RELATIVE_URL = '../Braceglass/#receive';
export const BRACEGLASS_HANDOFF_VERSION = 1;
/** How long XMLens waits for Braceglass to say it is ready. */
export const BRACEGLASS_READY_TIMEOUT_MS = 30_000;
/** Largest text Braceglass accepts through a hand-off (UTF-16 code units). */
export const BRACEGLASS_MAX_TEXT_LENGTH = 128 * 1024 * 1024;
const MAX_NAME_LENGTH = 255;
const DEFAULT_NAME = 'untitled.xml';

export interface BraceglassOpenMessage {
  readonly type: 'braceglass:open';
  readonly version: 1;
  readonly name: string;
  readonly mediaType: 'application/xml';
  readonly text: string;
  readonly mapping: 'jsonml';
}

/** File name shown in Braceglass: last path segment, at most 255 characters, never empty. */
export function handoffDocumentName(filename: string | null): string {
  const base = (filename ?? '').split(/[/\\]/).pop()?.trim() ?? '';
  const name = base.length > 0 ? base : DEFAULT_NAME;
  if (name.length <= MAX_NAME_LENGTH) {
    return name;
  }
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 && name.length - dot <= 16 ? name.slice(dot) : '';
  return name.slice(0, MAX_NAME_LENGTH - ext.length) + ext;
}

/**
 * Builds the `braceglass:open` message. XML is sent with the JsonML mapping, which represents any
 * XML document; Braceglass lets the user switch the mapping in its Convert tab.
 */
export function buildBraceglassOpenMessage(
  filename: string | null,
  text: string,
): BraceglassOpenMessage {
  return {
    type: 'braceglass:open',
    version: BRACEGLASS_HANDOFF_VERSION,
    name: handoffDocumentName(filename),
    mediaType: 'application/xml',
    text,
    mapping: 'jsonml',
  };
}

/** True for Braceglass's `braceglass:ready` announcement of protocol version 1. */
export function isBraceglassReady(data: unknown): boolean {
  if (typeof data !== 'object' || data === null) {
    return false;
  }
  const record = data as Record<string, unknown>;
  return record['type'] === 'braceglass:ready' && record['version'] === BRACEGLASS_HANDOFF_VERSION;
}

export type BraceglassHandoffOutcome =
  /** The document was posted to the Braceglass window. */
  | { readonly kind: 'sent'; readonly name: string }
  /** The browser did not open the new window (pop-up blocking). */
  | { readonly kind: 'blocked' }
  /** No ready message arrived in time (Braceglass missing, slow, or another page at that URL). */
  | { readonly kind: 'no-answer' }
  /** The document is larger than Braceglass accepts; nothing was opened. */
  | { readonly kind: 'too-large' };

/** Minimal message event surface used by the hand-off. */
export interface HandoffMessageEvent {
  readonly origin: string;
  readonly source: unknown;
  readonly data: unknown;
}

/** Minimal window surface used by the hand-off (the real `window` satisfies it). */
export interface HandoffHost {
  readonly origin: string;
  open(url: string): HandoffTarget | null;
  addMessageListener(listener: (event: HandoffMessageEvent) => void): void;
  removeMessageListener(listener: (event: HandoffMessageEvent) => void): void;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface HandoffTarget {
  postMessage(message: BraceglassOpenMessage, targetOrigin: string): void;
  /** True when a message event's `source` is this window. */
  isSource(source: unknown): boolean;
}

/**
 * Opens Braceglass and posts the document once it is ready. Resolves with what happened; never
 * rejects. Must be called from a user gesture so that the browser allows the new window.
 */
export function sendToBraceglass(
  host: HandoffHost,
  message: BraceglassOpenMessage,
  timeoutMs: number = BRACEGLASS_READY_TIMEOUT_MS,
): Promise<BraceglassHandoffOutcome> {
  if (message.text.length > BRACEGLASS_MAX_TEXT_LENGTH) {
    return Promise.resolve({ kind: 'too-large' });
  }
  const target = host.open(BRACEGLASS_RELATIVE_URL);
  if (!target) {
    return Promise.resolve({ kind: 'blocked' });
  }
  return new Promise((resolve) => {
    let timer: unknown = null;
    const finish = (outcome: BraceglassHandoffOutcome): void => {
      host.removeMessageListener(listener);
      if (timer !== null) {
        host.clearTimeout(timer);
      }
      resolve(outcome);
    };
    const listener = (event: HandoffMessageEvent): void => {
      if (
        event.origin !== host.origin ||
        !target.isSource(event.source) ||
        !isBraceglassReady(event.data)
      ) {
        return;
      }
      try {
        target.postMessage(message, host.origin);
      } catch {
        // The window navigated away to another origin between the two messages.
        finish({ kind: 'no-answer' });
        return;
      }
      finish({ kind: 'sent', name: message.name });
    };
    host.addMessageListener(listener);
    timer = host.setTimeout(() => finish({ kind: 'no-answer' }), timeoutMs);
  });
}

/** Adapts the browser `window` to {@link HandoffHost}. */
export function windowHandoffHost(win: Window): HandoffHost {
  const wrapped = new Map<(event: HandoffMessageEvent) => void, (event: MessageEvent) => void>();
  return {
    origin: win.location.origin,
    open: (url) => {
      // No `noopener`: Braceglass answers through `window.opener` (same origin only).
      const opened = win.open(new URL(url, win.location.href).href, '_blank');
      return opened
        ? {
            postMessage: (message, targetOrigin) => {
              opened.postMessage(message, targetOrigin);
            },
            isSource: (source) => source === opened,
          }
        : null;
    },
    addMessageListener: (listener) => {
      const handler = (event: MessageEvent): void => {
        listener({ origin: event.origin, source: event.source, data: event.data as unknown });
      };
      wrapped.set(listener, handler);
      win.addEventListener('message', handler);
    },
    removeMessageListener: (listener) => {
      const handler = wrapped.get(listener);
      if (handler) {
        win.removeEventListener('message', handler);
        wrapped.delete(listener);
      }
    },
    setTimeout: (callback, ms) => win.setTimeout(callback, ms),
    clearTimeout: (handle) => {
      win.clearTimeout(handle as number);
    },
  };
}
