# CLAUDE.md

@AGENTS.md

## Claude Code notes

This project alternates between **Google AI Studio** and **Claude Code** (never concurrently; `main` is always the latest state). `AGENTS.md` is the shared rulebook for both tools; read its "Tool handoff" section (§13) at the start of every session.

- Rules in `AGENTS.md` written for AI Studio (the `public/assets/aistudio/` pre-flight, auto-sync warnings) still apply as a safety net. In Claude Code, `npm run aistudio:check` (part of `npm run check`) must simply pass; `public/assets/aistudio/` should normally be empty.
- Never run `npm run plugins:fetch` locally (CI only), and never add SaxonJS/`xslt3` files or dependencies.
- Changelog: follow `AGENTS.md` §12. Direct commits to `main` get a `DEV-NNNN` entry; PRs use `[Pending]`.
- Reply to the maintainer in Japanese; code, commits, ADRs, and issues stay in English.
