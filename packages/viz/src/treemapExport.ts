import type { TreemapLayoutResult } from './treemap';

export interface TreemapExportPalette {
  readonly background: string;
  readonly fills: readonly string[];
  readonly stroke: string;
  readonly groupStroke: string;
  readonly text: string;
}

export const LIGHT_TREEMAP_EXPORT_PALETTE: TreemapExportPalette = {
  background: '#ffffff',
  fills: ['#ffffff', '#f3f4f6', '#e5e7eb', '#f9fafb', '#eceff3', '#e2e6ec'],
  stroke: '#64748b',
  groupStroke: '#1e293b',
  text: '#111827',
};

export function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtCoord(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : '0.00';
}

/**
 * Serializes a `TreemapLayoutResult` into a standalone UTF-8 SVG document string
 * without inline CSS `style` attributes or DOM dependencies.
 */
export function buildTreemapSvgDocument(
  layout: TreemapLayoutResult,
  options?: {
    readonly title?: string;
    readonly palette?: TreemapExportPalette;
  },
): string {
  const palette = options?.palette ?? LIGHT_TREEMAP_EXPORT_PALETTE;
  const title = options?.title ?? 'XMLens Treemap';
  const w = Math.max(1, Math.round(layout.width));
  const h = Math.max(1, Math.round(layout.height));

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${escapeXmlAttr(title)}">`,
    `  <title>${escapeXmlAttr(title)}</title>`,
    `  <rect x="0" y="0" width="${w}" height="${h}" fill="${escapeXmlAttr(palette.background)}"/>`,
  ];

  const clips: string[] = [];
  for (let i = 0; i < layout.terminalRects.length; i += 1) {
    const rect = layout.terminalRects[i];
    if (!rect) {
      continue;
    }
    const rw = Math.max(0, rect.width - 4);
    const rh = Math.max(0, rect.height - 4);
    if (rect.width >= 56 && rect.height >= 22 && rw > 0 && rh > 0) {
      clips.push(
        `    <clipPath id="tm-clip-${rect.rectId}"><rect x="${fmtCoord(rect.x + 2)}" y="${fmtCoord(rect.y + 2)}" width="${fmtCoord(rw)}" height="${fmtCoord(rh)}"/></clipPath>`,
      );
    }
  }
  if (clips.length > 0) {
    lines.push('  <defs>', ...clips, '  </defs>');
  }

  for (let i = 0; i < layout.terminalRects.length; i += 1) {
    const rect = layout.terminalRects[i];
    if (!rect) {
      continue;
    }
    const fill =
      palette.fills[Math.max(0, rect.depth - 1) % palette.fills.length] ?? palette.background;
    lines.push(
      `  <g>`,
      `    <rect x="${fmtCoord(rect.x)}" y="${fmtCoord(rect.y)}" width="${fmtCoord(rect.width)}" height="${fmtCoord(rect.height)}" fill="${escapeXmlAttr(fill)}" stroke="${escapeXmlAttr(palette.stroke)}" stroke-width="1"/>`,
    );
    if (rect.width >= 56 && rect.height >= 22) {
      lines.push(
        `    <text x="${fmtCoord(rect.x + 6)}" y="${fmtCoord(rect.y + 16)}" fill="${escapeXmlAttr(palette.text)}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="11" clip-path="url(#tm-clip-${rect.rectId})">${escapeXmlAttr(rect.qname)}</text>`,
      );
    }
    lines.push('  </g>');
  }

  for (let i = 0; i < layout.rects.length; i += 1) {
    const rect = layout.rects[i];
    if (!rect || rect.isTerminal || rect.width < 6 || rect.height < 6) {
      continue;
    }
    lines.push(
      `  <rect x="${fmtCoord(rect.x)}" y="${fmtCoord(rect.y)}" width="${fmtCoord(rect.width)}" height="${fmtCoord(rect.height)}" fill="none" stroke="${escapeXmlAttr(palette.groupStroke)}" stroke-width="1.5"/>`,
    );
  }

  lines.push('</svg>', '');
  return lines.join('\n');
}
