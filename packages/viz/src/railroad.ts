/**
 * Railroad (syntax) diagram layout for content models: terms are boxes on a rail, a sequence runs
 * left to right, a choice branches into stacked lanes, an optional part gets a bypass above, and a
 * repetition gets a loop below labelled with its bounds. Pure geometry: the caller draws the boxes
 * and paths (SVG). Framework-agnostic and DOM-free.
 */

export type RailNode =
  | {
      readonly kind: 'box';
      readonly id: string;
      readonly label: string;
      readonly style: 'element' | 'group' | 'any';
    }
  | { readonly kind: 'seq'; readonly items: readonly RailNode[] }
  | { readonly kind: 'choice'; readonly items: readonly RailNode[] }
  | {
      readonly kind: 'repeat';
      readonly item: RailNode;
      readonly optional: boolean;
      /** Draw a loop back (more than one occurrence possible). */
      readonly loop: boolean;
      /** Bounds label for the loop, such as `1..∞` (empty for none). */
      readonly label: string;
    };

export interface RailBox {
  readonly id: string;
  readonly label: string;
  readonly style: 'element' | 'group' | 'any';
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface RailLayout {
  readonly width: number;
  readonly height: number;
  readonly boxes: readonly RailBox[];
  /** SVG path data for the rails. */
  readonly paths: readonly string[];
  readonly labels: readonly { readonly x: number; readonly y: number; readonly text: string }[];
  /** True when `maxBoxes` stopped the layout (the rest is drawn as one `…` box). */
  readonly truncated: boolean;
}

const BOX_H = 22;
const CHAR_W = 7.2;
const GAP = 14;
const LANE_GAP = 8;
const ARC = 10;
const MARGIN = 12;

interface Measured {
  readonly w: number;
  /** Distance from the top to the rail. */
  readonly up: number;
  /** Distance from the rail to the bottom. */
  readonly down: number;
  draw(x: number, rail: number, out: Out): void;
}

interface Out {
  boxes: RailBox[];
  paths: string[];
  labels: { x: number; y: number; text: string }[];
}

const hline = (x1: number, x2: number, y: number): string => `M${x1} ${y}H${x2}`;

/** Lays out a railroad diagram; `maxBoxes` caps the number of terms drawn. */
export function layoutRailroad(root: RailNode, options: { maxBoxes?: number } = {}): RailLayout {
  const maxBoxes = options.maxBoxes ?? 400;
  let count = 0;
  let truncated = false;

  const measure = (node: RailNode): Measured => {
    if (count >= maxBoxes && node.kind === 'box') {
      truncated = true;
    }
    switch (node.kind) {
      case 'box': {
        count += 1;
        const label = count > maxBoxes ? '…' : node.label;
        const w = Math.max(28, Math.round(label.length * CHAR_W + 14));
        return {
          w,
          up: BOX_H / 2,
          down: BOX_H / 2,
          draw: (x, rail, out) => {
            out.boxes.push({
              id: count > maxBoxes ? `${node.id}#more` : node.id,
              label,
              style: node.style,
              x,
              y: rail - BOX_H / 2,
              w,
              h: BOX_H,
            });
          },
        };
      }
      case 'seq': {
        const items = node.items.map(measure);
        if (items.length === 0) {
          return {
            w: GAP,
            up: 0,
            down: 0,
            draw: (x, rail, out) => out.paths.push(hline(x, x + GAP, rail)),
          };
        }
        const w = items.reduce((s, m) => s + m.w, 0) + GAP * (items.length - 1);
        return {
          w,
          up: Math.max(...items.map((m) => m.up)),
          down: Math.max(...items.map((m) => m.down)),
          draw: (x, rail, out) => {
            let cx = x;
            items.forEach((m, i) => {
              m.draw(cx, rail, out);
              cx += m.w;
              if (i < items.length - 1) {
                out.paths.push(hline(cx, cx + GAP, rail));
                cx += GAP;
              }
            });
          },
        };
      }
      case 'choice': {
        const items = node.items.map(measure);
        if (items.length === 0) return measure({ kind: 'seq', items: [] });
        const inner = Math.max(...items.map((m) => m.w));
        const w = inner + ARC * 4;
        const first = items[0] as Measured;
        let down = first.down;
        const offsets: number[] = [0];
        for (let i = 1; i < items.length; i++) {
          const m = items[i] as Measured;
          const off = down + LANE_GAP + m.up;
          offsets.push(off);
          down = off + m.down;
        }
        return {
          w,
          up: first.up,
          down,
          draw: (x, rail, out) => {
            items.forEach((m, i) => {
              const y = rail + (offsets[i] ?? 0);
              const ix = x + ARC * 2;
              m.draw(ix, y, out);
              // Pad the lane to the common width.
              if (m.w < inner) out.paths.push(hline(ix + m.w, ix + inner, y));
              if (i === 0) {
                out.paths.push(hline(x, ix, rail), hline(ix + inner, x + w, rail));
              } else {
                out.paths.push(
                  `M${x} ${rail}Q${x + ARC} ${rail} ${x + ARC} ${rail + ARC}V${y - ARC}Q${x + ARC} ${y} ${ix} ${y}`,
                  `M${ix + inner} ${y}Q${x + w - ARC} ${y} ${x + w - ARC} ${y - ARC}V${rail + ARC}Q${x + w - ARC} ${rail} ${x + w} ${rail}`,
                );
              }
            });
          },
        };
      }
      case 'repeat': {
        const m = measure(node.item);
        const w = m.w + ARC * 4;
        const up = m.up + (node.optional ? LANE_GAP + ARC : 0);
        const down = m.down + (node.loop ? LANE_GAP + ARC + (node.label === '' ? 0 : 12) : 0);
        return {
          w,
          up,
          down,
          draw: (x, rail, out) => {
            const ix = x + ARC * 2;
            m.draw(ix, rail, out);
            out.paths.push(hline(x, ix, rail), hline(ix + m.w, x + w, rail));
            if (node.optional) {
              const top = rail - m.up - LANE_GAP;
              out.paths.push(
                `M${x} ${rail}Q${x + ARC} ${rail} ${x + ARC} ${rail - ARC}V${top + ARC}Q${x + ARC} ${top} ${x + ARC * 2} ${top}H${x + w - ARC * 2}Q${x + w - ARC} ${top} ${x + w - ARC} ${top + ARC}V${rail - ARC}Q${x + w - ARC} ${rail} ${x + w} ${rail}`,
              );
            }
            if (node.loop) {
              const bottom = rail + m.down + LANE_GAP;
              out.paths.push(
                `M${ix + m.w} ${rail}Q${x + w - ARC} ${rail} ${x + w - ARC} ${rail + ARC}V${bottom - ARC}Q${x + w - ARC} ${bottom} ${x + w - ARC * 2} ${bottom}H${x + ARC * 2}Q${x + ARC} ${bottom} ${x + ARC} ${bottom - ARC}V${rail + ARC}Q${x + ARC} ${rail} ${ix} ${rail}`,
              );
              if (node.label !== '') {
                out.labels.push({ x: x + w / 2, y: bottom + 12, text: node.label });
              }
            }
          },
        };
      }
    }
  };

  const m = measure(root);
  const out: Out = { boxes: [], paths: [], labels: [] };
  const rail = MARGIN + m.up;
  // Start and end marks.
  out.paths.push(`M${MARGIN - 8} ${rail - 6}V${rail + 6}`, hline(MARGIN - 8, MARGIN, rail));
  m.draw(MARGIN, rail, out);
  const endX = MARGIN + m.w;
  out.paths.push(hline(endX, endX + 8, rail), `M${endX + 8} ${rail - 6}V${rail + 6}`);
  return {
    width: Math.ceil(endX + 8 + MARGIN),
    height: Math.ceil(rail + m.down + MARGIN),
    boxes: out.boxes,
    paths: out.paths,
    labels: out.labels,
    truncated,
  };
}
