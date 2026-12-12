# ADR-0026: What-if schema edits by source-text rewriting

- **Status:** Accepted (2026-12-12, maintainer approved the proposal "XSDからの構造理解機能の強化提案", item F, and asked for all items in the recommended order).
- **Date:** 2026-12-12
- **Related:** `AGENTS.md` §4.2.3, §5, §7.4; `ADR-0009`; schema reference (`DEV-0084` onward); proposal of 2026-12-05 (M-3 "試し編集")

## Context

Readers of a schema want to try a redesign and see its effect ("what changes, what breaks") without touching the schema. The schema reference already has a version diff (`diffXsdVersions`), change impact (`impactOf`), and a validation matrix (XSD Worker). What was missing is a way to produce the "after" schema by small, intentional edits.

Two ways to produce the edited schema were considered:

1. **Edit a model and serialize it.** Build an editable object model of the XSD and write it back as XML. Every edit is easy to express, but serialization loses comments, attribute order, formatting, entity references, and anything the model does not cover, so the "after" text differs from the "before" text everywhere and a diff is meaningless.
2. **Rewrite the source text.** Parse the current text into the existing `XNode` tree (with start/end offsets per element and attribute), locate the target, and replace only the characters that must change.

## Decision

1. Use source-text rewriting (option 2). Operations live in `packages/core/src/xsdEdit.ts`, are pure, and return either the new text plus the list of `TextEdit`s or a typed failure reason.
2. The first operations are: rename a global declaration and every reference to it in the same document (`ref`, `type`, `base`, `substitutionGroup`, `itemType`, `memberTypes`, with the QName prefix resolved against the target namespace); set `minOccurs`/`maxOccurs` of a particle (default values removed); turn `xs:sequence` into `xs:choice` and back; move the inline type of a local element to a new named global type and refer to it.
3. A particle is identified by the start offset of its start tag in the current text, re-read after each operation; declarations are identified by kind and name.
4. Only the document being edited is rewritten. References from included or imported documents are not followed; the UI says so and counts references from other documents.
5. The original is never modified. The UI keeps the original text and an undo history in memory only; the working copy can be opened in a new editor tab. Nothing is saved automatically and nothing is added to `xmlens.project.json`.
6. The effects are shown with existing pieces: `diffXsdVersions` (before vs. after), `impactOf` over the "before" declaration graph, and the XSD Worker for "does the working copy compile" and "which scanned instance documents change from valid to invalid" (the instance texts come from the "In documents" tab and stay in memory).

## Consequences

- Comments, formatting, and unrelated text survive every operation, so the version diff and a text diff show only the intended change.
- Each new operation needs its own locate-and-rewrite logic and tests; the set stays small on purpose.
- Schemas split over several files can be edited only one document at a time; a rename that is referenced from another document will break that reference (reported, not fixed).
- No new dependency, no network access, no CSP change.

## Alternatives

- **Model plus serializer** (option 1): rejected for the reasons above.
- **Editing through the CodeMirror editor directly**: rejected because it would change the user's document; the sandbox must not.
