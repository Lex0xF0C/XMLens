# ADR-0022: ZIP Import/Export Library and Hardening

- **Status:** Accepted (2026-12-05, maintainer): adopt `fflate` with self-implemented limits.
- **Date:** 2026-12-05
- **Related:** `docs/IMPLEMENTATION_PLAN.md` §5.4 / M5 / §10 Open decision #12, `ADR-0008`, `ADR-0009`, `AGENTS.md` §4.1.3, §4.2.10, §4.2.11, §11

## Context

M5 needs Project import/export as a ZIP archive (round trip preserves Project bytes and the manifest). `AGENTS.md` §11 requires approval before adding a ZIP library, and §4.2.11 requires zip-slip, zip-bomb, depth/byte caps, and case-collision warnings for every archive import. Archives are untrusted input.

Candidates (licenses read from each `package.json`; sizes measured by bundling and gzipping):

| Candidate    | License               | Size (gzip) | Notes                                                    |
| ------------ | --------------------- | ----------- | -------------------------------------------------------- |
| `fflate` 0.8 | MIT                   | about 6 KB  | No dependencies; read and write; sync and streaming APIs |
| `zip.js`     | BSD-3-Clause          | about 72 KB | Feature-rich (Zip64, encryption), larger                 |
| `client-zip` | MIT                   | about 3 KB  | Write-only, cannot import                                |
| `jszip`      | MIT or GPL-3.0 (dual) | about 30 KB | Dual license with a GPL option; avoided                  |

Measured with `fflate`: a forged uncompressed-size header silently truncates output to the declared size, no CRC-32 is verified, and a streaming `terminate()` cannot interrupt one synchronous push. Safety therefore has to live in XMLens.

## Decision

Use `fflate` (exact version, in `packages/project` only) behind `readZip` / `writeZip` in `packages/project/src/zip.ts`, run inside a short-lived Worker (`zipWorker`, terminated on timeout or cancel):

1. The central directory is scanned by XMLens before anything is inflated: entry-count cap (10,000), per-entry declared-size cap (16 MiB), total declared-size cap (256 MiB), a ratio cap for entries over 1 MiB (200:1), and rejection of Zip64, encrypted, duplicate-name, and non-stored/non-deflate entries.
2. `fflate` is called with a `filter` so only approved entries are inflated; memory is bounded by the approved declared total.
3. After inflation the actual length must equal the declared size and the CRC-32 (own implementation) must match.
4. Entry names are handed to the existing import planner, which applies NFC normalization, zip-slip and `..` rejection, reserved-name and control-character checks, ignored folders, the 5,000-file / 16 MiB / 256 MiB import caps, and case-collision warnings (`planImport`, `normalizeProjectPath`).
5. The archive file itself is limited to 128 MiB before it is read into memory.
6. Export is deterministic (fixed timestamp, Project order, UTF-8 names), includes `xmlens.project.json`, and downloads through the existing blob download helper.

## Consequences

- One small MIT dependency; import is bounded in memory and time, and every rejection is a localized message.
- Zip64 archives (over 4 GiB or 65,535 entries) are refused; the app caps are far below that.
- Legacy archives that store names in a non-UTF-8 code page are decoded leniently as UTF-8 and may produce replacement characters; the path validator still applies.
- A synchronous inflate of up to 256 MiB cannot be interrupted, but it runs in a disposable Worker with a 60 s timeout.

## Alternatives considered

- `zip.js`: more capable (Zip64, per-entry streaming) but about 12 times larger; revisit if Zip64 or encrypted archives become requirements.
- Self-written inflate: rejected, unnecessary risk.
- `jszip`: dual MIT/GPL license, larger.
