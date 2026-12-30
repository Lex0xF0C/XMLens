# ADR-0027: Hand-off of the active document to Braceglass

- **Status:** Accepted (2026-12-30, maintainer asked for an XMLens button that sends the open document to Braceglass).
- **Date:** 2026-12-30
- **Related:** `AGENTS.md` §4.2, §4.3, §4.4, §7.4; `docs/IMPLEMENTATION_PLAN.md` §3.5 (XML ↔ JSON, Deferred), §3.6; Braceglass `docs/handoff.md` (protocol version 1)

## Context

Braceglass is the maintainer's sister tool for reading JSON. It is deployed on the same GitHub Pages site (`https://lex0xf0c.github.io/Braceglass/`) as XMLens (`https://lex0xf0c.github.io/XMLens/`), so both pages share one origin. Braceglass already receives a document from a same-origin page that opens it with `#receive`, and converts XML to JSON (JsonML or the XPath 3.1 JSON representation) itself.

Without a link, a user must save the document in XMLens and open it again in Braceglass. XMLens's own XML ↔ JSON converter stays deferred (plan §3.5); the hand-off reuses Braceglass's converter instead.

Options considered:

1. **Pass the text in the URL** (query or fragment). Limited in size, visible in history and logs, and against the privacy rules for user documents.
2. **Shared storage** (IndexedDB or `localStorage` of the shared origin). Leaves copies behind and couples both apps to a storage format.
3. **`window.open` + `postMessage`** following Braceglass's protocol. Nothing is stored, nothing goes over the network, and only windows of the same origin take part.

## Decision

1. Use option 3. A toolbar button "Open in Braceglass" opens `../Braceglass/#receive` (resolved against the XMLens page, without `noopener`, because Braceglass answers through `window.opener`), waits up to 30 seconds for `{ type: 'braceglass:ready', version: 1 }` from that window and this origin, and posts one `braceglass:open` message to this origin with the active editor text, the tab's file name (or `untitled.xml`), `mediaType: 'application/xml'`, and `mapping: 'jsonml'` (any XML document maps to JsonML; Braceglass lets the user switch the mapping).
2. Messages from other origins, other windows, or with another type or version are ignored. Text over 128 Mi UTF-16 code units (the Braceglass limit) is not sent; huge read-only tabs disable the button like the other text-based actions.
3. The protocol logic lives in `packages/app/src/handoff/braceglassHandoff.ts` behind a small window interface and is unit-tested with fakes; the button and its status-bar message live in `packages/app/src/app/braceglassHandoff.ts`.
4. The outcome (sent, pop-up blocked, no answer, too large) is shown in a polite live region in the status bar.

## Consequences

- No new dependency, no network request, no CSP change: `window.open` of a same-origin page and `postMessage` are not governed by `connect-src`.
- The document leaves the XMLens window only for a window of the same origin, which on the GitHub Pages site holds only the maintainer's pages.
- The button works only where Braceglass is served at `../Braceglass/` on the same origin. On a development server or another host it reports that Braceglass did not answer after the timeout. Moving either app to its own domain breaks the hand-off.
- The protocol is owned by Braceglass; a new protocol version needs a matching change here.
- E2E tests replace Braceglass with a stub page that follows the receiving side of the protocol.

## Alternatives not taken

- Building XML ↔ JSON conversion into XMLens (plan §3.5, deferred).
- Hiding the button outside the GitHub Pages site: the location of Braceglass is a deployment fact, not something the page can check before opening it.
