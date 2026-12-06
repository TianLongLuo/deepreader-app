import {discoverBilingualBlocks, renderBilingualTranslation} from '@/components/reader/bilingual-surface';
import {BILINGUAL_MAX_ITEMS as MAX_ITEMS, BILINGUAL_MAX_ITEM_LENGTH as MAX_TEXT,
  BILINGUAL_MAX_TOTAL_LENGTH as MAX_BATCH} from '@/lib/bilingual-limits';
import {splitMeaningText} from '@/lib/meaning-group-units';

export type BilingualStatus = 'idle' | 'loading' | 'ready' | 'error';
type Options = {
  root: HTMLElement;
  documentId: string;
  language: 'en'|'es';
  cache: Map<string,string>;
  status: (status: BilingualStatus) => void;
};
// A single malformed chapter-sized element is not a license to upload a book.
// Real screens fit well inside these caps, even with tiny text and two columns.
const MAX_PARAGRAPH = MAX_BATCH, MAX_WINDOW_CHARS = 48000, MAX_BLOCKS = 128;
const MAX_CACHED_UNITS = 256, MAX_OUTPUT = 6600;
const DEBOUNCE_MS = 120, TIMEOUT_MS = 65000;

async function translations(items:{id:string;text:string}[], opts:Options, signal:AbortSignal) {
  const response = await fetch('/api/bilingual', {
    method:'POST', headers:{'Content-Type':'application/json'}, cache:'no-store', signal,
    body: JSON.stringify({documentId:opts.documentId, sourceLanguage:opts.language, items}),
  });
  if (!response.ok) throw new Error('Translation request failed');
  const body:unknown = await response.json();
  const rows = (body as {items?:unknown}|null)?.items;
  if (!Array.isArray(rows) || rows.length!==items.length) throw new Error('Incomplete translation batch');
  const expected = new Set(items.map(item=>item.id)), result = new Map<string,string>();
  for (const row of rows) {
    if (!row || !expected.delete(row.id) || typeof row.translation!=='string' ||
        !row.translation.trim() || row.translation.length>MAX_OUTPUT) throw new Error('Invalid translation batch');
    result.set(row.id, row.translation.trim());
  }
  return items.map(item=>({text:item.text, translation:result.get(item.id)!}));
}

/** Owns a single active read window; completion can finish that window but
 * cannot admit source text revealed by the induced EPUB/PDF reflow. */
export function createBilingualViewport(opts:Options) {
  const {root,cache} = opts, doc = root.ownerDocument, win = doc.defaultView!;
  let ready = false, disposed = false;
  const failedTexts = new Set<string>();
  let failedWindow: Set<string>|undefined;
  let timer:number|undefined, deadline:number|undefined;
  let flight: AbortController|undefined, flyingTexts:string[] = [], admitted = new Set<string>();
  // Programmatic scrolls can be indistinguishable from real book navigation.
  // Even a broken rendition that keeps snapping to new pages must eventually
  // stop. Only a reader gesture or an explicit retry replenishes this allowance.
  let gestureChars = 0, gestureBatches = 0;
  function readingIntent() {gestureChars = 0; gestureBatches = 0; schedule();}
  // Keep per-node source identity weak: recycled reading nodes must not retain
  // a translation for their old text, dead EPUB chapters need not be retained.
  const painted = new WeakMap<HTMLElement,string>();
  const active = () => !disposed && ready && doc.visibilityState!=='hidden' && win.navigator.onLine!==false;
  function cancel() {
    const old = flight; flight = undefined; old?.abort();
    win.clearTimeout(deadline); deadline = undefined;
  }
  function schedule() {
    win.clearTimeout(timer); timer = undefined;
    if (!active()) {
      cancel();
      if (!disposed) opts.status(ready && win.navigator.onLine===false ? 'error' : 'idle');
      return;
    }
    timer = win.setTimeout(()=>{ timer = undefined; scan(true); }, DEBOUNCE_MS);
  }
  const unwatch = watchBook(root,schedule,readingIntent);
  function scan(admit:boolean) {
    if (!active()) return;
    unwatch.sync();
    const blocks = discoverBilingualBlocks(root).slice(0,MAX_BLOCKS);
    if (admit) admitted = new Set(blocks.map(b=>b.text));
    let budget = 0, skipped = false;
    const missing = new Set<string>();
    for (const {element,text} of blocks) {
      if (!admitted.has(text) || !text.trim()) continue;
      if (painted.has(element) && painted.get(element)!==text) {
        renderBilingualTranslation(element,''); painted.delete(element);
      }
      if (text.length>MAX_PARAGRAPH) { skipped = true; continue; }
      if (budget+text.length>MAX_WINDOW_CHARS) break;
      budget += text.length;
      if (painted.get(element)===text && element.hasAttribute('data-bilingual-translation')) continue;
      let pieces: string[];
      try {pieces = text.length<=MAX_TEXT ? [text] : splitMeaningText(text,MAX_TEXT,opts.language).map(s=>s.text);}
      catch {skipped = true; continue;}
      const translated: string[] = [];
      for (const piece of pieces) {
        const value = cache.get(piece);
        if (value===undefined) missing.add(piece);
        else {cache.delete(piece); cache.set(piece,value); translated.push(value);}
      }
      if (translated.length===pieces.length && pieces.length) {
        renderBilingualTranslation(element, translated.join(' '));
        painted.set(element,text);
      }
    }
    const hasFailed = [...missing].some(text=>failedTexts.has(text));
    if (failedWindow) {
      if ([...admitted].some(text=>!failedWindow!.has(text))) failedWindow = undefined;
      else if (missing.size) {opts.status('error'); return;}
    }
    if (flight) {
      if (flyingTexts.some(text=>missing.has(text))) return;
      cancel(); // Superseded by an unrelated page, not merely a new paragraph on the same page.
    }
    const items:{id:string;text:string}[] = [];
    let chars = 0;
    for (const text of missing) {
      if (failedTexts.has(text)) continue;
      if (items.length>=MAX_ITEMS || chars+text.length>MAX_BATCH) break;
      items.push({id:String(items.length),text}); chars += text.length;
    }
    if (!items.length) {opts.status(skipped||hasFailed?'error':blocks.length?'ready':'idle'); return;}
    if (gestureBatches>=32 || gestureChars+chars>64000) {opts.status('error'); return;}
    gestureBatches++; gestureChars+=chars;
    const owner = new AbortController(), windowAtStart = admitted;
    const markFailed = () => {
      failedWindow = windowAtStart;
      for (const {text} of items) {
        failedTexts.add(text);
        if (failedTexts.size>MAX_CACHED_UNITS) failedTexts.delete(failedTexts.values().next().value!);
      }
    };
    flight = owner; flyingTexts = items.map(i=>i.text);
    opts.status('loading');
    deadline = win.setTimeout(()=>{
      if (flight!==owner) return;
      cancel(); markFailed(); opts.status('error');
    }, TIMEOUT_MS);
    void translations(items,opts,owner.signal).then(values=>{
      if (flight!==owner || !active()) return;
      for (const {text,translation} of values) {
        cache.delete(text); cache.set(text,translation);
        while (cache.size>MAX_CACHED_UNITS) cache.delete(cache.keys().next().value!);
      }
    },()=>{
      if (flight===owner && active()) markFailed();
    }).finally(()=>{
      if (flight!==owner) return;
      win.clearTimeout(deadline); deadline = undefined; flight = undefined;
      // If a location/scroll event is settling, let its fresh snapshot win.
      if (timer===undefined) scan(false);
    });
  }
  return {
    schedule, setReady(value:boolean) {ready=value; schedule();},
    retry(){failedWindow=undefined; failedTexts.clear(); readingIntent();},
    dispose(){disposed=true;win.clearTimeout(timer);cancel();unwatch.dispose();},
  };
}

/** Nested scrolling and loads do not bubble across iframe browsing contexts.
 * Observe only book surfaces. In particular, translation data attributes and
 * stylesheet writes to the EPUB head never count as newly admitted text. */
function watchBook(root:HTMLElement, changed:()=>void, readingIntent:()=>void) {
  const intentEvents = ['pointerdown','click','wheel','keydown','touchstart'] as const;
  const bindIntent = (doc:Document) => {
    for (const name of intentEvents) doc.addEventListener(name,readingIntent,{capture:true,passive:true});
    return ()=>{for (const name of intentEvents) doc.removeEventListener(name,readingIntent,true);};
  };
  const outer = root.ownerDocument, win = outer.defaultView!;
  const bodySelector = '[data-reading-body]';
  const body = () => root.matches(bodySelector)?root:root.querySelector<HTMLElement>(bodySelector);
  const readingMutation = (record:MutationRecord) => {
    const el = record.target.nodeType===1 ? record.target as Element : record.target.parentElement;
    return !!el?.closest(bodySelector) ||
      (record.type==='childList' && [...record.addedNodes,...record.removedNodes].some(n=>
        n.nodeType===1 && ((n as Element).matches(bodySelector) || (n as Element).querySelector(bodySelector))));
  };
  const config:MutationObserverInit = {
    subtree:true, childList:true, characterData:true, attributes:true,
    attributeFilter:['class','style','hidden','aria-hidden','data-pdf-selection-key'],
  };
  const observer = new win.MutationObserver(records=>{if(records.some(readingMutation)) changed();});
  observer.observe(root,config);
  const resized = typeof win.ResizeObserver==='function' ? new win.ResizeObserver(changed) : null;
  resized?.observe(root);
  root.addEventListener('load',changed,true); root.addEventListener('scroll',changed,true);
  win.addEventListener('resize',changed); win.addEventListener('online',changed); win.addEventListener('offline',changed);
  outer.addEventListener('visibilitychange',changed);
  const unbindIntent = bindIntent(outer);
  const frames = new Map<Document,{body:HTMLElement;off:()=>void}>();
  function sync() {
    const live = new Set<Document>();
    for (const frame of body()?.querySelectorAll('iframe') ?? []) {
      try {
        const doc = frame.contentDocument, nested = doc?.defaultView;
        if (!doc?.body || !nested) continue;
        live.add(doc);
        const existing = frames.get(doc); if (existing?.body===doc.body) continue;
        existing?.off();
        const offIntent = bindIntent(doc);
        const inner = new nested.MutationObserver(changed); inner.observe(doc.body, config);
        doc.addEventListener('scroll',changed,true); nested.addEventListener('resize',changed);
        frames.set(doc,{body:doc.body,off:()=>{
          offIntent(); inner.disconnect(); doc.removeEventListener('scroll',changed,true); nested.removeEventListener('resize',changed);
        }});
      } catch { /* Non-book or closing cross-origin frame. */ }
    }
    for (const [doc,watch] of frames) if (!live.has(doc)) {watch.off(); frames.delete(doc);}
  }
  return {sync, dispose(){
    unbindIntent(); observer.disconnect(); resized?.disconnect();
    root.removeEventListener('load',changed,true); root.removeEventListener('scroll',changed,true);
    win.removeEventListener('resize',changed); win.removeEventListener('online',changed); win.removeEventListener('offline',changed);
    outer.removeEventListener('visibilitychange',changed);
    for (const watch of frames.values()) watch.off(); frames.clear();
  }};
}
