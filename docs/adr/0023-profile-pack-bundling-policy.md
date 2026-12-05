# ADR-0023: Profile Pack Bundling Policy

- **Status:** Accepted (2026-12-05, maintainer): option A by default, option B incrementally.
- **Date:** 2026-12-05
- **Related:** `docs/IMPLEMENTATION_PLAN.md` §4 / M6 / §10 Open decision #6, `AGENTS.md` §4.1.5, `ADR-0009`

## Context

Profile packs (`profiles/<id>/`) are meant to give Akoma Ntoso, LegalRuleML, CVRF, XLIFF, and generic XML users ready-made rules, samples, and schema hints. `AGENTS.md` §4.1.5 allows bundling third-party schemas only with verified redistribution permission and a `PROVENANCE.md`, and says to support user upload when unsure.

What was verified (2026-12-05, from public pages; not legal advice):

- The Akoma Ntoso schema header reads "Copyright (c) OASIS Open 2017. All Rights Reserved." and points to a licence file that is effectively a placeholder, so its terms are unclear.
- The OASIS Intellectual Property Rights Policy (§14.1) allows copying and distributing a document and creating derivative works that explain or assist implementation, but not modifying the document itself; §14.2 describes a short-form notice for machine-consumed deliverables.
- The `oasis-open/legaldocml-akomantoso` repository README states CC-BY 2.0 for the repository, but whether that covers each published schema file was not established.
- OASIS TC Open Repositories may use BSD-3-Clause, MIT, Apache-2.0, CC0, CC-BY 2.0/4.0, EPL, or CDLA-2.0.
- The CVRF, XLIFF, and LegalRuleML schema headers and repository licenses were **not** verified.

## Decision

1. **Default (option A): no third-party schema, DTD, catalog, or document text is bundled.** A pack contains only XMLens-authored files under the repository's MIT license: `profile.json`, Schematron rules, synthetic sample documents, and `PROVENANCE.md`. The schema a standard needs is listed in `userSuppliedSchemas`; the user adds it to the Project (or attaches it in the XSD dialog). XMLens never downloads it.
2. **Incremental bundling (option B):** a third-party file may be added to a pack only after its explicit license (file header, repository `LICENSE`, or written confirmation) permits redistribution unmodified, and after the source URL, version, license, and retrieval date are recorded in that pack's `PROVENANCE.md`. A maintainer approves each such change, and it needs an ADR amendment. A file whose terms cannot be verified stays user-supplied.
3. Packs are copied into the Project under `profiles/<id>/` by the Project Explorer ("Add profile pack"), so they work through the existing Project, Schematron, and scenario flows. They are plain Project files; treating them as truly read-only resolution layers (`Catalog → Project files → Profile Pack → ...`) remains future work.
4. Rules in a pack are convenience checks authored from the public specification, not normative conformance. The UI and `PROVENANCE.md` say so.
5. CSAF 2.x is JSON; only its XML predecessor CVRF 1.2 has a pack (see `AGENTS.md` §8).

## Consequences

- No legal uncertainty is shipped; the app stays small and offline-capable.
- Users must obtain official schemas themselves for XSD validation (the status message after adding a pack names the file).
- Bundling can be enabled per file later without redesign.

## Alternatives considered

- Bundle all OASIS schemas now: faster for users but conflicts with `AGENTS.md` §4.1.5 where terms are unclear.
- Fetch schemas at build time in CI: still redistribution, and adds build-time network dependence; deferred to option B per file.
- Fetch at runtime: excluded by the no-network rule (`ADR-0009`, `AGENTS.md` §4.2.9).
