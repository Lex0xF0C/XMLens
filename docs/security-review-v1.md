# v1.0 security review (working record)

- **Date:** 2026-12-05 · **Scope:** `main` at the time of `DEV-0071` · **Method:** repository greps, build output inspection, existing guards, and the e2e suites. This is a maintainer-facing checklist, not a third-party audit.

| Area                        | Check                                                                                                                | Result                                                                      |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Code injection              | No `eval`, `new Function`, `document.write`, `innerHTML`, `outerHTML`, or `insertAdjacentHTML` in `packages/`        | Pass (the only `eval` hits are the XPath evaluator's own method name)       |
| Network                     | No `fetch`, `XMLHttpRequest`, `WebSocket`, or `sendBeacon` in `packages/`; CSP `default-src 'self'`                  | Pass; the service worker only serves same-origin build outputs (`ADR-0021`) |
| CSP                         | `script-src 'self' 'wasm-unsafe-eval'` only; build test (`scripts/csp-build.test.mjs`) pins the production string    | Pass                                                                        |
| Plugin separation (SaxonJS) | `plugins:guard` in CI; service worker never lists or caches `plugins/`                                               | Pass                                                                        |
| Untrusted XML               | External entities/DTDs never fetched (`ADR-0018`, DTD engine); entity expansion bounded; workers with timeouts       | Pass (covered by engine tests)                                              |
| Untrusted archives          | ZIP import/export hardened (`ADR-0022`: path normalization, zip-slip/zip-bomb limits)                                | Reviewed by the ZIP work; keep fuzz-style tests when adding formats         |
| Diagram rendering           | SVG generated from escaped text (`escapeXmlAttr`), inserted as parsed SVG nodes; UI strings via `textContent`        | Pass                                                                        |
| Dependencies                | `license:check`, `notices:check`, CI `audit` job                                                                     | Pass at review time; Dependabot major updates are handled separately        |
| Open items                  | Maintainer contact for vulnerability reports (`SECURITY.md`) still to be finalized; `SECURITY.ja.md` not yet written | Open                                                                        |
