# Provenance: cvrf

- **Pack content:** every file in this folder (`profile.json`, `schematron/`, `samples/`, this file) was written by the XMLens project for XMLens and is released under the repository's MIT license.
- **Third-party files bundled:** none. This pack does not contain any schema, DTD, catalog, or text taken from CVRF 1.2 (OASIS CSAF TC; the XML predecessor of CSAF 2.x, which is JSON) or from any other standards body.
- **Standard-defined facts used:** the namespace URI(s) `http://docs.oasis-open.org/csaf/ns/csaf-cvrf/v1.2/cvrf`, and element/attribute names used in the rules and samples. Names and URIs are identifiers needed for interoperability, not copied documents.
- **Schemas:** none bundled. The user supplies `cvrf.xsd` (see `userSuppliedSchemas` in `profile.json`).
- **Decision:** `ADR-0023` (profile packs: user-supplied schemas by default; bundle a third-party file only after its redistribution terms are verified and recorded here).
- **Rule status:** the Schematron rules are XMLens convenience checks authored from the public specification. They are not normative and do not replace validating against the official schema.
- **Created:** 2026-12-05
