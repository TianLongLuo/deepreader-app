import type { MeaningGroupResult } from '@/lib/meaning-groups';
import { projectedRanges } from './original-text';
import { sourceRange, type MeaningTextSource } from './meaning-text-source';

// Opposing edges open up by up to 0.35em. Paint rather than insert spaces
// or wrappers: a streamed result must not reflow the page or move EPUB CFIs.
const steps = [-3, -2, -1, 1, 2, 3] as const;
export const breathNames = steps.map((_, i) => 'reader-meaning-breath-' + i);
const layers = new WeakMap<Document, HTMLElement>();

export function breathCss(dotted: boolean, ink: string) {
  const unit = (dotted ? 0.12 : 0.175) / 3;
  const rules = steps.map((step, i) =>
    `::highlight(${breathNames[i]}){color:transparent;text-shadow:${(step * unit).toFixed(4)}em 0 0 ${ink};}`
  );
  // Keep the real glyphs when shadows are suppressed (printing, high contrast).
  return `@media screen and (forced-colors: none) {
    ${rules.join('')}
    ::highlight(reader-hover-word){text-shadow:none;}
  }
  @media print, (forced-colors: active) { [data-reader-breath-dots]{display:none!important} }`;
}

export function addBreathRanges(buckets: Range[][], source: MeaningTextSource, result: MeaningGroupResult, offset: number, gaps?: Range[]) {
  if (source.text.slice(offset, offset + result.text.length) !== result.text) return;
  const { groups, text } = result;
  for (let i = 0; i < groups.length; i++) {
    const { start, end, text: phrase } = groups[i];
    // Only confirmed boundaries. Never separate attached punctuation or
    // mark the unfinished end of a streaming prefix.
    const before = i > 0 && text[start - 1] === ' ';
    const after = i + 1 < groups.length && text[end] === ' ';
    if (!before && !after) continue;
    if (gaps && after) {
      gaps.push(...projectedRanges(sourceRange(source, offset + end, offset + groups[i+1].start)));
    }

    // Ease back to the original position over the two outermost words.
    // Short phrases share less room; never squeeze two words together.
    const words = Array.from(phrase.matchAll(/\S+/gu));
    const last = words.length - 1;
    const edge = last === 0 ? 1 : before && after ? Math.min(last, 3) : Math.min(last * 2, 3);
    for (let j = 0; j <= last; j++) {
      const right = before ? Math.max(0, edge - 2 * j) : 0;
      const left = after ? Math.max(0, edge - 2 * (last - j)) : 0;
      const shift = right - left;
      if (!shift) continue;
      const from = offset + start + words[j].index;
      const range = sourceRange(source, from, from + words[j][0].length);
      buckets[steps.findIndex(n => n === shift)].push(...projectedRanges(range));
    }
  }
}

/** A single decoration outside the book body. No text, click targets or selection stops. */
export function paintBreathDots(doc: Document, gaps?: Range[], ink?: string) {
  let layer = layers.get(doc);
  const dots: string[] = [];
  if (gaps?.length) {
    const clip = doc.querySelector('[data-pdf-text-scroll]')?.getBoundingClientRect();
    for (const gap of gaps) {
      // A collapsed space at a line/column break has no paintable width.
      const boxes = Array.from(gap.getClientRects?.() ?? []).filter(r => r.width > 1 && r.height > 0);
      if (boxes.length !== 1) continue;
      const r = boxes[0];
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (clip && (x < clip.left || x > clip.right || y < clip.top || y > clip.bottom)) continue;
      const size = Math.max(2, Math.min(4, r.height * 0.14));
      dots.push(`${x-1}px ${y-1}px 0 ${(size-2)/2}px ${ink}`);
    }
  }
  if (!dots.length) {
    layer?.remove();
    layers.delete(doc);
    return;
  }
  if (!layer) {
    layer = doc.createElement('div');
    layer.dataset.readerBreathDots = '';
    layer.dataset.readerProjectionOverlay = '';
    layer.setAttribute('aria-hidden','true');
    layer.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;border-radius:50%;background:transparent;opacity:.18;pointer-events:none;user-select:none;z-index:1;';
    doc.documentElement.append(layer);
    layers.set(doc,layer);
  }
  layer.style.boxShadow = dots.join(',');
}
