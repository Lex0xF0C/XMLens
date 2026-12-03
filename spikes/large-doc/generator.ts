export type DocumentShape = 'flat' | 'medium-depth' | 'realistic-akn-cjk';

export const TARGET_MIB_SIZES = [1, 2, 5, 10] as const;
export const DOCUMENT_SHAPES: readonly DocumentShape[] = [
  'flat',
  'medium-depth',
  'realistic-akn-cjk',
] as const;

export interface GeneratedDocument {
  readonly shape: DocumentShape;
  readonly targetMib: number;
  readonly targetBytes: number;
  readonly xml: string;
  readonly utf8Bytes: number;
  readonly utf16Chars: number;
  readonly interiorOffset: number;
}

/**
 * Pure ES2022 UTF-8 byte length counter (no DOM `TextEncoder` dependency).
 */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function makeFillerSuffix(prefix: string, suffix: string, remainingBytes: number): string {
  const overhead = utf8ByteLength(prefix) + utf8ByteLength(suffix);
  const padLen = Math.max(0, remainingBytes - overhead);
  return `${prefix}${'x'.repeat(padLen)}${suffix}`;
}

function generateFlatDocument(targetBytes: number): {
  readonly xml: string;
  readonly utf8Bytes: number;
  readonly interiorOffset: number;
} {
  const header =
    '<?xml version="1.0" encoding="UTF-8"?>\n<catalog xmlns="urn:xmlens:spike:flat">\n';
  const footer = '</catalog>\n';
  const headerBytes = utf8ByteLength(header);
  const footerBytes = utf8ByteLength(footer);

  const chunks: string[] = [header];
  let currentBytes = headerBytes;
  let index = 0;

  // Each unit has 2 elements (row depth 2, v depth 3) ~34 bytes -> ~310k elems at 5 MiB, ~620k at 10 MiB.
  while (true) {
    const unit = `<r i="${index}" k="A"><v>${index % 100}</v></r>\n`;
    const unitBytes = utf8ByteLength(unit);
    if (currentBytes + unitBytes + footerBytes > targetBytes) {
      break;
    }
    chunks.push(unit);
    currentBytes += unitBytes;
    index += 1;
  }

  const remaining = targetBytes - currentBytes - footerBytes;
  if (remaining >= utf8ByteLength('<p></p>\n')) {
    const tail = makeFillerSuffix('<p>', '</p>\n', remaining);
    chunks.push(tail);
    currentBytes += utf8ByteLength(tail);
  }

  chunks.push(footer);
  currentBytes += footerBytes;

  const xml = chunks.join('');
  const midProbe = `<r i="${Math.floor(index / 2)}"`;
  const midIdx = xml.indexOf(midProbe);
  const vTagIdx = midIdx >= 0 ? xml.indexOf('<v>', midIdx) : -1;
  const interiorOffset = vTagIdx >= 0 ? vTagIdx + 3 : Math.floor(xml.length / 2);

  return { xml, utf8Bytes: currentBytes, interiorOffset };
}

function buildMediumDepthSubtree(subtreeIndex: number): {
  readonly xml: string;
  readonly leafInnerOffset: number;
} {
  // Deterministic depth cycling within [50, 200] (plus root = max depth 201).
  const depth = 50 + ((subtreeIndex * 37) % 151);
  const parts: string[] = [];
  for (let d = 1; d < depth; d += 1) {
    parts.push(`<b d="${d}">`);
  }
  const leafOpen = `<leaf i="${subtreeIndex}">`;
  const leafBody = `v-${subtreeIndex}`;
  const leafClose = '</leaf>';
  const leafOffsetInParts = parts.reduce((sum, s) => sum + s.length, 0) + leafOpen.length + 1;
  parts.push(leafOpen, leafBody, leafClose);
  for (let d = 1; d < depth; d += 1) {
    parts.push('</b>');
  }
  parts.push('\n');
  return {
    xml: parts.join(''),
    leafInnerOffset: leafOffsetInParts,
  };
}

function generateMediumDepthDocument(targetBytes: number): {
  readonly xml: string;
  readonly utf8Bytes: number;
  readonly interiorOffset: number;
} {
  const header = '<?xml version="1.0" encoding="UTF-8"?>\n<tree xmlns="urn:xmlens:spike:medium">\n';
  const footer = '</tree>\n';
  const headerBytes = utf8ByteLength(header);
  const footerBytes = utf8ByteLength(footer);

  const chunks: string[] = [header];
  const subtreeOffsets: number[] = [];
  let currentBytes = headerBytes;
  let currentChars = header.length;
  let subtreeIndex = 0;

  while (true) {
    const subtree = buildMediumDepthSubtree(subtreeIndex);
    const unitBytes = utf8ByteLength(subtree.xml);
    if (currentBytes + unitBytes + footerBytes > targetBytes) {
      break;
    }
    subtreeOffsets.push(currentChars + subtree.leafInnerOffset);
    chunks.push(subtree.xml);
    currentBytes += unitBytes;
    currentChars += subtree.xml.length;
    subtreeIndex += 1;
  }

  const remaining = targetBytes - currentBytes - footerBytes;
  if (remaining >= utf8ByteLength('<tail></tail>\n')) {
    const tail = makeFillerSuffix('<tail>', '</tail>\n', remaining);
    chunks.push(tail);
    currentBytes += utf8ByteLength(tail);
  }

  chunks.push(footer);
  currentBytes += footerBytes;

  const xml = chunks.join('');
  const midSubtreeIdx = Math.floor(subtreeOffsets.length / 2);
  const interiorOffset = subtreeOffsets[midSubtreeIdx] ?? Math.floor(xml.length / 2);

  return { xml, utf8Bytes: currentBytes, interiorOffset };
}

function generateRealisticAknCjkDocument(targetBytes: number): {
  readonly xml: string;
  readonly utf8Bytes: number;
  readonly interiorOffset: number;
} {
  const header =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0">\n' +
    '  <act name="spike-s5-sample">\n' +
    '    <meta>\n' +
    '      <identification source="#xmlens">\n' +
    '        <FRBRWork>\n' +
    '          <FRBRthis value="/akn/jp/act/2026/spike-s5"/>\n' +
    '        </FRBRWork>\n' +
    '      </identification>\n' +
    '    </meta>\n' +
    '    <body>\n';
  const footer = '    </body>\n  </act>\n</akomaNtoso>\n';
  const headerBytes = utf8ByteLength(header);
  const footerBytes = utf8ByteLength(footer);

  const chunks: string[] = [header];
  let currentBytes = headerBytes;
  let sectionIndex = 1;

  while (true) {
    const unit =
      `      <section eId="sec_${sectionIndex}">\n` +
      `        <num>第${sectionIndex}条</num>\n` +
      `        <heading>構造化文書処理通則（区分 ${sectionIndex % 10}）</heading>\n` +
      `        <paragraph eId="sec_${sectionIndex}__para_1">\n` +
      `          <content>\n` +
      `            <p>本条項（整理番号 ${sectionIndex}）は<ref href="#sec_1">第1条</ref>及び<term refersTo="#xmlensStandard">標準XML仕様</term>に従い、<emph>端末内処理</emph>で整形式検証と構造解析を実施する。</p>\n` +
      `          </content>\n` +
      `        </paragraph>\n` +
      `      </section>\n`;
    const unitBytes = utf8ByteLength(unit);
    if (currentBytes + unitBytes + footerBytes > targetBytes) {
      break;
    }
    chunks.push(unit);
    currentBytes += unitBytes;
    sectionIndex += 1;
  }

  const remaining = targetBytes - currentBytes - footerBytes;
  const tailPrefix = '      <conclusions><p>';
  const tailSuffix = '</p></conclusions>\n';
  if (remaining >= utf8ByteLength(tailPrefix) + utf8ByteLength(tailSuffix)) {
    const tail = makeFillerSuffix(tailPrefix, tailSuffix, remaining);
    chunks.push(tail);
    currentBytes += utf8ByteLength(tail);
  }

  chunks.push(footer);
  currentBytes += footerBytes;

  const xml = chunks.join('');
  const midProbe = `sec_${Math.max(1, Math.floor(sectionIndex / 2))}`;
  const midIdx = xml.indexOf(midProbe);
  const termTag = '<term refersTo="#xmlensStandard">';
  const termIdx = midIdx >= 0 ? xml.indexOf(termTag, midIdx) : -1;
  const interiorOffset = termIdx >= 0 ? termIdx + termTag.length + 1 : Math.floor(xml.length / 2);

  return { xml, utf8Bytes: currentBytes, interiorOffset };
}

/**
 * Generates a deterministic well-formed XML document targeting `targetBytes` UTF-8 bytes
 * without randomness or DOM APIs.
 */
export function generateSyntheticXml(shape: DocumentShape, targetBytes: number): GeneratedDocument {
  const targetMib = targetBytes / (1024 * 1024);
  let generated: {
    readonly xml: string;
    readonly utf8Bytes: number;
    readonly interiorOffset: number;
  };

  switch (shape) {
    case 'flat':
      generated = generateFlatDocument(targetBytes);
      break;
    case 'medium-depth':
      generated = generateMediumDepthDocument(targetBytes);
      break;
    case 'realistic-akn-cjk':
      generated = generateRealisticAknCjkDocument(targetBytes);
      break;
  }

  return {
    shape,
    targetMib,
    targetBytes,
    xml: generated.xml,
    utf8Bytes: generated.utf8Bytes,
    utf16Chars: generated.xml.length,
    interiorOffset: generated.interiorOffset,
  };
}
