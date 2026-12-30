# XMLens

> **Status:** Pre-1.0, under active development (M7 hardening under way; see [`docs/feature-matrix.md`](./docs/feature-matrix.md)). — MIT-licensed, browser-only XML development and visualization workbench.

[日本語版 README (README.ja.md)](./README.ja.md)

## Overview

XMLens is a static, zero-install web application for editing, validating, querying, transforming, comparing, and visualizing XML documents. It is designed for open-source communities and individuals working with standards such as LegalDocML (Akoma Ntoso), LegalRuleML, CVRF, and XLIFF.

See [`docs/IMPLEMENTATION_PLAN.md`](./docs/IMPLEMENTATION_PLAN.md) and [`docs/feature-matrix.md`](./docs/feature-matrix.md) for the roadmap and current implementation status.

## What it does today

- **Edit** XML with a CodeMirror 6 editor (well-formedness checking while you type, formatting, snippets, encodings, large-file tiers).
- **Validate** against XSD 1.0, DTD, and Schematron (own interpreter, phases, `sch:include`, SVRL export), with diagnostics you can click to jump to.
- **Query and transform** with XPath 1.0 and XSLT 1.0; **compare** two documents structurally.
- **Visualize** with outline, statistics, treemap, an XSD structure diagram, a Project dependency graph, and an ID reference graph (all with text alternatives; SVG/PNG export), plus a schema explorer and a schema reference (opening on an overview of the schema: root candidates, design style, content kinds, hubs, documentation coverage; a Layers tab that places every element name in layers such as recursive hierarchy, text block, inline, and value; a Try content tab that draws a content model as a railroad diagram and lets you compose children from what may come next; a Data types tab with a derivation tree of simple types; an In documents tab that sets the structure used by instance files against the schema; a Try changes tab that edits a working copy (rename, occurrences, sequence/choice, extract type) and shows what the change affects; a Relations tab: neighborhood diagram, paths from the top, change impact, hub map) that read an XSD as searchable tables and declaration cards (types, cardinality, constraints, descriptions, where an element can be written, type lineage, sample documents, side-by-side type comparison, description-versus-name and weak-point consistency checks, version-to-version schema diff, whole-reference Markdown/HTML export, and review notes saved in the Project).
- **Organize** files as Projects (catalogs, saved validation and transformation scenarios, hardened ZIP import/export).
- **Open in Braceglass**: send the open document, in the browser only, to [Braceglass](https://lex0xf0c.github.io/Braceglass/) on the same site to read it as JSON.
- **Work offline** after the first visit (service worker, no third-party requests).
- English and Japanese UI.

## Privacy Policy

- **100% client-side processing:** All XML parsing and analysis runs locally in your browser.
- **No uploads or telemetry:** Documents never leave your device, and no analytics or third-party CDN/font requests are made at runtime.

## Development

Requirements: Node.js LTS (`>= 22.12.0`) and `npm`.

```bash
npm ci             # Install dependencies from package-lock.json
npm run dev        # Start the Vite dev server (http://localhost:3000)
npm run check      # Run lint, format:check, typecheck, unit tests, i18n check, binary guard, license check, notices check, changelog check, and aistudio asset check
npm run build      # Build the static production bundle into dist/
npm run preview    # Preview the production build locally
npm run test:e2e   # Build dist/ and run Playwright + axe E2E tests (Chromium, Firefox, WebKit)
```

## Sub-Path Deployment (GitHub Pages)

The Vite build is configured with `base: './'` so static assets resolve via relative paths. This allows deployment both at the domain root (`/`) and under a repository sub-path (such as `/xmlens/` on GitHub Pages).

## License

All original source code and documentation in this repository are licensed under the [MIT License](./LICENSE).
