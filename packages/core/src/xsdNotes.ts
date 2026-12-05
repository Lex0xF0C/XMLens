/**
 * Review notes attached to schema declarations (and element names): a mark plus free text. The
 * model, its JSON form, and the Markdown/CSV renderings are pure; storage is up to the app.
 */
export const NOTE_MARKS = ['improve', 'inconsistent', 'question', 'confirm', 'ok'] as const;
export type NoteMark = (typeof NOTE_MARKS)[number];

export interface XsdNote {
  /** A declaration key (`complexType:Party`) or an element name key (`elementName:party`). */
  readonly key: string;
  readonly mark: NoteMark;
  readonly text: string;
  /** ISO 8601 time of the last edit. */
  readonly updated: string;
}

export interface XsdNoteSet {
  readonly version: 1;
  /** Target namespace the notes were written for (informational). */
  readonly namespace: string;
  readonly notes: readonly XsdNote[];
}

const MAX_NOTES = 5_000;
const MAX_TEXT = 4_000;

export function serializeNoteSet(set: XsdNoteSet): string {
  return `${JSON.stringify(set, null, 2)}\n`;
}

/** Parses and validates untrusted JSON; unknown or malformed entries are dropped. */
export function parseNoteSet(json: string): XsdNoteSet | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (typeof raw !== 'object' || raw === null) return undefined;
  const obj = raw as Record<string, unknown>;
  if (obj['version'] !== 1 || !Array.isArray(obj['notes'])) return undefined;
  const notes: XsdNote[] = [];
  const seen = new Set<string>();
  for (const item of obj['notes'].slice(0, MAX_NOTES) as unknown[]) {
    if (typeof item !== 'object' || item === null) continue;
    const n = item as Record<string, unknown>;
    const key = n['key'];
    const mark = n['mark'];
    const text = n['text'];
    if (
      typeof key !== 'string' ||
      key === '' ||
      key.length > 300 ||
      seen.has(key) ||
      typeof mark !== 'string' ||
      !(NOTE_MARKS as readonly string[]).includes(mark) ||
      typeof text !== 'string'
    ) {
      continue;
    }
    seen.add(key);
    notes.push({
      key,
      mark: mark as NoteMark,
      text: text.slice(0, MAX_TEXT),
      updated: typeof n['updated'] === 'string' ? n['updated'] : '',
    });
  }
  return {
    version: 1,
    namespace: typeof obj['namespace'] === 'string' ? obj['namespace'] : '',
    notes,
  };
}

/** Inserts or replaces a note (an empty mark-less note should be removed with `removeNote`). */
export function upsertNote(notes: readonly XsdNote[], note: XsdNote): XsdNote[] {
  return [...notes.filter((n) => n.key !== note.key), note].sort((a, b) =>
    a.key.localeCompare(b.key),
  );
}

export function removeNote(notes: readonly XsdNote[], key: string): XsdNote[] {
  return notes.filter((n) => n.key !== key);
}

/** Merges imported notes into existing ones; on a key clash the newer `updated` wins. */
export function mergeNotes(existing: readonly XsdNote[], incoming: readonly XsdNote[]): XsdNote[] {
  let out = [...existing];
  for (const n of incoming) {
    const old = out.find((x) => x.key === n.key);
    if (old === undefined || n.updated >= old.updated) out = upsertNote(out, n);
  }
  return out;
}

export interface NoteRenderContext {
  readonly title: string;
  /** Localized label for each mark. */
  readonly markLabels: Readonly<Record<NoteMark, string>>;
  /** Display name for a key (for example `complexType Party`). */
  readonly describeKey: (key: string) => string;
  /** 1-based source line of a key in the schema, if known. */
  readonly lineOf: (key: string) => number | undefined;
  readonly lineLabel: string;
}

/** Markdown report grouped by mark (in `NOTE_MARKS` order). */
export function notesToMarkdown(notes: readonly XsdNote[], ctx: NoteRenderContext): string {
  const out: string[] = [`# ${ctx.title}`, ''];
  for (const mark of NOTE_MARKS) {
    const group = notes.filter((n) => n.mark === mark);
    if (group.length === 0) continue;
    out.push(`## ${ctx.markLabels[mark]} (${group.length})`, '');
    for (const n of group) {
      const line = ctx.lineOf(n.key);
      const where = line === undefined ? '' : ` (${ctx.lineLabel} ${line})`;
      const text = n.text.trim().replace(/\r?\n/g, '\n  ');
      out.push(`- \`${ctx.describeKey(n.key)}\`${where}${text === '' ? '' : `: ${text}`}`);
    }
    out.push('');
  }
  return `${out.join('\n').trimEnd()}\n`;
}

function csvCell(value: string): string {
  // Neutralize spreadsheet formulas in untrusted text.
  const safe = ['=', '+', '-', '@', '\t', '\r'].includes(value.charAt(0)) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** CSV (UTF-8 with BOM, CRLF) with columns key, name, mark, text, line, updated. */
export function notesToCsv(
  notes: readonly XsdNote[],
  ctx: Pick<NoteRenderContext, 'markLabels' | 'describeKey' | 'lineOf'>,
  header: readonly [string, string, string, string, string, string],
): string {
  const rows = [header.map(csvCell).join(',')];
  for (const n of notes) {
    rows.push(
      [
        n.key,
        ctx.describeKey(n.key),
        ctx.markLabels[n.mark],
        n.text,
        String(ctx.lineOf(n.key) ?? ''),
        n.updated,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `${String.fromCharCode(0xfeff)}${rows.join('\r\n')}\r\n`;
}
