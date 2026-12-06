// @vitest-environment jsdom
import {act, cleanup, renderHook} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {useBilingualReading, type BilingualReadingInput} from '@/hooks/use-bilingual-reading';

// JSDOM has no layout engine. Stand in for the separately tested reader geometry
// adapter; the scheduler, timers, observers, DOM and React effects are real.
vi.mock('@/components/reader/bilingual-surface', () => ({
  discoverBilingualBlocks: (root: HTMLElement) => {
    const docs: ParentNode[] = [root, ...Array.from(root.querySelectorAll('iframe'), f => f.contentDocument!)];
    return docs.flatMap(doc => Array.from(doc.querySelectorAll<HTMLElement>('[data-visible]'),
      element => ({element, text: element.textContent || ''})));
  },
  renderBilingualTranslation: (el: HTMLElement, text: string) => { if(text) el.dataset.bilingualTranslation = text; else delete el.dataset.bilingualTranslation; },
  clearBilingualTranslations: (root: HTMLElement) => {
    [root, ...Array.from(root.querySelectorAll('iframe'), f => f.contentDocument!)].forEach(doc =>
      doc.querySelectorAll<HTMLElement>('[data-bilingual-translation]').forEach(el => delete el.dataset.bilingualTranslation));
  },
}));

const fetcher = vi.fn<typeof fetch>();
const tick = (ms = 500) => act(() => vi.advanceTimersByTimeAsync(ms));
type Item = {id: string; text: string};
const posted = (i: number): Item[] => JSON.parse(fetcher.mock.calls[i][1]!.body as string).items;
const answer = (items: Item[]) => Response.json({items: items.map(({id,text}) => ({id, translation: '译' + text})).reverse()});
function block(text: string, parent: HTMLElement, visible = true) {
  const el = parent.ownerDocument.createElement('p'); el.textContent = text;
  if (visible) el.dataset.visible = '';
  parent.append(el); return el;
}
function fixture() {
  const root = document.createElement('main'); root.dataset.readingBody = ''; document.body.append(root);
  const props: BilingualReadingInput = {root:{current:root},enabled:true,ready:true,language:'es',userId:'alice',documentId:'uno'};
  return {root, props, mount: () => renderHook((p:BilingualReadingInput) => useBilingualReading(p), {initialProps:props})};
}
beforeEach(() => {vi.useFakeTimers(); fetcher.mockReset(); vi.stubGlobal('fetch',fetcher);});
afterEach(() => {cleanup(); document.body.replaceChildren(); vi.useRealTimers(); vi.unstubAllGlobals();});

it('sends visible originals once, matches shuffled IDs, and reuses cached translations for remounted nodes', async () => {
  const {root,mount} = fixture();
  const a = block('Una frase.',root), b = block('Otra.',root), duplicate = block('Una frase.',root);
  block('Fuera de la pantalla.',root,false);
  fetcher.mockImplementation(async (_, init) => answer(JSON.parse(init!.body as string).items));
  const hook = mount(); await tick();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toBe('/api/bilingual');
  expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string)).toMatchObject({documentId:'uno',sourceLanguage:'es'});
  expect(posted(0).map(i=>i.text)).toEqual(['Una frase.','Otra.']);
  expect([a,b,duplicate].map(el => el.dataset.bilingualTranslation)).toEqual(['译Una frase.','译Otra.','译Una frase.']);
  expect(hook.result.current.status).toBe('ready');
  a.remove(); const replacement = block('Una frase.',root); await tick();
  expect(replacement.dataset.bilingualTranslation).toBe('译Una frase.');
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('finishes a whole visible window through bounded sequential batches and preserves full long paragraphs', async () => {
  const {root,mount} = fixture();
  const sections = Array.from({length:13}, (_,i) => String(i).padEnd(1400, 'a')+'.');
  const long = block(sections.slice(0,3).join(' '),root); sections.slice(3).forEach(s=>block(s,root));
  let active = 0, maxActive = 0;
  fetcher.mockImplementation(async (_, init) => {
    maxActive = Math.max(maxActive, ++active); await new Promise(r=>setTimeout(r,5)); --active;
    return answer(JSON.parse(init!.body as string).items);
  });
  const hook = mount(); await tick(2500);
  const calls = fetcher.mock.calls.map((_,i)=>posted(i));
  expect(calls.flat().map(i=>i.text)).toEqual(sections);
  expect(calls.every(batch=>batch.length<=8 && batch.every(i=>i.text.length<=2200) && batch.reduce((n,i)=>n+i.text.length,0)<=8000)).toBe(true);
  expect(maxActive).toBe(1); expect(hook.result.current.status).toBe('ready');
  expect(long.dataset.bilingualTranslation?.replace(/\s/g,'')).toBe(sections.slice(0,3).map(s=>'译'+s).join(''));
});

it('never chases new paragraphs revealed solely by its own completion', async () => {
  const {root,mount}=fixture(); const a=block('First.',root), b=block('Next page.',root,false);
  fetcher.mockImplementation(async (_,init) => {delete a.dataset.visible; b.dataset.visible=''; return answer(JSON.parse(init!.body as string).items);});
  mount(); await tick(2500);
  expect(fetcher).toHaveBeenCalledTimes(1); expect(b.dataset.bilingualTranslation).toBeUndefined();
  root.dispatchEvent(new Event('scroll')); await tick();
  expect(posted(1).map(i=>i.text)).toEqual(['Next page.']);
});

it('aborts the old scope, ignores a late reply, and never shares cached work between accounts or provider epochs', async () => {
  const {root,mount,props}=fixture(); const source=block('Hola.',root);
  let finish!: (r:Response)=>void; fetcher.mockImplementationOnce(()=>new Promise(r=>{finish=r;}));
  fetcher.mockImplementation(async (_,init)=>answer(JSON.parse(init!.body as string).items));
  const hook=mount(); await tick(); const signal=fetcher.mock.calls[0][1]!.signal!;
  hook.rerender({...props,enabled:false}); expect(signal.aborted).toBe(true);
  finish(answer(posted(0))); await tick(); expect(source.dataset.bilingualTranslation).toBeUndefined();
  hook.rerender(props); await tick(); expect(source.dataset.bilingualTranslation).toBe('译Hola.');
  hook.rerender({...props,enabled:false}); expect(source.dataset.bilingualTranslation).toBeUndefined();
  hook.rerender(props); await tick(); expect(fetcher).toHaveBeenCalledTimes(2);
  hook.rerender({...props,userId:'bob'}); await tick(); expect(fetcher).toHaveBeenCalledTimes(3);
  hook.rerender({...props,userId:'bob',aiEpoch:'changed'}); await tick(); expect(fetcher).toHaveBeenCalledTimes(4);
});

it('waits for readiness, captures iframe scroll, and holds malformed replies for an explicit retry', async () => {
  const {root,mount,props}=fixture(); props.ready=false;
  const frame=document.createElement('iframe');root.append(frame);
  const a=block('Before.',frame.contentDocument!.body), b=block('After.',frame.contentDocument!.body,false);
  fetcher.mockResolvedValueOnce(Response.json({items:[{id:'foreign-id',translation:'bad'}]}));
  fetcher.mockImplementation(async (_,init)=>answer(JSON.parse(init!.body as string).items));
  const hook=mount(); await tick(); expect(fetcher).not.toHaveBeenCalled();
  hook.rerender({...props,ready:true}); await tick(); expect(hook.result.current.status).toBe('error');
  frame.contentDocument!.dispatchEvent(new Event('scroll')); await tick(5000); expect(fetcher).toHaveBeenCalledTimes(1);
  act(()=>hook.result.current.retry()); await tick(); expect(a.dataset.bilingualTranslation).toBe('译Before.');
  delete a.dataset.visible;b.dataset.visible=''; frame.contentDocument!.dispatchEvent(new Event('scroll')); await tick();
  expect(b.dataset.bilingualTranslation).toBe('译After.');
});

it('moves a pending request out of the way when the reader turns to an unrelated page', async () => {
  const {root,mount} = fixture(), a=block('Vieja.',root), b=block('Nueva.',root,false);
  let finish!: (r:Response)=>void;
  fetcher.mockImplementationOnce(()=>new Promise(r=>{finish=r;}));
  fetcher.mockImplementation(async (_,init)=>answer(JSON.parse(init!.body as string).items));
  mount(); await tick(); const obsolete=fetcher.mock.calls[0][1]!.signal!;
  delete a.dataset.visible; b.dataset.visible=''; root.dispatchEvent(new Event('scroll')); await tick();
  expect(obsolete.aborted).toBe(true); expect(b.dataset.bilingualTranslation).toBe('译Nueva.');
  finish(answer(posted(0))); await tick(); expect(a.dataset.bilingualTranslation).toBeUndefined();
});

it('caps silent requests when a broken rendition fires endless relocations and resumes on actual reading input', async () => {
  const {root,mount} = fixture(), a=block('0'.padEnd(2000,'x'),root);
  fetcher.mockImplementation(async (_,init)=>answer(JSON.parse(init!.body as string).items));
  mount(); await tick();
  for (let n=1;n<=50;n++) {
    a.textContent=String(n).padEnd(2000,'x'); root.dispatchEvent(new Event('scroll')); await tick();
  }
  const count=fetcher.mock.calls.length;
  expect(count).toBeLessThan(50); expect(a.dataset.bilingualTranslation).toBeUndefined();
  // Reader toolbar and assistive-tech activations can dispatch a click without a pointerdown.
  const next=document.createElement('button'); document.body.append(next); next.click();
  root.dispatchEvent(new Event('scroll')); await tick();
  expect(fetcher).toHaveBeenCalledTimes(count+1); expect(a.dataset.bilingualTranslation).toBe('译'+a.textContent);
});

it('keeps failed text paused while allowing the next page to translate without forcing a retry', async () => {
  const {root,mount} = fixture(), a=block('Stalled.',root), b=block('Second page.',root,false);
  fetcher.mockRejectedValueOnce(new Error('Unavailable')).mockImplementation(async (_,init)=>answer(JSON.parse(init!.body as string).items));
  const hook = mount(); await tick(); expect(hook.result.current.status).toBe('error');
  delete a.dataset.visible; b.dataset.visible=''; root.dispatchEvent(new Event('scroll')); await tick();
  expect(b.dataset.bilingualTranslation).toBe('译Second page.'); expect(hook.result.current.status).toBe('ready');
  a.dataset.visible=''; delete b.dataset.visible; root.dispatchEvent(new Event('scroll')); await tick();
  expect(fetcher).toHaveBeenCalledTimes(2); expect(hook.result.current.status).toBe('error');
  act(()=>hook.result.current.retry()); await tick(); expect(a.dataset.bilingualTranslation).toBe('译Stalled.');
});

it('reports offline, cancels pending translation and resumes on reconnect instead of showing stale loading', async () => {
  const {root,mount} = fixture(); block('Online.',root);
  const online = vi.spyOn(window.navigator,'onLine','get').mockReturnValue(true);
  try {
    fetcher.mockImplementationOnce(()=>new Promise(()=>{}));
    fetcher.mockImplementation(async (_,init)=>answer(JSON.parse(init!.body as string).items));
    const hook=mount(); await tick(); expect(hook.result.current.status).toBe('loading');
    online.mockReturnValue(false); act(()=>{window.dispatchEvent(new Event('offline'));});
    expect(fetcher.mock.calls[0][1]!.signal!.aborted).toBe(true); expect(hook.result.current.status).toBe('error');
    online.mockReturnValue(true); window.dispatchEvent(new Event('online')); await tick(); expect(hook.result.current.status).toBe('ready');
  } finally {online.mockRestore();}
});

it('does not split and upload a chapter-sized paragraph even when its first line intersects the page', async () => {
  const {root,mount}=fixture();
  const large=block('word '.repeat(1600)+'x',root), normal=block('Visible sentence.',root);
  fetcher.mockImplementation(async (_,init)=>answer(JSON.parse(init!.body as string).items));
  const hook=mount(); await tick();
  expect(fetcher.mock.calls.flatMap((_,i)=>posted(i)).map(i=>i.text)).toEqual(['Visible sentence.']);
  expect(large.dataset.bilingualTranslation).toBeUndefined(); expect(normal.dataset.bilingualTranslation).toBe('译Visible sentence.');
  expect(hook.result.current.status).toBe('error');
});
