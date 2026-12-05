# ADR-0025: XPath 3.1 through fontoxpath

- **Status:** Accepted (2026-12-05, maintainer chose option 1: adopt `fontoxpath`).
- **Date:** 2026-12-05
- **Related:** `docs/IMPLEMENTATION_PLAN.md` §3 / M4 (XPath 3.1), §6 dependency table, `ADR-0009`, `AGENTS.md` §4.1.3, §4.1.6, §8, §11

## Context

The built-in evaluator (`packages/core/src/xpath`) implements the XPath 1.0 value model (node-set, string, number, boolean). XPath 3.1 needs sequences, `let`/`for`/`some`/`every`, maps, arrays, and function items, which would mean a new value model and a roughly 1,500-line engine. The plan names `fontoxpath` as the candidate.

Facts checked on 2026-12-05 (from `npm view` and the published tarball):

| Package      | Version | License | Last publish | Notes                                                        |
| ------------ | ------- | ------- | ------------ | ------------------------------------------------------------ |
| `fontoxpath` | 3.34.0  | MIT     | 2026-04      | XPath 3.1 (and XQuery) engine; accepts a custom `IDomFacade` |
| `prsc`       | 4.0.0   | MIT     | 2022-06      | Parser combinator dependency, small                          |
| `xspattern`  | 3.1.0   | MIT     | 2023-02      | XSD regular-expression translation, small                    |

Weak maintenance of the two small dependencies (no release for 3+ years) was disclosed to the maintainer before adoption (`AGENTS.md` §11). The Worker chunk that contains the library, the adapter, and the shared tree code is about 108 KB gzipped; it is loaded only when the user selects XPath 3.1.

## Decision

1. Add `fontoxpath` 3.34.0 (exact) to `packages/workers` only. `prsc` and `xspattern` come in transitively and are covered by `license:check` and the generated third-party notices.
2. Keep the 1.0 engine as the default (Schematron, key(), current(), variables, and the Project flows depend on it).
3. `evaluateXPath31` (`packages/workers/src/xpath31Engine.ts`) wraps XMLens' own `XNode` tree in read-only DOM-shaped adapter nodes plus an `IDomFacade`. No DOM is created (Workers have none). Results map back to `XNode`s, so source spans, previews, and positional paths are identical to the 1.0 results; a unit test compares the two engines on shared path expressions.
4. The engine runs in its own short-lived Worker (`xpath31Worker`, terminated on completion, cancel, or a 10 s timeout) because synchronous evaluation cannot be interrupted. It shares the well-formedness check, tree limits, and namespace binding rules with the 1.0 path through `prepareXPathDocument`.
5. The XPath panel gets an XPath version selector (1.0 default, 3.1). Node results navigate as before; a single scalar uses the scalar view; any other result is a `sequence` list (maps and arrays shown as JSON text).
6. Engine errors keep the W3C code in the detail area; common codes map to the existing localized messages, the rest use `XPATH_EVAL`.

## Consequences

- XPath 3.1 is available without SaxonJS and without any network access; the default load is unchanged.
- The unprefixed-name rule is unchanged (an unprefixed name matches no-namespace nodes; bind a prefix in the namespace box).
- Schematron and XSLT patterns keep using the 1.0 engine; moving them to 3.1 is a separate decision.
- If `prsc` or `xspattern` ever need a fix, the options are vendoring a patched copy or replacing the engine; the adapter boundary keeps that contained.

## Alternatives considered

- Own XPath 2.0/3.1 subset: no new dependency but about 1,500 lines of new engine and no maps or arrays.
- Keep 1.0 only: no cost, but leaves the P1 item open.
