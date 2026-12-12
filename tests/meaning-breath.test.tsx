// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import GroupStyleSelect from '@/components/reader/group-style-select';
import { useReaderStore } from '@/hooks/use-reader-store';
import { alignMeaningGroups, alignMeaningPrefix } from '@/lib/meaning-groups';
import { collectMeaningSources, sourceRange } from '@/components/reader/meaning-text-source';
import { clearMeaningHighlights, paintMeaningHighlights } from '@/components/reader/meaning-group-highlights';
import { addBreathRanges, breathNames, paintBreathDots } from '@/components/reader/meaning-breath';

afterEach(() => {
  cleanup();
  clearMeaningHighlights(document);
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

it('offers both spacing styles, restores saved choices, and defaults to clean spacing', async () => {
  render(<GroupStyleSelect />);
  const select = screen.getByRole('combobox') as HTMLSelectElement;
  expect(select.selectedOptions[0].textContent).toBe('纯留白');
  fireEvent.change(select, {target:{value:'breath-dot'}});
  expect(select.selectedOptions[0].textContent).toBe('淡点留白');
  expect(JSON.parse(localStorage.getItem('reader-preferences')!).state.groupStyle).toBe('breath-dot');
  for (const groupStyle of ['color','mono','underline','breath-dot','unknown']) {
    localStorage.setItem('reader-preferences', JSON.stringify({state:{groupStyle},version:0}));
    await act(async () => { await useReaderStore.persist.rehydrate(); });
    expect(select.value).toBe(groupStyle === 'unknown' ? 'breath' : groupStyle);
  }
});

it('spaces Spanish phrases across inline markup without rewriting text or leaving verb colors', () => {
  document.body.innerHTML = '<p>Antes. Esa misma <i>tarde</i> volvimos a casa por las calles de la ciudad.</p>';
  const original = document.body.innerHTML;
  const source = collectMeaningSources(document.body)[0];
  const offset = 'Antes. '.length;
  const result = alignMeaningGroups(source.text.slice(offset), {groups:[
    {text:'Esa misma tarde'}, {text:'volvimos a casa',verbs:['volvimos']},
    {text:'por las calles'}, {text:'de la ciudad.'},
  ]});
  const selected = sourceRange(source,offset,offset+'Esa misma tarde volvimos'.length);
  const highlights = new Map<string,{ranges: Range[]}>();
  vi.stubGlobal('CSS',{highlights});
  vi.stubGlobal('Highlight',class {
    ranges:Range[];
    constructor(...ranges:Range[]) { this.ranges = ranges; }
  });
  const entries = [{source,offset,result}];
  paintMeaningHighlights(document,entries,'light',false,'color');
  expect(highlights.has('reader-meaning-verb')).toBe(true);
  for (const mode of ['breath','breath-dot'] as const) {
    paintMeaningHighlights(document,entries,'sepia',false,mode);
    const css = document.querySelector('[data-reader-meaning-style]')!.textContent;
    expect(css).not.toContain('background-color');
    expect(css).toContain(mode === 'breath' ? '0.1750em' : '0.1200em');
    expect(highlights.has('reader-meaning-verb')).toBe(false);
    const words = [...highlights.values()].flatMap(h => h.ranges.map(r => r.toString()));
    expect(words).toEqual(expect.arrayContaining(['tarde','volvimos']));
    expect(words).not.toContain('Antes.');
    expect(selected.toString()).toBe('Esa misma tarde volvimos');
    expect(document.body.innerHTML).toBe(original);
  }
  paintMeaningHighlights(document,entries,'dark',false,'mono');
  expect([...highlights.keys()].some(name => breathNames.includes(name))).toBe(false);
});

it('marks only confirmed gaps, not line breaks, stale results or the end of a streamed prefix', () => {
  document.body.innerHTML = '<p>The winter sun lit the roofs by the sea.</p>';
  const source = collectMeaningSources(document.body)[0];
  const result = alignMeaningPrefix(source.text,{groups:[{text:'The winter sun'},{text:'lit the roofs'}]});
  const gaps:Range[] = [];
  const buckets = breathNames.map(() => []);
  addBreathRanges(buckets,source,result,1,gaps);
  expect(gaps).toHaveLength(0);
  addBreathRanges(buckets,source,result,0,gaps);
  expect(gaps.map(r => r.toString())).toEqual([' ']);
  const gap = gaps[0];
  let width = 6;
  Object.defineProperty(gap,'getClientRects',{value:()=>[{width,height:18,left:50,top:10}]});
  paintBreathDots(document,gaps,'#242424');
  const dots = document.querySelector<HTMLElement>('[data-reader-breath-dots]')!;
  expect(dots.style.opacity).toBe('0.18');
  expect(dots.getAttribute('aria-hidden')).toBe('true');
  expect(document.body.contains(dots)).toBe(false);
  width = 0;
  paintBreathDots(document,gaps,'#242424');
  expect(dots.isConnected).toBe(false);
  width = 6;
  paintBreathDots(document,gaps,'#242424');
  clearMeaningHighlights(document);
  expect(document.querySelector('[data-reader-breath-dots]')).toBeNull();
});
