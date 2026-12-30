# Changelog

This changelog separates **development changelog versions** (`DEV-NNNN`, monotonic 4-digit sequence assigned on every `main` sync/merge) from **product release versions** (`vX.Y.Z` Semantic Versioning, assigned only at official releases). Pull requests stage entries under `[Pending]` without assigning a `DEV` number; see [`AGENTS.md` §12](./AGENTS.md#12-changelog-policy) and [`docs/adr/0013-changelog-dev-versioning.md`](./docs/adr/0013-changelog-dev-versioning.md).
本ファイルは、開発変更履歴バージョン（`main` 同期・マージ毎に採番する単調増加の `DEV-NNNN`）と製品リリースバージョン（正式リリース時のみ付与するセマンティックバージョニング `vX.Y.Z`）を分離して管理します。PR は番号を採番せず `[Pending]` に追記します。運用規則の詳細は [`AGENTS.md` §12](./AGENTS.md#12-changelog-policy) および [`docs/adr/0013-changelog-dev-versioning.md`](./docs/adr/0013-changelog-dev-versioning.md) を参照してください。

## [Pending]

(none)

## [DEV-0094] - 2026-12-30

- **Sync:** PR #13 (merge)
- **Tool:** Claude Code
- **Refs:** packages/app/src/handoff/braceglassHandoff.ts, packages/app/src/handoff/braceglassHandoff.test.ts, packages/app/src/app/braceglassHandoff.ts, packages/app/src/app/workbenchDom.ts, packages/app/src/app/view.ts, packages/app/src/app/context.ts, packages/app/src/main.ts, tests/e2e/braceglassHandoff.spec.ts, docs/adr/0027-braceglass-handoff.md, docs/feature-matrix.md, README.md, README.ja.md, locales/en.json, locales/ja.json

### Added

- **Open in Braceglass (ADR-0027):** a toolbar button opens Braceglass, the sister JSON tool on the same site (`../Braceglass/#receive`), in a new tab and hands it the active editor text with `postMessage` following Braceglass's hand-off protocol version 1 (wait for `braceglass:ready` from that window and this origin, then post one `braceglass:open` message with the tab's file name or `untitled.xml`, `application/xml`, and the JsonML mapping). Messages from other origins or windows are ignored; nothing is stored, put in a URL, or sent over the network. The status bar reports sent, pop-up blocked, no answer after 30 seconds, or too large (over 128 Mi characters); huge read-only tabs disable the button. Protocol logic in `packages/app/src/handoff/braceglassHandoff.ts` with unit tests using a fake window; E2E in `tests/e2e/braceglassHandoff.spec.ts` with a stub receiver (en/ja, axe). New `toolbar.openInBraceglass*` and `handoff.status.*` keys (Japanese marked `needs-ja-review`).
- **Documentation:** `docs/adr/0027-braceglass-handoff.md`, `docs/feature-matrix.md`, `README.md`, `README.ja.md`.

## [DEV-0093] - 2026-12-12

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/core/src/xsdOverview.ts, packages/core/src/xsdLayers.ts, packages/app/src/app/schemaRef/overviewView.ts, packages/app/src/app/schemaRef/layersView.ts, packages/app/src/app/schemaRefDialog.ts, tests/e2e/schemaOverview.spec.ts, packages/core/src/xsdContentModel.ts, packages/viz/src/railroad.ts, packages/app/src/app/schemaRef/playView.ts, tests/e2e/schemaPlay.spec.ts, packages/core/src/xsdUsage.ts, packages/core/src/xsdDataTypes.ts, packages/app/src/app/schemaRef/usageView.ts, packages/app/src/app/schemaRef/typesView.ts, tests/e2e/schemaUsage.spec.ts, packages/core/src/xsdEdit.ts, docs/adr/0026-what-if-schema-edits.md, packages/app/src/app/schemaRef/sandboxView.ts, tests/e2e/schemaSandbox.spec.ts, packages/core/src/xsdDiagram.ts, packages/app/src/app/diagramDialog.ts, packages/app/src/app/explorerDialog.ts, packages/app/src/app/schemaRefDom.ts, packages/app/src/app/context.ts, tests/e2e/diagram.spec.ts, locales/en.json, locales/ja.json

### Added

- **Schema reference "Overview" tab (now the first tab the dialog opens on):** `buildXsdOverview` (`packages/core/src/xsdOverview.ts`) summarizes declaration counts (this file and with includes/imports), root candidates with the number and share of element names that can occur below each, a suggested design style (nested, global elements, global types, both, or mixed; `classifyDesignStyle` from the shares of global element declarations and named complex types with a 70% threshold, described as a way to read the schema, not a quality grade), element names per content kind, recursion, the top hubs, documentation coverage per declaration kind and per `xml:lang`, and counts of review candidates with links to the vocabulary and reachability tabs. Tests in `xsdLayers.test.ts` (synthetic schemas only).
- **Schema reference "Layers" tab:** `buildLayerMap` (`packages/core/src/xsdLayers.ts`) places every element name in a layer (root, recursive hierarchy, container, text block, inline text, value, marker) from its content kind (`elementContentKinds`: elements only, text and elements, value, empty, untyped; global, local, anonymous, and substitution-group members) and its position (recursion from strongly connected components of the element-name graph; a mixed element only inside mixed parents is inline). The rule of each layer is shown under it. Selecting a name marks its parents (dashed) and children (thick) in the other bands and shows them in a detail pane with links to "Where it can be written" and "Relations"; a filter narrows the bands; a matrix counts parent/child name pairs between layers; recursive groups are listed. Bands are buttons with accessible names, so the diagram is its own text alternative. E2E in `tests/e2e/schemaOverview.spec.ts` (en/ja, axe). New `ref.ov.*`, `ref.layer.*`, `ref.tab.overview`, and `ref.tab.layers` keys (Japanese marked `needs-ja-review`).
- **Schema reference "Try content" tab (content model playground):** `buildContentAutomaton` (`packages/core/src/xsdContentModel.ts`) compiles the effective content model of a global element, complex type, or local element (base models by extension first, group references, substitution groups without abstract heads, `xs:any`, `xs:all` as subsets) into a small automaton over element names; `checkSequence` runs a list of names and reports the first failure as not in the model, written more often than allowed, out of order (or another choice branch taken), or stopping too early, with what was allowed there; `serializeComposed` writes a composed tree as XML with required attributes and placeholder values. Occurrence bounds above 20, `xs:all` groups with more than 8 members, self-referencing groups, and very large models are approximated and the UI says so. The tab draws the declaration's own model as a railroad diagram (`layoutRailroad` in `packages/viz/src/railroad.ts`: sequences left to right, choice lanes, bypass for optional parts, loops labelled with their bounds) with the names that may come next highlighted, lists what may come next as buttons, keeps the children written so far (undo, clear), descends into a written child with a breadcrumb back, checks a typed sequence, and shows or opens the composed XML. Cards of elements and complex types have a "Try the content model" button. Tests in `xsdContentModel.test.ts` and `railroad.test.ts`; E2E in `tests/e2e/schemaPlay.spec.ts` (en/ja, axe). New `ref.play.*`, `ref.tab.play`, and `ref.card.play` keys (Japanese marked `needs-ja-review`).
- **Schema reference "In documents" tab:** `scanInstanceStructure` and `compareUsage` (`packages/core/src/xsdUsage.ts`) scan instance XML files (Project or local, in memory; well-formed only, node cap) for element-name frequency, document elements, and per parent/child pair the count, the number of parents containing the child, and the most occurrences within one parent, and set this against the schema: never used, never more than one although repetition is allowed, optional but always present, more than allowed, and not declared under that parent (parents with `xs:any` excepted). Declared bounds come from global element declarations. Unused and undeclared element names are listed; the pair table filters to findings and exports CSV/Markdown. The scan is shared with the Layers tab, whose buttons then show how often each name occurs and mark unused names. Tests in `xsdUsage.test.ts`.
- **Schema reference "Data types" tab:** `buildDataTypeMap` (`packages/core/src/xsdDataTypes.ts`) places named simple types under the built-in type they restrict (lists and unions apart) as a tree of derivations, with effective facets, use counts, and missing descriptions; `exampleForPattern` produces an example value for common XSD regular expressions (classes, escapes, `\p{..}` letters and digits, groups, alternatives, quantifiers; class subtraction is not attempted), checked against the patterns where JavaScript can express them and labelled "not checked" otherwise. Types with identical variety, base, and facets are grouped as possible duplicates, and attributes and elements typed by built-ins directly are tabulated. E2E for both tabs in `tests/e2e/schemaUsage.spec.ts` (en/ja, axe). New `ref.use.*`, `ref.types.*`, `ref.layer.notUsed`, `ref.layer.usedTimes`, `ref.tab.types`, and `ref.tab.usage` keys (Japanese marked `needs-ja-review`).
- **Schema reference "Try changes" tab (what-if sandbox, ADR-0026):** `packages/core/src/xsdEdit.ts` rewrites the schema source text (`renameDeclaration` with every QName reference in the document, `setOccurs`, `toggleCompositor`, `extractType` for an inline type; `listEditableParticles`), so comments and layout survive. The tab edits a working copy only (undo, back to the original, open in a new tab), shows the declaration-level difference from the original (`diffXsdVersions`) and the declarations affected through the original graph (`impactOf`), and on request runs the XSD worker to tell whether the copy compiles and which documents scanned in "In documents" would stop or start being valid. Only the active document is edited. Tests in `xsdEdit.test.ts` and `tests/e2e/schemaSandbox.spec.ts` (en/ja, axe). New `ref.sb.*` and `ref.tab.sandbox` keys (Japanese marked `needs-ja-review`).

### Changed

- **Schema reference tabs grouped:** the tabs are shown in three visually labelled groups (Understand, Inspect, Compare and try; `SCHEMA_REF_TAB_GROUPS` in `schemaRefDom.ts`); every tab is kept, the arrow-key order follows the groups, and the labels are `aria-hidden` (new `ref.tabGroup.*` keys).
- **Shared schema focus:** the global element last chosen as the root in the XSD diagram or the schema explorer, or opened as a card in the schema reference, is kept in `AppState.schemaFocus`; the other two views start from it when the schema has that element (falling back to the first global element).
- **XSD diagram attribute folding:** `buildXsdDiagram` gained `collapseAttributes` (one `@×N` box per element listing the attribute names, `!` for required, including extension bases, attribute groups, and `@*` for `xs:anyAttribute`); the Diagrams dialog has a checkbox for it (new `diagram.collapseAttributes` key). Tests in `xsdDiagram.test.ts` and `tests/e2e/diagram.spec.ts`.
- **Schema reference:** opens on the Overview tab instead of the first declaration card; `tests/e2e/schemaRef.spec.ts` now selects the Cards tab before using it.
- **Documentation:** `docs/feature-matrix.md`, `README.md`, and `README.ja.md`.

## [DEV-0092] - 2026-12-06

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/core/src/xsdReview.ts, packages/core/src/xsdVersionDiff.ts, packages/core/src/xsdReach.ts, packages/app/src/app/schemaRef/reachView.ts, packages/app/src/app/schemaRef/reviewSection.ts, packages/app/src/app/schemaRef/versionsView.ts, locales/en.json, locales/ja.json, docs/feature-matrix.md

### Added

- **Schema review, stage A (same namespace, annotation checks):** `reviewAnnotations` flags `@x` attributes named in a global declaration's description that the declaration does not have (inherited and grouped attributes count), required/optional wording that contradicts `use`, and structured `<name>` annotations that differ from `@name` (new "Attributes and structured names in descriptions" table in the Consistency checks section). `diffXsdVersions` reports `sameNamespace`, and the Versions tab warns that instances cannot tell two schemas with one target namespace apart and when a `fixed` version number disagrees with the namespace version. Tests in `xsdReview.test.ts` and `xsdVersionDiff.test.ts` (synthetic schemas only). New `ref.review.ann.*` and `ref.ver.*` keys (Japanese marked `needs-ja-review`).
- **Schema review, stage B (reachability):** new "Reachability" tab in the schema reference with `packages/core/src/xsdReach.ts` (`analyzeReachability`, `suggestRootElements`): declarations not reached from the named root elements (nothing refers to them, or only unreachable declarations do) and types that no declaration uses as its type, with the referencing declarations as evidence. Tests in `xsdReach.test.ts`, `tests/e2e/schemaReach.spec.ts` (en/ja, axe). New `ref.reach.*` keys (Japanese marked `needs-ja-review`).
- **Schema review, stage D (extension points):** new "Extension points" tab (`packages/core/src/xsdExtension.ts`, `schemaRef/extensionView.ts`): `xs:any` with namespace and `processContents`, `xs:anyAttribute`, untyped content, and generic named child elements per declaration, a comparison with a Project or local schema showing closed and added paths, the declarations affected by a selected one, and CSV/Markdown export (new `packages/core/src/tableExport.ts`). `buildXsdIndex` now records `processContents` and `XsdDecl.wildcardChildren`. Tests in `xsdExtension.test.ts`, `tableExport.test.ts`, `tests/e2e/schemaExtension.spec.ts`. New `ref.ext.*` keys (Japanese marked `needs-ja-review`).
- **Schema review, stage C (conformance table):** new "Conformance table" tab (`packages/core/src/xsdProfile.ts`, `schemaRef/profileView.ts`): the active schema beside any number of Project or local schemas, per element name and per complex type, showing what a column allows beyond the reference, what it forbids, occurrence and order differences, added wildcards, derivation as written, and element names whose type differs; CSV/Markdown export. Tests in `xsdProfile.test.ts` (synthetic restricting, relaxing, and type-replacing profiles) and `tests/e2e/schemaProfile.spec.ts`. New `ref.prof.*` keys (Japanese marked `needs-ja-review`).
- **Schema review, stage F (vocabularies):** new "Vocabularies" tab (`packages/core/src/xsdVocabulary.ts`, `schemaRef/valuesView.ts`): enumeration value tables (including imported documents), a scan of instance XML files (Project or local, in memory) giving use counts, listed-but-unused and used-but-unlisted values, unresolved includes/imports of the Project schema, and CSV/Markdown export. `projectSchemaTexts.ts` gained `listProjectInstancePaths`, `loadProjectFileText`, and `loadUnresolvedSchemaRefs`. Tests in `xsdVocabulary.test.ts` and `tests/e2e/schemaValues.spec.ts`. New `ref.val.*` keys (Japanese marked `needs-ja-review`).
- **Schema review, stage E (validation matrix):** new "Validation matrix" tab (`packages/core/src/validationMatrix.ts`, `packages/app/src/xsd/validationMatrix.ts`, `schemaRef/matrixView.ts`): the same instance documents validated against 2 to 6 schemas (Project or local files, up to 100 instances) through the existing XSD worker, with per-run timeout and cancel, a table of valid/invalid/error per cell with a result column (valid everywhere, valid nowhere, differs between schemas), and CSV/Markdown export. No manifest change; selections live on the screen only. Tests in `validationMatrix.test.ts` and `tests/e2e/schemaMatrix.spec.ts`. New `ref.mat.*` keys (Japanese marked `needs-ja-review`).

## [DEV-0091] - 2026-12-06

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/core/src/xsdReview.ts, packages/core/src/xsdObservations.ts, packages/app/src/app/schemaRef/reviewSection.ts, packages/app/src/app/schemaRef/vocabularyView.ts, tests/e2e/schemaReview.spec.ts, locales/en.json, locales/ja.json

### Added

- **Schema reference "Consistency checks" (vocabulary tab):** candidates for a human reviewer, deterministic and never verdicts, each row showing the two strings compared and a link that moves the editor caret to the source line. (A) Description versus name: a description that opens with "The element X", "This attribute X", and similar (patterns in the constant `DESCRIPTION_SUBJECT_PATTERNS`) is compared with `@name` for elements, complex/simple types, groups, attribute groups, and attributes, including local declarations; differences are classed as letter case, singular/plural, missing, extra, or swapped letter, small edit distance, another declaration's name, or unrelated, with high/medium/low confidence, and two declarations whose descriptions name each other are reported once as a swap. (B) Four independently switchable weak-point checks: named `*Ref`/`*URI` types that restrict `xs:anyURI` without facets; `key`/`keyref`/`unique` counts, listing reference-typed attributes when there is no `keyref`; `fixed` version numbers that differ numerically from the target namespace's trailing version; and single-occurrence elements inside an `xs:choice maxOccurs="unbounded"` with the enclosing declaration. Core: `prepareXsdReview`, `reviewDescriptions`, `reviewWeaknesses`, `namespaceVersion`, `sameVersion` (DOM-free; result caps). Tests: `xsdReview.test.ts` (synthetic schemas only; no third-party schema is bundled) and `tests/e2e/schemaReview.spec.ts` (en/ja, axe). New `ref.review.*` locale keys (Japanese marked `needs-ja-review`).
- **Character-level name differences:** case variants and similar element names in the observations now show the differing characters, for example `h[C|c]ontainer` (`diffNames`, `formatNameDiff`; new key `ref.obs.diffHint`).

### Changed

- **Documentation:** `docs/feature-matrix.md`, `README.md`, and `README.ja.md`.

## [DEV-0090] - 2026-12-06

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/core/src/xsdRelations.ts, packages/viz/src/diagramLayout.ts, packages/app/src/app/schemaRef/relationsView.ts, packages/core/src/xsdDiagram.ts, tests/e2e/schemaRelations.spec.ts, locales/en.json, locales/ja.json

### Added

- **Schema reference "Relations" tab:** shows how declarations and element names connect. (1) A neighborhood diagram with parents on the left and children on the right, edge kinds (contains/typed by, group reference, extension/restriction, substitution group, attributes, union/list members) switchable (the first three are on by default), 1 to 3 steps, keyboard-operable (Enter recentres), SVG export, and a table alternative. (2) Every path from the top of the schema to the selected item, naming the groups and types on the way. (3) The declarations that depend on the selected one (change impact), also for all declarations changed in the Versions tab. (4) A hub map: declarations ranked by how many others depend on them, with a matrix between the top hubs. Two graphs are available: structure (declarations) and elements (effective parent/child by name). "Show relations" buttons were added to declaration cards and the "Where it can be written" tab.
- **Core (`packages/core/src/xsdRelations.ts`):** pure functions `buildDeclGraph`, `buildNameGraph`, `neighborhood`, `ancestorPaths`, `impactOf`, `hubRows`, `relationMatrix` with node, depth, and step limits (limits are reported, never silent). Tests in `xsdRelations.test.ts`.
- **Viz (`layoutColumns` in `packages/viz/src/diagramLayout.ts`):** column layout for neighborhood diagrams.
- **E2E (`tests/e2e/schemaRelations.spec.ts`):** neighborhood, keyboard recentring, paths, impact, hub map, with axe checks in English and Japanese.

### Fixed

- **Relations diagram accessibility:** each node is a button named by `aria-label` that starts with its visible text (the first version relied on an SVG `<title>`, which WebKit's accessibility tree did not accept as a name; axe `aria-command-name` failed in CI).

### Changed

- **XSD diagram (`buildXsdDiagram` option `collapseRepeats`, used by the Diagrams dialog):** a referenced global element or named type that was already drawn is not expanded again; later uses become childless "repeat" boxes. On a large real schema (341 global elements) the diagram now reaches 212 distinct elements before the box limit instead of 56. The truncation notice now points to the Relations tab. The schema explorer is unchanged (it still expands every use).
- **Documentation:** `docs/feature-matrix.md`, `README.md`, and `README.ja.md`.

## [DEV-0089] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** docs/security-review-v1.md, docs/adr/0017-large-document-tiers.md

### Changed

- **Security review (`docs/security-review-v1.md`):** re-verified on `main` at `DEV-0088`: CSP (`'wasm-unsafe-eval'` only), XSLT `document()`/include isolation to the `ResourceBundle` (probe with `http://`, `file://`, and absolute paths made no outside requests), XSLT recursion and 30 s timeout behavior, ZIP limits, worker timeouts, and `npm audit`. The vulnerability-contact open item is closed (GitHub Private Vulnerability Reporting).
- **Performance (`docs/adr/0017-large-document-tiers.md`):** added browser measurements for 1, 5, and 19 MiB documents (open time, main-thread long tasks, typing latency), the first-load size (about 316 KB gzipped), and the known main-thread cost near the 20 MiB edge. These replace the earlier `unverified` browser-side timings.

## [DEV-0088] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/core/src/xsdVersionDiff.ts, packages/app/src/app/schemaRef/versionsView.ts, packages/app/src/app/schemaRefDialog.ts, packages/app/src/xsd/projectSchemaTexts.ts, tests/e2e/schemaRef.spec.ts, locales/en.json, locales/ja.json, docs/feature-matrix.md

### Added

- **Schema version comparison:** new "Versions" tab in the schema reference compares an earlier version of the schema (a Project `.xsd` with its include/import closure, or a file plus optional included files from disk) with the schema in the active tab, declaration by declaration: added, removed, and changed declarations, with description, type, base type, content model, abstract/nillable/substitution/default/fixed, children, attributes, and restriction changes, plus a target-namespace change notice. Whitespace-only description edits are ignored; renames appear as a removal plus an addition. Core: `diffXsdVersions` (DOM-free, unit-tested). New `ref.ver.*` and `ref.tab.versions` locale keys (Japanese marked `needs-ja-review`).

### Changed

- **Documentation:** `docs/feature-matrix.md`, `README.md`, and `README.ja.md` now state that the XSD diagram and dependency graph expand the include/import closure of Project-bound schemas (implemented earlier and covered by `tests/e2e/diagram.spec.ts`; the matrix still said "no cross-file expansion yet").

## [DEV-0087] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** docs/feature-matrix.md, docs/IMPLEMENTATION_PLAN.md, docs/i18n-guide.md, locales/en.json, locales/ja.json, README.ja.md, SECURITY.ja.md, tests/e2e/a11yThemes.spec.ts, CHANGELOG.md

### Added

- **E2E (`tests/e2e/a11yThemes.spec.ts`):** axe WCAG 2.2 AA audit of the side panes, the Project pane, and all eleven toolbar dialogs (XSD, DTD, Schematron, XSLT, diagrams, compare, Project search, schema explorer, schema reference, About, Save) under the Dark and High contrast themes in `en` and `ja` (previously only the main page and the search panel were audited outside Light). Passes in Chromium; Firefox is skipped for axe as elsewhere (ADR-0006); WebKit runs in CI.

### Changed

- **Deferred scope recorded (maintainer decision, 2026-12-05):** `docs/feature-matrix.md` (new **Deferred / 見送り** status) and `docs/IMPLEMENTATION_PLAN.md` (§8 After v1.0) mark as not planned: SaxonJS plugin (XSLT 2.0/3.0), XSLT trace panel and XQuery, RELAX NG, Grid mode, refactoring actions, LegalRuleML graph, XSD documentation generator, schema-to-prompt helper, and CSV/CSAF items. The "Saved validation scenarios" and "Saved transformation scenarios" rows now say Implemented (they shipped in earlier entries; the rows were stale), with further scenario work deferred.
- **Japanese review (`locales/ja.json`, `README.ja.md`, `SECURITY.ja.md`, `docs/i18n-guide.md`):** unified style: 「検証」 spaced from Latin names (`XSD 検証`, `DTD 検証`, `Schematron 検証`, `XSLT 変換`), long-vowel katakana (ブラウザー, エディター), 「実体」 for XML entities, 「接頭辞」 for namespace prefixes, 「文字コード」 instead of 「エンコーディング」, full-width 「（）」 and 「？」 in Japanese sentences. The glossary records these conventions; Format = 「フォーマット」 was already applied in `ja.json`, and no 「整形」 remains outside 「整形式」. The `needs-ja-review` note was removed from `SECURITY.ja.md`.
- **Schematron dialog note (`schematron.dialog.limitNote`, en and ja):** was stale; it said `<sch:include>` is not resolved, but includes are expanded from the selected files or the Project (DEV-0068).

## [DEV-0086] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/core/src/xsdCompare.ts, packages/core/src/xsdReferenceExport.ts, packages/app/src/app/schemaRef/compareView.ts, packages/app/src/app/schemaRef/env.ts, packages/app/src/app/schemaRefDialog.ts, packages/app/src/app/schemaRefDom.ts, tests/e2e/schemaRef.spec.ts, locales/en.json, locales/ja.json, docs/feature-matrix.md

### Added

- **Schema reference export:** "Export reference (Markdown/HTML)" buttons write the whole schema's reference (one section per declaration with description, content model, children, attributes, facets, "used by", derived types). The HTML is a single self-contained, escaped page with no script. Core: `renderReferenceMarkdown`, `renderReferenceHtml`.
- **Schema reference compare tab:** side-by-side comparison of two declarations (effective children, attributes, restrictions; same/differs/only in A/only in B) and a list of unrelated complex types with a similar shape (`compareXsdDecls`, `findSimilarDecls`, Jaccard over child and attribute names). A "Compare with another…" button on each card opens it.
- **Project-saved review notes:** when the schema tab is bound to the current Project, notes are saved to `<schema path>.notes.json` beside the schema (travels with ZIP/folder export; `xmlens.project.json` is unchanged). Other tabs keep using browser local storage; the notes tab shows where they are saved. New `ref.compare.*`, `ref.export.*`, and `ref.notes.location*` locale keys (Japanese marked `needs-ja-review`).

### Changed

- **Documentation:** `docs/feature-matrix.md`, `README.md`, and `README.ja.md` updated.

## [DEV-0085] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/core/src/xsdIndex.ts, packages/core/src/xsdSample.ts, packages/core/src/xsdObservations.ts, packages/core/src/xsdNotes.ts, packages/core/src/xsdSchemaDom.ts, packages/app/src/app/schemaRefDialog.ts, packages/app/src/app/schemaRefDom.ts, packages/app/src/app/schemaRef/, packages/app/src/app/resultTab.ts, tests/e2e/schemaRef.spec.ts, locales/en.json, locales/ja.json, docs/feature-matrix.md

### Added

- **Schema reference:** toolbar "Schema reference…" dialog that reads any XSD 1.0 declaration by declaration, in six tabs: reference **cards** (full descriptions, content model expression, effective children and attributes with origin, facets, derivation, "used by", source line, back/forward), **where it can be written** (children, parents, attributes, example paths per element name), **types and groups** (derivation trees, group usage), **attributes and vocabulary** (attribute × element table, name words, neutral observations), **sample** (minimal example instance, copy or open in a new tab), and **review notes** (mark and memo per declaration, kept in browser local storage per target namespace, Markdown/CSV/JSON export, JSON import). Pure DOM-free helpers in `@xmlens/core`: `buildXsdIndex`, `renderXsdModel`, `groupNamesByWord`, `generateXsdSample`, `findXsdObservations`, and the notes model (`parseNoteSet`, `notesToMarkdown`, `notesToCsv`, ...), with unit tests; `tests/e2e/schemaRef.spec.ts` (`en`/`ja`, axe). New `toolbar.schemaRef` and `ref.*` locale keys (Japanese marked `needs-ja-review`).

### Changed

- **Refactor:** shared XSD DOM helpers moved to `packages/core/src/xsdSchemaDom.ts`; opening generated text in a new tab moved to `packages/app/src/app/resultTab.ts` (used by the XSLT result and the sample).
- **Documentation:** `docs/feature-matrix.md`, `README.md`, and `README.ja.md` mention the schema reference.

## [DEV-0084] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/core/src/xsdExplorer.ts, packages/core/src/xsdDiagram.ts, packages/app/src/app/explorerDialog.ts, packages/app/src/app/explorerDialogDom.ts, packages/app/src/xsd/projectSchemaTexts.ts, tests/e2e/schemaExplorer.spec.ts, locales/en.json, locales/ja.json, docs/feature-matrix.md

### Added

- **Schema explorer (read-only):** toolbar "Schema explorer…" dialog that reads the active XSD as an expandable tree table (ARIA treegrid) with name, type, cardinality, constraints, and description columns, a detail pane (path, built-in base type, restriction facets, default/fixed/nillable, full multi-language `xs:documentation`, type documentation, source line), search across names/types/constraints/descriptions, an "only without description" filter, focus on one subtree, "other places with the same type or name" lookup, and jump to the declaration in the editor. Pure helpers in `@xmlens/core` (`xsdExplorer.ts`: `buildExplorerRows`, `filterVisibleIds`, `findUsages`, `formatXsdPath`, `summarizeFacets`, and related) with unit tests; `tests/e2e/schemaExplorer.spec.ts` (`en`/`ja`, axe). New `toolbar.explorer` and `explorer.*` locale keys (Japanese marked `needs-ja-review`).
- **Core:** `buildXsdDiagram` nodes now optionally carry `fullDocumentation`, `typeDocumentation`, `offset`/`line` (main document only), `baseType`, `facets`, `defaultValue`, `fixedValue`, and `nillable`; attributes now carry `documentation`. The diagram output is unchanged.

### Changed

- **Refactor:** the include/import closure loader of the diagram dialog moved to `packages/app/src/xsd/projectSchemaTexts.ts` so both dialogs share it.
- **Documentation:** `docs/feature-matrix.md`, `README.md`, and `README.ja.md` mention the schema explorer.

## [DEV-0083] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** SECURITY.md, SECURITY.ja.md

### Changed

- **Vulnerability reporting contact:** `SECURITY.md` now names GitHub Private Vulnerability Reporting (confirmed enabled by the maintainer) as the reporting channel, with the advisory link and no e-mail address.

### Added

- **`SECURITY.ja.md`:** Japanese translation of the security policy (`needs-ja-review`).

## [DEV-0082] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/workers/src/xpath31Engine.ts, packages/workers/src/xpath31Worker.ts, packages/workers/src/xpath31Client.ts, packages/workers/src/xpath31Protocol.ts, packages/core/src/xpath/evaluateXPath.ts, packages/app/src/app/bindXPath.ts, packages/app/src/app/xpathPanelDom.ts, tests/e2e/xpath31.spec.ts, docs/adr/0025-xpath-31-fontoxpath.md, locales/en.json, locales/ja.json, THIRD_PARTY_NOTICES.md

### Added

- **XPath 3.1 (`ADR-0025`):** `fontoxpath` 3.34.0 (MIT, exact version, `packages/workers` only; transitive `prsc` and `xspattern` are MIT) evaluates XPath 3.1 through `evaluateXPath31`, which wraps the XMLens `XNode` tree in DOM-shaped adapter nodes and an `IDomFacade` (no DOM). Results map back to `XNode`s, so source spans, previews, and paths match the 1.0 engine. It runs in its own short-lived `xpath31Worker` (10 s timeout, terminated per call) and is loaded only when selected. The XPath panel gained an XPath version selector (1.0 default); sequences, maps, and arrays are listed, node results navigate to the source, and engine errors map to localized messages with the W3C code in the detail area. New `xpath.*` locale keys (en/ja, Japanese marked `needs-ja-review`).
- **Core helpers:** `prepareXPathDocument` and `toXPathResultNodes` (shared by both engines), types `XPath31EvalResult`, `XPathSequenceItem`, `XPathSequenceResult`, and error code `XPATH_EVAL`.
- **Tests:** `packages/workers/src/xpath31Engine.test.ts` (1.0/3.1 parity on path expressions including source offsets, 3.1 features, namespaces, errors) and `tests/e2e/xpath31.spec.ts` (`en`/`ja`, axe).

### Changed

- **XPath panel labels:** `xpath.expressionLabel` and `xpath.error.XPATH_UNKNOWN_FUNCTION` no longer say "1.0" because the panel now serves both versions.
- **Dependencies:** `THIRD_PARTY_NOTICES.md` regenerated for the three new runtime packages.
- **Documentation:** `docs/feature-matrix.md` row updated.

## [DEV-0081] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** package.json, package-lock.json, scripts/license-exceptions.json

### Changed

- **Vite 8 (Dependabot #5):** `vite` moved to `^8.4.1` (Rolldown-based). Local `npm run check`, `npm run build` and all 94 Chromium e2e tests pass, including the offline service worker and CSP build tests.

### Security

- **License exception (maintainer-approved):** `lightningcss` and its platform binary packages (MPL-2.0, `~1.33.0`) are build-time devDependencies pulled in by vite 8 and are listed in `scripts/license-exceptions.json`; unmodified and never bundled into `dist/` as code.

## [DEV-0080] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/project/src/search.ts, packages/app/src/project/projectText.ts, packages/app/src/app/projectSearch.ts, packages/app/src/app/projectSearchDom.ts, tests/e2e/projectSearch.spec.ts, locales/en.json, locales/ja.json

### Added

- **Project-wide search and replace (P1):** toolbar "Project search..." dialog searches every text file of the current Project for literal text (match case and whole word options), lists matches per file with line and column, opens a match in the editor with the occurrence selected, and replaces in the files that stay checked. Pure `searchText`/`replaceText` in `@xmlens/project` (DOM-free); UTF-8 decode/encode in the app (`projectText.ts`).
- **Safety choices:** matching is literal, with no regular expressions, so an untrusted pattern cannot stall the main thread. Only UTF-8 files are searched and rewritten (a UTF-8 BOM is preserved); UTF-16, invalid UTF-8, NUL-containing, over-8-MiB files and XML declarations naming another encoding are skipped and counted. `xmlens.project.json` is never searched. Replacement writes use the version seen at search time (`ifVersion`), so files changed since the search are left untouched and reported. Matches stop at 2000.
- **Tests:** `packages/project/src/search.test.ts`, `packages/app/src/project/projectText.test.ts`, `tests/e2e/projectSearch.spec.ts` (no Project, filters, selective replace, open match, axe; `en`/`ja`). Japanese wording is marked `needs-ja-review`.

### Changed

- **Documentation (`docs/feature-matrix.md`):** cross-file search/replace row updated (regular expressions remain out).

## [DEV-0079] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/app/src/projectStorage/fsaFs.ts, packages/app/src/projectStorage/indexedDbFs.ts, packages/app/src/app/bindExplorer.ts, tests/e2e/folder.spec.ts, docs/adr/0024-file-system-access-folder-projects.md, locales/en.json, locales/ja.json, docs/feature-matrix.md

### Added

- **File System Access folder Projects (`ADR-0024`):** Project Explorer gained **Open folder (live)...** (shown only where `showDirectoryPicker` exists, Chromium) and **Reconnect folder**. `FsaFs` implements `ProjectFileSystem` over a directory handle (path normalization, ignored folders, depth/file caps, `lastModified-size` version tokens for `ifVersion`), so XSD/Schematron/XSLT scenarios and Save-back work on disk files unchanged. The handle is stored in IndexedDB (database version 2, new `handles` store; `ProjectInfo.storage = 'fsa'`). Opening a folder writes nothing; removing a folder Project only forgets the handle; removing a file asks for an explicit on-disk confirmation. New `explorer.*` locale keys (en/ja, Japanese marked `needs-ja-review`).
- **Tests:** `packages/app/src/projectStorage/fsaFs.test.ts` (in-memory fake handle: round trip, recursion, ignored folders, not-found, bad paths, version conflicts) and `tests/e2e/folder.spec.ts` (Chromium only; OPFS directory stubbed as the picker result: open, write-through verified on the folder, restore after reload; axe; `en`/`ja`).

## [DEV-0078] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** package.json, package-lock.json, packages/app/src/css.d.ts, packages/app/src/xpath/namespaceBindings.ts, AGENTS.md

### Changed

- **TypeScript 7 (Dependabot #4):** `tsc` now comes from `@typescript/native` (`typescript@^7.0.2`); the `typescript` package is aliased to `@typescript/typescript6` because `typescript-eslint` 8.74 supports only the TS 6 API (see the TypeScript 7 side-by-side guidance). Fixes needed by TS 7: `declare module '*.css'` (`packages/app/src/css.d.ts`, `spikes/codemirror/css.d.ts`) for side-effect imports, and the NCName regex in `namespaceBindings.ts` rewritten with `\u` escapes (same character ranges). `npm run check` and build pass; revisit the alias once typescript-eslint supports TS 7.
- **Documentation (`AGENTS.md`):** typecheck note updated.

## [DEV-0077] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/core/src/xsdCompletion.ts, packages/app/src/editor/xmlEditorCore.ts, packages/app/src/editor/xmlEditor.ts, packages/app/src/app/xsdValidation.ts, packages/app/src/app/xsdDialogDom.ts, tests/e2e/xsdCompletion.spec.ts, locales/en.json, locales/ja.json

### Added

- **Schema-driven completion (M5 P1):** the XSD dialog has "Suggest from this schema" / "Turn off suggestions" buttons. `buildXsdCompletionSchema` (`@xmlens/core`, DOM-free) flattens an XSD 1.0 closure (named types, groups, attribute groups, extension bases, element refs, enumerations, `xs:boolean`) into per-element children and attributes; the editor feeds it to `@codemirror/lang-xml` through a language compartment and `@codemirror/autocomplete`. Suggestions are opt-in per tab, so default typing is unchanged. Names are matched by local name (namespaces ignored), and content-model order and cardinality are not enforced; both are stated in the dialog.
- **Dependency:** `@codemirror/autocomplete` added to `packages/app` (MIT; already in the lockfile transitively as a `@codemirror/lang-xml` dependency).
- **Tests:** `packages/core/src/xsdCompletion.test.ts` and `tests/e2e/xsdCompletion.spec.ts` (element, attribute, and enumerated value suggestions, axe; `en`/`ja`). Japanese wording is marked `needs-ja-review`.

### Changed

- `runXsdValidation` schema selection was extracted into a shared `resolveBuild` helper (behavior unchanged).

## [DEV-0076] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** profiles/, packages/project/src/profile.ts, packages/app/src/profiles/registry.ts, packages/app/src/app/bindExplorer.ts, tests/e2e/profiles.spec.ts, docs/adr/0023-profile-pack-bundling-policy.md, locales/en.json, locales/ja.json

### Added

- **Profile Packs (`ADR-0023`):** `profiles/akn`, `profiles/legalruleml`, `profiles/cvrf`, `profiles/xliff` (1.2 and 2.x rules), and `profiles/generic`, each with `profile.json`, XMLens-authored Schematron convenience rules, synthetic sample documents, and a `PROVENANCE.md` stating that no third-party file is bundled. Namespaces were taken from the public OASIS namespace documents (CVRF 1.2, LegalRuleML 1.0).
- **Manifest model (`packages/project/src/profile.ts`):** `parseProfileManifest`, `detectProfiles`, `profileProjectFolder` (pure, DOM-free, with tests).
- **Project Explorer "Add profile pack":** a pack is loaded lazily from the app's own bundle (`packages/app/src/profiles/registry.ts`, Vite `import.meta.glob` with `?raw`) and copied into the Project under `profiles/<id>/`; the status message names the official schema file the user must add themselves. New `explorer.*` and `profile.schemaNote.*` locale keys (en/ja, Japanese marked `needs-ja-review`).
- **Tests:** `packages/project/src/profile.test.ts`, `packages/app/src/profiles/registry.test.ts` (manifests, provenance statement, well-formed samples, Schematron parse, samples satisfy their rules, rules report realistic mistakes), and `tests/e2e/profiles.spec.ts` (`en`/`ja`, axe).
- **Documentation:** `docs/adr/0023-profile-pack-bundling-policy.md` records the maintainer's decision (user-supplied schemas by default; bundle a file only after its license is verified); `docs/feature-matrix.md` and open decision #6 in `docs/IMPLEMENTATION_PLAN.md` updated.

## [DEV-0075] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/project/src/zip.ts, packages/workers/src/zipWorker.ts, packages/workers/src/zipClient.ts, packages/workers/src/zipProtocol.ts, packages/app/src/app/bindExplorer.ts, tests/e2e/zip.spec.ts, docs/adr/0022-zip-import-export.md, locales/en.json, locales/ja.json

### Added

- **ZIP import/export for Projects (`ADR-0022`):** Project Explorer gained **Import ZIP...** and **Export ZIP** buttons. `readZip`/`writeZip` in `@xmlens/project` wrap `fflate` (MIT, exact version) with XMLens-side hardening: entry-count cap, declared and actual size caps, compression-ratio check, Zip64/encrypted/duplicate/unsupported-entry rejection, own CRC-32 verification, and a lenient UTF-8 name decoder (the package stays DOM-free). Extraction and export run in a short-lived `zipWorker` (60 s timeout, terminated per call). Extracted names go through the existing import planner (NFC, zip-slip rejection, ignored folders, import caps, case-collision warning). Export is deterministic and includes `xmlens.project.json`. New `explorer.*` locale keys (en/ja, Japanese marked `needs-ja-review`).
- **Tests:** `packages/project/src/zip.test.ts` (round trip, determinism, limits, zip bomb, forged size header, CRC corruption, hostile names) and `tests/e2e/zip.spec.ts` (import, hostile path skipped, export bytes identical, non-ZIP and empty archive messages, axe; `en`/`ja`).

### Changed

- **Import feedback:** importing an archive or file list with nothing importable now reports `explorer.status.importNothing` instead of leaving the previous status.
- **Documentation:** `docs/feature-matrix.md` and `docs/IMPLEMENTATION_PLAN.md` open decision #12 record the maintainer's decision to adopt `fflate`.

## [DEV-0074] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/app/src/repair/repairReport.ts, packages/app/src/app/bindRepairReport.ts, packages/app/src/app/workbenchDom.ts, packages/app/src/app/view.ts, tests/e2e/repair-report.spec.ts, locales/en.json, locales/ja.json, docs/feature-matrix.md

### Added

- **LLM-output repair report (M3 P1):** Diagnostics panel buttons "Copy repair report" and "Save repair report" (`repair-report.txt`) producing a plain-text report of errors and warnings from well-formedness, DTD, XSD, and Schematron, grouped by source with line/column, XPath (when known), localized message, raw engine detail, and a closing repair instruction. The controls are hidden when there is nothing to repair. Pure builder `buildRepairReport` with unit tests; e2e in `tests/e2e/repair-report.spec.ts` (`en`/`ja`, axe, clipboard check in Chromium).
- **Localization:** `repair.*` keys (Japanese wording flagged `needs-ja-review`).

### Changed

- **Documentation (`docs/feature-matrix.md`):** LLM-output validator row marked implemented.

## [DEV-0073] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/workers/src/handler.ts, packages/workers/src/workers.test.ts, tests/e2e/large-files.spec.ts, docs/adr/0017-large-document-tiers.md

### Changed

- **Streaming statistics (`computeXmlStatsFromBytes`):** the `500,000`-element cap no longer applies by default (callers can still pass `maxElements`), so Huge files report complete statistics; whole-string statistics, outline, and treemap keep the cap. Test added in `workers.test.ts`.
- **E2E (`tests/e2e/large-files.spec.ts`):** M2 acceptance check for outline tree <-> editor caret sync on a ~5.5 MiB document (`en`/`ja`).
- **Documentation (`docs/adr/0017-large-document-tiers.md`):** recorded the maintainer's approval of lifting the cap for streaming only and of keeping Huge files without a text preview.

## [DEV-0072] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/app/src/app/diffDialog.ts, packages/app/src/app/diffDialogDom.ts, packages/app/src/diff/diffSummary.ts, tests/e2e/diff.spec.ts, locales/en.json, locales/ja.json, docs/feature-matrix.md

### Added

- **Compare dialog sources and view:** the right-hand document can now be another open tab, a Project file, or a file picked from disk (decoded with the shared encoding detection; 5 MB cap), and the result can be shown as the list of differences or side by side (two line columns with lines touched by a difference marked, first 2,000 lines per side; `buildLineView`). The list view stays the keyboard/screen-reader path and the only one that jumps into the editor. `diff.source.*`, `diff.view.*`, `diff.side.*` strings in en/ja (`needs-ja-review`).

## [DEV-0071] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/core/src/xsdDiagram.ts, packages/viz/src/diagramLayout.ts, packages/viz/src/diagramSvg.ts, packages/app/src/app/diagramDialog.ts, packages/app/src/app/diagramDialogDom.ts, packages/core/src/referenceGraph.ts, vite.config.ts, packages/app/src/registerOffline.ts, docs/adr/0021-offline-support-service-worker.md, tests/e2e/diagram.spec.ts, locales/en.json, locales/ja.json, docs/feature-matrix.md

### Added

- **XSD structure diagram model (`buildXsdDiagram`, `describeXsdDiagram` in `@xmlens/core`):** pure, DOM-free read-only diagram of one global element's content model from a single XSD 1.0 document: inline and named complex types, `sequence`/`choice`/`all` with cardinalities, element refs, groups, attribute groups, `extension` bases expanded in place, attributes with `use`, wildcards, and `xs:documentation` excerpts. Recursion stops at a `recursive` box, types from other namespaces/files appear as `external`, and box/depth/node limits set `truncated` instead of failing. No imports are fetched.
- **Diagram layout and SVG (`packages/viz/src/diagramLayout.ts`, `diagramSvg.ts`):** iterative left-to-right tree layout, longest-path layered graph layout (cycle-safe), and a standalone SVG serializer (escaped text, no inline styles or scripts).
- **Diagrams dialog (toolbar "Diagrams…"):** the XSD structure of the active document (root element choice) and a Project dependency graph (`ResourceBundle` edges from a chosen start file, unresolved references drawn dashed). Each diagram has an always-visible text alternative (indented outline or edge table) and "Save SVG…". The button is disabled for huge-tier tabs.

- **ID reference graph (`buildReferenceGraph` in `@xmlens/core`, `packages/core/src/referenceGraph.ts`):** pure intra-document analysis of identifiers (`xml:id`, `id`, `eId`, `wId`, `GUID`) and references (`#fragment` values of `href`, `xlink:href`, `refersTo`, `src`; `idref`/`idrefs`), with unresolved (broken) references, duplicate identifiers, external-href count, and source ranges. The Diagrams dialog gains an "ID reference graph" mode with the layered SVG graph (broken targets dashed), a reference table (broken first, per-row go-to-line button), and the duplicate list.

- **Multi-file XSD diagram:** `buildXsdDiagram` accepts `additionalSchemas` (declarations merged by local name, main document wins); for a Project-bound schema the dialog passes the `xs:include`/`xs:import` closure from the `ResourceBundle`, so included types expand instead of showing `external`.
- **Cross-file reference check (`checkCrossFileReferences`, `packages/app/src/diagram/crossFileRefs.ts`):** `buildReferenceGraph` now returns `externalRefs`; for a Project-bound document each `file#fragment` link is resolved against the document's Project path (RFC 3986) and its fragment is looked up among the target's identifiers (`ok`, `missing-file`, `missing-fragment`, `unsupported`; URLs with a scheme are listed as `external-url` and never fetched). Results appear in the reference mode with per-row go-to-line.
- **PNG export:** "Save PNG…" renders the SVG through a `data:` image onto a canvas (2x, capped at 8192 px) without any CSP change.

- **Offline support (M7, `ADR-0021`):** build-time generated `sw.js` (`createOfflineServiceWorkerPlugin` / `buildServiceWorkerSource` in `vite.config.ts`) precaches all build outputs with a content-hash cache name, serves same-origin GETs cache-first with an app-shell fallback for navigations, removes old caches on activate, and never lists or caches `plugins/`. `registerOfflineSupport()` registers it in production builds (skipped for automated browsers unless `?sw=1`); `manifest.webmanifest` and `icon.svg` make the app installable. CSP unchanged. Tests: `tests/offlineServiceWorker.test.mjs`, Chromium offline reload in `tests/e2e/offline.spec.ts`.

- **M7 documentation and review:** `CONTRIBUTING.ja.md` (Japanese contributor guide), refreshed `README.md`/`README.ja.md` status and feature summary, `SECURITY.md` notes on the offline service worker and diagram rendering, `docs/security-review-v1.md` (checklist of the repository-level review), and `robots.txt`. Lighthouse (local, simulated throttling) on the production build: accessibility 100, best-practices 100, performance 94, SEO 91 before adding `robots.txt`.

### Changed

- **Localization:** added `toolbar.diagram` and `diagram.*` (Japanese wording flagged `needs-ja-review`).
- **Documentation (`docs/feature-matrix.md`):** XSD diagram and dependency graph rows updated; ID/IDREF reference graph, PNG export, and diagram editing remain open.
- **Tests:** unit tests for the diagram model, layouts, and SVG; e2e in `en` and `ja` with axe checks.

## [DEV-0070] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/core/src/diff/diffXml.ts, packages/workers/src/diffProtocol.ts, packages/workers/src/diffWorker.ts, packages/workers/src/diffClient.ts, packages/app/src/app/diffDialogDom.ts, packages/app/src/app/diffDialog.ts, packages/app/src/diff/diffSummary.ts, tests/e2e/diff.spec.ts, locales/en.json, locales/ja.json, docs/feature-matrix.md

### Added

- **Structural XML diff in `@xmlens/core` (`diffXml`, M5):** tree-aware comparison of two well-formed documents. Children are matched by identical subtree hash first and by element name in order inside the gaps (sibling LCS with common prefix/suffix trimming, 4M-cell cap with a greedy fallback). Reports added, removed, and changed elements, attributes, text, comments, and processing instructions with XPath-like paths, source spans, and an anchor offset in the left document. Options: `ignoreWhitespace` (default on, `xml:space="preserve"` respected), `ignoreComments` (default on), `ignoreProcessingInstructions`, `maxNodes`, `maxDifferences`. 14 Vitest tests including CJK/CDATA/entities and a 5,000-sibling case.
- **Diff Worker/RPC (`packages/workers/src/diff*.ts`):** versioned protocol, short-lived per-comparison Worker with a 20 s terminate-on-timeout.
- **Compare dialog (toolbar "Compare…"):** compares the active tab with another open tab, options for whitespace and comments, and a list of differences (localized, with truncated value excerpts) whose items select the location in the active document. `diff.*` strings in en/ja (`needs-ja-review`). Playwright `diff.spec.ts` (en/ja, axe).

## [DEV-0069] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/app/src/project/scenarios.ts, packages/app/src/app/xsltDialogDom.ts, packages/app/src/app/bindXsltDialog.ts, packages/app/src/app/xsltTransform.ts, locales/en.json, locales/ja.json, tests/e2e/xslt.spec.ts

### Added

- **Project transformation scenarios:** the XSLT dialog's Project section can save the open Project document, the chosen stylesheet, and the `name=value` parameters as a `kind: 'transformation'` scenario in `xmlens.project.json` (`resources[0]` is the stylesheet, `params` the parameters; no schema change), list, run (opens the input, transforms, opens the result tab), and delete them (`addTransformationScenario`, `transformationScenarios`). `xslt.scenario.*` strings in en/ja (`needs-ja-review`).

## [DEV-0068] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/core/src/schematron/expandIncludes.ts, packages/workers/src/schematronEngine.ts, packages/workers/src/schematronProtocol.ts, packages/app/src/project/scenarios.ts, packages/app/src/app/bindSchematronDialog.ts, packages/app/src/app/schematronValidation.ts, tests/e2e/schematron.spec.ts, packages/core/src/schematron/svrl.ts, locales/en.json, locales/ja.json

### Added

- **`sch:include` expansion (`expandSchematronIncludes` in `@xmlens/core`):** pure, loader-based replacement of `<sch:include href>` with the referenced document element (recursive, cycle/depth/count limits, fragment identifiers and unreadable targets reported as `diagnostics.schematron.includeFailed` warnings, in-scope prefixed namespace declarations carried onto the inserted element). The Schematron worker accepts a `ResourceBundle` as the schema (`SCHEMATRON_PROTOCOL_VERSION` payload `schema: Uint8Array | ResourceBundle`) and resolves includes only through bundle edges (`ADR-0009`); the app builds the bundle for Project schemas via the shared resolver/catalog layer. `xi:include` remains unsupported.
- **Schematron validation scenarios:** the Schematron dialog saves, runs, and deletes scenarios in `xmlens.project.json` as `kind: 'validation'` scenarios whose first resource is a `.sch`/`.schematron` file and whose optional `params.phase` selects the phase (no manifest schema change; `schematronScenarios` / `addSchematronScenario` in `packages/app/src/project/scenarios.ts`).

- **SVRL output (`serializeSvrl` in `@xmlens/core`, `packages/core/src/schematron/svrl.ts`):** pure serializer of a validation result as SVRL (`svrl:schematron-output`, `svrl:active-pattern`, `svrl:fired-rule`, `svrl:failed-assert`, `svrl:successful-report`, `svrl:diagnostic-reference`, `svrl:text`) in firing order. The Schematron worker returns it as `svrl` and the dialog's "Save SVRL report…" button downloads the last run as `validation-report.svrl`. A separate graphical SVRL viewer is not implemented; results are shown in the diagnostics panel.

### Changed

- **XSD dialog scenario list:** `validationScenarios` now excludes Schematron scenarios so they are only listed and run from the Schematron dialog.
- **Localization:** added `schematron.scenario.*` and `diagnostics.schematron.includeFailed` (Japanese wording flagged `needs-ja-review`).
- **Tests:** unit tests for include expansion, bundle-based validation, and scenarios; e2e covers Project includes and scenario save/run in `en` and `ja`.

## [DEV-0067] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/core/src/documentTier.ts, packages/core/src/xmlStats.ts, packages/workers/src/protocol.ts, packages/workers/src/handler.ts, packages/workers/src/client.ts, packages/app/src/app/constants.ts, packages/app/src/app/checkPipeline.ts, packages/app/src/decodeXml.ts, tests/e2e/large-files.spec.ts, docs/adr/0017-large-document-tiers.md, locales/en.json, locales/ja.json

### Added

- **Document size tiers (`ADR-0017`, `packages/core/src/documentTier.ts`):** `classifyDocumentTier`, `classifyDocumentText`, `estimateElementCount`, and allocation-free `utf8ByteLengthOfString`; `normal` (`< 5 MiB`, `<= 150,000` elements), `large` (`5-20 MiB` or denser), `huge` (`> 20 MiB`), `refused` (`> 50 MiB`).
- **Streaming statistics:** `computeXmlStatsStreaming` in `@xmlens/core` (chunk-boundary-safe, absolute UTF-16 hot-spot offsets, results identical to `computeXmlStats`) and the worker request `computeXmlStatsFromBytes` / `AnalysisWorkerClient.computeStatsFromBytes` decoding with `TextDecoder {stream: true}` in 1 MiB chunks (`LARGE_TIER_TIMEOUT_MS = 30 s`).
- **Huge tier in the app:** files `> 20 MiB` up to `50 MiB` open read-only with an empty editor and streaming statistics only (`ValidationStatus` `huge`, `DocumentTabState.hugeFileBytes`, `XmlEditor.createEmptyState(text, { readOnly })`); Save/Format/Check/Snippet/XSD/DTD/Schematron/XSLT buttons are disabled for such tabs. Files `> 50 MiB` are refused.
- **Tests:** unit tests for tiers, streaming parity, the worker request, app tier policy, view models, and the file loader; `tests/e2e/large-files.spec.ts` (Large, Huge, hard-cap refusal; `en`/`ja`).
- **Localization:** `preview.hugeReadOnly`, `statusBar.hugeReadOnly` (Japanese wording flagged `needs-ja-review`).

### Changed

- **Limits:** `MAX_PREVIEW_BYTES` (1 MiB) replaced by `MAX_EDITABLE_BYTES` (20 MiB) and `MAX_FILE_BYTES` (50 MiB); `loadAndDecodeXmlFile` now takes `{ maxEditableBytes, maxFileBytes }` and returns `huge` instead of `too-large` for oversized-but-acceptable files. Large documents use `30 s` worker timeouts (`WellFormednessWorkerClient.check` gained `callOptions`), an `800 ms` typing debounce, and a `32 MiB` Format output cap (normal `8 MiB`; `format-failed` now carries `limitMb`).
- **E2E (`tests/e2e/app.spec.ts`):** the former "rejects >1 MiB files" assertion now expects such a file to open as a normal document.
- **Documentation (`docs/adr/0017-large-document-tiers.md`, `docs/feature-matrix.md`):** ADR-0017 marked implemented with implementation notes (including the retained `500,000`-element cap on streamed statistics); feature matrix updated.

## [DEV-0066] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/workers/src/xsltProtocol.ts, packages/workers/src/xsltEngine.ts, packages/workers/src/xsltWorker.ts, packages/workers/src/xsltClient.ts, packages/workers/src/xsltDiagnostics.ts, packages/app/src/app/xsltDialogDom.ts, packages/app/src/app/bindXsltDialog.ts, packages/app/src/app/xsltTransform.ts, packages/app/src/xslt/xsltSummary.ts, packages/project/src/referenceExtractor.ts, scripts/generate-notices.mjs, scripts/notice-supplements/@pretextbook__libxslt-wasm/, tests/e2e/xslt.spec.ts, docs/adr/0019-xslt-1-engine-spike-s2.md, docs/feature-matrix.md

### Added

- **XSLT 1.0 transformation (`ADR-0019`):** `@pretextbook/libxslt-wasm` 0.1.1 (MIT, exact pin in `@xmlens/workers`, about 520 KB gzip, lazy in a per-run Worker with a 30 s terminate-on-timeout). Versioned RPC (`XSLT_PROTOCOL_VERSION`), engine adapter (bundle-only `fetch` and console capture installed before the module loads, EXSLT modules, XPath-literal parameters, `xsl:output` method detection, `unsupported` outcome where JSPI is missing), and stderr-to-`Diagnostic` parsing (`source: 'xslt'`, localized wrappers with raw engine text in `detail`). The `Diagnostic.source` union gained `'xslt'`.
- **XSLT dialog (toolbar "XSLT transform…"):** stylesheet from selected files/folder or from the Project, `name=value` parameters, diagnostics list inside the dialog, and the result opened in a new tab (marked modified so closing asks first). Dialog ids and classes are `xslt-` prefixed. Browsers without JSPI see a localized notice in this dialog only.
- **`document()` literal extraction (`@xmlens/project`):** `ReferenceExtractor` emits `xsl-document` references (`extractDocumentLiterals`) so the `ResourceBundle` contains data files that a stylesheet loads with `document('file.xml')`.
- **Tests:** unit tests for the extractor, protocol, client, engine adapter (fake library), stderr parser, and dialog helpers; Playwright `xslt.spec.ts` (selected files with include, `document()`, apostrophe/CJK parameter, a failing stylesheet, Project source, axe, `en`/`ja`).

### Changed

- **Third-party notices (`scripts/generate-notices.mjs`, `scripts/notice-supplements/`):** the generator appends verbatim license texts kept under `scripts/notice-supplements/<package>/LICENSE.*` for packages whose tarball omits them; the libxslt and libxml2 texts for `@pretextbook/libxslt-wasm` come from the upstream GNOME `Copyright` file and the existing `libxml2-wasm` notice. `THIRD_PARTY_NOTICES.md` regenerated.
- **Localization (`locales/en.json`, `locales/ja.json`):** added `toolbar.xslt`, `xslt.*`, and `diagnostics.xslt.*` (Japanese wording flagged `needs-ja-review`).
- **Documentation (`docs/adr/0019-xslt-1-engine-spike-s2.md`, `docs/feature-matrix.md`):** recorded the implementation and remaining gaps (HTML preview in a sandboxed iframe, computed `document()` arguments, Project transformation scenarios, diagnostic columns).

## [DEV-0065] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/workers/src/schematronProtocol.ts, packages/workers/src/schematronEngine.ts, packages/workers/src/schematronClient.ts, packages/workers/src/schematronWorker.ts, packages/app/src/app/schematronDialogDom.ts, packages/app/src/app/bindSchematronDialog.ts, packages/app/src/app/schematronValidation.ts, packages/app/src/schematron/schematronSummary.ts, tests/e2e/schematron.spec.ts, locales/en.json, locales/ja.json, docs/feature-matrix.md

### Added

- **Schematron Worker + RPC (`packages/workers/src/schematron*.ts`):** versioned protocol (`SCHEMATRON_PROTOCOL_VERSION`), a pure engine adapter over the `@xmlens/core` interpreter (`validateWithSchematron`, outcomes `valid`/`invalid`/`schema-error`/`instance-error`/`limit`/`engine-error`; schema-originated diagnostics drop their schema coordinates so click-to-jump only targets instance positions), a single-flight short-lived worker client (10 s timeout, cancel), and the lazy `schematronWorker.ts` entry (separate chunk, not in the main bundle). Unit tests in `schematronEngine.test.ts` and `schematronClient.test.ts`.
- **Schematron validation dialog (`packages/app/src/app/schematron*.ts`, `bindSchematronDialog.ts`, `packages/app/src/schematron/schematronSummary.ts`):** toolbar button and `<dialog>` with a picked `.sch`/`.schematron` file or a Project file, phase selection read from the schema, per-tab results shown in the status summary and diagnostics panel, cleared on edit. `combineValidationExtras` now also merges Schematron results. Unique `schematron-*` element ids and class (no reuse of `xsd-dialog`/`dtd-dialog` selectors).
- **E2E (`tests/e2e/schematron.spec.ts`):** local-file and Project flows in `en` and `ja` with axe checks, diagnostic jump, phase switching, and stale-result clearing.

### Changed

- **Localization (`locales/en.json`, `locales/ja.json`):** added `toolbar.schematron`, `schematron.*`, and `diagnostics.schematron.timeout`/`engineError` (Japanese wording flagged `needs-ja-review`).
- **Documentation (`docs/feature-matrix.md`):** Schematron row updated; SVRL serialization/viewer, `sch:include` resolution, and Project scenarios remain open.

## [DEV-0064] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/core/src/schematron/parseSchematron.ts, packages/core/src/schematron/schematron.test.ts

### Fixed

- **Recovery of the interrupted DEV-0063 sync (AI Studio hit its token limit):** `npm run check` failed on `main` (`a48a304`) with Prettier violations in six files, a TypeScript error (`parseSchematron.ts` imported `Diagnostic` from `../wellFormedness`, which does not export it; it now imports the type from `../index`), and one failing test. The test `reports XPATH_UNBOUND_PREFIX cleanly without aborting later rules` used `<doc/>`, but the evaluator resolves a prefix only when a name test is applied to a candidate node, so no error was raised for an instance without children; the instance is now `<doc><x/></doc>`. Prettier was applied to the affected files. No behavior of the interpreter changed.

## [DEV-0063] - 2026-12-05

- **Sync:** direct
- **Tool:** AI Studio
- **Refs:** packages/core/src/xpath/xpath1Eval.ts, packages/core/src/xpath/evaluateXPath.current.test.ts, packages/core/src/schematron/types.ts, packages/core/src/schematron/sourceLocation.ts, packages/core/src/schematron/ruleContext.ts, packages/core/src/schematron/parseSchematron.ts, packages/core/src/schematron/validateSchematron.ts, packages/core/src/schematron/index.ts, packages/core/src/schematron/schematron.test.ts, packages/core/src/index.ts, locales/en.json, locales/ja.json, docs/adr/0020-schematron-approach-spike-s3.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- **XSLT 1.0 `current()` function in `@xmlens/core` (`packages/core/src/xpath/xpath1Eval.ts`, `evaluateXPath.current.test.ts`):**
  - Added optional trailing `currentNode?: XNode` parameter to `Evaluator`, `evaluateParsed`, and `evaluateParsedWithStats` (keeping full backward compatibility: omitting `currentNode` leaves `current()` throwing `'XPATH_UNKNOWN_FUNCTION'`, and passing arguments with `currentNode` throws `'XPATH_ARITY'`).
  - Added `5` Vitest unit tests verifying `current()` behavior inside predicates, path steps, `key()`, `$variables`, arity checks, and key-index construction guards (`XPATH_UNKNOWN_FUNCTION`).
- **Pure DOM-free ISO/IEC 19757-3 Schematron interpreter in `@xmlens/core` (`packages/core/src/schematron/`, exported via `packages/core/src/index.ts`):**
  - Added `parseSchematron(schemaText, options?)` returning typed `ParseSchematronResult` (`empty-document`, `not-well-formed`, `limit`, `invalid-schema`, or parsed `SchematronSchema`): validates `<sch:schema>`, `queryBinding` (omitted / `xslt` / `xslt1` / `xpath` case-insensitive), recursive `<sch:include>` / `<xi:include>` detection, `<sch:ns>`, optional `<xsl:key>` declarations, 3-level `<sch:let>`, `<sch:phase>`/`<sch:active>`, `<sch:pattern>` (`abstract`, `is-a`, `<sch:param>`), `<sch:rule>` (`abstract`, `<sch:extends>`, `@context`), `<sch:assert>`/`<sch:report>`, `<sch:diagnostics>`/`<sch:diagnostic>`, and normalized message ASTs (`<sch:name>`, `<sch:value-of>`, text).
  - Added `validateSchematron(schema, instanceText, options?)` returning SVRL-compatible structured results (`fired`, `firedRules`, `findings`, `diagnostics`, `ops`) with 1-based line/code-point column and 0-based UTF-16 offset `SourceRange` coordinates: expands abstract patterns (`is-a` longest-first `$param` substitution safe against `$&`/`$$`) and multi-level abstract rules (`<sch:extends>` with cycle/unknown/non-abstract diagnostics), resolves phases (`defaultPhase`, `#DEFAULT`, `#ALL`), enforces first-matching-rule-wins per pattern, propagates cumulative `maxOps`/`timeoutMs`/`maxNodes` across all XPath and `<xsl:key>` evaluations, and refuses execution for unsupported `queryBinding` values.
  - Validated `rule/@context` branches before execution (`ruleContext.ts`): supports `/`, `/...`, `//...`, relative `child::`/`attribute::`/`@*`/`text()`/`comment()`/`processing-instruction()`/`node()`/`a//b[...]` steps, top-level `|` unions, and `$variables` inside `[...]` predicates; explicitly rejects `id()`, `key()`, non-`child`/`attribute` axes, `.`/`..`, parenthesized grouping `(a|b)`, variable-rooted patterns, and `id()`/`current()` inside context predicates with `'SCHEMATRON_UNSUPPORTED_CONTEXT'` / `'SCHEMATRON_INVALID_CONTEXT'` instead of silent mis-matching.
  - Added `toSchematronDiagnostics(result)` mapping findings and engine diagnostics to `@xmlens/core` `Diagnostic[]` (`source: 'schematron'`, honoring `role`-based severities and `SCHEMATRON_DIAGNOSTIC_KEYS`), plus `51` Vitest tests using synthetic fixtures (`ADR-0020` 40-section parity, all error/edge cases, CJK/CRLF/astral UTF-16 ranges, and a 2,000-section deterministic benchmark showing `142,014` total ops / `35.50` ops per firing for `4,000` `<xsl:key>` firings vs `1,386,329` ops / `55,453.16` ops per firing for just `25` brute-force firings — `~1,562x` per-firing reduction).

### Changed

- **Localization (`locales/en.json`, `locales/ja.json`):** Added `11` `diagnostics.schematron.*` keys for valid, failed-assert, successful-report, schema-error, not-well-formed, empty-document, unsupported queryBinding/include/context, evaluation-error, and limit diagnostics (Japanese wording flagged `needs-ja-review`).
- **Documentation (`docs/adr/0020-schematron-approach-spike-s3.md`, `docs/feature-matrix.md`):** Recorded `DEV-0063` completion of `current()`, `@xmlens/core` Schematron parsing/validation/diagnostics, and context-subset validation while keeping `packages/workers/`, `packages/app/`, SVRL XML serialization, `sch:include` resolution, and arbitrary XSLT pattern matching scoped for subsequent M3/M4 tasks.

## [DEV-0062] - 2026-12-05

- **Sync:** direct
- **Tool:** AI Studio
- **Refs:** packages/core/src/xpath/keyIndex.ts, packages/core/src/xpath/xpath1Parser.ts, packages/core/src/xpath/xpath1Eval.ts, packages/core/src/xpath/evaluateXPath.ts, packages/core/src/xpath/evaluateXPath.keys.test.ts, locales/en.json, locales/ja.json, docs/adr/0020-schematron-approach-spike-s3.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- **XSLT 1.0 `key()` function and lazy/shared hash key index in `@xmlens/core` (`packages/core/src/xpath/keyIndex.ts`, `xpath1Eval.ts`, `evaluateXPath.ts`):**
  - Added `XPathKeyDefinition` (`name`, `match`, `use`) and optional `keys` option on `XPathEvalOptions` (`evaluateXPath`) plus optional trailing `keys?: readonly XPathKeyDefinition[] | KeyIndex` parameter on `evaluateParsed` (preserving full backward compatibility: omitting `keys` keeps `key()` throwing `'XPATH_UNKNOWN_FUNCTION'`).
  - Added `createKeyIndex(root, namespaces, keys, limits?)` returning an opaque `KeyIndex` handle (`WeakMap`-backed, `Map`-based buckets safe for `__proto__`, `constructor`, `toString`, `hasOwnProperty`) so indices are built lazily once per key name on first `key()` call and can be shared across multiple `evaluateParsed` evaluations on the same document.
  - Added XSLT 1.0 §5.2 restricted `match` pattern validation and compilation (`compileKeyMatchPattern`): allows `/`, `//`, `|`, name/wildcard/`node()`/`text()`/`comment()`/`processing-instruction()` node tests, `child::`/`attribute::`/`@` axes, and variable-free predicates; rejects non-child/non-attribute axes (`ancestor::`, `descendant::`, `self::`, `.`, `..`, etc.), top-level function calls (`id()`, `key()`), parenthesized grouping, variable references anywhere in `match`, and prefixed/non-NCName key names with `'XPATH_SYNTAX'`.
  - Implemented XSLT 1.0 §12.2 multi-definition union semantics, `use` node-set/scalar stringification (skipping empty node-sets), node-set/scalar lookup deduplication in document order, cyclic `key()` detection (`'XPATH_SYNTAX'`), and `maxOps` / `deadline` / `maxNodes` (`'XPATH_LIMIT'`) enforcement during index construction.
- **Error code and unit tests (`packages/core/src/xpath/xpath1Parser.ts`, `evaluateXPath.keys.test.ts`):** Added `'XPATH_UNDEFINED_KEY'` to `XPathErrorCode` and `33` Vitest unit tests covering lookup types, allowed/disallowed patterns, unions, multi-key definitions, empty/node-set/scalar `use`, error codes, lazy shared `KeyIndex` caching, limits, CJK, prototype-named keys/values, and a 5,000-element uniqueness ops-regression test (`85,025` total ops for full 5,001-element check; `30,410` vs `1,750,750` ops across 50 probes).

### Changed

- **Localization (`locales/en.json`, `locales/ja.json`):** Added `xpath.error.XPATH_UNDEFINED_KEY` (Japanese wording flagged `needs-ja-review`).
- **Documentation (`docs/adr/0020-schematron-approach-spike-s3.md`, `docs/feature-matrix.md`):** Recorded `DEV-0062` implementation status for `ADR-0020` follow-up `2b` (key index) and updated the XPath 1.0 row in `docs/feature-matrix.md` with supported pattern syntax and unprefixed key-name limitations.

## [DEV-0061] - 2026-12-05

- **Sync:** direct
- **Tool:** AI Studio
- **Refs:** packages/core/src/xpath/xpath1Parser.ts, packages/core/src/xpath/xpath1Eval.ts, packages/core/src/xpath/evaluateXPath.ts, packages/core/src/xpath/evaluateXPath.test.ts, packages/core/src/xpath/evaluateXPath.variables.test.ts, locales/en.json, locales/ja.json, docs/adr/0020-schematron-approach-spike-s3.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- **XPath 1.0 variable bindings in `@xmlens/core` (`packages/core/src/xpath/xpath1Eval.ts`, `evaluateXPath.ts`, `xpath1Parser.ts`):**
  - Added optional trailing parameter `variables?: ReadonlyMap<string, XValue>` to `evaluateParsed` (supporting `number`, `string`, `boolean`, and pre-sorted/deduplicated `readonly XNode[]` node-sets) and `Evaluator`.
  - Added `readonly variables?: Readonly<Record<string, string | number | boolean>>` to `XPathEvalOptions` on `evaluateXPath`, converting own enumerable scalar properties via `Object.keys` + `Object.hasOwn` into a `Map` so prototype keys (`__proto__`, `constructor`, `toString`, `hasOwnProperty`) are never inherited and own prototype-named keys do not pollute prototypes.
  - Added `'XPATH_UNDEFINED_VARIABLE'` to `XPathErrorCode`, thrown on unbound variables (`Variable $<name> is not defined`). **Limitation:** only unprefixed NCName variable references (`$name`) are supported; prefixed references (`$p:x`) are rejected as unsupported with `'XPATH_UNDEFINED_VARIABLE'` (even if a matching colon key exists in the map), and UI variable input (`packages/app/`) plus `key()` index support (`ADR-0020` follow-up `b`) are out of scope.
- **Localized error key and unit tests (`locales/en.json`, `locales/ja.json`, `packages/core/src/xpath/evaluateXPath.variables.test.ts`):** Added `xpath.error.XPATH_UNDEFINED_VARIABLE` (Japanese translation flagged `needs-ja-review`) and `28` Vitest unit tests covering scalar and node-set variables, predicates, path/filter starts, unions, limits, immutability, prototype-named keys, case sensitivity, CJK names/values, bare `$` syntax errors, and unsupported prefixed variables.

### Changed

- **Unbound variable error code and locale wording (`packages/core/src/xpath/xpath1Eval.ts`, `evaluateXPath.test.ts`, `locales/en.json`, `locales/ja.json`):** Unbound variable references (`$x`) now fail with `'XPATH_UNDEFINED_VARIABLE'` instead of `'XPATH_UNKNOWN_FUNCTION'`, and `xpath.error.XPATH_UNKNOWN_FUNCTION` now refers strictly to unknown functions rather than variables.
- **Documentation (`docs/adr/0020-schematron-approach-spike-s3.md`, `docs/feature-matrix.md`):** Noted `DEV-0061` completion of `ADR-0020` follow-up `2a` (Variables) and updated the XPath 1.0 evaluator row in `docs/feature-matrix.md`.

## [DEV-0060] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/app/src/app/dtdDialogDom.ts, packages/app/src/styles.css, tests/e2e/dtd.spec.ts

### Fixed

- **DTD dialog class clash:** the DTD dialog reused the `xsd-dialog` class, so `dialog.xsd-dialog` in `tests/e2e/xsd.spec.ts` and `tests/e2e/projectXsd.spec.ts` matched two elements (Playwright strict-mode violation, 4 failing e2e tests). The DTD dialog now uses `about-dialog dtd-dialog`, and the shared width rule in `styles.css` covers both (`.xsd-dialog, .dtd-dialog`). The XSD specs are unchanged.
- **`tests/e2e/dtd.spec.ts` diagnostic jump:** the test clicked the first diagnostic, which correctly points at `<root>` on line 1 (offset 0), so the caret never moved past 0. It now clicks the "No declaration for element unknown" diagnostic (line 2) and polls the caret offset. The engine output was verified and is unchanged.

## [DEV-0059] - 2026-12-05

- **Sync:** direct
- **Tool:** AI Studio
- **Refs:** packages/app/src/dtd/dtdSummary.ts, packages/app/src/dtd/dtdSummary.test.ts, packages/app/src/app/dtdDialogDom.ts, packages/app/src/app/dtdValidation.ts, packages/app/src/app/bindDtdDialog.ts, packages/app/src/app/workbenchDom.ts, packages/app/src/app/context.ts, packages/app/src/app/view.ts, packages/app/src/app/bindEditor.ts, packages/app/src/app/bindToolbar.ts, packages/app/src/app/checkPipeline.ts, packages/app/src/app/tabActions.ts, packages/app/src/main.ts, locales/en.json, locales/ja.json, tests/e2e/dtd.spec.ts, docs/feature-matrix.md, CHANGELOG.md

### Added

- **DTD validation dialog UI (`packages/app/src/app/dtdDialogDom.ts`, `bindDtdDialog.ts`, `dtdValidation.ts`, `workbenchDom.ts`, `context.ts`, `view.ts`, `main.ts`):** Added the toolbar **DTD validation…** (`#dtd-button`) `<dialog>` supporting validation of the active tab (UTF-8) against either a single user-selected `.dtd` file (with size and path checks) or a `.dtd` file from the active Project, preserving focus management (enters dialog on open, restores to `#dtd-button` on close) and `aria-live` status feedback, preventing concurrent runs, surfacing the external-DTD/external-parameter-entity/DOCTYPE policy inside the dialog, and integrating per-tab `dtd.result.*` outcomes and clickable `dtd` diagnostics/editor markers (cleared on edit, file reload, sample load, or tab close). Catalog resolution, `DOCTYPE SYSTEM` auto-detection, and `xmlens.project.json` validation scenarios remain out of scope.
- **Pure DTD summary helpers and unit/E2E tests (`packages/app/src/dtd/dtdSummary.ts`, `dtdSummary.test.ts`, `tests/e2e/dtd.spec.ts`):** Added DOM-free helpers (`dtdSummaryKey`, `isDtdPath`, `listProjectDtdPaths`, `resolveSelectedProjectDtdPath`, `normalizeDtdFileName`, `mapDtdCallResult`, `combineValidationExtras`) with `5` Vitest unit tests, and added `tests/e2e/dtd.spec.ts` covering `en`/`ja` local `.dtd` and Project `.dtd` validation, diagnostic caret jump, malformed instances, missing-DTD status, and axe checks (Firefox skipped per `tests/e2e/xsd.spec.ts`; browser execution pending CI).
- **DTD UI localization keys (`locales/en.json`, `locales/ja.json`):** Added `25` key pairs (`toolbar.dtd`, `dtd.dialog.*`, `dtd.source.*`, `dtd.project.*`; Japanese translations marked `needs-ja-review`).

### Changed

- **Feature matrix (`docs/feature-matrix.md`):** Updated `DTD validation via WASM` notes to reflect the implemented dialog UI alongside remaining catalog, scenario, auto-detection, and CI browser verification gaps.

## [DEV-0058] - 2026-12-05

- **Sync:** direct
- **Tool:** AI Studio
- **Refs:** packages/core/src/index.ts, packages/workers/src/dtdEngine.ts, packages/workers/src/dtdProtocol.ts, packages/workers/src/dtdWorker.ts, packages/workers/src/dtdClient.ts, packages/workers/src/index.ts, packages/workers/src/dtdEngine.test.ts, packages/workers/src/dtdClient.test.ts, locales/en.json, locales/ja.json, docs/feature-matrix.md, CHANGELOG.md

### Added

- **DTD validation engine, Worker, and RPC (`packages/workers/src/dtdEngine.ts`, `dtdProtocol.ts`, `dtdWorker.ts`, `dtdClient.ts`, `packages/workers/src/index.ts`):** Added lazy-loaded `libxml2-wasm@0.7.2` DTD validation (`validateAgainstDtd`) accepting UTF-8 instance bytes and raw DTD UTF-8 bytes or a `ResourceBundle` root (`ADR-0009`), returning structured outcomes (`valid`, `invalid`, `dtd-error`, `instance-error`, `engine-error`) with UTF-16 `SourceRange` positions and `xpath` details. Added a versioned RPC envelope (`DTD_PROTOCOL_VERSION = 1`, `type: 'validateDtd'`, `handleDtdRequest`, strict `isDtdValidateRequest`/`isDtdResponse` guards) and single-flight short-lived Worker client (`createDtdWorkerClient`, `DEFAULT_DTD_TIMEOUT_MS = 10_000`) that terminates the Worker on completion, cancel, dispose, or timeout while keeping `libxml2-wasm` isolated from the main bundle. UI controls, catalog-linked external DTD subsets, and auto-detection are not included.
- **Instance `DOCTYPE` / internal subset security policy (`packages/workers/src/dtdEngine.ts`):** Instances are parsed with `ParseOption.XML_PARSE_NOENT | ParseOption.XML_PARSE_NO_XXE` (without `DTDLOAD`/`DTDVALID`) and an empty `XmlBufferInputProvider` registered per run; verified against `libxml2-wasm@0.7.2` that external `DOCTYPE SYSTEM` DTDs and external entities (`XXE`) are never fetched or expanded, external parameter entities inside standalone DTDs are not fetched, entity/parameter-entity amplification bombs (`billion laughs`) are stopped cleanly, bounded internal entities expand safely, and conflicting `<!ELEMENT>`/`<!ATTLIST>` declarations in an instance internal subset are ignored by `DtdValidator`.
- **DTD diagnostic keys and unit tests (`packages/core/src/index.ts`, `locales/en.json`, `locales/ja.json`, `packages/workers/src/dtdEngine.test.ts`, `packages/workers/src/dtdClient.test.ts`):** Added `'dtd'` diagnostic source, `DTD_DIAGNOSTIC_KEYS`, 14 localized message keys (`dtd.result.*`, `diagnostics.dtd.*` — marked `needs-ja-review` for Japanese domain wording), and `29` passing unit tests (`23` in `dtdEngine.test.ts` + `6` in `dtdClient.test.ts`).

### Changed

- **Feature matrix (`docs/feature-matrix.md`):** Updated `DTD validation via WASM` status to `Partial` (`Partial (engine only: Worker and RPC, no UI yet)`) noting verified behaviors, standalone external parameter-entity limitation, and unimplemented UI/catalog integration.

## [DEV-0057] - 2026-12-05

- **Sync:** direct
- **Tool:** AI Studio
- **Refs:** packages/core/src/xpath/xpath1Eval.ts, packages/core/src/xpath/xmlTree.ts, packages/core/src/xpath/evaluateXPath.edge.test.ts, CHANGELOG.md

### Changed

- **XPath 1.0 edge-case test promotion (`packages/core/src/xpath/evaluateXPath.edge.test.ts`):** Promoted the 2 `DEV-0056` `it.todo` entries (`round(-0.5)`/`round(-0)` signed zero and literal attribute `\r\n` normalization) to passing `it` tests and expanded cases for `round(-0.4)`, `round(±0)`, `round(±0.5/1.5/2.5)`, `\r`/`\n`/`\t`/`\r\n\r\n`, and `&#13;&#10;` (`47` passing + `1` new `it.todo`). Added `1` new `it.todo` recording the confirmed additional `XML 1.0 §2.11` divergence in `buildXmlTree` (`packages/core/src/xpath/xmlTree.ts`), where literal `\r\n` and `\r` inside text/CDATA nodes are preserved verbatim instead of normalized to `\n` (left unfixed in this task to design offset preservation separately).

### Fixed

- **Signed negative zero in `xpathRound()` (`packages/core/src/xpath/xpath1Eval.ts`, W3C XPath 1.0 §4.4):** Returned `n` unchanged for `NaN`, `±Infinity`, and `±0`, and returned IEEE 754 `-0` when `-0.5 <= n < 0`, while keeping half-way ties toward `+Infinity` for all other finite values (so `1 div round(-0.5)` and `1 div round(-0)` evaluate to `-Infinity` and `substring()` behavior remains intact).
- **Attribute value CRLF normalization in `scanTag()` (`packages/core/src/xpath/xmlTree.ts`, XML 1.0 §2.11, §3.3.3 / XPath 1.0 §5.3):** Updated attribute whitespace normalization from `/[\t\n\r]/g` to `/\r\n|[\t\n\r]/g` before `decodeEntities()`, so literal `\r\n` collapses to a single `#x20` space without shifting UTF-16 source offsets or altering character references (`&#13;`, `&#10;`, `&#9;`).

## [DEV-0056] - 2026-12-05

- **Sync:** direct
- **Tool:** AI Studio
- **Refs:** packages/core/src/xpath/evaluateXPath.edge.test.ts, CHANGELOG.md

### Added

- **XPath 1.0 edge-case unit test suite (`packages/core/src/xpath/evaluateXPath.edge.test.ts`):** Added 47 W3C XPath 1.0 edge-case test entries (45 passing + 2 `it.todo` documenting spec divergences; test-only change with no source modifications) covering:
  - Numbers & IEEE 754 formatting/rounding/div/mod (`XPath 1.0 §3.5, §4.2, §4.4`), string functions including surrogate pairs, `translate()` duplicates, `substring()` infinities/NaN, and `normalize-space()` (`§4.2`).
  - Comparisons across empty node-sets, multi-node existential `=`/`!=`, and type precedence (`§3.4`).
  - Predicates (`//a[2]` vs `(//a)[2]`), chained predicates, reverse-axis proximity order, and numeric/boolean/NaN coercion (`§2.4, §3.2, §4.1`).
  - Axes (`following`/`preceding` exclusions, `descendant-or-self::node()/` equivalence, `..` from attributes/root, `self::*` vs `.`, `namespace::`) (`§2.2, §2.5, §5.4`), namespaces (cross-prefix URI match, default namespace non-matching, implicit `xml:`, `local-name()`/`namespace-uri()`/`name()`) (`§2.3, §4.1`), node tests & mixed-content string-values (`§2.3, §5`), structured non-throwing errors (`XPATH_SYNTAX`, `XPATH_ARITY`, `XPATH_TYPE`, `XPATH_UNBOUND_PREFIX`, `XPATH_EMPTY`), union document-order deduplication & `id()` (`§3.3, §4.1`), `boolean()`/`lang()` (`§4.3`), CJK names/values, and UTF-8 BOM + outer whitespace.
  - Recorded two W3C spec divergences as `it.todo` with explanatory comments (implementation left untouched): (1) `round(-0.5)` and `round(-0)` return `+0` instead of IEEE 754 `-0` (`XPath 1.0 §4.4`), and (2) literal `\r\n` inside attribute values normalizes to two spaces instead of one (`XML 1.0 §2.11 + §3.3.3` via `XPath 1.0 §5.3`).

### Fixed

- **Changelog factual correction for `DEV-0055` (`package-lock.json`):** `DEV-0055`'s `### Fixed` entry recorded refreshing `package-lock.json`; in fact `package-lock.json` was already synced on `main` and was not modified in the `DEV-0055` commit (the AI Studio workspace snapshot had been stale prior to running `npm install --package-lock-only`).

## [DEV-0055] - 2026-12-05

- **Sync:** direct
- **Tool:** AI Studio
- **Refs:** locales/ja.json, docs/i18n-guide.md, package-lock.json, CHANGELOG.md

### Changed

- **Japanese UI terminology (`locales/ja.json`, `docs/i18n-guide.md`):**
  - Replaced `整形` with `フォーマット` across the 8 pretty-print Format keys in `locales/ja.json` (`toolbar.format`, `preview.formatInvalid`, `preview.formatOutputTooLarge`, `preview.formatError`, `statusBar.formatFailed`, `diagnostics.xml.formatInternalError`, `diagnostics.xml.formatOutputTooLarge`, `diagnostics.xml.formatOutputTooLargeBytes`) per the 2026-12-05 glossary decision (`docs/i18n-guide.md`, `docs/IMPLEMENTATION_PLAN.md` §10 item 7).
  - Left all `整形式` (`well-formed` / `well-formedness`) wording completely unchanged. Checked `README.ja.md` and `docs/` (`docs/ja/` is not present; historical references in `docs/IMPLEMENTATION_PLAN.md` §10 item 7 were left untouched).
  - Updated the `Format` row and notes in `docs/i18n-guide.md` to reflect that the `locales/ja.json` replacement is complete.

### Fixed

- **Pre-implementation lockfile sync (`package-lock.json`):** Refreshed `package-lock.json` via `npm install --package-lock-only` so `fake-indexeddb@6.2.9` (`DEV-0046`), `libxml2-wasm@0.7.2` (`DEV-0049`), and `@xmlens/project` workspace links in `packages/app` and `packages/workers` (already present in `package.json`, `packages/*/package.json`, `node_modules/`, and `THIRD_PARTY_NOTICES.md`) match the committed runtime notices and restore passing `npm run notices:check` in `npm run check`.

## [DEV-0054] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** spikes/xslt-s2/, spikes/schematron-s3/, docs/adr/0019-xslt-1-engine-spike-s2.md, docs/adr/0020-schematron-approach-spike-s3.md, docs/IMPLEMENTATION_PLAN.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- **Spike S2 (`spikes/xslt-s2/`, isolated install, not a workspace member):** a self-written 20-case XSLT 1.0 conformance and safety sample plus six performance runs, adapters for `@pretextbook/libxslt-wasm`, `libxslt-wasm`, and `xsltjs`, a Node runner and a Chromium Worker runner under the app CSP without COOP/COEP. Raw results in `spikes/xslt-s2/results/`. `ADR-0019` (Accepted) recommends `@pretextbook/libxslt-wasm` behind an `XsltEngine` adapter (about 520 KB gzip, JSPI browsers only) and records the bundle-only `fetch` guard, stderr diagnostics capture, and `document()` extraction requirements. No dependency was added to the root package.
- **Spike S3 (`spikes/schematron-s3/`):** a Schematron interpreter prototype on the core XPath 1.0 engine (patterns, abstract patterns, `let`, phases, diagnostics, SVRL-like results with line/column) with synthetic fixtures and a Vite SSR runner that patches a bundled copy of the evaluator for XPath variables. `ADR-0020` (Accepted) recommends the own-interpreter route and records that the unique-id idiom is quadratic (9.5 s for 2000 sections), so evaluator variables and a key index are needed first.

### Changed

- **`docs/IMPLEMENTATION_PLAN.md`, `docs/feature-matrix.md`:** Open decisions 9 and 10 are recorded as decided (maintainer approval 2026-12-05: libxslt WASM engine and JSPI floor; own Schematron interpreter with synthetic fixtures only), and the XSLT 1.0 and Schematron rows point to the ADRs. Firefox and WebKit were not run for either spike.

## [DEV-0053] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/core/src/xpath/xmlTree.ts, packages/core/src/xpath/xpath1Parser.ts, packages/core/src/xpath/xpath1Eval.ts, packages/core/src/xpath/evaluateXPath.ts, packages/core/src/xpath/evaluateXPath.test.ts, packages/core/src/index.ts, packages/workers/src/protocol.ts, packages/workers/src/handler.ts, packages/workers/src/client.ts, packages/workers/src/index.ts, packages/workers/src/workers.test.ts, packages/app/src/app/bindXPath.ts, packages/app/src/app/xpathPanelDom.ts, packages/app/src/app/bindSideTabs.ts, packages/app/src/app/workbenchDom.ts, packages/app/src/app/context.ts, packages/app/src/app/view.ts, packages/app/src/main.ts, packages/app/src/outline/outlineStore.ts, packages/app/src/editor/xmlEditor.ts, packages/app/src/xpath/namespaceBindings.ts, packages/app/src/xpath/namespaceBindings.test.ts, packages/app/src/styles.css, locales/en.json, locales/ja.json, tests/e2e/xpath.spec.ts, tests/e2e/treemap.spec.ts, docs/feature-matrix.md, CHANGELOG.md

### Added

- **XPath 1.0 engine (`@xmlens/core`, M4, P0):** `evaluateXPath(xml, expression, options)` in `packages/core/src/xpath/`. It is a self-written, DOM-free implementation (no new dependency): `xmlTree.ts` builds a data model over the shared tokenizer with UTF-16 source spans (merged text/CDATA, attributes, comments, processing instructions, namespace nodes), `xpath1Parser.ts` is a full XPath 1.0 lexer/parser (axes, node tests, predicates, unions, operator/name disambiguation, depth limit), and `xpath1Eval.ts` evaluates all 13 axes and the complete core function library with XPath 1.0 comparison and conversion rules. Unprefixed names match no-namespace nodes only; prefixes come from the root element and from caller bindings. Limits: node count, operation count, cooperative time budget, and result count (`total` still reports the full size). Results carry kind, name, preview, source range, and a positional path. DTD-declared entities are not expanded (references stay literal). 29 unit tests.
- **Worker RPC:** `evaluateXPath` request/response in `@xmlens/workers` (strict payload validation) and `createXPathQueryWorkerClient` (single-flight; cancel and the 10 s timeout terminate the worker). 2 new tests.
- **XPath panel (`packages/app/src/app/bindXPath.ts`, `xpathPanelDom.ts`):** a fifth side-inspector tab with expression field, Evaluate/Cancel, collapsible namespace bindings (`prefix=uri` lines, parsed by `xpath/namespaceBindings.ts`, 2 tests), localized status and error messages with the raw engine message in a collapsible detail, scalar results, and a keyboard-navigable result list. Choosing a result selects its source range in the editor (new `XmlEditor.setSelectionRange`); results from an edited document or another tab are refused as stale.
- **i18n:** `sideTabs.xpath` and `xpath.*` keys in `locales/en.json` and `locales/ja.json`.
- **E2E (`tests/e2e/xpath.spec.ts`):** evaluate, namespace binding, navigation, errors, not-well-formed, and stale-result flows in `en` and `ja` with axe checks (skipped on Firefox as in the other specs: axe crashes the page there). Chromium was run locally; Firefox and WebKit run in CI.

### Changed

- **`SideInspectorTab`, `bindSideTabs.ts`, `workbenchDom.ts`, `context.ts`, `view.ts`, `main.ts`:** `xpath` added as the last inspector tab (so `End` now focuses it); `applyXPathLocale` action and `createXPathPanel(ctx)` registration. `tests/e2e/treemap.spec.ts` follows the new tab order (`End` reaches XPath, `ArrowLeft` reaches Treemap).
- **`docs/feature-matrix.md`:** XPath 1.0 row set to Partial with limitations (no tree/outline highlighting, variables, `id()`, or XPath 3.1 yet).

## [DEV-0052] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/app/src/project/projectContext.ts, packages/app/src/project/saveBack.ts, packages/app/src/project/saveBack.test.ts, packages/app/src/project/savePath.ts, packages/app/src/project/savePath.test.ts, packages/app/src/project/scenarios.ts, packages/app/src/project/scenarios.test.ts, packages/app/src/xsd/schemaDetect.ts, packages/app/src/xsd/xsdBundle.ts, packages/app/src/xsd/xsdBundle.test.ts, packages/app/src/app/saveProject.ts, packages/app/src/app/saveProjectDom.ts, packages/app/src/app/xsdDialogDom.ts, packages/app/src/app/xsdValidation.ts, packages/app/src/app/bindXsdDialog.ts, packages/app/src/app/bindSaveDialog.ts, packages/app/src/app/bindExplorer.ts, packages/app/src/app/checkPipeline.ts, packages/app/src/app/tabActions.ts, packages/app/src/app/context.ts, packages/app/src/app/workbenchDom.ts, packages/app/src/app/view.ts, packages/app/src/main.ts, packages/app/src/validationView.ts, packages/app/src/validationView.test.ts, locales/en.json, locales/ja.json, tests/e2e/projectXsd.spec.ts, docs/feature-matrix.md, CHANGELOG.md

### Added

- **XSD validation against Project schemas (M3, P0):** the XSD dialog has a schema source switch (selected files or the current Project). The Project source builds the `ResourceBundle` straight from `ProjectFileSystem` (`buildProjectXsdBundle`, `createProjectResolver` in `xsdBundle.ts`), with catalogs from the manifest (plus `catalog*.xml` files) and manifest `limits` (lower-only). The root schema is either chosen from the Project's `.xsd` files or detected from the document (`schemaDetect.ts`: `xsi:schemaLocation`, `xsi:noNamespaceSchemaLocation`, `xml-model`, resolved against the tab's Project path and the catalogs; unsaved documents only match catalog-mapped references).
- **Save back into a Project:** tabs opened from the explorer are bound to their Project path and storage version (`AppState.projectBindings`). The Save dialog gains a "Save to" selector (Download or Project) with a Project path field; saving uses `saveBackToProject` with `ifVersion`, and a stale or already-existing target shows a conflict message with an explicit "Overwrite" checkbox. A successful save rebinds the tab, clears its modified flag (`saved-to-project` transition), and refreshes the explorer.
- **Validation scenarios:** the XSD dialog saves the active Project document plus the chosen root schema as a `validation` scenario in `xmlens.project.json` (`scenarios.ts`), lists, runs (opens or switches to the input tab, then validates with the scenario's schema), and deletes scenarios through version-checked manifest writes.
- **Explorer actions:** `loadProjectContext`, `updateProjectManifest`, `refreshProject`, `openProjectFile` (switches to an already bound tab).
- **Tests:** unit tests for save-back versions, path preparation, scenarios, Project bundles and schema detection; `tests/e2e/projectXsd.spec.ts` (en/ja, axe on the Project section and the Save dialog; skipped on Firefox like the other XSD flows).

### Changed

- **`openXmlFile(file, binding?)`**, `context.ts`, `workbenchDom.ts`, `view.ts`, `main.ts`: new state (`xsdSource`, `xsdProjectRoot`, `projectBindings`), actions, and DOM for the features above; `tabActions.ts` drops a closed tab's binding.
- **`docs/feature-matrix.md`:** XSD and Project model rows updated. Limitations: a scenario stores one root schema and its input only (no transformation scenarios, no parameters); automatic detection cannot be saved as a scenario root; Firefox and WebKit e2e were not run locally (Chromium only; 43 tests pass).

## [DEV-0051] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** docs/adr/0017-large-document-tiers.md, docs/i18n-guide.md, docs/IMPLEMENTATION_PLAN.md, CHANGELOG.md

### Changed

- **`ADR-0017` (`Accepted`):** recorded the maintainer's decisions of 2026-12-05 for the six former open decisions (Option B tiers with byte and element-count gating, `MAX_PREVIEW_BYTES` raised together with the tier mechanism, bounded Format output in Large/Huge, `500,000` element cap kept with longer timeouts for Large/Huge only, chunked streaming statistics, read-only Huge tier with a hard cap). Implementation is pending.
- **`docs/i18n-guide.md`, `docs/IMPLEMENTATION_PLAN.md` (§10 item 7):** glossary decisions Validation = 検証, Project = プロジェクト, Format = フォーマット (replaces 整形). `locales/ja.json` and Japanese docs still contain 整形 until the planned replacement task.

## [DEV-0050] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/app/src/app/bindExplorer.ts, packages/app/src/app/workbenchDom.ts, packages/app/src/app/context.ts, packages/app/src/app/view.ts, packages/app/src/main.ts, packages/app/src/project/projectModel.ts, packages/app/src/project/projectModel.test.ts, packages/app/src/project/importEntries.ts, packages/app/src/project/importEntries.test.ts, packages/app/src/styles.css, locales/en.json, locales/ja.json, tests/e2e/explorer.spec.ts, docs/feature-matrix.md, CHANGELOG.md

### Added

- **Project Explorer (M3, P1):** a toolbar **Project** button toggles a left pane (`bindExplorer.ts`) wired to `IndexedDbFs` and `xmlens.project.json`. It creates, selects, and deletes Projects (inline confirmation); imports a folder through `<input webkitdirectory>` or individual files; lists files as an ARIA tree (roving focus, arrow/Home/End/Enter keys, collapsible folders); opens a file in an editor tab; shows file kinds (XML, XSD, XSLT, Schematron, catalog) and lets the user mark roots and catalogs, which are saved to the manifest. The last Project and the open/closed pane state persist in `localStorage`; Project data persists in IndexedDB.
- **Pure helpers with tests (`packages/app/src/project/`, 21 tests):** `projectModel.ts` (kind inference, manifest role helpers, explorer row building) and `importEntries.ts` (`planImport`: shared-root stripping, `normalizeProjectPath` validation, ignored `.git`/`node_modules`, 5000-file / 16 MiB-per-file / 256 MiB-total caps, case-collision count).
- **i18n:** `toolbar.project` and `explorer.*` keys in `locales/en.json` and `locales/ja.json`.
- **E2E (`tests/e2e/explorer.spec.ts`):** create, import, mark root, open in tab, reload persistence, delete, folder import, and keyboard collapse in `en` and `ja`, with axe checks (skipped on Firefox as elsewhere). The post-reload clean-page assertion is skipped on Firefox because the reload itself logs `NS_BINDING_ABORTED` worker errors.

### Changed

- **`workbenchDom.ts`, `context.ts`, `view.ts`, `main.ts`:** new `explorerPane`/`projectBtn` elements, `applyExplorerLocale` action, and `createExplorer(ctx)` registration. The workspace grid gains a `has-explorer` three-column state; the pane is hidden by default.
- **`docs/feature-matrix.md`:** Project model row updated. Limitations: opened files are copies (Save as still downloads; no save-back into a Project), no File System Access picker or ZIP yet, and `Project` / `プロジェクト` remains an undecided glossary term. Firefox and WebKit e2e were not run locally (Chromium only; 39 tests pass).

## [DEV-0049] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/project/src/engineFileMap.ts, packages/project/src/engineFileMap.test.ts, packages/project/src/index.ts, packages/workers/src/xsdEngine.ts, packages/workers/src/xsdEngine.test.ts, packages/workers/src/xsdProtocol.ts, packages/workers/src/xsdWorker.ts, packages/workers/src/xsdClient.ts, packages/workers/src/xsdClient.test.ts, packages/workers/src/index.ts, packages/workers/package.json, packages/app/src/xsd/xsdBundle.ts, packages/app/src/xsd/xsdBundle.test.ts, packages/app/src/xsd/xsdSummary.ts, packages/app/src/app/xsdDialogDom.ts, packages/app/src/app/xsdValidation.ts, packages/app/src/app/bindXsdDialog.ts, packages/app/src/app/context.ts, packages/app/src/app/view.ts, packages/app/src/app/workbenchDom.ts, packages/app/src/app/bindEditor.ts, packages/app/src/app/bindToolbar.ts, packages/app/src/app/bindLifecycle.ts, packages/app/src/app/checkPipeline.ts, packages/app/src/app/tabActions.ts, packages/app/src/main.ts, packages/app/src/styles.css, packages/app/index.html, vite.config.ts, scripts/csp-build.test.mjs, scripts/generate-notices.mjs, tests/e2e/xsd.spec.ts, locales/en.json, locales/ja.json, package-lock.json, THIRD_PARTY_NOTICES.md, packages/app/public/THIRD_PARTY_NOTICES.md, SECURITY.md, docs/adr/0018-wasm-xsd-validation-spike-s4.md, docs/adr/0007-dev-server-csp-and-styles.md, docs/feature-matrix.md, docs/IMPLEMENTATION_PLAN.md, CHANGELOG.md

### Added

- **XSD 1.0 validation in the app (`ADR-0018`):** toolbar "XSD validation…" dialog (`xsdDialogDom.ts`, `bindXsdDialog.ts`, `xsdValidation.ts`) validates the active document against user-selected `.xsd` files or a folder, with an optional `catalog*.xml` parsed as an OASIS catalog. Results are stored per tab, shown in the diagnostics list and as editor markers plus a summary in the result box, and cleared when the text changes. `packages/app/src/xsd/xsdBundle.ts` builds the `ResourceBundle` from the selection (6 tests).
- **XSD worker (`packages/workers`):** `xsdEngine.ts` (`libxml2-wasm` adapter with `XML_PARSE_NOENT | XML_PARSE_NO_XXE`, UTF-8 instance parsing, per-call input provider with cleanup, `dispose()`, structured diagnostics with line/offset/XPath, `VALIDATION_ENGINE_ERROR` mapping, unresolved-import warnings), `xsdWorker.ts` and `xsdProtocol.ts` (own versioned RPC), `xsdClient.ts` (one short-lived Worker per run; 30 s timeout and cancel terminate it). 18 new unit tests including XXE, entity, broken-schema, and non-well-formed cases. The engine is lazy-loaded and not exported from the package barrel.
- **`@xmlens/project`:** `toEngineFileMap(bundle)` (replaces the spike-local `engineUriMap`) and `findNonAsciiSchemaReferences(bundle)` (warning for raw non-ASCII `schemaLocation`), 3 tests.
- **Locale keys (en/ja):** `toolbar.xsd`, `xsd.dialog.*`, `xsd.result.*`, and the previously unregistered `diagnostics.xsd.*`, `diagnostics.bundle.*`, `diagnostics.resolver.*`, `diagnostics.catalog.*`, `diagnostics.reference.*` keys (`diagnostics.manifest.*` remains unregistered until a UI shows it).
- **E2E:** `tests/e2e/xsd.spec.ts` (en/ja, axe on the dialog and on the invalid-result state, edit clears the stale result). Chromium only was run locally; Firefox and WebKit run in CI.

### Changed

- **Dependency (`package.json` of `@xmlens/workers`, `package-lock.json`):** added `libxml2-wasm@0.7.2` (exact; license `MIT` verified from its `package.json`, bundled libxml2 is MIT; single maintainer, pre-1.0, last published 2026-09-07). It is about 418 KB gzip, so it needed approval under `AGENTS.md` section 11: granted by the maintainer on 2026-12-05 on condition of lazy loading, which is how it ships (separate `lib-*.js` chunk loaded only inside the XSD worker). The main entry chunk grew from 229 kB to 285 kB minified because the bundle builder and locale keys are now in it.
- **CSP (`packages/app/index.html`, `vite.config.ts`):** `script-src 'self' 'wasm-unsafe-eval'` (production and `vite serve`), approved by the maintainer on 2026-12-05. `'wasm-unsafe-eval'` permits WebAssembly compilation only, not JS `eval`. `scripts/csp-build.test.mjs` now asserts the exact token `'unsafe-eval'` is absent. `vite.config.ts` also sets `worker.format: 'es'` so the worker can use dynamic import.
- **Notices (`scripts/generate-notices.mjs`, `THIRD_PARTY_NOTICES.md`, `packages/app/public/THIRD_PARTY_NOTICES.md`):** the generator reproduces additional `LICENSE.<name>` files of a package (needed for the libxml2 license shipped inside `libxml2-wasm`).
- **Documentation (`docs/adr/0018-...`, `docs/adr/0007-...`, `docs/feature-matrix.md`, `docs/IMPLEMENTATION_PLAN.md`, `SECURITY.md`):** `ADR-0018` marked implemented with implementation notes; Open decision #3 closed; CSP strings updated.

## [DEV-0048] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** spikes/wasm-xsd/harness.ts, spikes/wasm-xsd/run.mjs, spikes/wasm-xsd/run-browser.mjs, spikes/wasm-xsd/browser/main.ts, spikes/wasm-xsd/browser/worker.ts, spikes/wasm-xsd/browser/index.html, spikes/wasm-xsd/package.json, spikes/wasm-xsd/package-lock.json, spikes/wasm-xsd/tsconfig.json, spikes/wasm-xsd/README.md, tsconfig.json, spikes/wasm-xsd/results/node-linux-x64.json, spikes/wasm-xsd/results/browser-chromium.json, docs/adr/0018-wasm-xsd-validation-spike-s4.md, docs/adr/0009-resource-resolution-catalogs-and-security.md, docs/IMPLEMENTATION_PLAN.md, docs/feature-matrix.md, AGENTS.md, CHANGELOG.md

### Added

- **Spike S4 (`spikes/wasm-xsd/`):** isolated harness (own `package.json` and lockfile; `xmllint-wasm@5.3.0` and `libxml2-wasm@0.7.2` are not workspace members and not root dependencies) that validates a multi-file XSD set (`xs:include` with dot-segments, catalog-mapped `http(s)` `xs:import`, percent-encoded CJK `xs:import`) with both candidates fed only from a `buildResourceBundle` result. Includes Node measurements (latency, scaling with file count, 1 to 13 MB instances, RSS), security and diagnostic probes (XXE, entity amplification, missing/non-ASCII/cyclic schema references), and a Chromium Worker check under the application's CSP. Raw results are committed under `spikes/wasm-xsd/results/`.
- **`docs/adr/0018-wasm-xsd-validation-spike-s4.md` (`Proposed`):** recommends `libxml2-wasm` (fallback `xmllint-wasm`), records adapter rules (`XML_PARSE_NOENT | XML_PARSE_NO_XXE`, per-session global input provider, `dispose()`, Worker termination for cancellation), and lists follow-ups and unverified items.

### Changed

- **`docs/adr/0018-...` status:** records the maintainer's approval (2026-12-05) of the `libxml2-wasm` size exception (lazy-loaded) and of adding `'wasm-unsafe-eval'` to `script-src`; neither is implemented yet.
- **Documentation (`docs/IMPLEMENTATION_PLAN.md` Open decision #3, `docs/feature-matrix.md` XSD row, `docs/adr/0009-resource-resolution-catalogs-and-security.md` status line, `AGENTS.md` §2):** point to the Spike S4 result; root `tsconfig.json` excludes `spikes/wasm-xsd/**` (its candidates are installed only in that folder, so it has its own `tsconfig.json`). No decision in `ADR-0009` is contradicted. Neither candidate is added to `package.json`, and `packages/app/index.html` CSP is unchanged: both candidates need `'wasm-unsafe-eval'` under the current `script-src 'self'` (verified in Chromium) and are above the `100 KB` gzip approval threshold, so both need maintainer approval. Firefox, WebKit, and real-schema-set measurements remain `unverified`.

## [DEV-0047] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/app/src/main.ts, packages/app/src/app/, vite.config.ts, AGENTS.md, docs/feature-matrix.md, CHANGELOG.md

### Changed

- **Split the monolithic `packages/app/src/main.ts` (3,166 lines) into cohesive modules under `packages/app/src/app/` with no behavior change:** `context.ts` (`AppState`, `AppActions`, `AppContext`, `createAppContext()`), `workbenchDom.ts`, `view.ts`, `analysisScheduling.ts`, `checkPipeline.ts`, `tabActions.ts`, `bind*.ts` event wiring, plus `prefs.ts`, `constants.ts`, `catalogs.ts`, `dom.ts`. `main.ts` is now a ~45-line entry point. The code was moved mechanically (state variables became `ctx.state.*`, cross-module calls go through `ctx.actions`); Chromium e2e (35 tests), lint, typecheck, and unit tests pass unchanged. Firefox/WebKit e2e were not run locally.
- **`vite.config.ts`:** `build.rollupOptions.output.manualChunks` moves `@codemirror/*` and `@lezer/*` into a `vendor-codemirror` chunk (entry chunk 607 kB -> 229 kB minified), which removes the 500 kB chunk-size warning. No lazy loading was introduced, so startup behavior is unchanged.
- **Documentation (`AGENTS.md` §3, `docs/feature-matrix.md`):** documented the new `packages/app/src/app/` layout and how to add a feature.

## [DEV-0046] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/project/src/manifest.ts, packages/project/src/manifest.test.ts, packages/project/src/index.ts, packages/app/src/projectStorage/indexedDbFs.ts, packages/app/src/projectStorage/indexedDbFs.test.ts, packages/app/package.json, package.json, package-lock.json, docs/adr/0008-xml-project-model-and-packages.md, docs/feature-matrix.md, docs/IMPLEMENTATION_PLAN.md, CHANGELOG.md

### Added

- **`xmlens.project.json` manifest (`packages/project/src/manifest.ts`, 9 tests):** schemaVersion 1 intent-only manifest (`roots`, `catalogs`, `roleOverrides`, `limits`, `scenarios`) with `parseProjectManifest` / `parseProjectManifestBytes` / `validateProjectManifest`, deterministic `serializeProjectManifest`, and `loadProjectManifest` / `saveProjectManifest` over `ProjectFileSystem`. Untrusted-input handling: 1 MiB cap, paths normalized via `normalizeProjectPath`, permission-like keys and `files` inventory ignored with warnings, `limits` can only lower `BUNDLE_HARD_LIMITS`, invalid entries dropped with structured diagnostics (`MANIFEST_*`, keys constant-only, not yet in `locales/*.json`).
- **IndexedDB `ProjectFileSystem` (`packages/app/src/projectStorage/indexedDbFs.ts`, 7 tests):** `IndexedDbFs` with `ifVersion` optimistic concurrency, per-project monotonic version tokens, project registry helpers (`createProject`, `listProjects`, `deleteProject`), and a best-effort `requestPersistentStorage()`. Not yet wired into the UI. `@xmlens/project` is now an `@xmlens/app` workspace dependency.

### Changed

- **Dependencies (`package.json`, `package-lock.json`):** added dev-only `fake-indexeddb@6.2.9` (license Apache-2.0, verified from the npm registry; actively maintained, last published 2026-12-04) for IndexedDB adapter unit tests. It is not bundled into the app.
- **Documentation (`docs/adr/0008-xml-project-model-and-packages.md`, `docs/feature-matrix.md`, `docs/IMPLEMENTATION_PLAN.md`):** recorded the manifest v1 field set and IndexedDB layout; open decision 11 marked Decided (maintainer approved the schemaVersion 1 field set on 2026-12-05).

## [DEV-0045] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/project/src/referenceExtractor.ts, packages/project/src/referenceExtractor.test.ts, packages/project/src/resourceBundle.ts, packages/project/src/resourceBundle.test.ts, packages/project/src/xmlBytes.ts, packages/project/src/xmlBytes.test.ts, packages/project/src/testBytes.ts, packages/project/src/index.ts, docs/adr/0009-resource-resolution-catalogs-and-security.md, docs/feature-matrix.md, AGENTS.md, CHANGELOG.md

### Added

- **`ReferenceExtractor` (`packages/project/src/referenceExtractor.ts`):** `createGenericReferenceExtractor()` extracts declared references with the existing pinned `saxes` dependency: `DOCTYPE` `SYSTEM`/`PUBLIC` identifiers, `xml-model` processing instructions, `xsi:schemaLocation` pairs (odd token count warns), `xsi:noNamespaceSchemaLocation`, `xs:import`/`include`/`redefine`, `xsl:import`/`include`, and `sch:include`, matched by namespace URI (prefix-independent), with start-of-construct line/column/UTF-16 offset ranges and structured diagnostics. External DTD subsets and entities are never fetched or expanded. `xml:base` is not applied.
- **Async `buildResourceBundle` (`packages/project/src/resourceBundle.ts`):** deterministic breadth-first closure from a root URI (or `rootBytes` for unsaved buffers) using the synchronous `ResourceResolver` and `ProjectFileSystem`; cycle detection (reported as `info`), `maxDepth`/`maxFiles`/`maxTotalBytes`/`maxBytesPerFile` limits that can only be lowered (`BUNDLE_HARD_LIMITS`, larger requests clamped with a diagnostic), `AbortSignalLike` cancellation (`{ ok: false, reason: 'aborted' }`), no network access (`external-network` unresolved), optional host `loadLayerBytes` for profile/attached/catalog-external layers, dependency `edges`, recorded `versions`, defensive byte copies, and `structuredClone`-safe output with a typed complete/partial/failed result.
- **Pure UTF-8/UTF-16 document decoder (`packages/project/src/xmlBytes.ts`):** `decodeDocumentBytes` (BOM / XML-declaration aware via `detectXmlEncoding`, strict malformed-input rejection, optional host `decodeText` for other encodings) because `TextDecoder` is unavailable under `lib: ["ES2022"]`.
- **Tests (`packages/project/src/*.test.ts`, `testBytes.ts`):** 14 extractor, 18 bundle, and 5 decoder tests (CJK names, astral characters, CRLF, UTF-16, entity-expansion attempt, cycles, every limit, abort, order stability, isolation, `structuredClone`). `@xmlens/project` now has 134 unit tests.

### Changed

- **Documentation (`docs/adr/0009-resource-resolution-catalogs-and-security.md`, `docs/feature-matrix.md`, `AGENTS.md` §3):** Recorded the implemented extractor and bundle builder, the backward-compatible `ResourceBundle` extension (`edges`, `versions`, typed `unresolved` reasons), limits, and remaining gaps (`xml:base`, dynamic URIs, async `load()`, WASM consumption in Spike S4). Diagnostic keys (`REFERENCE_`, `BUNDLE_`, `XML_BYTES_`) are string constants only and are not yet registered in `locales/*.json`; registration happens when the app renders them. Bundle limits are engineering estimates and remain `unverified` on real devices. A JavaScript `Map` and `Uint8Array` cannot be frozen, so bundle immutability is by contract plus `structuredClone` for workers.

## [DEV-0044] - 2026-12-05

- **Sync:** direct
- **Tool:** AI Studio
- **Refs:** packages/project/src/index.ts, packages/project/src/projectPath.ts, packages/project/src/projectPath.test.ts, packages/project/src/projectFileSystem.ts, packages/project/src/projectFileSystem.test.ts, packages/project/src/resourceResolver.ts, packages/project/src/resourceResolver.test.ts, docs/adr/0008-xml-project-model-and-packages.md, docs/adr/0009-resource-resolution-catalogs-and-security.md, docs/feature-matrix.md, AGENTS.md, CHANGELOG.md

### Added

- **Project path safety, `ProjectFileSystem` interface + `MemoryFs`, and synchronous `ResourceResolver.locate()` in `packages/project/` (M3 P0):**
  - `packages/project/src/projectPath.ts` & `projectPath.test.ts` (9 unit tests): implemented pure ES2022 `normalizeProjectPath` (Unicode NFC, `/` unification, `.`/empty segment removal, typed error codes for empty paths, control chars including NUL, root-escaping `..`, leading `/`, Windows drives, UNC paths, and Windows reserved device names `CON`/`PRN`/`AUX`/`NUL`/`COM1`–`COM9`/`LPT1`–`LPT9` with or without extensions) and `findCaseCollisions` (case-sensitive canonical storage with case-folded warning groups).
  - `packages/project/src/projectFileSystem.ts` & `projectFileSystem.test.ts` (4 unit tests): defined `ProjectFileSystem` (`stat`, `list`, `read`, `write`, `remove` operating on raw `Uint8Array` bytes with `ifVersion` optimistic concurrency tokens and typed `FsResult` errors instead of throwing) and `MemoryFs` (enforcing `normalizeProjectPath` and defensive `Uint8Array` copies on `write` and `read`). Browser storage adapters (IndexedDB, File System Access API) remain unimplemented in `packages/app`.
  - `packages/project/src/resourceResolver.ts` & `resourceResolver.test.ts` (5 unit tests): implemented `createResourceResolver` returning a pure, synchronous `ResourceResolver.locate()` resolving preloaded layers in `ADR-0009` §6 order (`Catalog → Project files → Profile Pack → User-attached → not-found`) with structured `ResolverTraceStep[]` traces, `normalizeResourceComparisonUri` (`ADR-0016` Decision #1: unencoded Japanese IRIs and `%XX`/`%xx` URIs resolve identically across layers), `untitled:N` non-hierarchical base guard (`ADR-0016` Decision #2: relative paths rejected as `reason: 'invalid'` with `RESOLVER_RELATIVE_FROM_UNTITLED`, while permitting absolute URIs, `#fragment`-only references, and catalog `publicId`/`systemId` matches), and no-network handling for external `http:`/`https:`/`ftp:` URIs (`reason: 'not-found'` + `RESOLVER_EXTERNAL_NETWORK_DISABLED`). Re-exported public symbols from `packages/project/src/index.ts` (`97` total unit tests in `@xmlens/project`).
  - Note: `RESOLVER_DIAGNOSTIC_KEYS` (`diagnostics.resolver.*`) and `CATALOG_DIAGNOSTIC_KEYS` remain constant-only exports; `locales/en.json` and `locales/ja.json` registration is deferred to the future UI task.

### Changed

- **Architecture & roadmap documentation (`docs/adr/0008-xml-project-model-and-packages.md`, `docs/adr/0009-resource-resolution-catalogs-and-security.md`, `docs/feature-matrix.md`, `AGENTS.md`):**
  - Updated `ADR-0008` with `ProjectFileSystem`, `projectPath`, and `MemoryFs` implementation status while keeping `xmlens.project.json`, IndexedDB, and File System Access API adapters marked pending.
  - Updated `ADR-0009` to distinguish implemented synchronous `ResourceResolver.locate()` from unimplemented `ResourceBundle`, `ReferenceExtractor`, and async `load()`, and recorded backward-compatible `FsResult` / `ResolverTraceStep[]` / `Diagnostic[]` type refinements over the non-normative sketch.
  - Updated `docs/feature-matrix.md` §7 (`Resource Resolver` remains `Partial (M3)`; `Project model` notes updated) and `AGENTS.md` §3 (`packages/project/` summary).

## [DEV-0043] - 2026-12-05

- **Sync:** direct
- **Tool:** AI Studio
- **Refs:** packages/core/src/index.ts, packages/project/package.json, packages/project/src/index.ts, packages/project/src/catalog.ts, packages/project/src/catalog.test.ts, package-lock.json, docs/adr/0009-resource-resolution-catalogs-and-security.md, docs/adr/0016-uri-resolution-spike-r1.md, docs/feature-matrix.md, AGENTS.md, CHANGELOG.md

### Added

- **OASIS XML Catalogs 1.1 parser and synchronous resolution engine (`packages/project/src/catalog.ts`, `packages/project/src/catalog.test.ts`, Spike R1 Part 2):**
  - Implemented `parseCatalog`, `resolveCatalogEntry`, `normalizePublicId`, `unwrapPublicIdUrn`, `normalizeCatalogUri`, `CATALOG_DIAGNOSTIC_KEYS`, `DEFAULT_MAX_CATALOG_DEPTH` (`16`), `DEFAULT_MAX_CATALOG_VISITS` (`256`), and `DEFAULT_MAX_CATALOG_DIAGNOSTICS` (`100`) as DOM-free pure ES2022 TypeScript (`lib: ["ES2022"]`, zero `TextEncoder`/`URL`/`fetch`/`DOMParser` usage).
  - Supports OASIS XML Catalogs 1.1 namespace (`urn:oasis:names:tc:entity:xmlns:xml:catalog`) elements `catalog`, `group`, `public`, `system`, `uri`, `rewriteSystem`, `rewriteURI`, and `nextCatalog`, with `<group>` / `<catalog>` `xml:base` (`resolveReference`) and `prefer` inheritance (defaulting omitted root `prefer` to `'system'`), §6.2 public ID whitespace normalization, §6.3 UTF-8 `%HH` catalog URI normalization (including Japanese/CJK IRIs and RFC 2396 §2.4 excluded characters while exempting `#`, `%`, `[`, `]`), and §6.4 / RFC 3151 `urn:publicid:` single-pass unwrapping.
  - Implements §7.1.1 / §7.1.2 external identifier resolution (`system` → longest normalized `rewriteSystem` → `public` respecting inherited `prefer`, plus `urn:publicid:` conflict error recovery) and §7.2.1 / §7.2.2 URI reference resolution (`urn:publicid:` delegation, exact `uri` → longest normalized `rewriteURI`), immediate `nextCatalog` queue insertion with cycle/depth/visit caps, structured `CatalogTraceStep[]` execution trace, external DTD/entity guards (`AGENTS.md` §4.2.5), and `CATALOG_UNSUPPORTED_ENTRY` warning diagnostics (`line`, `column`, `offset`) for `delegate*`, `*Suffix`, and unknown catalog-namespace elements.
  - Note: `CATALOG_DIAGNOSTIC_KEYS` are exported string constants (`catalog.*`); registration into `locales/en.json` and `locales/ja.json` is deferred to the future UI/app wiring milestone (`locales/*.json` untouched in this change).
  - Added 20 unit tests in `packages/project/src/catalog.test.ts` covering all supported elements, precedence/tie-breaking, inheritance, normalization, `urn:publicid:`, `nextCatalog` loops/caps, unsupported element warnings, DTD/entity guards, malformed XML, and CJK inputs (`79` total unit tests in `@xmlens/project`).

### Changed

- **`@xmlens/core` diagnostic source & `@xmlens/project` dependencies (`packages/core/src/index.ts`, `packages/project/package.json`, `package-lock.json`, `packages/project/src/index.ts`):**
  - Widened `Diagnostic['source']` in `packages/core/src/index.ts` to include `'resolver'` (`'parser' | 'xsd' | 'schematron' | 'core' | 'resolver'`) per `ADR-0008` §3.
  - Added `"@xmlens/core": "*"` and `"saxes": "6.0.0"` (matching `@xmlens/core`, MIT license, zero new third-party packages) to `packages/project/package.json`, refreshed `package-lock.json` offline, and re-exported all catalog APIs/types from `packages/project/src/index.ts`.
- **Documentation & architecture records (`docs/adr/0009-resource-resolution-catalogs-and-security.md`, `docs/adr/0016-uri-resolution-spike-r1.md`, `docs/feature-matrix.md`, `AGENTS.md`):**
  - Updated `ADR-0009` Unverified Item #3 with verified OASIS XML Catalogs 1.1 sections (§4.1.1, §4.1.2/§6.1, §6.2, §6.3, §6.4, §7.1.1/§7.1.2, §7.2.1/§7.2.2) retrieved `2026-12-05` and explicitly listed remaining deferred/unverified items (`delegate*`, `*Suffix`, `ResourceResolver` integration, real profile catalogs, WASM Spike S4).
  - Preserved `ADR-0016` `Status: Accepted (2026-12-05)` from `DEV-0042` and added Spike R1 Part 2 catalog normalization (`normalizeCatalogUri` vs. `normalizeUri`) and diagnostic key notes.
  - Updated `docs/feature-matrix.md` §3 (`Partial (M3)`) and §7 (`OASIS XML Catalogs resolution` → `Partial (M3)` and `Resource Resolver` notes) and `AGENTS.md` §3 (`packages/project/` summary).

## [DEV-0042] - 2026-12-05

- **Sync:** direct
- **Tool:** AI Studio
- **Refs:** docs/adr/0016-uri-resolution-spike-r1.md, docs/feature-matrix.md, CHANGELOG.md

### Changed

- **Accepted `ADR-0016` and recorded maintainer Decisions #1–#3 (`docs/adr/0016-uri-resolution-spike-r1.md`, `docs/feature-matrix.md`):**
  - Updated `ADR-0016` `Status` to `Accepted (2026-12-05)` and replaced provisional defaults with maintainer-approved Decisions #1–#3:
    1. Non-ASCII (Japanese) IRIs stay passthrough in `packages/project/src/uri.ts`; the future `ResourceResolver` matching boundary will normalize to UTF-8 `%XX` for comparison after verifying catalog-matching normalization details against the OASIS XML Catalogs 1.1 specification text (**not yet implemented**).
    2. `resolveReference` keeps strict RFC 3986 §5.2.2/§5.2.3 behavior (`'untitled:1'` + `'schema.xsd'` → `'untitled:schema.xsd'`); the future `ResourceResolver` will reject relative-path references from `untitled:N` documents as `invalid` (`reason: 'invalid'`) with a diagnostic prompting the user to save to a Project, while permitting absolute URIs, `#fragment`-only references, and catalog `publicId` / `systemId` matches (**not yet implemented**).
    3. `normalizeUri` stays scoped strictly to RFC 3986 §6.2.2 minimal syntax normalization (scheme/host lowercasing, userinfo case preservation, unreserved `%XX` decoding, uppercase `%XX` hex, `removeDotSegments`, empty-port removal) with §6.2.3 scheme-based normalization excluded (**already implemented** in `packages/project/src/uri.ts`).
  - Explicitly separated implemented `packages/project/src/uri.ts` functionality from unimplemented `ResourceResolver` / OASIS XML Catalogs 1.1 follow-up tasks in `docs/adr/0016-uri-resolution-spike-r1.md` and aligned `docs/feature-matrix.md` §7 `Resource Resolver` notes with `ADR-0016` `Accepted`.

## [DEV-0041] - 2026-12-05

- **Sync:** direct
- **Tool:** AI Studio
- **Refs:** packages/project/package.json, packages/project/tsconfig.json, packages/project/src/index.ts, packages/project/src/uri.ts, packages/project/src/uri.test.ts, spikes/r1-uri/tsconfig.json, spikes/r1-uri/uri.ts, spikes/r1-uri/uri.test.ts, package.json, package-lock.json, eslint.config.mjs, docs/adr/0016-uri-resolution-spike-r1.md, docs/feature-matrix.md, AGENTS.md, CHANGELOG.md

### Added

- **DOM-free `@xmlens/project` workspace (`packages/project/`):**
  - Created `packages/project/package.json` (`@xmlens/project`, `private: true`, `"type": "module"`, zero external dependencies), `packages/project/tsconfig.json` (`"lib": ["ES2022"]`, `"strict": true`, `"noUncheckedIndexedAccess": true`, `"exactOptionalPropertyTypes": true`), and `packages/project/src/index.ts`.
  - Promoted the pure TypeScript RFC 3986 URI reference parser and resolver (`parseUri`, `removeDotSegments`, `mergePaths`, `recomposeUri`, `resolveReference`, `ParsedUri`, `ResolveReferenceOptions`) from `spikes/r1-uri/` into `packages/project/src/uri.ts` and added minimal RFC 3986 §6.2.2 syntax-based normalization (`normalizeUri`: scheme/host lowercasing while preserving userinfo case, unreserved `%XX` decoding before `removeDotSegments`, uppercase `%XX` hex normalization, empty-port removal, §6.2.3 excluded, `undefined` vs `""` preserved, non-ASCII IRI / malformed `%` passthrough).
  - Preserved all 23 RFC 3986 §5.4.1 normal, 19 §5.4.2 abnormal (+ non-strict), §5.2.4, Appendix B, and XMLens edge-case vectors verbatim in `packages/project/src/uri.test.ts` and added `normalizeUri` unit tests (including Japanese unencoded IRIs, `%e6%b3%95` UTF-8 triplets, IPv6 hosts, empty ports, malformed `%`, and idempotency).

### Changed

- **Build, typecheck, and ESLint DOM-free guards (`package.json`, `package-lock.json`, `eslint.config.mjs`):**
  - Updated `package.json` `typecheck` script to run `tsc -p packages/project/tsconfig.json --noEmit` in place of `spikes/r1-uri/tsconfig.json` and synced `package-lock.json` for the `@xmlens/project` workspace with zero external dependency changes.
  - Applied ESLint `no-restricted-globals` to `packages/project/**/*.ts` alongside `packages/core/**/*.ts`, `packages/viz/**/*.ts`, and `spikes/large-doc/**/*.ts`, adding `indexedDB`, `caches`, `URL`, and `URLSearchParams` to the restricted globals list.
- **Documentation (`docs/adr/0016-uri-resolution-spike-r1.md`, `docs/feature-matrix.md`, `AGENTS.md`):**
  - Updated `ADR-0016` (keeping `Status: Proposed`) to reflect promotion to `packages/project`, `normalizeUri` scope, provisional default behaviors for Open Decisions #1–#3 (maintainer confirmation still required), and remaining unverified/unimplemented M3 items (OASIS XML Catalogs 1.1, `ResourceResolver`, `ResourceBundle`, browser parity).
  - Updated `docs/feature-matrix.md` §7 `Resource Resolver` to `Partial (M3)` and updated `AGENTS.md` §3/§5 to reflect `packages/project/` workspace creation.

### Removed

- **Retired Spike R1 Part 1 directory (`spikes/r1-uri/`):** Removed `spikes/r1-uri/tsconfig.json`, `spikes/r1-uri/uri.ts`, and `spikes/r1-uri/uri.test.ts` after promoting and expanding the implementation in `packages/project/`.

## [DEV-0040] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** packages/app/src/editor/xmlEditorCore.ts, packages/app/src/editor/xmlEditorCore.test.ts, tests/e2e/outline.spec.ts, CHANGELOG.md

### Fixed

- **CI E2E failure on `outline.spec.ts` virtualization test (introduced by DEV-0038):**
  - Added an explicit `tabindex="0"` to the CodeMirror content attributes (`createXmlEditorAriaAttributes`) so axe `scrollable-region-focusable` passes when the editor `.cm-scroller` becomes scrollable for tall documents; updated the matching unit test.
  - Fixed the E2E search step: CodeMirror commits a typed query on keyup, so the first `Enter` only commits it. The test now presses `Enter` twice and waits for `data-caret-offset` to move before pressing `Escape`.

## [DEV-0039] - 2026-12-05

- **Sync:** direct
- **Tool:** Claude Code
- **Refs:** CLAUDE.md, AGENTS.md, CHANGELOG.md

### Added

- **Claude Code support (`CLAUDE.md`):** Added `CLAUDE.md` importing `AGENTS.md` so Claude Code reads the shared rulebook, with notes on tool alternation, the AI Studio safety-net rules, and the changelog flow.
- **Tool handoff procedure (`AGENTS.md` §13):** Documented the session-start handoff check (sync `main`, read `git log`/`CHANGELOG.md`, run `npm run check`, detect and repair half-finished AI Studio work), the session-end rule, and shared `DEV-NNNN` numbering across Google AI Studio and Claude Code (optional `Tool:` line).

### Changed

- **AI Studio-specific rules (`AGENTS.md` header, CRITICAL and PRE-FLIGHT boxes):** Stated that these rules apply to every tool and added a Claude Code note for `public/assets/aistudio/`. No AI Studio rule, script, or `metadata.json` was removed.

## [DEV-0038] - 2026-12-05

- **Sync:** direct
- **Refs:** packages/app/src/outline/outlineSourceSignature.ts, packages/app/src/outline/outlineTreeModel.ts, packages/app/src/outline/OutlinePanel.tsx, packages/app/src/styles.css, packages/app/src/outline/outlineTreeModel.test.ts, tests/e2e/outline.spec.ts, spikes/large-doc/benchmark.ts, spikes/large-doc/run-benchmark.mjs, spikes/large-doc/generator.test.ts, docs/adr/0015-ui-framework.md, docs/adr/0017-large-document-tiers.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- **Outline virtual scrolling (`packages/app/src/outline/` & `packages/app/src/styles.css`):**
  - Added pure DOM-free virtual window and scroll-target helpers (`OUTLINE_VIRTUALIZATION_THRESHOLD = 500`, `OUTLINE_ROW_HEIGHT_PX = 28`, `OUTLINE_VIRTUAL_OVERSCAN = 8`, `computeOutlineVirtualWindow`, `computeScrollTopForOutlineRow`) in `packages/app/src/outline/outlineTreeModel.ts`, preserving exact non-virtualized DOM output for trees at or below `500` visible rows.
  - Updated `packages/app/src/outline/OutlinePanel.tsx` to virtualize trees exceeding `500` visible rows using fixed `28px` rows (`24px` `.outline-toggle` + `2px` vertical padding + `2px` border, uniform across Light/Dark/High-contrast themes via single-line `.outline-qname` ellipsis + combined `qname — namespaceURI` `title`), sibling `.outline-spacer-top` / `.outline-spacer-bottom` divs outside `<ul role="tree">` inside `.outline-virtual-stage`, `.is-pinned-outside` absolute positioning so out-of-window roving-`tabindex` items remain attached inside `role="tree"` without dropping focus to `<body>` during manual scroll, synchronous `isCommittingRenderRef` focus restoration (`el.focus({ preventScroll: true })`), `rAF`-throttled scroll + `ResizeObserver` + `window.resize` metrics sync, keyboard (`Arrow*`/`Home`/`End`) scroll positioning, and caret-sync scrolling (`!effectiveTreeFocus`). Dynamic spacer heights and pinned `top` offsets are set solely via CSSOM properties in `useLayoutEffect` under unchanged `style-src 'self'` CSP with zero new dependencies or locale keys.
  - Added Vitest unit tests in `packages/app/src/outline/outlineTreeModel.test.ts` covering `computeOutlineVirtualWindow` and `computeScrollTopForOutlineRow` (threshold boundary `500`/`501`, head/middle/tail clamping, zero viewport, custom overscan, `pinnedIndex` placement, `stageOffsetTop`, and invalid indices) and added Playwright E2E coverage in `tests/e2e/outline.spec.ts` (`2,500`-item XML in `en`/`ja`, bounded rendered `treeitem` count, `.outline-spacer-*` heights, `End`/`Home`, manual-scroll `.is-pinned-outside` focus retention, search-driven caret sync to distant row `2400`, and Chromium/WebKit `wcag22aa` `axe` while skipping Firefox × `axe` per `DEV-0026`; **`unverified`** pending CI `e2e` because Playwright browsers are absent locally).
- **Signature benchmark instrumentation (`spikes/large-doc/` & `packages/app/src/outline/outlineSourceSignature.ts`):**
  - Extracted pure `ES2022` `outlineSourceSignature.ts` (re-exported from `outlineTreeModel.ts`) so `spikes/large-doc/benchmark.ts` measures `computeOutlineSourceSignature` directly on `1 MiB` isolated runs (`Node v22.23.5`: `3.921 ms` `flat`, `4.261 ms` `medium-depth`, `2.954 ms` `realistic-akn-cjk`) without altering `DEV-0037` runtime behavior.

### Changed

- **Documentation & CI sync (`docs/adr/0017-large-document-tiers.md`, `docs/adr/0015-ui-framework.md`, `docs/feature-matrix.md`):**
  - Recorded `DEV-0037` (`commit 6dd111c`) GitHub Actions CI run `47479690903` (`Success`, `3m33s`) and documented the `1 MiB` `computeOutlineSourceSignature` overhead (`~2.95–4.26 ms`), post-edit timing behavior (`150 ms` XPath debounce routes through worker `getXPathAtOffset` while `300 ms + 100 ms + buildOutline` runs; fast path accelerates cursor movement without edits), and defensive `'truncated'` fallback under `1 MiB` while keeping `ADR-0017` `Status: Proposed`, Open Decisions `#1`, `#2`, `#4`–`#6`, `MAX_PREVIEW_BYTES` (`1 MiB`), and worker timeouts unchanged.
  - Recorded `DEV-0038` production bundle impact (`699,134` B raw / `211,017` B code/markup gzip9, `~13.4%` of §7's `1.5 MB` budget) and explicitly kept virtual-scroll `outline.spec.ts` CI verification, screen-reader readout, real-device scroll/render performance, browser `Ctrl+F` find limitation on unrendered rows, and live browser cursor XPath latency marked **`unverified`**.

## [DEV-0037] - 2026-12-05

- **Sync:** direct
- **Refs:** packages/app/src/outline/outlineTreeModel.ts, packages/app/src/outline/outlineStore.ts, packages/app/src/xpathCursor.ts, packages/app/src/main.ts, packages/app/src/outline/outlineTreeModel.test.ts, packages/app/src/xpathCursor.test.ts, docs/adr/0017-large-document-tiers.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- **Outline-backed cursor XPath fast path & lightweight source signature (`packages/app`):**
  - Added DOM-free `OutlineSourceSignature`, `computeOutlineSourceSignature`, and `outlineSourceSignaturesMatch` in `packages/app/src/outline/outlineTreeModel.ts` (UTF-16 `length` plus two independent 32-bit hashes stored per tab on `TabOutlineEntry` via `outlineStore.applyWorkerOutcome` instead of duplicating full XML strings in memory), resetting `sourceSignature` to `null` on non-node outline states while preserving completed signatures across tab switches (`invalidateTab` only bumps in-flight epochs).
  - Added DOM-free `xpathStatusFromOutlineResult` and `resolveCursorXPathFromOutline` in `packages/app/src/xpathCursor.ts`, resolving cursor XPath synchronously via `@xmlens/core` `getXPathFromOutline` only when `!isComposing`, `outlineState.kind === 'ok'` (falling back on `'truncated'` outlines because `maxNodes` truncation drops trailing elements and would alter sibling indices or ancestor paths), and `OutlineSourceSignature` matches `currentText`.
  - Added Vitest unit tests in `packages/app/src/outline/outlineTreeModel.test.ts` and `packages/app/src/xpathCursor.test.ts` covering `'ok'` fast-path hits, `'truncated'` / text-mismatch / non-ready / IME-composing fallbacks, and full parity with `getXPathAtOffset` across namespaces, BOM, CJK text, and tag boundaries.

### Changed

- **Wired outline-backed cursor XPath lookup in `packages/app/src/main.ts`:** Updated `runOutlineBuildForTab` to store `computeOutlineSourceSignature(xmlText)` on `outlineStore`, and updated `runXPathLookupForTab` to resolve `#status-xpath` synchronously via `resolveCursorXPathFromOutline` when eligible and fall back transparently to `xpathWorkerClient.getXPathAtOffset` otherwise, preserving existing stale-discard guards (`epoch`, `sentText`, `sentOffset`, `isComposing`), `MAX_PREVIEW_BYTES` (`1 MiB`), and worker timeouts without altering `@xmlens/core` or `@xmlens/workers` public APIs.
- **CI & ADR documentation sync (`docs/adr/0017-large-document-tiers.md`, `docs/feature-matrix.md`):** Recorded `DEV-0036` (`commit abb75c2`) GitHub Actions CI run `47309892119` (`Success`, `4m16s`), marked `ADR-0017` Open Decision #3 `Approved & Implemented (DEV-0037)` while keeping `ADR-0017` `Status: Proposed` and Open Decisions `#1`, `#2`, `#4`–`#6` open, and kept browser-side metrics including perceived cursor XPath latency explicitly **`unverified`**.

## [DEV-0036] - 2026-12-04

- **Sync:** direct
- **Refs:** packages/core/src/xpathAtOffset.ts, packages/core/src/index.ts, packages/core/src/xpathAtOffset.test.ts, spikes/large-doc/benchmark.ts, spikes/large-doc/run-benchmark.mjs, spikes/large-doc/generator.test.ts, docs/adr/0017-large-document-tiers.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- **DOM-free outline-indexed XPath lookup (`packages/core`):**
  - Added pure iterative `getXPathFromOutline(nodes: readonly OutlineNode[], offset: number): XPathFromOutlineResult` in `packages/core/src/xpathAtOffset.ts` (exported from `packages/core/src/index.ts`) using `findOutlineNodeAtOffset`, iterative `parentId` ancestor walking, and exponential-galloping subtree skipping (`O(totalSiblingsAlongPath)`) without re-parsing XML or calling `checkWellFormedness`, matching `getXPathAtOffset` tag-boundary (`start < offset < end`), offset-clamping (`NaN` / negative / `Infinity`), and `{ ok: true, segments, xpath, breadcrumb }` shape (`5,000+`-level iterative safe). Left un-wired in `packages/app` and `@xmlens/workers` pending maintainer approval of `ADR-0017` Open Decision #3.
  - Added `6` unit tests in `packages/core/src/xpathAtOffset.test.ts` verifying full parity with `getXPathAtOffset` across empty inputs, clamping, prologue/epilogue boundaries, namespaces/prefix redeclarations, mixed content/CDATA/comments/PIs/DOCTYPE entities, BOM/CJK/surrogate pairs, and `5,000`-level nesting.
- **Isolated Spike S5 execution & `getXPathFromOutline` column (`spikes/large-doc/`):**
  - Added `--isolate` mode to `spikes/large-doc/run-benchmark.mjs` spawning a fresh child `node` process per `(shape, size)` row with incremental per-row output, added `getXPathFromOutline` lookup-only timing (`buildOutline` reported separately) to `spikes/large-doc/benchmark.ts`, and added parity assertions to `spikes/large-doc/generator.test.ts`.

### Changed

- **Spike S5 bundler cleanup (`spikes/large-doc/run-benchmark.mjs`):** Replaced direct import of undeclared transitive dependency `esbuild` with `build` (`build: { ssr }`) from `vite` (declared in root `package.json` `devDependencies`) without adding any dependencies.
- **CI & benchmark documentation sync (`docs/adr/0017-large-document-tiers.md`, `docs/feature-matrix.md`):** Recorded `DEV-0035` (`commit 9a6aef1`) GitHub Actions CI run `47126744256` (`Success`, `6m25s`), kept `ADR-0017` at `Status: Proposed`, preserved `DEV-0035` non-isolated timings alongside new `DEV-0036` `--isolate` measurements (confirming the `5 MiB` vs. `10 MiB` `checkWellFormedness`/`buildOutline` inversion resolved monotonically across all sizes and `getXPathFromOutline` reduced `1–10 MiB` lookup to `0.669–7.336 ms` vs. `155.1–4,590.7 ms`), kept `MAX_PREVIEW_BYTES` (`1 MiB`) and worker timeouts unchanged, and kept browser-side metrics (`CodeMirror`, `postMessage`, `OutlinePanel` DOM, heap/GC, real hardware) explicitly **`unverified`**.

## [DEV-0035] - 2026-12-03

- **Sync:** direct
- **Refs:** package.json, eslint.config.mjs, spikes/large-doc/tsconfig.json, spikes/large-doc/generator.ts, spikes/large-doc/benchmark.ts, spikes/large-doc/generator.test.ts, spikes/large-doc/run-benchmark.mjs, docs/feature-matrix.md, docs/adr/0015-ui-framework.md, docs/adr/0017-large-document-tiers.md, CHANGELOG.md

### Added

- **Spike S5 large-document Node-only benchmark harness (`spikes/large-doc/`):**
  - Added strict DOM-free `ES2022` spike directory (`spikes/large-doc/tsconfig.json` wired into `npm run typecheck`, ESLint Node/DOM-free rules in `eslint.config.mjs`) with zero new npm dependencies and zero `Math.random()`.
  - Added deterministic synthetic XML generators (`spikes/large-doc/generator.ts`: `flat`, `medium-depth` cycling depth `50..200`, and `realistic-akn-cjk` Akoma Ntoso mixed content with Japanese text at `1 / 2 / 5 / 10 MiB`), Vitest smoke tests (`spikes/large-doc/generator.test.ts`), benchmark runner (`spikes/large-doc/benchmark.ts` measuring `@xmlens/core` `checkWellFormedness`, `buildOutline`, `computeXmlStats`, `getXPathAtOffset`, `formatXml` + `@xmlens/viz` `buildTreemapLayout`, `1` warmup + `5` measured runs reporting medians), and CLI script (`spikes/large-doc/run-benchmark.mjs`, supporting `--json`, `--sizes=...`, `--shapes=...`, and immediate per-row streaming).
- **`docs/adr/0017-large-document-tiers.md` (`Status: Proposed`):**
  - Recorded `DEV-0035` Spike S5 benchmark measurements (`Node v22.23.5`, `linux 4.19.0-gvisor x64`, `4` vCPUs, `cpuModel: unknown`, `12,288 MiB` RAM), code-backed bottleneck analysis (`getXPathAtOffset` full re-parse approaching `5s` worker timeout at `10 MiB`, `500,000` node/element truncation on `10 MiB flat`/`medium-depth`, `formatXml` `20.7x` character expansion, `3.8x` element-density divergence, non-virtualized `OutlinePanel.tsx`), staged size-tier options (**Option A** conservative `1 / 1–5 / >5 MiB` vs. **Option B** §5.4 hybrid bytes+elements), open maintainer decisions, and explicit **`unverified`** browser scope (CodeMirror rendering, worker `postMessage` clone cost, browser memory/GC, real hardware). Production `MAX_PREVIEW_BYTES` (`1 MiB`) remains unchanged.

### Changed

- Updated `docs/feature-matrix.md` (§5) and `docs/adr/0015-ui-framework.md` to record `DEV-0034` (`commit fb4c250`) GitHub Actions CI run `46875896771` (`Success`, `3m31s`) verifying `tests/e2e/treemap.spec.ts` (keyboard navigation, caret sync, SVG export, invalid XML, and Chromium/WebKit `wcag22aa` `axe`) and to reference `ADR-0017` (`Proposed`) for `Large-document tiered mode`, while keeping cross-browser PNG export behavior, Firefox × `axe` (`DEV-0026`), real-device IME, screen-reader readout, `5 MB`-document rendering performance, and `stats.*`/`treemap.*` `ja` translations (`needs-ja-review`) explicitly marked **`unverified`**.

## [DEV-0034] - 2026-12-02

- **Sync:** direct
- **Refs:** packages/app/src/treemap/TreemapPanel.tsx, packages/app/src/treemap/treemapModel.test.ts, docs/feature-matrix.md, docs/adr/0015-ui-framework.md, CHANGELOG.md

### Fixed

- **Treemap SVG tile focusability (`tests/e2e/treemap.spec.ts:89-90` CI failure across Chromium/Firefox/WebKit × `en`/`ja`):**
  - Verified root cause in Preact `11.2.0` (`node_modules/preact/src/diff/props.js`): when `namespace == SVG_NAMESPACE`, Preact skips HTML property normalization (`name in dom`) and applies attributes literally via `dom.setAttribute(name, value)`, so `tabIndex={isFocused ? 0 : -1}` on `<g>` emitted camelCase `tabIndex="0"` instead of lowercase `tabindex="0"`. Because SVG DOM attributes are case-sensitive, browsers did not treat `<g>` as focusable, causing both Playwright's `firstTile.focus()` (`tests/e2e/treemap.spec.ts:89-90`) and `TreemapPanel.tsx`'s `useEffect` `el.focus({ preventScroll: true })` to leave focus inactive.
  - Extracted hook-free `TreemapSvgCanvas` in `packages/app/src/treemap/TreemapPanel.tsx` and changed `<g>` from `tabIndex` to lowercase `tabindex={isFocused ? 0 : -1}` (declared on `SVGAttributes` in `preact/src/dom.d.ts`); audited all remaining SVG attributes in `TreemapPanel.tsx` and `packages/viz/src/treemapExport.ts` (`viewBox`, `<clipPath>`, `clip-path`, geometric/ARIA/`data-*` attributes, and lowercase-normalized Preact event props) with zero other casing issues found.
  - Added regression unit tests in `packages/app/src/treemap/treemapModel.test.ts` inspecting real `TreemapSvgCanvas` TSX VNode props (`'tabindex' in g.props === true`, `'tabIndex' in g.props === false`, zero `'style'`/`'tabIndex'` props anywhere in the SVG tree) and verifying `locales/en.json` / `locales/ja.json` `preview.sampleXml` tile ordering (`layout.terminalRects[0]` is `nodeId=8` `<num>`, depth `5`, matching `focusedNodeId` and SVG/table DOM order; `ArrowRight` shifts roving `tabindex=0` to `layout.terminalRects[1]`), confirming `tests/e2e/treemap.spec.ts` expectations match implementation order without modification.

### Changed

- Updated `docs/feature-matrix.md` (§5) and `docs/adr/0015-ui-framework.md` to record `DEV-0033` CI `e2e` facts (`89 passed / 4 approved skips / 6 failed` solely at `treemap.spec.ts:89-90`, confirming `DEV-0033`'s updated 4-tab `tests/e2e/stats.spec.ts` passed), `DEV-0034` bundle measurements (`688,208` B raw / `208,029` B code/markup gzip9 = `+28,249` B over `DEV-0027`, `~13.2%` of §7's `1.5 MB` budget), and explicit **`unverified`** status for `tests/e2e/treemap.spec.ts` re-verification (steps past line 90, keyboard nav, caret sync, SVG export, invalid XML, and Chromium/WebKit `axe`), cross-browser PNG export behavior, Firefox × `axe` (`DEV-0026`), real-device IME, screen reader, `5 MB` rendering performance, and `stats.*`/`treemap.*` `ja` translations (`needs-ja-review`).

## [DEV-0033] - 2026-12-02

- **Sync:** direct
- **Refs:** package.json, package-lock.json, eslint.config.mjs, scripts/csp-build.test.mjs, docs/i18n-guide.md, docs/feature-matrix.md, docs/adr/0015-ui-framework.md, locales/en.json, locales/ja.json, packages/viz/package.json, packages/viz/tsconfig.json, packages/viz/src/index.ts, packages/viz/src/treemap.ts, packages/viz/src/treemapExport.ts, packages/viz/src/treemap.test.ts, packages/app/package.json, packages/app/src/saveXml.ts, packages/app/src/outline/outlineStore.ts, packages/app/src/treemap/treemapModel.ts, packages/app/src/treemap/treemapStore.ts, packages/app/src/treemap/TreemapPanel.tsx, packages/app/src/treemap/treemapModel.test.ts, packages/app/src/main.ts, packages/app/src/styles.css, tests/e2e/stats.spec.ts, tests/e2e/treemap.spec.ts, CHANGELOG.md

### Added

- **DOM-free `@xmlens/viz` workspace (`packages/viz/`):**
  - Created strict `ES2022` workspace `@xmlens/viz` (zero DOM globals enforced via `tsconfig.json` and `eslint.config.mjs`, zero external runtime dependencies, added `@xmlens/viz` to `npm run typecheck` and `packages/app/package.json`), using `@xmlens/core` `OutlineNode` (`endOffset - startOffset` UTF-16 code-unit spans) without modifying `@xmlens/core` or `@xmlens/workers` public APIs.
  - Added iterative post-order subtree sizing and iterative Bruls squarified layout (`packages/viz/src/treemap.ts`: `buildTreemapLayout`, `computeSubtreeSizes`, `DEFAULT_TREEMAP_OPTIONS` with `maxDepth: 12`, `maxTiles: 120`, `minArea: 400`), enforcing area conservation, strict parent-bounds containment, stack-safe handling for `5,000`-level nesting and `~1 MiB` documents, and explicit truncation/omission counts (`omittedByDepth`, `omittedByMinArea`, `omittedByMaxTiles`, `omittedCount`, `truncated`).
  - Added pure SVG serialization (`packages/viz/src/treemapExport.ts`: `buildTreemapSvgDocument`) emitting `<clipPath>`-clipped QName labels and Light/Dark/High-contrast presentation attributes with zero inline `style` attributes.
  - Added `packages/viz/src/treemap.test.ts` (7 unit tests covering empty input, single node, area conservation & bounds, `5,000`-depth iterative traversal, `minArea`/`maxTiles` omission, `~1 MiB` timing/tile limits, and SVG document escaping).
- **M2 Treemap Visualization Panel (`packages/app/src/treemap/`):**
  - Added `treemapModel.ts`, `@preact/signals` store `treemapStore.ts`, and Preact TSX component `TreemapPanel.tsx` behind a 4th lazy side-inspector tab (`#side-tab-treemap` / `#treemap-tabpanel`) driven by an independent third `createAnalysisWorkerClient` instance (`treemapWorkerClient`, `TREEMAP_DEBOUNCE_MS = 100`, mutual non-cancellation with Outline and Statistics).
  - Implemented accessible `<svg>` tiles (`role="button"`, roving `tabindex`, `ArrowRight`/`ArrowDown`/`ArrowLeft`/`ArrowUp`/`Home`/`End`/`Enter`/`Space`, `<clipPath>` full QName labels, depth/group/selection borders & Light/Dark/High-contrast CSS variables in `packages/app/src/styles.css`), paired `#treemap-regions-table` fallback jump table, editor caret sync (mapping pruned descendants to visible ancestor tiles without stealing treemap focus), and **Export SVG** (`#treemap-export-svg` via `Blob` + `triggerBlobDownload`) & **Export PNG** (`#treemap-export-png` via `data:image/svg+xml` `<canvas>` under unchanged strict `img-src 'self' data:` CSP).
  - Added `packages/app/src/treemap/treemapModel.test.ts` (5 unit tests), `sideTabs.treemap` + `21` `treemap.*` localization keys in `locales/en.json` and `locales/ja.json` (`needs-ja-review` noted; `Treemap | ツリーマップ | Undecided (未決)` added to `docs/i18n-guide.md`), and Playwright E2E spec `tests/e2e/treemap.spec.ts` (`en`/`ja`, Chromium/Firefox/WebKit, `axe` gated on `browserName !== 'firefox'` per `DEV-0026`; **`unverified`** pending CI `e2e`).

### Changed

- **Part A housekeeping & CI sync:**
  - Updated `docs/feature-matrix.md` (§5) and `docs/adr/0015-ui-framework.md` to record all green CI jobs in `DEV-0032` run `46757077897` (commit `81403be`, `tests/e2e/stats.spec.ts` + Chromium/WebKit `wcag22aa` `axe`), record `DEV-0033` bundle measurements (`207,858` B code/markup gzip9 = `+28,078` B over `DEV-0027` / `+8,841` B over `DEV-0032`, `~13.2%` of §7's `1.5 MB` budget), and explicitly separate verified vs. `unverified` items (`treemap.spec.ts`, updated `stats.spec.ts`, cross-browser PNG export behavior, Firefox × `axe` `DEV-0026`, real IME, screen reader, `5 MB` rendering perf, and `stats.*`/`treemap.*` `ja` translations).
  - Extended programmatic `viteBuild` timeout in `scripts/csp-build.test.mjs` to `60_000` ms to eliminate CI/local load timeouts without weakening assertions.
  - Clarified UTF-16 code-unit span terminology across `stats.tables.hotspots.caption` (`locales/en.json`, `locales/ja.json`), `docs/feature-matrix.md`, and `CHANGELOG.md` (`DEV-0032` entry), removing `"UTF-16 byte"` wording.
  - Extended `triggerBlobDownload` in `packages/app/src/saveXml.ts` with an optional `mimeType` parameter (`'application/xml'` default) and updated `tests/e2e/stats.spec.ts` side-tab keyboard navigation (`ArrowRight` x2) for the 4th `#side-tab-treemap` tab (`unverified` pending CI `e2e`).

## [DEV-0032] - 2026-12-01

- **Sync:** direct
- **Refs:** packages/app/src/outline/outlineStore.ts, packages/app/src/stats/statsModel.ts, packages/app/src/stats/statsStore.ts, packages/app/src/stats/StatsPanel.tsx, packages/app/src/stats/statsModel.test.ts, packages/app/src/main.ts, packages/app/src/styles.css, locales/en.json, locales/ja.json, tests/e2e/stats.spec.ts, docs/feature-matrix.md, docs/adr/0015-ui-framework.md, CHANGELOG.md

### Added

- **M2 Structural Statistics Panel (`packages/app/src/stats/`):**
  - Added DOM-free `statsModel.ts` and `@preact/signals` store `statsStore.ts` managing per-tab statistics state (`empty`, `not-well-formed`, `ok`, `truncated`, `too-large`, `timeout`, `error`), `STATS_DEBOUNCE_MS = 100`, `STATS_TABLE_DEFAULT_LIMIT = 20`, epoch + sent-text stale-response discard, worker/validation outcome mapping, and top-20 row slicing without touching `packages/core` or `packages/workers` public APIs.
  - Added Preact TSX component `StatsPanel.tsx` behind the 3rd side-inspector tab (`#side-tab-stats` / `#stats-tabpanel`): 8-metric `<dl>` document summary (`elementCount`, `attributeCount`, `maxDepth`, text/non-whitespace/CDATA/comment/PI counts), 5 accessible `<table>` views with `<caption>`, `<thead>`, and `<th scope="col">` (element frequency, attribute frequency, depth histogram, namespace inventory, UTF-16 code-unit span hot-spots), `Intl.NumberFormat` formatting, per-table top-20 cap with expand/collapse toggle (`aria-expanded` / `aria-controls`), explicit `truncated` banner (`role="status"`), hotspot button + row click jumping the editor caret to `startOffset`, and flat Light/Dark/High-contrast CSS styling (`packages/app/src/styles.css`) with zero inline `style` attributes or CSS custom properties.
  - Wired a dedicated lazy second `createAnalysisWorkerClient(spawnXmlWorker)` instance (`statsWorkerClient`) in `packages/app/src/main.ts` alongside 3-tab roving keyboard navigation (`#side-tab-diagnostics` default, `#side-tab-outline`, `#side-tab-stats`; `ArrowLeft`/`ArrowRight`/`Home`/`End`), computing statistics only when `#side-tab-stats` is active or opened with stale state while preventing mutual worker termination with Outline (`isComposing`, tab-switch, close, and `pagehide` lifecycle wired).
  - Added `sideTabs.stats` and 38 `stats.*` localization keys in `locales/en.json` and `locales/ja.json` (`needs-ja-review` noted for newly added Japanese statistics terminology).
  - Added unit tests (`packages/app/src/stats/statsModel.test.ts`, `5` tests) and Playwright E2E spec `tests/e2e/stats.spec.ts` (`en`/`ja`, Chromium/Firefox/WebKit, with `expectNoAxeViolations` gated on `browserName !== 'firefox'` per `DEV-0026`; **`unverified`** pending CI `e2e`).

### Changed

- Updated `docs/feature-matrix.md` (§1, §2, §5) and `docs/adr/0015-ui-framework.md` to record all green jobs in `DEV-0031` CI run `46617363490` (Outline flat WAI-ARIA tree + Chromium/WebKit `wcag22aa` `axe`, `app.spec.ts` `#side-tab-diagnostics` -> `.diag-item-btn` Tab order, and `audit` job `cross-spawn@7.1.2`), record the M2 Structural Statistics Panel implementation and `DEV-0032` bundle impact (`199,017` B code/markup gzip9 = `+19,237` B over `DEV-0027` / `+4,857` B over `DEV-0031`, `~12.7%` of §7's `1.5 MB` budget), and explicitly keep `tests/e2e/stats.spec.ts` (incl. Chromium/WebKit `axe`), Firefox × `axe` (`DEV-0026` skip), screen-reader readout, real-device IME, and `5 MB`-document outline rendering performance without virtual scroll marked `unverified`.

## [DEV-0031] - 2026-12-01

- **Sync:** direct
- **Refs:** package-lock.json, packages/app/src/outline/OutlinePanel.tsx, packages/app/src/styles.css, tests/e2e/app.spec.ts, tests/e2e/outline.spec.ts, docs/adr/0015-ui-framework.md, docs/feature-matrix.md, CHANGELOG.md

### Fixed

- **CI `audit` job (`cross-spawn` `GHSA-ghv9-86vm-4v8m`):** `npm ls cross-spawn` confirmed the vulnerable `cross-spawn@7.0.6` entry came solely through devDependency `eslint@10.15.0`. Ran `npm audit fix`, updating only `package-lock.json` (`cross-spawn` `7.0.6` -> `7.1.2`, `MIT`), leaving `package.json` and `packages/*/package.json` untouched; `npm audit --audit-level=high` now reports `0` vulnerabilities and `npm run license:check` / `npm run notices:check` / `npm run plugins:guard` pass.
- **Tab focus-exit assertion (`tests/e2e/app.spec.ts:277`):** `DEV-0030` inserted `#side-tablist` (`#side-tab-diagnostics` with `tabindex="0"`, `#side-tab-outline` with `tabindex="-1"`) before `#diagnostics-tabpanel`, so the first `Tab` out of `#cm-host .cm-content` focuses `#side-tab-diagnostics` and the second `Tab` focuses `.diag-list .diag-item-btn` (verified `Shift+Tab` still focuses `#new-tab-button`, and no other E2E test was affected). Updated the test to assert both `Tab` stops cleanly without weakening assertions or modifying the `DEV-0026` Firefox × `axe` skips (`unverified` pending CI `e2e` re-run).
- **Outline ARIA tree `axe` `wcag22aa` `label-content-name-mismatch` (`packages/app/src/outline/OutlinePanel.tsx`, `packages/app/src/styles.css`, `tests/e2e/outline.spec.ts`):** Nested `<ul role="group">` inside expanded `<li role="treeitem" aria-labelledby="outline-label-...">` caused `axe-core`'s `label-content-name-mismatch` check to include descendant `treeitem` text in the parent `<li>`'s visible text while its accessible name contained only the parent QName (`tests/e2e/outline.spec.ts:72` across Chromium/WebKit `en`/`ja`). Refactored `OutlinePanel.tsx` to render `store.activeVisibleRows.value` as a flat WAI-ARIA `role="tree"` of direct `role="treeitem"` siblings (`aria-level`, `aria-setsize`, `aria-posinset`, `aria-expanded`, `aria-selected`, roving `tabindex`) with pure external CSS `.outline-depth-1`..`.outline-depth-12` and `.outline-depth-deep` indentation classes (zero inline `style` attributes or CSS custom properties under strict `style-src 'self'` CSP, zero `axe` rule exclusions), removed unused `.outline-group` styles, and strengthened `outline.spec.ts` to assert direct `> [role="treeitem"]` children, zero `[role="group"]`, and an expanded-node `axe` check (`unverified` pending CI `e2e` re-run).

### Changed

- Updated `docs/adr/0015-ui-framework.md` (measured `DEV-0031` build: `194,160` B code/markup gzip vs. `179,780` B `DEV-0027` baseline = `+14,380` B; flat ARIA tree note and `DEV-0030`/`DEV-0031` CI `e2e` `unverified` status) and `docs/feature-matrix.md` §5 (`Synchronized tree view + XPath breadcrumb`).

## [DEV-0030] - 2026-12-01

- **Sync:** direct
- **Refs:** ADR-0015, package.json, package-lock.json, packages/app/package.json, tsconfig.json, THIRD_PARTY_NOTICES.md, packages/app/public/THIRD_PARTY_NOTICES.md, locales/en.json, locales/ja.json, packages/app/src/outline/outlineTreeModel.ts, packages/app/src/outline/outlineStore.ts, packages/app/src/outline/OutlinePanel.tsx, packages/app/src/outline/outlineTreeModel.test.ts, packages/app/src/styles.css, packages/app/src/main.ts, tests/e2e/outline.spec.ts, docs/adr/0015-ui-framework.md, docs/feature-matrix.md, AGENTS.md, CHANGELOG.md

### Added

- **Preact + `@preact/signals` adoption (`ADR-0015` Accepted):** Added exact pinned `preact@11.2.0`, `@preact/signals@2.11.4`, and `@preact/signals-core@1.14.5` (all `MIT`, verified via `npm view`, `npm run license:check`, and `npm run notices:check`) to `packages/app/package.json` and configured root `tsconfig.json` (`"jsx": "react-jsx"`, `"jsxImportSource": "preact"`) using Vite 7 native TSX compilation with zero new Vite plugins, keeping `packages/core`, `packages/workers`, `packages/app/src/tabsModel.ts`, and `packages/app/src/editor/` (`ShadowRoot` CodeMirror wrapper) framework-agnostic.
- **M2 Synchronized Outline / Tree View (`packages/app/src/outline/`):**
  - Added DOM-free `outlineTreeModel.ts` and `@preact/signals` store `outlineStore.ts` managing per-tab outline states (`empty`, `not-well-formed`, `ok`, `truncated`, `too-large`, `timeout`, `error`), `OUTLINE_DEBOUNCE_MS = 100`, epoch + sent-text stale-response discard, O(N) iterative tree metadata, stack-safe `5,000+`-depth flattening, caret synchronization (`findOutlineNodeAtOffset`, preserving `lastActivatedJump` and never stealing focus/expansion while `treeHasFocus`), and WAI-ARIA tree keyboard navigation.
  - Added Preact TSX component `OutlinePanel.tsx` implementing WAI-ARIA `role="tree"` / `role="treeitem"` / `role="group"` (`aria-labelledby`, `aria-level`, `aria-setsize`, `aria-posinset`, `aria-expanded`, `aria-selected`, roving `tabindex`), keyboard navigation (`ArrowDown`/`ArrowUp`/`ArrowRight`/`ArrowLeft`/`Home`/`End`/`Enter`), click-to-jump (`editor.setSelection`), explicit `truncated` banner, namespace tooltip (`title`), and flat Light/Dark/High-contrast CSS styling (`packages/app/src/styles.css`) with zero inline `style` attributes or `dangerouslySetInnerHTML`.
  - Wired side-panel `role="tablist"` (`#side-tab-diagnostics` active by default to preserve existing diagnostics pane behavior, plus `#side-tab-outline`) and `@xmlens/workers` `createAnalysisWorkerClient().buildOutline()` (invoked only when well-formed, honoring `isComposing` and tab-switch lifecycle) into `packages/app/src/main.ts`.
  - Added 12 localized keys (`sideTabs.*`, `outline.*`) in `locales/en.json` and `locales/ja.json` (`needs-ja-review` noted for new Japanese translations).
  - Added unit tests (`packages/app/src/outline/outlineTreeModel.test.ts`, 7 tests covering model + `@preact/signals` reactivity) and Playwright E2E spec `tests/e2e/outline.spec.ts` (`en`/`ja`, Chromium/Firefox/WebKit, with `expectNoAxeViolations` gated on `browserName !== 'firefox'` per `DEV-0026`; **`unverified`** pending CI `e2e` run).

### Changed

- Updated `docs/adr/0015-ui-framework.md` to `Accepted (2026-12-01)` with verified `npm run build` gzip measurements (`194,078` B code/markup total gzip vs. `179,780` B `DEV-0027` baseline = `+14,298` B / `+14,012` B main JS gzip; `experiment/adr-0015-gzip-measurement` remains `unverified`), adoption scope, alternatives, and consequences.
- Updated `docs/feature-matrix.md` §5 (`Synchronized tree view + XPath breadcrumb` and `Outline & structure statistics`) and `AGENTS.md` §5 (UI framework boundary), explicitly keeping `tests/e2e/outline.spec.ts`, Chromium/WebKit `wcag22aa` `axe` on the Outline panel, screen-reader ARIA tree readout, real-IME composition behavior, and large-document performance without virtual scroll marked `unverified`.
- Regenerated `THIRD_PARTY_NOTICES.md` and `packages/app/public/THIRD_PARTY_NOTICES.md` (`22` runtime packages).

### Security

- Verified production build (`dist/index.html` strict CSP with zero `<style>`, `unsafe-inline`, `unsafe-eval`, `nonce-`, or `ws:` directives via `scripts/csp-build.test.mjs` and `npm run build` artifact check) and third-party notices/license checks (`npm run license:check`, `npm run plugins:guard`, `npm run aistudio:check`).

## [DEV-0029] - 2026-11-30

- **Sync:** direct
- **Refs:** docs/feature-matrix.md, docs/adr/0005-codemirror-and-csp.md, CHANGELOG.md

### Changed

- Updated `docs/feature-matrix.md` (§1 and §2) and `docs/adr/0005-codemirror-and-csp.md` (header `Status`/`Date` and §3) to record the post-`DEV-0028` GitHub Actions `npm run test:e2e` run (`81 tests / 77 passed / 4 skipped / 0 failed`, `workers: 1`): Chromium and WebKit passed `app.spec.ts` Test 1 (`en`/`ja`, including `about-dialog`, `save-dialog`, and `malformed-search` `wcag22aa` `axe` checks with `0` violations) and Tests 2–10 (`Firefox` passed Tests 3–10) plus `tests/e2e/replace-selection.spec.ts` `S1`–`S7` across all 3 engines, while the `4` skipped tests remain the maintainer-approved `DEV-0026` Firefox × `axe` skips (`root cause unverified`) and manual-only checks (real IME, screen reader, macOS/Safari hardware) remain `unverified`.

## [DEV-0028] - 2026-11-30

- **Sync:** direct
- **Refs:** tests/e2e/app.spec.ts, docs/feature-matrix.md, CHANGELOG.md

### Fixed

- **Unambiguous About dialog locator in E2E Test 1 (`tests/e2e/app.spec.ts`):** Because `DEV-0027`'s `#close-tab-dialog` reuses `.about-dialog` styling (`class="about-dialog confirm-close-dialog"`), `page.locator('dialog.about-dialog:not(.save-dialog)')` in Test 1 (`mounts inside ShadowRoot with zero CSP/console/network errors and passes axe across states and dialogs`) resolved to 2 elements and failed with a Playwright strict mode violation at `app.spec.ts:62` across Chromium and WebKit (`en`/`ja`; `73 passed / 4 failed / 4 skipped` in `DEV-0027` CI `e2e`). Updated the selector to `page.locator('dialog[aria-labelledby="about-dialog-title"]')` with no changes to production code (`packages/*`), `axe` rules/tags, or the `DEV-0026` Firefox × `axe` skips (`unverified` pending CI `e2e` re-run; Chromium/WebKit Test 1 `about-dialog`, `save-dialog`, and `malformed-search` `axe` stages were blocked prior to line 62 and have not yet executed).

### Changed

- Updated `docs/feature-matrix.md` (§1 and §2) to record the `DEV-0027` CI `e2e` passes (`replace-selection.spec.ts` `S1`–`S7`, Test 5 `ja` CM Search phrases, Test 9 multi-tab Undo/close confirmation + `:multi-tab` `axe`, and Test 10 snippet insert/Undo) while keeping Test 1's post-About `axe` stages (`about-dialog`, `save-dialog`, `malformed-search`) explicitly `unverified` pending `DEV-0028` CI `e2e` re-run.

## [DEV-0027] - 2026-11-30

- **Sync:** direct
- **Refs:** ADR-0005, ADR-0006, ADR-0009, ADR-0015, packages/core/src/xmlStats.ts, packages/core/src/outline.ts, packages/core/src/xmlTokenizer.ts, packages/core/src/xpathAtOffset.ts, packages/core/src/index.ts, packages/workers/src/protocol.ts, packages/workers/src/handler.ts, packages/workers/src/client.ts, packages/workers/src/index.ts, packages/app/src/tabsModel.ts, packages/app/src/snippets.ts, packages/app/src/editor/xmlEditorCore.ts, packages/app/src/editor/xmlEditor.ts, packages/app/src/main.ts, packages/app/src/styles.css, locales/en.json, locales/ja.json, tests/e2e/replace-selection.spec.ts, tests/e2e/app.spec.ts, docs/adr/0005-codemirror-and-csp.md, docs/adr/0015-ui-framework.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- **CodeMirror built-in UI phrase localization (`A1`):** Added `CODE_MIRROR_PHRASE_KEYS` and `buildCodeMirrorPhrases` (`packages/app/src/editor/xmlEditorCore.ts`) wired through a dedicated `EditorState.phrases` `Compartment` in `mountXmlEditor` (`setPhrases` called from `applyLocale` without resetting Undo history, selection, or focus), covering all 28 built-in `@codemirror/{view,search,lint,language,commands}` UI phrases in `locales/en.json` and `locales/ja.json` (`needs-ja-review` noted for new `cm.*` Japanese translations) with unit tests in `xmlEditorCore.test.ts` and `ja` Search panel E2E assertions in `tests/e2e/app.spec.ts` (`unverified` pending CI `e2e`).
- **Document tabs with stable `untitled:N` URI identity (`A2`):** Added DOM-free `packages/app/src/tabsModel.ts` (tested in `tabsModel.test.ts`) managing monotonic `untitled:N` session URIs distinct from filenames, adjacent/first/last keyboard navigation, and modified-close guards; wired into `packages/app/src/main.ts` and `packages/app/src/styles.css` with per-tab `EditorState` snapshots (isolated Undo/Redo history and worker epochs), accessible `role="tablist"`/`role="tab"`/`role="tabpanel"` bar (`ArrowLeft`/`ArrowRight`/`Home`/`End`/`Delete`), middle-click close, and a `<dialog id="close-tab-dialog">` confirmation when closing modified tabs, plus E2E coverage in `tests/e2e/app.spec.ts` (with `expectNoAxeViolations` gated on `browserName !== 'firefox'`, `unverified` pending CI `e2e`; `needs-ja-review` for new `tabs.*` Japanese translations).
- **Basic undoable XML snippets (`A3`):** Added `packages/app/src/snippets.ts` (`xmlDecl`, `comment`, `cdata`, `stylesheet`, `xmlns`; tested in `snippets.test.ts`) and `createSnippetTransactionSpec` (`xmlEditorCore.ts`) wired to an accessible toolbar `<select id="snippet-select">` + `#insert-snippet-button` (`insertSnippetUndoable`) inserting at active selection in one `userEdited` Undo step, with unit and E2E tests (`needs-ja-review` for `snippets.*` Japanese translations; JSON import/export remains out of M1 scope).
- **M2 DOM-free analysis foundation (`B1`–`B4`):**
  - Added iterative `computeXmlStats` (`packages/core/src/xmlStats.ts`, using `saxes`) computing element/attribute frequencies (excluding `xmlns`/`xmlns:*`), depth histogram and max depth, namespace inventory (`declarationCount`/`elementUsageCount`/`attributeUsageCount`), `nodeCounts`, top-N UTF-16 element span `sizeHotspots`, and `maxElements` truncation (`truncated: boolean`), aligning internal DTD entity handling with `checkWellFormedness` (`XML_DTD_ENTITY_EXPANSION_DISABLED`).
  - Added iterative `buildOutline`, `findOutlineNodeAtOffset`, and `getOutlineNodeSpan` (`packages/core/src/outline.ts`) reusing shared `parseStartTagNamespaces` extracted in `packages/core/src/xmlTokenizer.ts` (also deduplicating `xpathAtOffset.ts`).
  - Added unit/golden/edge/deep-nesting/1 MiB timing tests (`xmlStats.test.ts`, `outline.test.ts`) and exports in `packages/core/src/index.ts`.
  - Extended `@xmlens/workers` (`protocol.ts`, `handler.ts`, `client.ts`, `index.ts`, `workers.test.ts`) with typed versioned `computeXmlStats` and `buildOutline` messages, strict request/response guards, and a dedicated single-flight `createAnalysisWorkerClient` (`DEFAULT_ANALYSIS_TIMEOUT_MS = 10_000`) isolated from well-formedness/format and XPath workers.
- **Regression E2E spec (`A0`):** Promoted `tests/e2e/diag-replace-all.spec.ts` (`S1`–`S7`) to clean cross-browser English regression spec `tests/e2e/replace-selection.spec.ts` (`unverified` pending CI `e2e`).

### Changed

- Updated `docs/adr/0005-codemirror-and-csp.md` (`Status` header and §3 closing note) so Firefox × `axe` tracking references `ADR-0006` (`DEV-0026` maintainer-approved skip; root cause `unverified`) rather than ongoing isolation.
- Updated `tests/e2e/app.spec.ts` Test 5 `Shift+Tab` focus-exit target from `#theme-select` to `#new-tab-button` to match the new `.tab-bar` DOM order preceding `#cm-host` (keeping Tests 1–2 Firefox × `axe` skips untouched).
- Updated `docs/feature-matrix.md` (§2 and §5) to mark M1 editor capabilities complete (incl. tabs and basic snippets) and record the M2 core/worker analysis foundation.
- Updated `docs/adr/0015-ui-framework.md` (keeping `Status: Proposed` with zero framework packages installed on `main`) with a decision matrix, verified `DEV-0027` `npm run build` baseline (`179,780` B gzip code/markup), live `npm view` metadata, transparent `unverified` status for the missing `experiment/adr-0015-gzip-measurement` branch, provisional recommendation (`Preact + @preact/signals`), and maintainer questions.

### Removed

- Deleted diagnostic spec `tests/e2e/diag-replace-all.spec.ts` (promoted into `tests/e2e/replace-selection.spec.ts`).

## [DEV-0026] - 2026-11-30

- **Sync:** direct
- **Refs:** ADR-0006, tests/e2e/app.spec.ts, tests/e2e/diag-firefox-axe.spec.ts, .github/workflows/ci.yml, docs/adr/0006-e2e-and-a11y-tooling.md, docs/feature-matrix.md, CHANGELOG.md

### Changed

- Temporarily skipped the 2 Firefox × `axe` tests (`mounts inside ShadowRoot with zero CSP/console/network errors and passes axe across states and dialogs` and `passes axe WCAG 2.2 AA across Light, Dark, and High contrast themes with diagnostics and Search panel`, `en`/`ja`) in `tests/e2e/app.spec.ts` strictly when `browserName === 'firefox'` under **explicit maintainer approval** (after `DEV-0021`–`DEV-0025` isolation and `--repeat-each=10` re-runs yielded deterministic `1380 passed / 40 failed` Firefox child-process `SIGSEGV` crashes with no improvement; Chromium, WebKit, Firefox Tests 3–8, and `axe` rules/tags remain unchanged; root cause `unverified`; re-verify on Playwright / `axe-core` / Firefox version updates).
- Removed temporary `env: DEBUG: pw:browser` from the `e2e` job in `.github/workflows/ci.yml` while keeping all pinned action SHAs, job layout, permissions, and `tests/e2e/diag-replace-all.spec.ts` unchanged.
- Updated `docs/adr/0006-e2e-and-a11y-tooling.md` (added the maintainer-approved investigation-cutoff and skip section) and `docs/feature-matrix.md` §1–§2 (summarized diagnostic history and noted the maintainer-approved skip; root cause `unverified`).

### Removed

- Deleted temporary Firefox crash-isolation spec `tests/e2e/diag-firefox-axe.spec.ts` (investigation summary preserved in `ADR-0006`).

## [DEV-0025] - 2026-11-29

- **Sync:** direct
- **Refs:** ADR-0006, tests/e2e/diag-firefox-axe.spec.ts, docs/adr/0006-e2e-and-a11y-tooling.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- Added three-stage Firefox crash-isolation diagnostics (`F25`–`F27`) to `tests/e2e/diag-firefox-axe.spec.ts` without modifying production `packages/*` or `tests/e2e/app.spec.ts`: Stage 1 (`F25-stage1-{normal|legacy}-{initial|sample|about|save}`) compares `MutationObserver` activity (document + wrapped `attachShadow`), DOM/a11y attributes, `window.axe` keys, and Playwright `ariaSnapshotJSON({ depth: 6 })` role summaries before vs. after individual normal and `legacyMode` `AxeBuilder.analyze()` calls across all 4 states; Stage 2 (`F26a`–`F26g`) isolates Worker diagnostic calculation vs. Light DOM and CodeMirror `ShadowRoot` reflection (`F26a` baseline, `F26b` worker calculation only with DOM updates suppressed, `F26c` worker diagnostics stripped keeping `wellFormed: false` `.diag-message`/status bar, `F26d` `.diag-list` blocked, `F26e` `.diag-list` + `.diag-message` `aria-live` blocked, `F26f` `.cm-lintRange`/`.cm-lintPoint`/`.cm-lint-marker` classes stripped, and `F26g` direct `.diag-list` + `.diag-message` DOM injection without CodeMirror edits); and Stage 3 (`F27a`–`F27g`) separates residual state (`delete window.axe`, same-context new page, `page.reload()`, disabled crashing rules) from Firefox/`axe`/Playwright mechanisms (`axe.runPartial` without `blankPage`, `legacyMode` + `blankPage`, Playwright `ariaSnapshot` + `ariaSnapshotJSON` without `axe`) (`unverified` pending CI run).

### Changed

- Updated `docs/adr/0006-e2e-and-a11y-tooling.md` and `docs/feature-matrix.md` §1–§2 to record the reported post-`DEV-0024` CI narrowing (reaching 4 `axe` calls is not strictly necessary, normal theme switches and well-formed CodeMirror edits succeed after `axe`, while malformed XML input plus diagnostic display updates remain the crash condition) alongside `DEV-0025` diagnostics (`F25`–`F27`, marked `unverified` pending CI output).

## [DEV-0024] - 2026-11-29

- **Sync:** direct
- **Refs:** ADR-0006, tests/e2e/diag-firefox-axe.spec.ts, docs/adr/0006-e2e-and-a11y-tooling.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- Added `F22`–`F24` Firefox DOM/state, crash-threshold, and CodeMirror-interaction diagnostics to `tests/e2e/diag-firefox-axe.spec.ts` without modifying production `packages/*` or `tests/e2e/app.spec.ts`: `F22a`–`F22c` compare Light DOM, `#cm-host` `ShadowRoot` (`adoptedStyleSheets`, `[style]`, `.cm-content`, `.cm-lintRange`/`.cm-lint-marker`, `window.axe`), and Playwright `ariaSnapshot()` trees/hashes before and after each of Test 1's 4 `axe` checks (`none` baseline vs. normal `AxeBuilder` vs. `setLegacyMode(true)`) and through `Mod+A` malformed XML diagnostics; `F23a`–`F23c` determine the crash threshold across `k = 0..4` cumulative `AxeBuilder` runs, single `AxeBuilder` runs at individual checkpoints `1..4`, and 4 repeated `AxeBuilder` calls on `initial-empty`; and `F24a`–`F24g` separate Firefox + `axe-core` behavior from CodeMirror DOM updates (`.exclude('#cm-host')`, direct typing on `initial-empty` without `Mod+A`, settled well-formed `Mod+A` edits, Search panel + theme/locale switches, Light DOM-only updates without editor edits, `Format` → `Undo` → `Redo`, and malformed typing in the sample without `Mod+A`) (`unverified` pending CI run).

### Changed

- Updated `docs/adr/0006-e2e-and-a11y-tooling.md` and `docs/feature-matrix.md` §1–§2 to document `DEV-0024` diagnostics (`F22`–`F24`, marked `unverified` pending CI output).

## [DEV-0023] - 2026-11-29

- **Sync:** direct
- **Refs:** ADR-0006, tests/e2e/diag-firefox-axe.spec.ts, docs/adr/0006-e2e-and-a11y-tooling.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- Added `F19`–`F21` Firefox crash-isolation diagnostics to `tests/e2e/diag-firefox-axe.spec.ts` without modifying `packages/*` or `tests/e2e/app.spec.ts`: `F19` completes the `#cm-host`/`.diag-pane` include/exclude matrix for `nested-interactive` and `label-content-name-mismatch` and isolates `target-size`, `label-content-name-mismatch`, and `nested-interactive` across `legacy-targets` (evaluated node inspection), `runpartial-inpage` (summary only, no `blankPage`), `runpartial-ipc` (full `PartialResult` over IPC without `finishRun`), `no-selectors` (`selectors`/`ancestry`/`xpath: false`), and `violations-only` (`resultTypes: ['violations']`); `F20` traces normal `AxeBuilder` stages step by step (`inject` → `getFrameContexts` → `runPartial-inpage` → `runPartial-ipc` → `blankPage-finishRun`), tests `mainFrame` `axe.configure` (`F20b`), `no-selectors`/`violations-only` across all WCAG tags (`F20c`/`F20d`), and `setLegacyMode(true)` on Test 2 theme switches and Test 1's 5-check sequence (`F20e`/`F20f`); and `F21a`–`F21f` probe cross-test post-crash impact (`browser.isConnected()`, `contextPages`, subsequent normal `AxeBuilder` and axe-free malformed XML) plus same-page 4-call normal vs. `legacyMode` sequences (`unverified` pending CI run).

### Changed

- Updated `docs/adr/0006-e2e-and-a11y-tooling.md` and `docs/feature-matrix.md` §1–§2 to record the post-`DEV-0022` CI observations (`F18` `setLegacyMode(true)` passed with all WCAG tags; `target-size`, `label-content-name-mismatch`, and `nested-interactive` identified as crashing rules in normal mode; exact trigger and post-crash propagation remain `unverified`).

## [DEV-0022] - 2026-11-29

- **Sync:** direct
- **Refs:** ADR-0006, tests/e2e/diag-firefox-axe.spec.ts, docs/adr/0006-e2e-and-a11y-tooling.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- Added further Firefox crash-isolation diagnostics (`F0`, `F15a`, `F15b`, `F16`, `F17`, `F18`) to `tests/e2e/diag-firefox-axe.spec.ts` without modifying production `packages/*` or `tests/e2e/app.spec.ts`: `F0` logs `browser.version()`, `@playwright/test` (`1.65.1`), `axe-core` (`4.14.1`), and `userAgent`; `F15a`/`F15b` repeat malformed XML edits, `.diag-list .diag-item-btn` clicks, theme switches, and Test 1's dialog/`Mod+A`/Search sequence without `AxeBuilder`; `F16` isolates individual rules (`target-size`, `label-content-name-mismatch`, `document-title`, `color-contrast`, `button-name`, `label`, `aria-hidden-focus`, `scrollable-region-focusable`, `link-in-text-block`, `nested-interactive`) and splits all `62` `wcag2a` rules into `4` disjoint chunks; `F17` compares `.exclude`/`.include` across `#cm-host` and `.diag-pane` for `target-size`, `label-content-name-mismatch`, and all WCAG tags; and `F18` tests `AxeBuilder.setLegacyMode(true)` (`unverified` pending CI run).

### Changed

- Updated `docs/adr/0006-e2e-and-a11y-tooling.md` and `docs/feature-matrix.md` §1–§2 to record the verified CI results across runs `46221771732`, `46240956864`, and `46241950996` (`check` and `e2e-spike` passed; Firefox `e2e` child process exited with `signal 11` `SIGSEGV`; `F1`–`F3`, `F11`, `F12[wcag2aa]`, and `F12[wcag21aa]` passed while `F4`–`F5`, `F7`, `F12[wcag2a]`, `F12[wcag21a]`, and `F12[wcag22aa]` crashed; underlying engine trigger remains `unverified`).

## [DEV-0021] - 2026-11-29

- **Sync:** direct
- **Refs:** ADR-0005, ADR-0006, tests/e2e/diag-firefox-axe.spec.ts, .github/workflows/ci.yml, scripts/check-aistudio-assets.mjs, scripts/check-aistudio-assets.test.mjs, package.json, .gitignore, AGENTS.md, README.md, README.ja.md, CONTRIBUTING.md, docs/adr/0005-codemirror-and-csp.md, docs/adr/0006-e2e-and-a11y-tooling.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- Added independent-page, non-failing Firefox diagnostic scenarios `F7`–`F14` to `tests/e2e/diag-firefox-axe.spec.ts` (preserving `F1`–`F6` and keeping `tests/e2e/app.spec.ts` unchanged) to isolate Firefox `Page crashed` (`F7` malformed XML without Search, `F8` malformed without Search `.exclude('#cm-host')`, `F9` malformed without Search `.include('#cm-host')`, `F10` malformed + Search `.exclude('#cm-host')`, `F11` well-formed sample + Search, `F12` single-tag `wcag2a`/`wcag2aa`/`wcag21a`/`wcag21aa`/`wcag22aa` on separate pages, `F13` 4 sequential `AxeBuilder` runs → `Mod+A` well-formed edit length check without diag wait, and `F14` 4 sequential `AxeBuilder` runs → `Mod+A` malformed XML + `.diag-list` wait reproducing Test 1), subscribing to `page.on('crash')` and `page.on('pageerror')` across `F1`–`F14` with single-line `[diag] <label> ...` logs (`unverified` until CI run).
- Added cross-platform AI Studio temporary attachment guard/cleanup script `scripts/check-aistudio-assets.mjs` (`--clean` / default `--check`) and Vitest unit tests `scripts/check-aistudio-assets.test.mjs`, exposed via `npm run aistudio:clean` and `npm run aistudio:check` in `package.json` and wired into `npm run check` (failing locally and in CI if any leftover or git-tracked files exist under `public/assets/aistudio/`).

### Changed

- Added temporary `env: DEBUG: pw:browser` to the existing `e2e` job's `Run production app E2E and a11y checks` step in `.github/workflows/ci.yml` (without splitting jobs or modifying pinned action SHAs) to capture Firefox browser-process `stderr` on crash (`ADR-0006` records the log-volume impact).
- Added a mandatory pre-flight `public/assets/aistudio/` cleanup rule to `AGENTS.md` (and updated §2, §10, `.gitignore`, `README.md`, `README.ja.md`, `CONTRIBUTING.md`, and `docs/feature-matrix.md` §1) so leftover attachments from interrupted turns are checked and deleted at the start of every task and verified empty by `npm run check`.
- Updated `docs/adr/0005-codemirror-and-csp.md`, `docs/adr/0006-e2e-and-a11y-tooling.md`, and `docs/feature-matrix.md` §1–§2 to record the verified `DEV-0020` CI `e2e` results (`87 tests`, `workers: 1` → `71 passed / 12 skipped / 4 failed`: Chromium `23/23` and WebKit `23/23` passed with zero `style-src-attr` violations and zero trailing `\n` while underlying `contenteditable` mechanism remains `unverified`; Firefox `S1`–`S7` incl. `S7` `insertCompositionText` non-interception, `Tests 3–8`, and `F1`–`F3` passed; Firefox `Tests 1–2` `Page crashed` and manual real-IME / screen-reader / macOS/Safari checks remain `unverified`).

## [DEV-0020] - 2026-11-29

- **Sync:** direct
- **Refs:** ADR-0005, packages/app/src/editor/xmlEditorCore.ts, packages/app/src/editor/xmlEditor.ts, packages/app/src/editor/xmlEditorCore.test.ts, tests/e2e/diag-replace-all.spec.ts, docs/adr/0005-codemirror-and-csp.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- Added pure non-empty selection `insertText` interception helpers (`shouldInterceptBeforeInput`, `hasNonEmptySelection`, `createBeforeInputReplaceSpec`) in `packages/app/src/editor/xmlEditorCore.ts` and Vitest unit tests in `packages/app/src/editor/xmlEditorCore.test.ts` verifying strict predicate boundaries (`insertText` + non-composing + string `data` + non-empty selection only), clean multi-line replacement without trailing `\n`, `userEdited: true` classification, and single-step Undo.
- Added `beforeinput` DOM event handler in `packages/app/src/editor/xmlEditor.ts` (`EditorView.domEventHandlers`) that calls `event.preventDefault()` and dispatches `createBeforeInputReplaceSpec(view.state, event.data)` (`state.replaceSelection`, `userEvent: 'input.type'`, `scrollIntoView: true`, no `PROGRAMMATIC_DOC_CHANGE_ANNOTATION`) only when `shouldInterceptBeforeInput` holds, leaving empty-selection typing, IME composition, paste, drop, Backspace/Delete, and Undo/Redo untouched (effectiveness on CI Chromium/WebKit `e2e` remains `unverified` pending CI run).
- Added diagnostic scenarios `S6` (`Mod+A` → `Enter` → `'x'`) and `S7` (`Mod+A` → `keyboard.insertText('あ')`) to `tests/e2e/diag-replace-all.spec.ts` while keeping `S1`–`S5` and `tests/e2e/diag-firefox-axe.spec.ts` intact.

### Changed

- Updated `docs/adr/0005-codemirror-and-csp.md` and `docs/feature-matrix.md` §1–§2 to record the `DEV-0019` CI `S1`–`S5` findings (Chromium `style-src-attr` narrowed to `Mod+A` + direct typing in `S1`/`S3`/`S4`, multi-line `Mod+A` trailing `\n` in Chromium/WebKit in `S1`/`S3`, Firefox diagnostics still pending) and the `DEV-0020` experimental `beforeinput` fix (`unverified` until CI `e2e` re-run, with IME and screen readers noted as manual checks).

## [DEV-0019] - 2026-11-28

- **Sync:** direct
- **Refs:** ADR-0005, ADR-0006, tests/e2e/helpers.ts, tests/e2e/diag-replace-all.spec.ts, tests/e2e/diag-firefox-axe.spec.ts, docs/adr/0005-codemirror-and-csp.md, docs/adr/0006-e2e-and-a11y-tooling.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- Added E2E-only DOM/input diagnostics in `tests/e2e/helpers.ts` (`MutationObserver` across `document` and wrapped `Element.prototype.attachShadow` roots recording up to 50 `style` attribute changes and `addedNodes` containing `style=` with `describeElementChain`, old/new values, and last input summary; capture-phase `beforeinput`/`input` listeners recording `inputType`, `dataLength`, `isComposing`, and `#cm-host` `data-doc-length`; surfaced in `assertCleanPage` on CSP violations; and `try/catch` around `AxeBuilder.analyze()` in `expectNoAxeViolations` attaching `contextLabel` on crashes without altering axe rules or violation summaries).
- Added temporary non-failing diagnostic spec `tests/e2e/diag-replace-all.spec.ts` (`S1`–`S5`, `en`, across `chromium`/`firefox`/`webkit`) logging and attaching `readEditorLines`, `data-doc-length`, `data-caret-offset`, CSP violations, style mutations, and input events around `Mod+a` replace-all and non-`Mod+a` control typing.
- Added temporary Firefox-only non-failing diagnostic spec `tests/e2e/diag-firefox-axe.spec.ts` (`F1`–`F6`) isolating `AxeBuilder.analyze()` across initial empty, sample loaded, About dialog, malformed XML + Search panel (`all rules` and `color-contrast` disabled), and sequential Light/Dark/High-contrast theme switches.

### Changed

- Updated `docs/adr/0005-codemirror-and-csp.md`, `docs/adr/0006-e2e-and-a11y-tooling.md`, and `docs/feature-matrix.md` §1–§2 to record the `DEV-0018` CI re-run (`32 passed / 16 failed`, `workers: 1`) confirmed facts (refutation of the `GutterView`/`updateAttrs` `cssText` hypothesis, correlation with `Control+A` + typing, Test 4 Undo `data-doc-length: 25` confirming trailing `\n` in `EditorState.doc`, and `workers: 1` not preventing Firefox `Page crashed` in Tests 1–2) separately from `unverified` root causes pending `DEV-0019` CI output.

## [DEV-0018] - 2026-11-28

- **Sync:** direct
- **Refs:** ADR-0005, ADR-0006, packages/app/src/editor/xmlEditor.ts, tests/e2e/helpers.ts, tests/e2e/app.spec.ts, tests/e2e/playwright.config.ts, docs/adr/0005-codemirror-and-csp.md, docs/adr/0006-e2e-and-a11y-tooling.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- Added E2E-only `style-src-attr` diagnostics in `tests/e2e/helpers.ts` (`addInitScript` wrapping `CSSStyleDeclaration.prototype.cssText` setter and `Element.prototype.setAttribute('style', ...)` while preserving original behavior and recording up to 50 call stacks/target summaries into `window.__xmlensStyleAttrWrites`, surfaced in `assertCleanPage` on CSP violations) without modifying CSP or production styling.
- Exposed `data-doc-length` (`view.state.doc.length`) alongside `data-caret-offset` on `#cm-host` in `packages/app/src/editor/xmlEditor.ts` (`syncCaretDataset`) and added `readEditorDebugSnapshot(page)` in `tests/e2e/helpers.ts`, wrapping Test 4's Undo assertion in `tests/e2e/app.spec.ts` to print `readEditorLines`, `.cm-line` `outerHTML`, `data-caret-offset`, and `data-doc-length` on failure without changing the expected XML string.

### Changed

- Set `workers: 1` on CI only (`process?.env?.CI` read safely via `globalThis` without `@types/node`) in `tests/e2e/playwright.config.ts` to isolate Firefox `Page crashed` during `wcag22aa` axe checks while retaining all existing axe assertions.
- Updated `docs/adr/0005-codemirror-and-csp.md`, `docs/adr/0006-e2e-and-a11y-tooling.md`, and `docs/feature-matrix.md` §1–§2 to record the post-`DEV-0017` CI `e2e` re-run (`28 passed / 20 failed`: Chromium/WebKit axe checks resolved, `autoCloseTags: false` verified, Test 8 caret arithmetic identified) vs. `unverified` root causes awaiting CI instrumentation output.

### Fixed

- Fixed the Test 8 caret-offset arithmetic error in `tests/e2e/app.spec.ts` (`<root><child>text</child></root>` is 32 characters, so `15` `ArrowLeft` presses land at `17` = `wellFormedXml.indexOf('</child>')` rather than `16`; replaced magic numbers with `wellFormedXml.indexOf('</child>')` and `wellFormedXml.length - expectedCaretOffset`).

## [DEV-0017] - 2026-11-28

- **Sync:** direct
- **Refs:** ADR-0005, ADR-0006, ADR-0014, packages/app/src/editor/xmlEditorCore.ts, packages/app/src/editor/xmlEditor.ts, packages/app/src/editor/xmlEditorCore.test.ts, tests/e2e/helpers.ts, tests/e2e/app.spec.ts, docs/adr/0005-codemirror-and-csp.md, docs/adr/0006-e2e-and-a11y-tooling.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- Added a DOM-free Node/Vitest unit test in `packages/app/src/editor/xmlEditorCore.test.ts` verifying that `createXmlEditorExtensions` disables `@codemirror/lang-xml` `autoCloseTags` (`EditorView.inputHandler` facet is empty `0`) while default `xml()` enables `autoCloseTags` (`1`).
- Exposed `data-caret-offset` on `#cm-host` in `packages/app/src/editor/xmlEditor.ts` (`view.state.selection.main.head`) and `caretOffset` / `readEditorCaretOffset(page)` in `tests/e2e/helpers.ts`, plus `formatAxeViolationSummary` and `contextLabel` in `expectNoAxeViolations` (preserving `expect(results.violations).toEqual([])` while printing concise rule/impact/target/node-count summaries on failure).

### Changed

- Disabled `@codemirror/lang-xml` `autoCloseTags` in `packages/app/src/editor/xmlEditorCore.ts` (`xml({ autoCloseTags: false })`) for predictable raw text input consistent with omitting `indentWithTab` (`ADR-0005`), resolving closing-tag duplication during `keyboard.type(...)` across `tests/e2e/app.spec.ts`.
- Updated `docs/adr/0005-codemirror-and-csp.md`, `docs/adr/0006-e2e-and-a11y-tooling.md`, and `docs/feature-matrix.md` §1–§2 to record the `autoCloseTags: false` decision, `CI run 46145858031` verified root causes vs. `unverified` items (exact axe rule breakdown / WebKit 114 violations, Firefox `frame.evaluate` `Page crashed` cause, and WebKit Test 4 Redo re-check), and awaiting CI re-run.

### Fixed

- Added `>= 24px` sizing (`minHeight`, `minWidth`, `padding`, `fontSize: '12px'`) for `.cm-button`, `.cm-textfield`, `.cm-panel.cm-search label`, and `.cm-panel.cm-search [name=close]` (with `paddingRight: '32px'` on `.cm-panel.cm-search`) in `xmlEditorTheme` (`packages/app/src/editor/xmlEditorCore.ts`) while keeping flat `1px` borders and WCAG 2.2 AA theme tokens.
- Fixed Test 8 in `tests/e2e/app.spec.ts` to match `ADR-0014` (`resolveEffectiveXPathStatus` and `' › '` breadcrumbs): verified diagnostic click focuses `.cm-content`, jumps `caretOffset` to error offset `21` while `#status-xpath` stays `—`, and added a well-formed `<root><child>text</child></root>` caret check verifying `#status-xpath` displays `root › child`.

## [DEV-0016] - 2026-11-28

- **Sync:** direct
- **Refs:** ADR-0006, tests/e2e/helpers.ts, tests/e2e/app.spec.ts, docs/feature-matrix.md, CHANGELOG.md

### Fixed

- Added `with { type: 'json' }` import attributes to `locales/en.json` and `locales/ja.json` imports and imported `type Locator` from `@playwright/test` in `tests/e2e/helpers.ts`.
- Replaced direct `Buffer.from(...)` calls in `tests/e2e/app.spec.ts` with `buildInputFilePayload`, resolving the unused-import lint error (`@typescript-eslint/no-unused-vars`) and `TS2580` (`Buffer`) type error without adding `@types/node`.
- Updated `docs/feature-matrix.md` to record that the initial CI `e2e` run failed on the JSON import attribute and has been fixed pending re-run.

## [DEV-0015] - 2026-11-28

- **Sync:** direct
- **Refs:** ADR-0005, ADR-0006, tests/e2e/playwright.config.ts, tests/e2e/helpers.ts, tests/e2e/app.spec.ts, package.json, tsconfig.json, .github/workflows/ci.yml, packages/app/src/editor/xmlEditorCore.ts, AGENTS.md, README.md, README.ja.md, docs/adr/0005-codemirror-and-csp.md, docs/adr/0006-e2e-and-a11y-tooling.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- Added the production `packages/app` Playwright + axe (`wcag22aa`) E2E test suite under `tests/e2e/` (`playwright.config.ts`, `helpers.ts`, `app.spec.ts`: `8` scenarios × `2` locales `en`/`ja` across `chromium`, `firefox`, and `webkit`) targeting `vite preview --host 127.0.0.1 --port 3000` (`cwd: '../..'`) and asserting zero `securitypolicyviolation` events, zero console/page errors, zero external/WebSocket requests, ShadowRoot `adoptedStyleSheets` mounting, Light/Dark/High-contrast axe compliance, About/Save dialog focus restoration, in-place `applyLocale()` focus/selection/Undo preservation, sample Undo reset, single-step Format → Undo → Redo, `Tab`/`Shift+Tab` focus exit, keyboard Search panel flow, `UTF-8`/`UTF-8 (BOM)`/`UTF-16LE (BOM)`/`Shift_JIS`/`> 1 MiB` file opening, `.cm-content`/gutter file drops + text-drag non-interception, and debounced diagnostics + click-to-jump XPath updates.
- Added `"test:e2e": "vite build && playwright test --config tests/e2e/playwright.config.ts"` to `package.json` (excluded from `"check"`) and the `e2e` job to `.github/workflows/ci.yml` alongside `e2e-spike` using the pinned `actions/checkout` and `actions/setup-node` commit SHAs.

### Changed

- Updated `tsconfig.json` (`"include"`) to typecheck `tests/e2e/**/*.ts` under strict TypeScript.
- Updated `AGENTS.md` §2, `README.md`, `README.ja.md`, `docs/adr/0006-e2e-and-a11y-tooling.md`, `docs/adr/0005-codemirror-and-csp.md` (explicitly separating CI-covered vs. manual-only checks such as real IME, screen readers, and macOS/Safari hardware), and `docs/feature-matrix.md` (§1 and §2 status `Partial (M1b Step 3)` awaiting live CI `e2e` pass).

### Fixed

- Added explicit CSS custom-property theme rules in `packages/app/src/editor/xmlEditorCore.ts` (`xmlEditorTheme`) for `.cm-panels-top`, `.cm-panels-bottom`, `.cm-button` (`backgroundImage: 'none'`, `--bg-control`, `--text-primary`, `--border-color`), `.cm-textfield` (`--bg-surface`, `--text-primary`, `--border-color`, `::placeholder` `--text-secondary`), `.cm-panel.cm-search [name=close]`, and `.cm-panel.cm-panel-lint ul [aria-selected]` (`--selection-bg`), overriding `@codemirror/view` `&light` defaults (`linear-gradient` / `white` background) for Dark / High-contrast WCAG AA contrast and `AGENTS.md` §4.5 flat styling.

## [DEV-0014] - 2026-11-28

- **Sync:** direct
- **Refs:** ADR-0005, ADR-0012, ADR-0014, package.json, package-lock.json, packages/app/package.json, THIRD_PARTY_NOTICES.md, packages/app/public/THIRD_PARTY_NOTICES.md, locales/en.json, locales/ja.json, packages/app/src/styles.css, packages/app/src/main.ts, packages/app/src/decodeXml.ts, packages/app/src/decodeXml.test.ts, packages/app/src/xpathCursor.ts, packages/app/src/xpathCursor.test.ts, packages/app/src/validationView.ts, packages/app/src/validationView.test.ts, packages/app/src/editor/xmlEditorCore.ts, packages/app/src/editor/xmlEditor.ts, packages/app/src/editor/xmlEditorCore.test.ts, docs/adr/0005-codemirror-and-csp.md, docs/adr/0012-xml-formatter.md, docs/adr/0014-xpath-at-cursor.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- Created `packages/app/src/editor/xmlEditorCore.ts` and `packages/app/src/editor/xmlEditor.ts` (`mountXmlEditor`) implementing CodeMirror 6 inside an open `ShadowRoot` with Constructable Stylesheets (`adoptedStyleSheets`) under `ADR-0005` Option A (omitting `EditorView.cspNonce` and `indentWithTab`, adding `PROGRAMMATIC_DOC_CHANGE_ANNOTATION`, `classifyEditorUpdate`, `createFormatTransactionSpec`, `evaluateFileDragEvent`, `Compartment` reconfiguration for `aria-label` and placeholder, XML syntax highlighting, folding, bracket matching, `@codemirror/lint` inline squiggles via `setDiagnostics`, and `@codemirror/search` top search panel).
- Added `packages/app/src/editor/xmlEditorCore.test.ts` (6 Node/Vitest tests verifying programmatic Format annotation classification vs. Undo/Redo/selection/lint effects, Format caret clamping, `evaluateFileDragEvent`, `Compartment` reconfiguration preserving Undo history and empty `cspNonce`, UTF-16/CJK/astral lint mapping, XML folding/bracket matching, and XPath lookup extraction).
- Added `#search-button` (`toolbar.search`: `"Search"` / `"検索"`) in `locales/en.json`, `locales/ja.json`, and `packages/app/src/main.ts` (`openSearchPanel`).

### Changed

- Moved `@codemirror/commands` (`6.11.2`), `@codemirror/lang-xml` (`6.1.0`), `@codemirror/language` (`6.13.1`), `@codemirror/lint` (`6.9.8`), `@codemirror/search` (`6.7.3`), `@codemirror/state` (`6.7.6`), `@codemirror/view` (`6.44.2`), and `@lezer/highlight` (`1.2.5`) from root `devDependencies` to `packages/app/package.json` `dependencies` (all `MIT`) and regenerated `THIRD_PARTY_NOTICES.md` and `packages/app/public/THIRD_PARTY_NOTICES.md` (`19` runtime packages).
- Replaced `<textarea>` in `packages/app/src/main.ts` and `packages/app/src/styles.css` (adding `--cm-*` theme tokens and `.cm-host` / `.cm-host.is-drag-over`) with `mountXmlEditor`, keeping `packages/app/index.html` strict CSP untouched (`scripts/csp-build.test.mjs`), resetting Undo history via `view.setState(...)` on file/sample load, preserving Undo/selection/focus across in-place `applyLocale()`, guarding Format/file/sample/re-decode actions against `editor.isComposing()`, and intercepting file drag-and-drop in `EditorView.domEventHandlers` (before CodeMirror's built-in `handlers.drop`) with non-duplicating `.cm-host` fallback listeners.
- Generalized `packages/app/src/xpathCursor.ts` (`currentText`, `currentOffset`, `isComposing`) and `packages/app/src/decodeXml.ts` (`currentText`, optional `isComposing`) along with their unit tests (`xpathCursor.test.ts`, `decodeXml.test.ts`).
- Updated `docs/adr/0005-codemirror-and-csp.md` (recording re-measured production `dist/` gzip sizes, runtime dependency move, verified/unverified items, and production manual regression checklist), `docs/adr/0012-xml-formatter.md`, `docs/adr/0014-xpath-at-cursor.md`, and `docs/feature-matrix.md` (status `Partial (M1b Step 2)` pending live browser/`test:e2e` verification).

### Fixed

- Resolved Step 1 minor state/i18n gaps in `packages/app/src/validationView.ts`, `validationView.test.ts`, and `packages/app/src/main.ts` (`isProcessing` tracking with `resolveStatusBarState` so mid-flight locale switches preserve `statusBar.checking`, plus `detailKey: 'preview.workerTimeout'` on `format-failed` so format timeouts re-translate on locale switch).

## [DEV-0013] - 2026-11-28

- **Sync:** direct
- **Refs:** ADR-0005, packages/app/src/main.ts, packages/app/src/validationView.ts, packages/app/src/validationView.test.ts, CHANGELOG.md

### Added

- Extracted `packages/app/src/validationView.ts` (`ValidationStatus`, `buildValidationViewModel`, `resolveEffectiveXPathStatus`, `createInitialDocumentEditState`, and `transitionDocumentEditState`) as DOM-free pure TypeScript helpers for M1b Step 1.
- Added `packages/app/src/validationView.test.ts` covering all `ValidationStatus` branches (`empty`, `checked` valid/warnings/invalid/`formatRejected`, `too-large`, `decode-error` unsupported/decode-error, `read-error`, `worker-timeout`, `worker-error`, `format-failed` output-too-large/internal-error), `resolveEffectiveXPathStatus`, and `transitionDocumentEditState` transitions across file load, decode clear, sample load, user edit, and format.

### Changed

- Refactored `packages/app/src/main.ts` (M1b Step 1, keeping `<textarea>` unchanged and CodeMirror deferred to Step 2) to construct the workbench DOM once at mount and perform all language-switch updates in-place via `applyLocale()` instead of `root.replaceChildren()`, preserving `<textarea>` value/selection/focus, `documentEditState`, in-flight worker epochs, and open `saveDialog` state/checkbox selections while updating all document metadata, toolbar, settings options, panes, status bar, About dialog, Save dialog, and diagnostics views.

## [DEV-0012] - 2026-11-28

- **Sync:** direct
- **Refs:** ADR-0005, ADR-0006, docs/adr/0005-codemirror-and-csp.md, docs/adr/0006-e2e-and-a11y-tooling.md, docs/feature-matrix.md, CHANGELOG.md

### Changed

- Updated `docs/adr/0005-codemirror-and-csp.md` to record completion of the M1b prerequisite gates: GitHub Actions `e2e-spike` run `46068522284` (`6/6` tests passed across Chromium, Firefox, and WebKit under strict `style-src 'self'` with `0` CSP/console/page/axe errors) in Section A, and the maintainer's Windows manual Section B (`B-1`–`B-4`) verification on 2026-11-28, while keeping the M1b production `<textarea>` replacement unstarted (pending M1b plan approval) and preserving the Option A escalation rule and M1b integration constraints.
- Promoted `docs/adr/0006-e2e-and-a11y-tooling.md` `Status` to `Accepted (2026-11-28)` following the green `e2e-spike` CI run `46068522284`, retaining all constraints (`devDependencies` only, unmodified, never bundled into `dist/`, `MPL-2.0` exceptions limited to `@axe-core/playwright` and `axe-core`, browser binaries excluded from git and `dist/`) and noting main-app `npm run test:e2e` awaits M1b.
- Updated `docs/feature-matrix.md` §1 (`Light / Dark / High-contrast themes & WCAG 2.2 AA landmarks`) and §2 (`Text editing mode ... CodeMirror 6`) notes to reflect `ADR-0006` `Accepted`, `e2e-spike` run `46068522284`, and Windows manual Section B completion while keeping production `<textarea>` replacement pending M1b. (`packages/app`, `spikes/`, `package.json`, `locales/`, `docs/adr/0015-ui-framework.md`, and `docs/adr/0016-uri-resolution-spike-r1.md` remain unchanged.)

## [DEV-0011] - 2026-11-28

- **Sync:** direct
- **Refs:** ADR-0009, ADR-0016, docs/legal/guard-verification.md, spikes/r1-uri/tsconfig.json, spikes/r1-uri/uri.ts, spikes/r1-uri/uri.test.ts, package.json, docs/adr/0016-uri-resolution-spike-r1.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- Implemented Spike R1 (RFC 3986 portion) under `spikes/r1-uri/` (`uri.ts`, `uri.test.ts`, `tsconfig.json` with `"lib": ["ES2022"]`): pure TypeScript DOM-free `parseUri` (RFC 3986 §3 / Appendix B, distinguishing `undefined` vs `""`), `removeDotSegments` (§5.2.4), `mergePaths` (§5.2.3), `recomposeUri` (§5.3), and `resolveReference` (§5.2.2 strict mode), verified against all 23 Normal (§5.4.1) and 19 Abnormal (§5.4.2) test vectors retrieved from `rfc-editor.org/rfc/rfc3986.txt` plus `untitled:1`, authority-less bases, deep `../`, and percent-encoded/unencoded Japanese IRI edge cases.
- Drafted `docs/adr/0016-uri-resolution-spike-r1.md` (`Status: Proposed`) documenting verified vectors, unimplemented §6.2.2 normalization, pending OASIS XML Catalogs R1 work (`ADR-0009` Unverified Item #3 unchanged), and open M3 decisions (IRI encoding, `untitled:N` relative-path policy).

### Changed

- Added `tsc -p spikes/r1-uri/tsconfig.json --noEmit` to the root `typecheck` script in `package.json` to enforce DOM-free `ES2022` compilation for `spikes/r1-uri/`.
- Updated `docs/feature-matrix.md` §7 `Resource Resolver` Notes to reference the `spikes/r1-uri/` Spike R1 verification (`ADR-0016` Proposed) while keeping status `Not started`.

### Fixed

- Corrected `docs/legal/guard-verification.md` Verification Record (`DEV-0010`) so it accurately states that within the `npm run check` chain on throwaway-branch run `45975155206`, steps up through `test` (maintainer-reported 17 Vitest files / 135 tests) passed while `plugins:guard` failed as intended, causing the `check` job itself to fail as expected.

## [DEV-0010] - 2026-11-28

- **Sync:** direct
- **Refs:** README.md, README.ja.md, docs/feature-matrix.md, docs/legal/guard-verification.md, docs/IMPLEMENTATION_PLAN.md, CHANGELOG.md

### Changed

- Updated `README.md` and `README.ja.md` status lines to mark Milestone M0 completed following the maintainer's manual throwaway-branch repository guard verification while keeping M1 in progress.
- Updated `docs/feature-matrix.md` §1 (`CI checks ... & Pages workflow`) from `Pending manual check (M0)` to `Implemented (M0)` with the 2026-11-28 verification summary (`Disallowed Saxon-related file path: saxon-test.js`, exit code `1`, CI run `45975155206`) and removed the now-unused `Pending manual check (M0)` status legend entry.
- Appended the 2026-11-28 `Verification Record / 検証記録` section (observed `plugins:guard` CI log and run URL `45975155206`, preserving the re-execution procedure) to `docs/legal/guard-verification.md`, and recorded the verification date/run reference in `docs/IMPLEMENTATION_PLAN.md` §8 M0 Acceptance (`e2e-spike` remains awaiting verification).

## [DEV-0009] - 2026-11-27

- **Sync:** direct
- **Refs:** ADR-0005, ADR-0006, spikes/codemirror/main.ts, docs/adr/0006-e2e-and-a11y-tooling.md, docs/adr/0005-codemirror-and-csp.md, CHANGELOG.md

### Fixed

- Added `'aria-hidden': 'true'` (preserving `tabindex: '-1'`) to the visually hidden `<input class="hidden-file-input">` in `spikes/codemirror/main.ts` to match `packages/app/src/main.ts` and resolve the axe `label` violation observed in `e2e-spike` CI run `45974182477` across Chromium, Firefox, and WebKit without relaxing `spikes/codemirror/e2e.spec.ts` assertions.

### Changed

- Recorded the 2026-11-27 second `e2e-spike` CI run (`45974182477`, `3/6` tests passed) and `aria-hidden="true"` fix in `docs/adr/0006-e2e-and-a11y-tooling.md` (CI Job Design) and `docs/adr/0005-codemirror-and-csp.md` (Verification Checklist Section A), keeping `ADR-0006` Status conditional `Accepted` until the first green run.

## [DEV-0008] - 2026-11-27

- **Sync:** direct
- **Refs:** ADR-0005, ADR-0006, spikes/codemirror/playwright.config.ts, docs/adr/0006-e2e-and-a11y-tooling.md, docs/adr/0005-codemirror-and-csp.md, CHANGELOG.md

### Fixed

- Fixed `e2e-spike` Playwright `webServer` startup failure where `spikes/codemirror/playwright.config.ts` defaulted `webServer.cwd` to the config file directory (`spikes/codemirror/`), doubling the root-relative `--config spikes/codemirror/vite.config.ts` path; added `cwd: '../..'` (resolved by Playwright relative to the config directory, without Node globals).

### Changed

- Documented the 2026-11-27 initial `e2e-spike` CI failure and Playwright `webServer.cwd` behavior in `docs/adr/0006-e2e-and-a11y-tooling.md` (CI Job Design) and `docs/adr/0005-codemirror-and-csp.md` (Verification Checklist Section A), keeping `ADR-0006` Status conditional `Accepted` until the first green CI run.

## [DEV-0007] - 2026-11-27

- **Sync:** direct
- **Refs:** ADR-0005, ADR-0006, ADR-0008, ADR-0009, ADR-0014, ADR-0015, package.json, package-lock.json, .gitignore, .github/workflows/ci.yml, spikes/codemirror/e2e.spec.ts, AGENTS.md, docs/IMPLEMENTATION_PLAN.md, docs/adr/0005-codemirror-and-csp.md, docs/adr/0006-e2e-and-a11y-tooling.md, docs/adr/0008-xml-project-model-and-packages.md, docs/adr/0009-resource-resolution-catalogs-and-security.md, docs/adr/0014-xpath-at-cursor.md, docs/adr/0015-ui-framework.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- Added `npm run test:e2e:spike` script in `package.json` (`vite build --config spikes/codemirror/vite.config.ts && playwright test --config spikes/codemirror/playwright.config.ts`, excluded from `npm run check`) and documented it in `AGENTS.md` §2 while keeping main-app `test:e2e` marked unimplemented.
- Added isolated `e2e-spike` job to `.github/workflows/ci.yml` (`runs-on: ubuntu-latest`, reusing pinned 40-character `actions/checkout` and `actions/setup-node` SHAs, running `npx playwright install --with-deps chromium firefox webkit` and `npm run test:e2e:spike`, leaving `check`, `audit`, `permissions: contents: read`, and `pages.yml` untouched, and deferring `actions/upload-artifact` until its 40-char SHA is verified).
- Declared `@lezer/highlight` (`^1.2.5`, `MIT`) as a direct root `devDependency` in `package.json` (matching its existing `package-lock.json` entry and direct import in `spikes/codemirror/bridge.ts`), verified via `npm run license:check` and `npm run notices:check`.
- Drafted `docs/adr/0015-ui-framework.md` (`Status: Proposed`, no packages installed) comparing `preact@11.2.0` + `@preact/signals@2.11.4` (maintainer provisional leaning), `svelte@5.59.2`, and current plain TypeScript DOM using `npm view` license/maintenance/size data while marking tree-shaken gzip sizes `unverified`.

### Changed

- Updated `docs/adr/0005-codemirror-and-csp.md` to `Status: Accepted (provisional, 2026-11-27, conditional)` (approving `+126.2–126.5 kB` gzipped excess for CodeMirror 6 only, recording M1b `view.setState` history-reset and `Compartment.reconfigure` rules, retaining Section B manual Windows checklist, and marking Section A replaced by CI `e2e-spike`).
- Updated `docs/adr/0006-e2e-and-a11y-tooling.md` (keeping conditional `Accepted` until the first green CI `e2e` / `e2e-spike` run and recording the `actions/upload-artifact` SHA TODO), `docs/adr/0014-xpath-at-cursor.md` (`Status: Accepted (2026-11-27)` with M1b CodeMirror migration notes), `docs/adr/0008-xml-project-model-and-packages.md` and `docs/adr/0009-resource-resolution-catalogs-and-security.md` (`Status: Accepted (direction, 2026-11-27); implementation gated on Spike R1 and extended Spike S4` with reopen rule and unchanged Unverified Items), `docs/IMPLEMENTATION_PLAN.md` (§5.6 heading sync and §10 provisional decisions #2, #5, #8, #13), and `docs/feature-matrix.md`.
- Enhanced `spikes/codemirror/e2e.spec.ts` to collect `securitypolicyviolation` events via `page.addInitScript` alongside Playwright `console` (`error`) and `pageerror` listeners, and verify `0` `<style>` elements, `> 0` `adoptedStyleSheets`, Undo/Redo after Format, and `Tab` focus exit.

### Removed

- Deleted regenerated `bun.lock` from the workspace root and added `bun.lock` to `.gitignore` to keep `npm` / `package-lock.json` as the sole package lockfile.

## [DEV-0006] - 2026-11-27

- **Sync:** direct
- **Refs:** ADR-0001, ADR-0005, ADR-0006, ADR-0007, package.json, package-lock.json, scripts/license-exceptions.json, .gitignore, eslint.config.mjs, tsconfig.json, vitest.config.ts, vite.config.ts, scripts/csp-build.test.mjs, spikes/codemirror/vite.config.ts, spikes/codemirror/index.html, spikes/codemirror/styles.css, spikes/codemirror/bridge.ts, spikes/codemirror/main.ts, spikes/codemirror/codemirror.test.ts, spikes/codemirror/playwright.config.ts, spikes/codemirror/e2e.spec.ts, docs/adr/0006-e2e-and-a11y-tooling.md, docs/adr/0007-dev-server-csp-and-styles.md, docs/adr/0005-codemirror-and-csp.md, docs/adr/0001-technology-stack.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- Installed `@playwright/test@1.65.1` (`Apache-2.0`), `@axe-core/playwright@4.14.1` (`MPL-2.0`), `axe-core@4.14.1` (`MPL-2.0`), and the 7 MIT-licensed CodeMirror 6 spike packages (`@codemirror/state@6.7.6`, `@codemirror/view@6.44.2`, `@codemirror/commands@6.11.2`, `@codemirror/language@6.13.1`, `@codemirror/lang-xml@6.1.0`, `@codemirror/lint@6.9.8`, `@codemirror/search@6.7.3` plus 10 MIT transitives) strictly as root `devDependencies` (`dev: true` in `package-lock.json`, zero runtime dependencies added).
- Added Node/Vitest CSP build invariance regression suite `scripts/csp-build.test.mjs` verifying `packages/app/index.html` and programmatic `vite build` output retain the exact strict production CSP without `'unsafe-inline'`, `'unsafe-eval'`, `nonce-`, `csp-nonce`, `ws:`, or `wss:`, and verifying `serve`-mode nonce + `ws:`/`wss:` configuration.
- Created isolated CodeMirror 6 `Option A` (`ShadowRoot` + `adoptedStyleSheets`, zero `EditorView.cspNonce`, zero `indentWithTab`) spike under `spikes/codemirror/` (`vite.config.ts`, `index.html`, `styles.css`, `bridge.ts`, `main.ts`, `codemirror.test.ts`, `playwright.config.ts`, `e2e.spec.ts`), integrating `@xmlens/core` `Diagnostic` → `@codemirror/lint`, `xpathWorkerClient` (`shouldDiscardSpikeXPathResult` with `isComposing`), undoable `formatXml` transactions (`isolateHistory.of('full')`), `decodeXml`/`saveXml` LF/CRLF/BOM round-trip, `securitypolicyviolation` tracking, 3 themes, and `en`/`ja` `aria-label` switching without modifying `packages/app` `<textarea>` or `dist/`.

### Changed

- Updated `vite.config.ts` (`createXmlensViteConfig`, `createDevCspPlugin`, `buildServeCsp`, `applyServeCspToHtml`) to implement `ADR-0007` Option (b) (`html.cspNonce` + `connect-src 'self' ws: wss:` with per-process Web Crypto nonce) strictly when `command === 'serve'`, leaving `command === 'build'` and `packages/app/index.html` untouched.
- Updated `docs/adr/0006-e2e-and-a11y-tooling.md` to conditional `Accepted` (recording exact installed versions, `MPL-2.0` dev-only exception scope, `THIRD_PARTY_NOTICES.md` exclusion, `.gitignore` rules, and deferred CI job review notes without editing `.github/workflows/ci.yml`), `docs/adr/0007-dev-server-csp-and-styles.md` to `Accepted` with constraints and candidate `(a)`/`(b)`/`(c)` comparison, `docs/adr/0005-codemirror-and-csp.md` with Spike Results (verified vs. `unverified` matrix, `~126.2–126.5 kB` gzipped JS delta notice under `AGENTS.md` §11, and Windows manual verification checklist while keeping `<textarea>` replacement unapproved), `docs/adr/0001-technology-stack.md` (`Testing & Quality` and `Code Editor` rows), and `docs/feature-matrix.md`.
- Updated `.gitignore` (`playwright-report/`, `test-results/`, `.spike-dist/`), `eslint.config.mjs`, `tsconfig.json`, and `vitest.config.ts` for spike isolation and ignored test artifacts.

### Security

- Added reviewed `devDependencies`-only `MPL-2.0` exceptions strictly for `@axe-core/playwright` (`~4.14.1`) and `axe-core` (`~4.14.1`) in `scripts/license-exceptions.json` (`reviewed-by: "maintainer"`), verified via `npm run license:check` and `npm run notices:check`.

## [DEV-0005] - 2026-11-27

- **Sync:** direct
- **Refs:** ADR-0014, packages/core/src/xmlTokenizer.ts, packages/core/src/formatter.ts, packages/core/src/xpathAtOffset.ts, packages/core/src/xpathAtOffset.test.ts, packages/core/src/index.ts, packages/workers/src/protocol.ts, packages/workers/src/handler.ts, packages/workers/src/client.ts, packages/workers/src/index.ts, packages/workers/src/workers.test.ts, packages/app/src/xpathCursor.ts, packages/app/src/xpathCursor.test.ts, packages/app/src/main.ts, packages/app/src/styles.css, locales/en.json, locales/ja.json, docs/i18n-guide.md, docs/adr/0014-xpath-at-cursor.md, docs/feature-matrix.md, CHANGELOG.md

### Added

- Implemented pure TypeScript, DOM-free `getXPathAtOffset(xml, offset)` in `@xmlens/core` (`packages/core/src/xpathAtOffset.ts`, exported via `packages/core/src/index.ts`) gated on `checkWellFormedness`, using an iterative explicit stack, quote-aware `xmlns`/`xmlns:*` namespace resolution, expanded-name sibling indexing, strict interior `(start, end)` tag-boundary containment, XPath 3.1 `Q{uri}local[n]` canonical paths, and `qname` display breadcrumbs, with Vitest coverage in `packages/core/src/xpathAtOffset.test.ts`.
- Extracted the lossless XML tokenizer from `packages/core/src/formatter.ts` into internal module `packages/core/src/xmlTokenizer.ts` so formatting and cursor XPath offset tracking share identical UTF-16 token boundaries.
- Added `'getXPathAtOffset'` RPC support (`protocol.ts`, `handler.ts`) and an independent `createXPathWorkerClient` (`client.ts`, exported via `packages/workers/src/index.ts`) with strict payload validation and Vitest tests (`packages/workers/src/workers.test.ts`) so cursor lookups never cancel in-flight well-formedness or formatting requests.
- Added 150 ms debounced cursor XPath breadcrumb lookup (`keyup`, `mouseup`, `input`, `focus`, `select`, plus diagnostic jump / format updates) and status-bar display (`#status-xpath` without `aria-live`, full-path `title`, ellipsis truncation, and `—` fallback) in `packages/app/src/main.ts`, `packages/app/src/styles.css`, and `packages/app/src/xpathCursor.ts` (`xpathCursor.test.ts`), along with `statusBar.xpath` / `statusBar.xpathNone` keys in `locales/en.json` and `locales/ja.json`.
- Created `docs/adr/0014-xpath-at-cursor.md` (`Status: Proposed`), added the `Breadcrumb` (`Undecided`) proposal to `docs/i18n-guide.md`, and updated `docs/feature-matrix.md`.

## [DEV-0004] - 2026-11-27

- **Sync:** direct
- **Refs:** scripts/check-changelog.mjs, scripts/check-changelog.test.mjs, docs/adr/0013-changelog-dev-versioning.md, CHANGELOG.md

### Fixed

- Updated `scripts/check-changelog.mjs` to report an error with the opening line number when a triple-or-more backtick code fence remains unclosed at EOF instead of silently skipping subsequent headings, and added corresponding unit tests in `scripts/check-changelog.test.mjs`.

### Changed

- Updated `docs/adr/0013-changelog-dev-versioning.md` Consequences (reflecting automated validation introduced in `DEV-0003` while noting continued need to re-read `CHANGELOG.md` to avoid number collisions) and appended the `DEV-0004` unclosed code fence check under Follow-up Work (Phase 2).

## [DEV-0003] - 2026-11-27

- **Sync:** direct
- **Refs:** ADR-0013, scripts/check-changelog.mjs, scripts/check-changelog.test.mjs, package.json, AGENTS.md, README.md, README.ja.md, CONTRIBUTING.md, docs/adr/0013-changelog-dev-versioning.md, CHANGELOG.md

### Added

- Implemented cross-platform changelog consistency checker `scripts/check-changelog.mjs` (`checkChangelog` / `inspectChangelog` and CLI entrypoint) enforcing `ADR-0013` / `AGENTS.md` §12 rules (4-digit `DEV-NNNN` uniqueness and format, strict descending order across release headings, `[Pending]` required / `[Unreleased]` forbidden, calendar-valid dates / `(UTC)` / `date-unknown` with `DEV-0001` Baseline exemption, non-empty `- **Sync:**` metadata, and `## [vX.Y.Z]` `Includes:` range validation while ignoring fenced code blocks and normalizing `CRLF`).
- Added Vitest suite `scripts/check-changelog.test.mjs` covering valid/invalid cases for all six rules, `CRLF` normalization, fenced-heading exclusion, `DEV-0001` Baseline handling, and validation against the repository's own `CHANGELOG.md`.
- Added `"changelog:check": "node scripts/check-changelog.mjs"` to `package.json` and wired it into `npm run check`.

### Changed

- Updated `AGENTS.md` (§2 command reference and §10 Definition of done), `README.md`, `README.ja.md`, and `CONTRIBUTING.md` to include `npm run changelog:check` in `npm run check`.
- Updated `docs/adr/0013-changelog-dev-versioning.md` Follow-up Work (Phase 2) section to document `scripts/check-changelog.mjs` and its six implemented checks under `DEV-0003` while keeping `Status: Accepted`.

## [DEV-0002] - 2026-11-26

- **Sync:** direct
- **Refs:** ADR-0012, ADR-0013, locales/en.json, locales/ja.json, packages/app/src/decodeXml.ts, packages/app/src/decodeXml.test.ts, docs/i18n-guide.md, docs/feature-matrix.md, AGENTS.md, CONTRIBUTING.md, CHANGELOG.md

### Added

- Added dedicated UTF-8 byte-limit diagnostic key `diagnostics.xml.formatOutputTooLargeBytes` to `locales/en.json` and `locales/ja.json`, and asserted `messageKey` and `classifyFormatFailure` behavior in `packages/app/src/decodeXml.test.ts`.
- Created `docs/adr/0013-changelog-dev-versioning.md` (`Status: Accepted`) defining the `DEV-NNNN` development changelog versioning policy, `[Pending]` PR staging, and release section format.
- Added `## 12. Changelog policy` to `AGENTS.md`.

### Changed

- Updated `locales/ja.json` `preview.formatError` to `整形に失敗しました: {detail}`, cleared `needs-ja-review` on `preview.formatOutputTooLarge` and `statusBar.formatFailed`, and added notes in `docs/i18n-guide.md` covering `Format` (`整形` vs. `整形式`, alternative candidate `フォーマット`, retaining `Undecided`) and `MB` size-limit wording (`1 MiB` = `1,048,576` bytes aligned with `preview.tooLarge`).
- Advanced `docs/adr/0012-xml-formatter.md` to `Status: Accepted` (2026-11-26 maintainer approval), reconciling Decision §2 with the Addendum's Web Worker offloading, documenting `formatEditorXml` as a DOM-free test helper and `setRangeText` replacement in M1b (CodeMirror 6), and updating `docs/feature-matrix.md`.
- Migrated `CHANGELOG.md` from `[Unreleased]` to `DEV-NNNN` development versioning (`[Pending]`, `DEV-0002`, and `DEV-0001` baseline preserving prior `[Unreleased]` history verbatim) and aligned `AGENTS.md` (§7 item 5, §10) and `CONTRIBUTING.md`.

### Fixed

- Updated `enforceFormattedByteLimit` in `packages/app/src/decodeXml.ts` to emit `diagnostics.xml.formatOutputTooLargeBytes` instead of reusing `diagnostics.xml.formatOutputTooLarge` when formatted output exceeds `1 MiB` in UTF-8 bytes, resolving the byte-count vs. character-label mismatch while preserving `code: 'XML_FORMAT_OUTPUT_TOO_LARGE'` and `classifyFormatFailure`.

## [DEV-0001] - Baseline

Baseline: 運用方式導入前の全変更を遡及的に集約した記録。個別の変更日は未記録のため推測していない。

### Added

- Milestone M0 Vite + strict TypeScript foundation workspace (`packages/core`, `packages/app`) with sub-path-compatible static output (`base: './'`).
- Bilingual English/Japanese UI catalogs (`locales/en.json`, `locales/ja.json`) with `npm run i18n:check` verifying key parity, `{placeholder}` parity, and non-empty strings, plus `docs/i18n-guide.md`.
- Accessible light, dark, and high-contrast themes with `color-scheme` support and `prefers-reduced-motion` handling.
- Pure TypeScript core diagnostics contract and `formatMessage` helper in `@xmlens/core`, enforced DOM-free via `packages/core/tsconfig.json` (`lib: ["ES2022"]`) and ESLint `no-restricted-globals`.
- Cross-platform quality and policy checks: ESLint (`eslint.config.mjs` including `scripts/`), Prettier (`format` / `format:check`), Vitest unit tests, `scripts/check-licenses.mjs` (with reviewed `scripts/license-exceptions.json`), and `scripts/check-no-third-party-binaries.mjs`.
- GitHub Actions CI (`.github/workflows/ci.yml`) and GitHub Pages deployment workflow (`.github/workflows/pages.yml`).
- Architecture Decision Records:
  - `docs/adr/0001-technology-stack.md`
  - `docs/adr/0002-optional-saxonjs-plugin.md`
  - `docs/adr/0003-xml-parser-for-worker.md` (accepted and verified for M1a-1 / M1a-2)
  - `docs/adr/0004-license-exceptions-blueoak.md`
  - `docs/adr/0005-codemirror-and-csp.md` (accepted in principle; spike gated on `ADR-0006`)
  - `docs/adr/0006-e2e-and-a11y-tooling.md` (proposed)
  - `docs/adr/0007-dev-server-csp-and-styles.md` (proposed)
  - `docs/adr/0008-xml-project-model-and-packages.md` (proposed)
  - `docs/adr/0009-resource-resolution-catalogs-and-security.md` (proposed)
  - `docs/adr/0010-document-encoding-detection.md` (accepted; M1 stage 2, updated in stage 3(b))
  - `docs/adr/0011-save-and-export-encoding.md` (accepted; M1 stage 3(b))
  - `docs/adr/0012-xml-formatter.md` (proposed; M1 XML formatter architecture)
- Pure TypeScript XML well-formedness and namespace diagnostics (`checkWellFormedness`) in `@xmlens/core` powered by `saxes@6.0.0` (`ISC`) and `xmlchars@2.2.0` (`MIT`), with structured `Diagnostic` mapping (`diagnostics.xml.*` keys in `en.json` and `ja.json`), clamped UTF-16 `offset` / 1-based Unicode `column`, internal DTD entity-expansion warnings (`XML_DTD_ENTITY_EXPANSION_DISABLED`), external DTD non-fetch warnings (`XML_EXTERNAL_DTD_IGNORED`), W3C XML 1.0 §4.1 external/parameter-entity warning handling (`XML_UNDECLARED_EXTERNAL_ENTITY`), and unit/fixture tests (`tests/fixtures/`).
- Pure TypeScript lossless XML formatter (`formatXml` in `packages/core/src/formatter.ts`, `formatter.test.ts`), gated on `checkWellFormedness` and supporting `2 spaces` / `4 spaces` / `Tab` indentation, configurable `maxOutputChars` (`FormatOutputLimitError` -> `XML_FORMAT_OUTPUT_TOO_LARGE`), and full preservation of mixed content, `xml:space="preserve"` / `"default"` transitions, BOM, XML declarations, DOCTYPE internal subsets, entity/character references (`&amp;`, `&#x...;`, `&title;`), comments, PIs, CDATA, CJK text, and surrogate pairs, executed via `@xmlens/workers` from toolbar **Format** (`#format-button`) and **Indent** (`#indent-select`) controls in `packages/app`.
- Pure TypeScript XML 1.0 Appendix F encoding autodetection (`detectXmlEncoding`, `normalizeXmlEncodingLabel`) in `@xmlens/core` (`packages/core/src/encoding.ts`, `encoding.test.ts`), supporting UTF-8/16 BOMs, BOM-less UTF-16 `<?xm` patterns, leading XML declaration extraction, BOM-vs-declaration conflict warnings (`XML_ENCODING_BOM_CONFLICT`), ASCII-header vs UTF-16-declaration mismatch errors (`XML_ENCODING_DECLARATION_MISMATCH`), and unsupported UTF-32/UCS-4/EBCDIC diagnostics (`XML_UNSUPPORTED_ENCODING`).
- Fatal Web-standard byte decoding (`decodeXmlBytes`, `utf8ByteLength`, and shared `loadAndDecodeXmlFile` / drag-and-drop helpers in `packages/app/src/decodeXml.ts`, `decodeXml.test.ts`), switching `packages/app` file opening from `file.text()` to `file.arrayBuffer()`, adding editor textarea drag-and-drop file loading via the same shared pipeline (with minimal `1px` `--focus-ring` drag-over outline), forwarding `assumedEncoding` to worker well-formedness checks, adding a toolbar file-encoding override selector (`Auto-detect` / `UTF-8` / `UTF-16LE` / `UTF-16BE` / `Shift_JIS` / `EUC-JP` / `ISO-2022-JP` / `windows-1252`), and adding an encoding/BOM indicator to the status bar.
- Save As export (`packages/core/src/xmlExport.ts`, `packages/app/src/saveXml.ts`, and accessible `<dialog>` UI in `packages/app/src/main.ts`), supporting `UTF-8` (with optional BOM) and `UTF-16LE` / `UTF-16BE` (with mandatory BOM), dominant `LF` / `CRLF` detection and conversion, user-confirmed leading XML declaration `encoding` updates, lone UTF-16 surrogate rejection with line/column/offset details, sanitized filename preservation, legacy-encoding export advisory notices, and `<a download>` + `Blob` export with `URL.revokeObjectURL` cleanup.
- Dedicated Web Worker package (`@xmlens/workers`) with versioned RPC protocol (`checkWellFormedness` + `formatXml`), request-id matching, worker termination/respawn cancellation, timeouts (`5s` check / `15s` default format), unit tests (`packages/workers/src/workers.test.ts`), and `tsc -p packages/workers/tsconfig.json --noEmit` verification under `lib: ["ES2022", "WebWorker"]`.
- Runtime third-party license notice generator and CI check (`scripts/generate-notices.mjs`, `npm run notices:generate`, `npm run notices:check`), generating `THIRD_PARTY_NOTICES.md` and same-origin `packages/app/public/THIRD_PARTY_NOTICES.md` (`dist/THIRD_PARTY_NOTICES.md` linked from the About dialog) for bundled runtime dependencies (`saxes@6.0.0`, `xmlchars@2.2.0`), with unit tests (`scripts/generate-notices.test.mjs`).
- Project documentation and community drafts: `LICENSE` (MIT), `README.md`, `README.ja.md`, `THIRD_PARTY_NOTICES.md`, `docs/feature-matrix.md`, `docs/legal/guard-verification.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, and `SECURITY.md` (including XML Project and Resource Resolution architecture documentation across `docs/IMPLEMENTATION_PLAN.md`, `AGENTS.md`, `docs/feature-matrix.md`, `docs/i18n-guide.md`, and `SECURITY.md`, plus `Encoding` terminology entry and `notices:check` command doc alignment).

### Changed

- Standardized package management on `npm` with `package-lock.json` and `engines.node >= 22.12.0` (`bun.lock` removed).
- Bundled `packages/app/src/styles.css` through Vite instead of `packages/app/public/` static linking, keeping `style-src 'self'` CSP compliance in production builds.
- Redesigned the application UI into a dense desktop-workbench layout (title bar, toolbar with working Open File / Load Sample / Check / About / File Encoding / Language / Theme controls, bordered editor and diagnostics panes, bottom status bar, and accessible `<dialog>` About modal), removing development-status/hero copy.
- Replaced the temporary main-thread `DOMParser` preview in `packages/app` with the `@xmlens/workers` Web Worker client, adding debounced input checking (300 ms), severity-labeled diagnostic list items with cursor-offset jump, and collapsible raw parser messages (`<details>`).
- Updated `docs/IMPLEMENTATION_PLAN.md` §5.2 and `docs/adr/0001-technology-stack.md` Light XML Parsing row to reflect `saxes` 6.0.0 (`ADR-0003`) replacing the M0 `DOMParser` placeholder.
- Moved `packages/app` XML formatting (`#format-button`) from synchronous main-thread execution to `@xmlens/workers` RPC (`DEFAULT_FORMAT_TIMEOUT_MS = 15_000`), sharing cancellation with well-formedness checks, discarding stale responses when editor text or request epoch advances (`shouldDiscardAsyncFormatResult`), aligning the output limit (`maxOutputChars: 1,048,576` plus UTF-8 byte ceiling via `enforceFormattedByteLimit`) with `MAX_PREVIEW_BYTES`, and distinguishing parser-invalid (`preview.formatInvalid`), oversized-output (`preview.formatOutputTooLarge`), and internal/worker failure states (`format-failed` / `statusBar.formatFailed` / `preview.formatError`).

### Security

- Configured strict Content Security Policy in `packages/app/index.html` (`default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `object-src 'none'`, `base-uri 'self'`).
- Added a temporary 1 MB input-size cap to the M0 `DOMParser` well-formedness preview.
- Enforced safe DTD/entity handling in `@xmlens/core` `checkWellFormedness`: external DTDs are never fetched and custom `<!ENTITY>` declarations are never expanded, neutralizing recursive entity-expansion attacks.
- Enforced repository binary/license guards against disallowed third-party binaries and unreviewed licenses (`npm run plugins:guard`, `npm run license:check`), including workspace `packages/*/package.json` (`peerDependencies` included) and `package-lock.json` package/reference scanning.
- Pinned GitHub Actions workflows to 40-character commit SHAs, added a dedicated `npm audit --audit-level=high` CI job, and configured weekly Dependabot updates (`.github/dependabot.yml`).

### Fixed

- Tracked parser errors independently of `maxDiagnostics` truncation in `@xmlens/core` `checkWellFormedness` so `wellFormed` remains `false` even when earlier warnings fill the diagnostic cap before a syntax error occurs.
- Normalized encoding aliases (e.g., `cp932` ↔ `Shift_JIS`, `euc_jp` ↔ `EUC-JP`, `ISO-8859-1` ↔ `windows-1252`) in `@xmlens/core` `checkWellFormedness` via `normalizeXmlEncodingLabel` so equivalent overrides do not emit spurious `XML_ENCODING_DECLARATION_NOTE` diagnostics.
- Rejected ASCII-compatible `<?xm` files declaring `UTF-16` / `UTF-16LE` / `UTF-16BE` without a BOM or byte-order pattern in `auto` mode (`XML_ENCODING_DECLARATION_MISMATCH`), while keeping manual encoding override as a bypass.
- Unified the 1 MB (`1,048,576`-byte) preview size limit across file loading (`loadAndDecodeXmlFile`) and worker checking (`runWorkerCheck`) on decoded UTF-8 byte length (`utf8ByteLength`), guarded by a `3x` raw-byte safety cap before/after reading `arrayBuffer()`.
- Normalized decoded editor text (`CRLF` and standalone `CR`) to `LF` via `convertLineEndings` after detecting `loadedLineEnding`, ensuring initial file-load worker diagnostic offsets match `<textarea>.value` coordinates and subsequent re-checks identically.
- Rewrote `formatElementNode` and verbatim subtree rendering in `@xmlens/core` `formatXml` (`packages/core/src/formatter.ts`) to use explicit-stack iterative traversal with a `256 MiB`-character default output guard (plus configurable `maxOutputChars` / `XML_FORMAT_OUTPUT_TOO_LARGE`) and top-level `try/catch` (`XML_FORMAT_INTERNAL_ERROR`), preventing `RangeError` call-stack overflows on deeply nested XML and preventing multi-byte formatted output from exceeding `1 MiB` in `packages/app`.
- Forwarded `lastAssumedEncoding` to `formatXml` (`wellFormednessOptions`) when formatting an unmodified loaded file, preventing spurious `XML_ENCODING_DECLARATION_NOTE` diagnostics on format failure, and corrected `docs/adr/0012-xml-formatter.md` (no trailing newline after joining top-level nodes with `\n`, plus Node.js performance measurements and worker-offloading addendum).
