# ADR-0020: Spike S3 — Schematron Approach (Own Interpreter vs. XSLT Skeleton)

- **Status:** Accepted (2026-12-05, maintainer): route A (own interpreter on the core XPath engine), with the XPath variables and key index follow-ups as P1 tasks in `@xmlens/core`. Decision 3 (real rule sets): the maintainer chose to proceed with **synthetic examples only**; repeat the measurement when a licensed profile pack exists.
- **Date:** 2026-12-05
- **Related:** `docs/IMPLEMENTATION_PLAN.md` §3 (Schematron row) / §8 (Spike S3) / §10 Open decision #10, `ADR-0009`, `ADR-0019`, `AGENTS.md` §4.1.5, §4.1.7, §8

## Context

Schematron validation is P1 for M3. The plan proposes an own interpreter on the self-written XPath engine (default build, no XSLT 2.0+ dependency) and names two alternatives: compile the schema with the ISO Schematron XSLT skeleton, or use SaxonJS when the plugin is on. Since the spike was planned, `@xmlens/core` gained its own XPath 1.0 evaluator (`DEV-0053`: DOM-free, source spans, limits), and `ADR-0019` recommends a libxslt-based XSLT 1.0 engine.

Routes compared:

| Route                                                    | Query language                                    | Needs                                                                                                                         | Result data                       |
| -------------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| **A. Own interpreter** on `packages/core/src/xpath`      | XPath 1.0 now; 3.1 only if the XPath engine grows | nothing new                                                                                                                   | structured, with source offsets   |
| **B. ISO skeleton → XSLT 1.0 → libxslt**                 | XPath 1.0 (skeleton for XSLT 1.0)                 | the ISO skeleton XSLT files (license/provenance **unverified** here, so not bundled and not measured) + the `ADR-0019` engine | SVRL XML; offsets need extra work |
| **C. SchXslt2 / SaxonJS**                                | XPath 2.0/3.x                                     | the SaxonJS plugin (off by default)                                                                                           | SVRL                              |
| D. `node-schematron` 2.1.0 (MIT, last published 2025-01) | XPath 3.1 via `fontoxpath` + `slimdom`            | two more runtime dependencies (about 0.7 MB of `fontoxpath` alone), a second XML DOM                                          | own result objects                |

## Method

`spikes/schematron-s3/`: a Schematron interpreter (`schematron.mjs`, about 280 lines) that parses the `.sch` file with the core XML tree and evaluates through `evaluateParsed` of the core XPath engine. Supported: `schema`, `ns`, `let` (schema / pattern / rule level), `phase`, `pattern` (abstract, `is-a`, `param`), `rule`, `assert` / `report` (`role`, `flag`, `id`), `diagnostics`, and message content (`value-of`, `name`). Rule contexts are XSLT match patterns; the prototype evaluates them as `//ctx` per top-level `|` alternative (an approximation, see Risks). Per ISO 19757-3 the first matching rule per node within a pattern wins.

The core evaluator has no XPath variables yet (`$x` throws), but `let` needs them. The runner therefore applies a **build-time patch to a copy of `xpath1Eval.ts` inside the bundle** (the repository file is unchanged); the real change is described under Decisions. Fixtures are synthetic and self-written (`fixtures.mjs`): an identifier-uniqueness and reference rule set using `let`, a phase, an abstract pattern instantiated twice, and a rule set that uses XSLT-only functions. **No real third-party rule set was used** (none with a verified redistribution license was at hand; `AGENTS.md` §4.1.5); the plan's "real rule sets" criterion is therefore only partly met and should be repeated with a licensed profile pack (Akoma Ntoso, XLIFF, CVRF) when one is added.

Reproduce: `node spikes/schematron-s3/run.mjs --sizes=200,1000,2000`. Raw output: `spikes/schematron-s3/results/node-linux-x64.json` (Node 22, Linux x64, one run).

## Results

### Correctness on the fixtures (40-section document with seeded defects)

| Check                                                     | Expected                    | Got                                                     |
| --------------------------------------------------------- | --------------------------- | ------------------------------------------------------- |
| Duplicate-id asserts (3 ids used twice)                   | 6                           | 6                                                       |
| Broken references                                         | 2                           | 2                                                       |
| `report` for a section without heading                    | 1                           | 1                                                       |
| Over-long heading                                         | 1                           | 1                                                       |
| Phase `quick` runs only pattern `structure`               | 40 rule firings, 2 failures | 40, 2                                                   |
| Abstract pattern instantiated for `d:section` and `d:ref` | 2 messages                  | 2                                                       |
| Result locations                                          | XPath path + line/column    | e.g. `/d:doc/d:section[1]`, 3:3                         |
| XSLT-only functions (`key()`, `current()`)                | reported, not skipped       | 0 failures and two `XPATH_UNKNOWN_FUNCTION` diagnostics |

Source line, column and offset come for free from the XPath data model's spans, which route B (SVRL text) would need extra work to provide.

### Performance (uniqueness idiom `count(//d:*[@eId = $id]) = 1`, one run)

| Size                                      | Time   | Rule firings |
| ----------------------------------------- | ------ | ------------ |
| 200 sections (0.02 MB, about 1k elements) | 102 ms | 600          |
| 1000 sections (0.11 MB)                   | 2.2 s  | 3000         |
| 2000 sections (0.23 MB)                   | 9.5 s  | 6000         |

Time grows quadratically (4.4x for 2x the input): every firing re-walks the document. This idiom is common in real rule sets (unique `eId` / `id`), so route A is **not acceptable without an index**. A document of a few MB would take minutes. Not measured: how much a key-style hash index would recover (expected to make the idiom linear; this is an estimate, not a result). Route B was not measured; native-speed libxslt would be faster per step but the idiom is still quadratic unless `xsl:key` is used (an expectation, not a measurement).

## Decision (recommendation)

1. **Route A: own Schematron interpreter on the core XPath engine, as the default**, implemented in `@xmlens/core` (pure, DOM-free) with SVRL-compatible output plus source ranges, run in a Worker with the existing timeout/cancel pattern. Reasons: structured results with offsets, no XSLT dependency in the default build, no bundled third-party XSLT files, and it works in every browser (no JSPI floor).
2. **Evaluator changes required before it is useful (follow-up tasks, not done here):**
   a. **Variables:** an explicit `variables` option on `evaluateParsed` / `Evaluator` (a `Map<string, XValue>`), replacing the "not defined" throw. Roughly a dozen lines; needed for `let`. **Status:** Implemented in `DEV-0061` (`evaluateParsed` accepts `variables?: ReadonlyMap<string, XValue>`, `evaluateXPath` accepts scalar `options.variables`, and unbound/prefixed `$name` throws `XPATH_UNDEFINED_VARIABLE`; follow-ups `b` and `c` remain pending).
   b. **Key index:** support `xsl:key` + `key()` (Schematron schemas in the XSLT binding may declare `xsl:key`), and/or an internal optimization that turns `//X[@a = $v]` into a hash lookup built once per document. This is what removes the quadratic behavior above. Also `current()` (XSLT binding) is cheap to add (the rule context node during predicate evaluation). **Status:** Key lookup (`key()`) and lazy document hash indexing (`XPathEvalOptions.keys`, `evaluateParsed`, `createKeyIndex`) implemented in `DEV-0062` (restricted §5.2 pattern subset, unprefixed key names only); `current()` support (`evaluateParsed(..., currentNode?)`) and the core Schematron interpreter (`packages/core/src/schematron/`, supporting `<xsl:key>`, `current()`, `let`, `phase`, abstract patterns/`is-a`, rule `extends`, `diagnostics`) were implemented in `DEV-0063`. Automatic `//X[@a = $v]` rewrite and Worker/UI/SVRL export remain pending.
   c. **Rule-context matching** by real XSLT-pattern semantics instead of the `//ctx` approximation (patterns such as `/`, `@*`, `a//b[…]`, `text()` and `id()` need review). **Status:** `DEV-0063` validates `rule/@context` branches before execution (`/`, `/...`, `//...`, relative `child::`/`attribute::`/`@*`/`text()`/`comment()`/`node()`/`a//b[...]`, unions `|`, and predicates with variables) and explicitly reports unsupported pattern forms (`id()`, `key()`, non-child/non-attribute axes, `.`/`..`, parenthesized grouping, variable roots) with `SCHEMATRON_UNSUPPORTED_CONTEXT` instead of silent mis-matching; full arbitrary XSLT 1.0 pattern matching remains pending.
3. **Route B (skeleton + XSLT 1.0 engine) is not pursued now.** It would only be revisited for schemas the interpreter cannot run, and only after the skeleton files' license and provenance are verified from the upstream project (currently **unverified**, so nothing was downloaded or bundled).
4. **Route C stays an option for XPath 2.0/3.x schemas** via the SaxonJS plugin (`ADR-0002`), off by default; unsupported `queryBinding` values produce a clear diagnostic in the default build (the prototype already does this).
5. **Route D is not recommended:** two more runtime dependencies and a second XML data model for a package that has not been published since 2025-01.
6. **Scope for P1:** `queryBinding` absent / `xslt` / `xslt1` / `xpath` only, `sch:include` (via the `ResourceBundle`, extractor already knows it) and `xi:include` handled at bundle level, SVRL export and a grouped results view.

## Decisions needed from the maintainer

1. Approve route A as the Schematron direction for M3 (`Open decision #10`). Recommended: yes.
2. Approve the two engine follow-ups (variables, key index) as P1 tasks in `@xmlens/core`, to be done in a separate change set since the XPath panel work also touches the evaluator. Recommended: yes; do variables first (small), key index with the interpreter.
3. Provide or approve at least one redistributable real rule set (or user-supplied files) for the acceptance tests, since this spike used synthetic ones only.

## Consequences

- `docs/IMPLEMENTATION_PLAN.md` Open decision #10 gets a pointer to this ADR (status stays open until approved).
- The prototype stays under `spikes/schematron-s3/` as a reference and as the starting point for `packages/core/src/schematron/`; it is not part of `npm run check` and adds no dependency.
- Risks: the quadratic idiom above until the key index exists; XSLT-binding schemas that rely on `document()`, `key()`, `current()` or XSLT 2.0 syntax will report diagnostics instead of results; the context-match approximation may mis-select nodes for exotic patterns; the `let` patch was validated only on the synthetic fixtures.

## Alternatives considered

- **Skeleton route (B):** deferred, see decision 3 (license unverified, SVRL-only results, ranges need extra work, depends on `ADR-0019`'s JSPI floor).
- **SaxonJS-only:** violates the default-build rule of `ADR-0002`.
- **`node-schematron`:** see route D.
