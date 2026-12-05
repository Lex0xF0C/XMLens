# ADR-0016: DOM-Free RFC 3986 URI Reference Resolver and Normalizer (`@xmlens/project`, promoted from Spike R1 Part 1)

- **Status:** Accepted (2026-12-05 — Maintainer approval of Decisions #1–#3)
- **Date:** 2026-11-28 (Accepted 2026-12-05)
- **Related:** `ADR-0008`, `ADR-0009` (`Planned Verification Spikes — Spike R1`), `IMPLEMENTATION_PLAN.md` §5.6 / §8

## Context

`ADR-0009` §4 requires resolving relative references against `baseUri` per **RFC 3986 §5** before consulting OASIS XML Catalogs, using a **self-written pure TypeScript function** with `"lib": ["ES2022"]` (no DOM `URL`, `URLSearchParams`, `indexedDB`, or `window` globals) so `packages/core` and `packages/project` remain runtime-agnostic and identical across Node tests, Web Workers, and all browsers.

The RFC 3986 module verified in the former Spike R1 Part 1 has been promoted into the new DOM-free workspace `packages/project` (`@xmlens/project`), adding minimal RFC 3986 §6.2.2 syntax-based normalization (`normalizeUri`). Verification of **OASIS XML Catalogs 1.1** precedence rules (`system`, `public`, `prefer`, `rewriteSystem`, `nextCatalog`, `xml:base`) and implementation of the higher-level `ResourceResolver` / `ResourceBundle` APIs remain pending in subsequent M3 work (`ADR-0009` Unverified Item #3 remains open).

## Implementation Scope (`packages/project/`)

### Implemented (`packages/project/`)

- `packages/project/package.json`: Declares workspace `@xmlens/project` (`private: true`, `"type": "module"`, zero external dependencies).
- `packages/project/tsconfig.json`: Enforces `"lib": ["ES2022"]`, `"strict": true`, `"noUncheckedIndexedAccess": true`, and `"exactOptionalPropertyTypes": true`, checked in CI via `npm run typecheck`. ESLint `no-restricted-globals` also blocks DOM, `indexedDB`, `caches`, `URL`, `URLSearchParams`, `fetch`, and UI globals on `packages/project/**/*.ts`.
- `packages/project/src/index.ts`: Public barrel re-exporting URI parser, resolver, and normalizer functions and types (`ParsedUri`, `ResolveReferenceOptions`, `parseUri`, `removeDotSegments`, `mergePaths`, `recomposeUri`, `resolveReference`, `normalizeUri`).
- `packages/project/src/uri.ts` (zero dependencies):
  - `parseUri(ref)`: RFC 3986 §3 / Appendix B five-component decomposition (`scheme`, `authority`, `path`, `query`, `fragment`), preserving `undefined` (delimiter absent) vs `""` (delimiter present with empty value).
  - `removeDotSegments(path)`: Exact two-buffer RFC 3986 §5.2.4 algorithm (steps 2A–2E).
  - `mergePaths(base, relativePath)`: RFC 3986 §5.2.3 path merge handling `authority !== undefined && path === ""` and non-hierarchical base paths without `/`.
  - `recomposeUri(components)`: RFC 3986 §5.3 component recomposition.
  - `resolveReference(base, ref, options?)`: RFC 3986 §5.2.2 reference transformation (`strict: true` by default; leaves non-ASCII IRI characters untouched and resolves `untitled:1` per §5.2.2/§5.2.3).
  - `normalizeUri(uri)`: Minimal RFC 3986 §6.2.2 syntax-based normalization per Decision #3 (scheme lowercasing, host lowercasing while keeping userinfo case-sensitive, `%XX` hex uppercasing, decoding `%XX` octets for §2.3 unreserved ASCII `A-Za-z0-9-._~` before `removeDotSegments`, empty-port delimiter removal such as `example.com:` -> `example.com`), preserving `undefined` vs `""` components and leaving non-ASCII IRI characters and malformed `%` sequences untouched.

### Not Yet Implemented / Out of Scope

- **Approved in Decisions #1 and #2, pending `ResourceResolver` implementation (M3):**
  - UTF-8 `%XX` comparison normalization for non-ASCII IRIs at the `ResourceResolver` matching boundary (after verifying catalog-matching normalization details against the OASIS XML Catalogs 1.1 specification text).
  - Rejecting relative-path references from `untitled:N` bases in `ResourceResolver` (`reason: 'invalid'`) with a diagnostic prompting the user to save to a Project (while allowing absolute URIs, `#fragment`-only references, and catalog `publicId` / `systemId` matches).
- **Remaining M3 components (`ADR-0008` / `ADR-0009`):** OASIS XML Catalogs 1.1 parser/matcher, `ResourceResolver.locate()`, `ResourceBundle` builder, `ProjectFileSystem` / `xmlens.project.json`, and `packages/app` / `packages/workers` wiring.
- **Explicitly excluded per Decision #3:** RFC 3986 §6.2.3 scheme-based normalization (e.g., removing default ports `:80`/`:443` or converting empty path to `/`).

## Decisions

Maintainer (`Lex0xF0C`) approved Decisions #1–#3 on `2026-12-05`:

1. **Non-ASCII (Japanese) IRI handling — Decision (approved by maintainer 2026-12-05):**
   - `resolveReference` and `normalizeUri` in `packages/project/src/uri.ts` leave non-ASCII characters untouched as passthrough (**implemented**).
   - **Follow-up implementation (`ResourceResolver` in M3 — not yet implemented):** At the future `ResourceResolver` matching boundary, normalize identifiers to UTF-8 `%XX` for comparison so both unencoded Japanese paths and `%XX`-encoded paths match the same resource. Exact normalization details required for catalog matching must be verified against the OASIS XML Catalogs 1.1 specification text before implementing that boundary.
2. **Non-hierarchical `untitled:N` base resolution — Decision (approved by maintainer 2026-12-05):**
   - The URI resolver strictly follows RFC 3986 §5.2.2/§5.2.3 verbatim (so `resolveReference('untitled:1', 'schema.xsd')` returns `'untitled:schema.xsd'`) (**implemented**).
   - **Follow-up implementation (`ResourceResolver` in M3 — not yet implemented):** The future `ResourceResolver` must reject relative-path references from `untitled:N` documents as `invalid` (`reason: 'invalid'`) and emit a diagnostic asking the user to save the document to a Project, while permitting absolute URIs, `#fragment`-only references, and catalog `publicId` / `systemId` matches.
3. **Minimal §6.2.2 syntax normalization scope — Decision (approved by maintainer 2026-12-05):**
   - Keep `normalizeUri` scoped strictly to RFC 3986 §6.2.2 minimal syntax-based normalization (scheme and host lowercasing, userinfo case preservation, unreserved `%XX` decoding, uppercase `%XX` hex digits, `removeDotSegments`, and empty-port removal) and exclude §6.2.3 scheme-based normalization (**implemented** in `packages/project/src/uri.ts`).

## Verification Results

All RFC 3986 §5.4.1 / §5.4.2 / §5.2.4 / §6.2.2 test vectors in `packages/project/src/uri.test.ts` were verified against the official RFC 3986 text retrieved from `https://www.rfc-editor.org/rfc/rfc3986.txt` on 2026-11-28.

### Implemented & Verified (Unit / Typecheck / Lint)

1. **DOM-free compilation & static guard:** `tsc -p packages/project/tsconfig.json --noEmit` passes with `"lib": ["ES2022"]` only, and ESLint enforces `no-restricted-globals` (`window`, `document`, `indexedDB`, `caches`, `URL`, `URLSearchParams`, `fetch`, etc.).
2. **RFC 3986 §5.4.1 Normal Examples (23/23):** All 23 vectors against base `http://a/b/c/d;p?q` match exact expected target URIs.
3. **RFC 3986 §5.4.2 Abnormal Examples (19/19):** All 19 vectors match strict RFC 3986 expectations (including `"http:g"` → `"http:g"` in strict mode, plus optional `{ strict: false }` → `"http://a/b/c/g"`).
4. **RFC 3986 §5.2.4 & Appendix B:** Step-by-step trace vectors (`/a/b/c/./../../g` → `/a/g`, `mid/content=5/../6` → `mid/6`), undefined vs empty `authority`/`query`/`fragment` preservation (`file:///path/to/doc.xml?#`, `//`, `/`), and `recomposeUri` round-tripping.
5. **RFC 3986 §6.2.2 `normalizeUri` (Decision #3):** Tested on RFC 3986 §6.2.2 examples (`eXAMPLE://a/./b/../b/%63/%7bfoo%7d` → `example://a/b/c/%7Bfoo%7D`), unreserved `%2e` decoding prior to `removeDotSegments`, scheme/host lowercasing (including IPv6 `[2001:DB8::A]`) with userinfo case preserved, empty-port removal (`example.com:/a` → `example.com/a`), §6.2.3 non-modification (`:80` and empty path retained), `undefined` vs `""` preservation, unencoded Japanese IRIs and `%e6%b3%95` UTF-8 triplets, malformed `%` passthrough, and idempotency.
6. **XMLens edge cases:** Empty reference (`""`), fragment-only (`#article-1`), query-only (`?mode=strict`), authority-defined empty-path base (`https://example.com` + `schema.xsd` → `https://example.com/schema.xsd`), authority-less bases (`http:/b/c/d`, `untitled:a/b/c`, `file:///a/b/c.xml`), deep `../` chains (25 levels), and percent-encoded Japanese paths (`%E6%B3%95%E4%BB%A4`).

### Unverified / Pending Implementation

1. **OASIS XML Catalogs 1.1 specification verification & matching:** Exact catalog normalization and precedence rules (`system`, `public`, `prefer`, `rewriteSystem`, `nextCatalog`, `xml:base`) remain unverified against the OASIS specification text and unimplemented (`ADR-0009` Unverified Item #3 remains open).
2. **`ResourceResolver` boundary enforcement (Decisions #1 & #2):** Approved in this ADR, not yet implemented or tested.
3. **Browser `new URL()` runtime parity & live app integration:** `packages/app` and `packages/workers` are not yet wired to `@xmlens/project`; browser-runtime E2E parity with real XML documents remains unverified.
