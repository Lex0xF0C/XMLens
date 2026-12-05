# ADR-0016: DOM-Free RFC 3986 URI Resolver & OASIS XML Catalogs 1.1 Engine (`@xmlens/project`, Spike R1 Parts 1 & 2)

- **Status:** Accepted (2026-12-05 — Maintainer approval of Decisions #1–#3; Spike R1 Part 2 catalog engine added 2026-12-05)
- **Date:** 2026-11-28 (Accepted 2026-12-05)
- **Related:** `ADR-0008`, `ADR-0009` (`Planned Verification Spikes — Spike R1`), `IMPLEMENTATION_PLAN.md` §5.6 / §8

## Context

`ADR-0009` §4 requires resolving relative references against `baseUri` per **RFC 3986 §5** before consulting OASIS XML Catalogs, using a **self-written pure TypeScript function** with `"lib": ["ES2022"]` (no DOM `URL`, `URLSearchParams`, `indexedDB`, or `window` globals) so `packages/core` and `packages/project` remain runtime-agnostic and identical across Node tests, Web Workers, and all browsers.

Spike R1 Part 1 (`uri.ts`) and Spike R1 Part 2 (`catalog.ts` — OASIS XML Catalogs 1.1 parser & synchronous resolver for `public`, `system`, `uri`, `rewriteSystem`, `rewriteURI`, `nextCatalog`, `group`, `xml:base`, `prefer`) are now implemented in `packages/project` (`@xmlens/project`). Higher-level `ResourceResolver.locate()` / `ResourceBundle` / `ProjectFileSystem` integration and WASM validator wiring remain pending in subsequent M3 work.

## Implementation Scope (`packages/project/`)

### Implemented (`packages/project/`)

- `packages/project/package.json`: Declares workspace `@xmlens/project` (`private: true`, `"type": "module"`, depending only on `@xmlens/core` for `Diagnostic` with `source: 'resolver'` per `ADR-0008` §3 and `saxes@6.0.0` matching `@xmlens/core`).
- `packages/project/tsconfig.json`: Enforces `"lib": ["ES2022"]`, `"strict": true`, `"noUncheckedIndexedAccess": true`, and `"exactOptionalPropertyTypes": true`, checked in CI via `npm run typecheck`. ESLint `no-restricted-globals` also blocks DOM, `indexedDB`, `caches`, `URL`, `URLSearchParams`, `fetch`, and UI globals on `packages/project/**/*.ts`.
- `packages/project/src/index.ts`: Public barrel re-exporting RFC 3986 URI functions/types and OASIS XML Catalogs 1.1 functions/types/constants.
- `packages/project/src/uri.ts` (Spike R1 Part 1):
  - `parseUri(ref)`: RFC 3986 §3 / Appendix B five-component decomposition (`scheme`, `authority`, `path`, `query`, `fragment`), preserving `undefined` (delimiter absent) vs `""` (delimiter present with empty value).
  - `removeDotSegments(path)`: Exact two-buffer RFC 3986 §5.2.4 algorithm (steps 2A–2E).
  - `mergePaths(base, relativePath)`: RFC 3986 §5.2.3 path merge handling `authority !== undefined && path === ""` and non-hierarchical base paths without `/`.
  - `recomposeUri(components)`: RFC 3986 §5.3 component recomposition.
  - `resolveReference(base, ref, options?)`: RFC 3986 §5.2.2 reference transformation (`strict: true` by default; leaves non-ASCII IRI characters untouched and resolves `untitled:1` per §5.2.2/§5.2.3).
  - `normalizeUri(uri)`: Minimal RFC 3986 §6.2.2 syntax-based normalization per Decision #3 (scheme lowercasing, host lowercasing while keeping userinfo case-sensitive, `%XX` hex uppercasing, decoding `%XX` octets for §2.3 unreserved ASCII `A-Za-z0-9-._~` before `removeDotSegments`, empty-port delimiter removal such as `example.com:` -> `example.com`), preserving `undefined` vs `""` components and leaving non-ASCII IRI characters and malformed `%` sequences untouched.
- `packages/project/src/catalog.ts` (Spike R1 Part 2):
  - `parseCatalog(xml, catalogUri, options?)`: Pure `saxes`-based parser for namespace `urn:oasis:names:tc:entity:xmlns:xml:catalog` without throwing, never fetching external DTDs or expanding entities (`AGENTS.md` §4.2.5), inheriting `xml:base` (§4.1.2 / §6.1 via `resolveReference`) and `prefer` (`'system' | 'public'`, default `'system'` per §4.1.1) across `<catalog>` and `<group>`, and emitting structured `Diagnostic` records (`source: 'resolver'`) including `CATALOG_UNSUPPORTED_ENTRY` warnings with line/column for deferred elements (`delegatePublic`, `delegateSystem`, `delegateURI`, `systemSuffix`, `uriSuffix`). Diagnostic message keys (`CATALOG_DIAGNOSTIC_KEYS`) are defined as string constants here; `locales/*.json` registrations are deferred to the follow-up app UI task that renders catalog diagnostics.
  - `normalizePublicId(publicId)` (§6.2), `unwrapPublicIdUrn(urn)` (§6.4 / RFC 3151), and `normalizeCatalogUri(uri)` (§6.3).
  - `resolveCatalogEntry(catalogs, query, options?)`: Pure synchronous resolver implementing §7.1.1 / §7.1.2 (external identifiers) and §7.2.1 / §7.2.2 (URI references), returning `{ ok: true, uri, trace }` or `{ ok: false, reason: 'not-found', trace }` with structured `CatalogTraceStep[]` traces, `nextCatalog` immediate queue insertion, cycle detection, `DEFAULT_MAX_CATALOG_DEPTH` (`16`), and `DEFAULT_MAX_CATALOG_VISITS` (`256`).

### Relationship Between `normalizeUri` (`uri.ts`) and `normalizeCatalogUri` (`catalog.ts`)

OASIS XML Catalogs 1.1 **§6.3** requires normalizing both catalog entries and resolver inputs by UTF-8 `%HH`-encoding non-ASCII characters and RFC 2396 §2.4 excluded ASCII characters (except `#`, `%`, `[`, `]`) without altering scheme/host casing or dot-segments. Because `normalizeUri` (§6.2.2) intentionally leaves non-ASCII characters untouched per Decision #1 while performing RFC 3986 syntax normalization (scheme/host lowercasing, unreserved `%XX` decoding, dot-segment removal), `catalog.ts` adds `normalizeCatalogUri` (pure ES2022 UTF-8 `%HH` encoder without `TextEncoder`) plus `normalizePublicId` (§6.2) and `unwrapPublicIdUrn` (§6.4) specifically for OASIS catalog key matching.

### Not Yet Implemented / Out of Scope

- **Approved in Decisions #1 and #2, pending `ResourceResolver` implementation (M3):**
  - Applying UTF-8 `%XX` comparison normalization at the full `ResourceResolver` layer (beyond catalog entries, e.g., when matching `ProjectFileSystem` entries and resolving relative project references).
  - Rejecting relative-path references from `untitled:N` bases in `ResourceResolver` (`reason: 'invalid'`) with a diagnostic prompting the user to save to a Project (while allowing absolute URIs, `#fragment`-only references, and catalog `publicId` / `systemId` matches).
- **Deferred catalog features (`ADR-0009` §5):** `delegatePublic`, `delegateSystem`, `delegateURI`, `systemSuffix`, and `uriSuffix` (parsed only as `CATALOG_UNSUPPORTED_ENTRY` warning diagnostics).
- **Remaining M3 components (`ADR-0008` / `ADR-0009`):** `ResourceResolver.locate()`, `ResourceBundle` builder, `ProjectFileSystem` / `xmlens.project.json`, `locales/*.json` registration of `CATALOG_DIAGNOSTIC_KEYS`, and `packages/app` / `packages/workers` wiring.
- **Explicitly excluded per Decision #3:** RFC 3986 §6.2.3 scheme-based normalization (e.g., removing default ports `:80`/`:443` or converting empty path to `/`).

## Decisions

Maintainer (`Lex0xF0C`) approved Decisions #1–#3 on `2026-12-05`:

1. **Non-ASCII (Japanese) IRI handling — Decision (approved by maintainer 2026-12-05):**
   - `resolveReference` and `normalizeUri` in `packages/project/src/uri.ts` leave non-ASCII characters untouched as passthrough (**implemented**).
   - **Follow-up implementation:** Catalog key matching now implements OASIS XML Catalogs 1.1 §6.3 `normalizeCatalogUri` (UTF-8 uppercase `%HH` for non-ASCII & excluded chars) in `packages/project/src/catalog.ts`; extending UTF-8 `%XX` comparison normalization across the full `ResourceResolver` / `ProjectFileSystem` boundary remains pending in `ResourceResolver` (M3).
2. **Non-hierarchical `untitled:N` base resolution — Decision (approved by maintainer 2026-12-05):**
   - The URI resolver strictly follows RFC 3986 §5.2.2/§5.2.3 verbatim (so `resolveReference('untitled:1', 'schema.xsd')` returns `'untitled:schema.xsd'`) (**implemented**).
   - **Follow-up implementation (`ResourceResolver` in M3 — not yet implemented):** The future `ResourceResolver` must reject relative-path references from `untitled:N` documents as `invalid` (`reason: 'invalid'`) and emit a diagnostic asking the user to save the document to a Project, while permitting absolute URIs, `#fragment`-only references, and catalog `publicId` / `systemId` matches.
3. **Minimal §6.2.2 syntax normalization scope — Decision (approved by maintainer 2026-12-05):**
   - Keep `normalizeUri` scoped strictly to RFC 3986 §6.2.2 minimal syntax-based normalization (scheme and host lowercasing, userinfo case preservation, unreserved `%XX` decoding, uppercase `%XX` hex digits, `removeDotSegments`, and empty-port removal) and exclude §6.2.3 scheme-based normalization (**implemented** in `packages/project/src/uri.ts`).

## Verification Results

All RFC 3986 §5.4.1 / §5.4.2 / §5.2.4 / §6.2.2 test vectors in `packages/project/src/uri.test.ts` were verified against the official RFC 3986 text retrieved from `https://www.rfc-editor.org/rfc/rfc3986.txt` on 2026-11-28. All OASIS XML Catalogs 1.1 rules in `packages/project/src/catalog.test.ts` were verified against `oasis-open.org` specification pages (§4.1.1, §4.1.2, §6.1–§6.4, §7.1.1, §7.1.2, §7.2.1, §7.2.2) on 2026-12-05.

### Implemented & Verified (Unit / Typecheck / Lint)

1. **DOM-free compilation & static guard:** `tsc -p packages/project/tsconfig.json --noEmit` passes with `"lib": ["ES2022"]` only, and ESLint enforces `no-restricted-globals` (`window`, `document`, `indexedDB`, `caches`, `URL`, `URLSearchParams`, `fetch`, etc.).
2. **RFC 3986 §5.4.1 Normal Examples (23/23):** All 23 vectors against base `http://a/b/c/d;p?q` match exact expected target URIs.
3. **RFC 3986 §5.4.2 Abnormal Examples (19/19):** All 19 vectors match strict RFC 3986 expectations (including `"http:g"` → `"http:g"` in strict mode, plus optional `{ strict: false }` → `"http://a/b/c/g"`).
4. **RFC 3986 §5.2.4 & Appendix B:** Step-by-step trace vectors (`/a/b/c/./../../g` → `/a/g`, `mid/content=5/../6` → `mid/6`), undefined vs empty `authority`/`query`/`fragment` preservation (`file:///path/to/doc.xml?#`, `//`, `/`), and `recomposeUri` round-tripping.
5. **RFC 3986 §6.2.2 `normalizeUri` (Decision #3):** Tested on RFC 3986 §6.2.2 examples (`eXAMPLE://a/./b/../b/%63/%7bfoo%7d` → `example://a/b/c/%7Bfoo%7D`), unreserved `%2e` decoding prior to `removeDotSegments`, scheme/host lowercasing (including IPv6 `[2001:DB8::A]`) with userinfo case preserved, empty-port removal (`example.com:/a` → `example.com/a`), §6.2.3 non-modification (`:80` and empty path retained), `undefined` vs `""` preservation, unencoded Japanese IRIs and `%e6%b3%95` UTF-8 triplets, malformed `%` passthrough, and idempotency.
6. **XMLens edge cases:** Empty reference (`""`), fragment-only (`#article-1`), query-only (`?mode=strict`), authority-defined empty-path base (`https://example.com` + `schema.xsd` → `https://example.com/schema.xsd`), authority-less bases (`http:/b/c/d`, `untitled:a/b/c`, `file:///a/b/c.xml`), deep `../` chains (25 levels), and percent-encoded Japanese paths (`%E6%B3%95%E4%BB%A4`).
7. **OASIS XML Catalogs 1.1 (`packages/project/src/catalog.test.ts`, 20 tests):** Verified §4.1.1 `prefer` inheritance, §4.1.2 / §6.1 `xml:base` inheritance, §6.2–§6.4 normalization & `urn:publicid:` unwrapping, §7.1.1 conflict recovery, §7.1.2 `system` > `rewriteSystem` (longest prefix) > `public` (`prefer="public"` vs `"system"`), §7.2.1 / §7.2.2 `uri` > `rewriteURI` (longest prefix), `nextCatalog` immediate queue insertion / cycle detection / `maxDepth` & `maxVisits` limits, deferred `delegate*` / `*Suffix` `CATALOG_UNSUPPORTED_ENTRY` diagnostics, external DTD / entity security guards (`AGENTS.md` §4.2.5), malformed/empty/missing-attribute error diagnostics, and CJK ID/URI matching.

### Unverified / Pending Implementation

1. **`ResourceResolver.locate()`, `ResourceBundle`, `ProjectFileSystem`, `xmlens.project.json`:** Not yet implemented or tested.
2. **`ResourceResolver` boundary enforcement (Decisions #1 & #2):** Project-filesystem IRI normalization and `untitled:N` relative-path rejection remain unimplemented.
3. **Browser `new URL()` runtime parity & live app integration:** `packages/app` and `packages/workers` are not yet wired to `@xmlens/project`; browser-runtime E2E parity with real XML documents remains unverified.
