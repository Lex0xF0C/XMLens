# ADR-0024: File System Access Folder Projects

- **Status:** Accepted (implemented in `DEV-0079`; the maintainer asked for File System Access with a graceful fallback)
- **Date:** 2026-12-05
- **Related:** `ADR-0008`, `ADR-0009`, `docs/IMPLEMENTATION_PLAN.md` §5.4 / M5, `AGENTS.md` §4.2.8, §4.2.11

## Context

M5 plans an opt-in File System Access API (FSA) backend next to the IndexedDB Project store and the `<input webkitdirectory>` import. FSA is Chromium-only.

## Decision

1. `FsaFs` (`packages/app/src/projectStorage/fsaFs.ts`) implements `ProjectFileSystem` over a user-picked directory handle, so every engine, Worker, scenario, and save-back path keeps using the same boundary and never sees a handle (`ADR-0009`).
2. Paths are validated by `normalizeProjectPath`; names it rejects are not listed. Listing skips `.git`, `.svn`, `.hg`, `node_modules`, and is capped (depth 32, 20,000 files).
3. The version token is `lastModified-size`, so `ifVersion` conflict detection also notices edits made by other programs.
4. The picked handle is stored in IndexedDB (database version 2, store `handles`). After a reload the handle is reused if `queryPermission` is `granted`; otherwise the Project shows a **Reconnect folder** button, because `requestPermission` needs a user gesture.
5. **Open folder (live)...** appears only where `showDirectoryPicker` exists. Elsewhere nothing changes: IndexedDB Projects, folder import, and ZIP remain.
6. Removing a folder Project only forgets the handle; files on disk are never deleted by that. Removing a single file deletes it on disk after an explicit confirmation that says so.
7. Opening a folder writes nothing. `xmlens.project.json` is created in the folder only when the user marks a root or catalog or saves a scenario.

## Consequences

- Heavy relative-reference projects can be edited in place without importing a copy.
- The native picker cannot be automated, so e2e stubs `showDirectoryPicker` with an OPFS directory (the same handle interface); unit tests use an in-memory fake handle.
- Writes are atomic per file through `createWritable`, but there is no file watching: changes made elsewhere appear after the next list refresh.

## Alternatives considered

- Syncing a folder into IndexedDB: keeps one backend but duplicates data and loses write-through.
- Requesting permission on load: browsers require a gesture, so a reconnect button is used.
