import {projectionFor} from './original-text';
import type {ViewportRect} from './reading-flow';

export type BilingualBlock={element:HTMLElement;text:string};
const marker='data-bilingual-translation';
const activeMarker='data-reader-bilingual-active';
const activeSelector='['+activeMarker+'="on"]';
const prose='p,li,dt,dd,blockquote,figcaption,caption,td,th,h1,h2,h3,h4,h5,h6,div,section,article,aside,main,body,[epub\\:type~="z3998:sentence"]';
const omit='script,style,template,noscript,nav,iframe,svg,canvas,math,pre,code,rt,rp,input,button:not([data-pdf-selection-key]),textarea,select,[role="button"]:not([data-pdf-selection-key]),[role="navigation"],[role="menu"],[contenteditable]:not([contenteditable="false"]),[hidden],[inert],[aria-hidden="true"],[role="doc-noteref"],[data-reader-utility],[data-reader-projection-overlay]';
const css=`
${activeSelector}[data-bilingual-translation]::after {
  content: attr(data-bilingual-translation) !important;
  display: block !important;
  position: static !important;
  float: none !important;
  margin: .25em 0 .48em !important;
  padding: 0 !important;
  text-indent: 0 !important;
  text-align: start !important;
  font-family: inherit !important;
  font-weight: 400 !important;
  font-style: normal !important;
  font-size: .94em !important;
  line-height: 1.65 !important;
  letter-spacing: normal !important;
  text-transform: none !important;
  white-space: pre-line !important;
  overflow-wrap: anywhere !important;
  color: inherit !important;
  opacity: .8 !important;
  user-select: none !important;
  -webkit-user-select: none !important;
  pointer-events: none !important;
}
@media (prefers-contrast: more), (forced-colors: active) {
  ${activeSelector}[data-bilingual-translation]::after { opacity: 1 !important; }
}`;

function intersection(a:ViewportRect,b:ViewportRect):ViewportRect|null{
 const r={left:Math.max(a.left,b.left),top:Math.max(a.top,b.top),right:Math.min(a.right,b.right),bottom:Math.min(a.bottom,b.bottom)};
 return r.left<r.right&&r.top<r.bottom?r:null;
}
function onScreen(el:Element,clip:ViewportRect){
 // Bounding boxes span the empty space *between* fragments of a multi-column paragraph.
 return Array.from(el.getClientRects()).some(r=>intersection(r,clip));
}
function chapterOf(frame:HTMLIFrameElement){
 try{return frame.contentDocument?.body??null;}catch{return null;}
}
function notDisplayed(el:Element){
 if(el.matches('[hidden],[inert],[aria-hidden="true"]'))return true;
 const css=el.ownerDocument.defaultView?.getComputedStyle(el);
 return css?.visibility==='hidden'||css?.visibility==='collapse'||css?.display==='none'||css?.opacity==='0';
}
function hiddenSurface(el:Element){
 for(let n:Element|null=el;n;n=n.parentElement)if(notDisplayed(n))return true;
 return false;
}
function ignored(el:Element){
 return el.matches(omit)||(el.getAttribute('epub:type')??'').split(/\s+/u).includes('noteref')||notDisplayed(el);
}
function bookBlocks(root:HTMLElement,visible:ViewportRect,pdf:boolean):BilingualBlock[]{
 const blocks:BilingualBlock[]=[];
 const candidates=pdf?root.querySelectorAll<HTMLElement>('[data-pdf-selection-key]'):[root,...root.querySelectorAll<HTMLElement>(prose)];
 const ignoredCache=new Map<Element,boolean>();
 function excluded(el:Element):boolean{
  if(ignoredCache.has(el))return ignoredCache.get(el)!;
  const no=ignored(el)||Boolean(el!==root&&el.parentElement&&excluded(el.parentElement));
  ignoredCache.set(el,no);return no;
 }
 for(const el of candidates){
  if(!onScreen(el,visible)||excluded(el))continue;
  // Consume only this group's authored text. A containing DIV must not duplicate its paragraphs.
  // Walk only visible candidates, never build per-character projections for an entire chapter.
  // Analysis markup can replace/split live text nodes after the snapshot. The registered
  // element is the stable correspondence; never send unpaired display text or style text.
  const projection=projectionFor(el),source=projection?projection.canonicalNode(el):el;
  if(!source)continue;
  let mixed=false;
  const walker=source.ownerDocument!.createTreeWalker(source,1|4,{acceptNode(node){
   if(node.nodeType!==1)return 1;
   const child=node as Element,live=projection?projection.liveNode(child) as Element|null:child;
   if(!pdf&&child.matches(prose)){mixed=true;return 2;}
   return !live||excluded(live)?2:1;
  }});
  const parts:string[]=[],fragments:Node[]=[];let node:Node|null;
  while((node=walker.nextNode())){
   if(node.nodeType===3){const value=(node as Text).data;parts.push(value);if(value.trim())fragments.push(node);}
   else if((node as Element).localName.toLowerCase()==='br')parts.push(' ');
  }
  const text=parts.join('').replace(/\s+/gu,' ').trim();
  if(!/\p{L}/u.test(text))continue;
  // A chapter-sized SECTION/DIV can remain on screen because *another* paragraph
  // intersects. Never infer visibility of loose intro/endnote text from that wrapper.
  if(mixed){
   const range=el.ownerDocument.createRange();
   if(!fragments.every(fragment=>{
    const live=projection?projection.liveNode(fragment):fragment;if(!live?.isConnected)return false;
    range.selectNodeContents(live);
    return Array.from(range.getClientRects?.()??[]).some(box=>intersection(box,visible));
   }))continue;
  }
  blocks.push({element:el,text});
 }
 return blocks;
}

/** Clip to the real reading stage, not the width of epub.js's whole-chapter iframe. */
export function discoverBilingualBlocks(root:HTMLElement):BilingualBlock[]{
 const body=root.matches('[data-reading-body]')?root:root.querySelector<HTMLElement>('[data-reading-body]');
 const win=root.ownerDocument.defaultView;if(!body||!win)return [];
 let clip=intersection(body.getBoundingClientRect(),{left:0,top:0,right:win.innerWidth,bottom:win.innerHeight});if(!clip)return [];
 const note=root.querySelector('#reader-notebook')?.getBoundingClientRect();
 if(note&&intersection(clip,note)){
  if(note.left<=clip.left+1&&note.right>=clip.right-1)clip={...clip,bottom:Math.min(clip.bottom,note.top)};
  else if(note.top<=clip.top+1&&note.bottom>=clip.bottom-1)clip={...clip,right:Math.min(clip.right,note.left)};
 }
 const pdf=body.querySelector<HTMLElement>('[data-pdf-text-scroll]');
 if(pdf){if(hiddenSurface(pdf))return [];const part=intersection(clip,pdf.getBoundingClientRect());return part?bookBlocks(pdf,part,true):[];}
 const paper=body.querySelector('[data-book-paper]');if(!paper)return [];
 const stage=intersection(paper.getBoundingClientRect(),clip);if(!stage)return [];
 const blocks:BilingualBlock[]=[];
 for(const frame of paper.querySelectorAll('iframe')){
  const scroller=frame.closest('.epub-container');
  const viewport=scroller?intersection(scroller.getBoundingClientRect(),stage):stage;
  const box=frame.getBoundingClientRect(),part=viewport&&intersection(viewport,box);
  if(!part||hiddenSurface(frame))continue;
  const chapter=chapterOf(frame);if(!chapter)continue;
  const sx=frame.offsetWidth?box.width/frame.offsetWidth:1,sy=frame.offsetHeight?box.height/frame.offsetHeight:1;
  const x=box.left+frame.clientLeft*sx,y=box.top+frame.clientTop*sy;
  blocks.push(...bookBlocks(chapter,{left:(part.left-x)/sx,right:(part.right-x)/sx,top:(part.top-y)/sy,bottom:(part.bottom-y)/sy},false));
 }
 return blocks;
}

const originals=new WeakMap<Element,{text:string|null;active:string|null}>();
const sheets=new WeakMap<Document,Element>();
const pending=new WeakSet<Document>();
function changed(doc:Document){
 if(pending.has(doc)||!doc.defaultView)return;
 pending.add(doc);
 const win=doc.defaultView;
 const notify=()=>{pending.delete(doc);doc.dispatchEvent(new win.Event('reader-bilingual-reflow'));};
 if(win.requestAnimationFrame)win.requestAnimationFrame(notify);else queueMicrotask(notify);
}
function restore(el:Element){
 const saved=originals.get(el);if(!saved)return false;
 originals.delete(el);
 for(const [key,value] of [[marker,saved.text],[activeMarker,saved.active]] as const){
  if(value===null)el.removeAttribute(key);else el.setAttribute(key,value);
 }
 return true;
}
function releaseSheet(doc:Document){
 if(doc.querySelector(activeSelector))return;
 sheets.get(doc)?.remove();sheets.delete(doc);
}
/** A generated block participates in book layout but never adds a DOM text node, CFI step, or selection. */
export function renderBilingualTranslation(element:HTMLElement,text:string):void{
 const doc=element.ownerDocument;
 if(!text.trim()){if(restore(element)){releaseSheet(doc);changed(doc);}return;}
 if(!element.isConnected||!doc.head)return;
 if(!sheets.get(doc)?.isConnected){
  const sheet=doc.createElementNS('http://www.w3.org/1999/xhtml','style');
  sheet.setAttribute('data-bilingual-style','');sheet.textContent=css;doc.head.append(sheet);sheets.set(doc,sheet);
 }
 if(!originals.has(element))originals.set(element,{text:element.getAttribute(marker),active:element.getAttribute(activeMarker)});
 if(element.getAttribute(activeMarker)==='on'&&element.getAttribute(marker)===text)return;
 element.setAttribute(activeMarker,'on');element.setAttribute(marker,text);changed(doc);
}

export function clearBilingualTranslations(root:HTMLElement):void{
 const scopes=[root];
 for(const frame of root.querySelectorAll<HTMLIFrameElement>('[data-book-paper] iframe')){
  const chapter=chapterOf(frame);if(chapter)scopes.push(chapter);
 }
 for(const scope of scopes){
  const doc=scope.ownerDocument;const sheet=sheets.get(doc);if(!sheet)continue;
  let touched=false;
  for(const element of [scope,...scope.querySelectorAll(activeSelector)]){
   if(restore(element))touched=true;
  }
  releaseSheet(doc);
  if(touched)changed(doc);
 }
}
