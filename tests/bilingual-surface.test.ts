// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {EpubCFI} from 'epubjs';
import {clearBilingualTranslations,discoverBilingualBlocks,renderBilingualTranslation} from '@/components/reader/bilingual-surface';
import {collectMeaningSources} from '@/components/reader/meaning-text-source';
import {originalText,readOriginalSelection,registerOriginalText} from '@/components/reader/original-text';
import {createTextProjection} from '@/components/reader/text-projection';
const rect=(x:number,y:number,w:number,h:number)=>new DOMRect(x,y,w,h);
function layout(el:Element,first:DOMRect,...others:DOMRect[]){
 vi.spyOn(el,'getBoundingClientRect').mockReturnValue(first);
 vi.spyOn(el,'getClientRects').mockReturnValue([first,...others] as unknown as DOMRectList);
}
function paper(markup:string){
 document.body.innerHTML='<main><div data-reading-body>'+markup+'</div></main>';const root=document.querySelector('main')!;
 layout(root.querySelector('[data-reading-body]')!,rect(10,20,400,200));return root;
}
function book(markup:string){
 const root=paper('<div data-book-paper><div class="epub-container"><iframe></iframe></div></div>');
 const frame=root.querySelector('iframe')!,doc=frame.contentDocument!;
 for(const el of root.querySelectorAll('[data-book-paper],.epub-container'))layout(el,rect(10,20,400,200));
 layout(frame,rect(10,20,1000,200));doc.body.innerHTML=markup;
 return {root,frame,doc};
}
afterEach(()=>{document.body.replaceChildren();document.head.querySelectorAll('[data-bilingual-style]').forEach(s=>s.remove());vi.restoreAllMocks();});
it('finds only prose actually on screen in a scaled chapter, including the second fragment of a block',()=>{
 const {root,frame,doc}=book('<section><p>Outside</p><p>Learn <em>with</em> me.<a role="doc-noteref">1</a><span hidden>secret</span></p><p>One<br/>two.</p><p>Future</p></section>');
 // Half-scale iframe: parent [-390,610] maps visible stage [10,410] to chapter [800,1600].
 layout(frame,rect(-390,20,1000,200));Object.defineProperty(frame,'offsetWidth',{value:2000});
 Object.defineProperty(frame,'offsetHeight',{value:400});
 const [prev,now,next,future]=doc.querySelectorAll('p');
 layout(prev,rect(0,40,750,35));layout(now,rect(400,40,350,35),rect(810,40,350,35));
 layout(next,rect(1210,30,350,60));layout(future,rect(1610,30,350,40));
 const other=frame.parentElement!.appendChild(document.createElement('iframe'));layout(other,rect(610,20,600,200));other.contentDocument!.body.innerHTML='<p>Preloaded chapter</p>';
 expect(discoverBilingualBlocks(root)).toEqual([{element:now,text:'Learn with me.'},{element:next,text:'One two.'}]);
 layout(frame,rect(-790,20,1000,200));
 expect(discoverBilingualBlocks(root).map(x=>x.text)).toEqual(['Future']);
});
it('translates keyed PDF text, not PDF page furniture, offscreen extracts or UI',()=>{
 const root=paper('<div data-pdf-text-scroll><h1>Title</h1><button>Analyze</button><div data-pdf-selection-key="a"><span>Court <b>records</b>.</span></div><div data-pdf-selection-key="b">Next.</div></div>');
 const scroll=root.querySelector('[data-pdf-text-scroll]')!,[a,b]=root.querySelectorAll('[data-pdf-selection-key]');
 layout(scroll,rect(10,50,400,150));layout(a,rect(10,51,400,24));layout(b,rect(10,202,400,24));
 expect(discoverBilingualBlocks(root)).toEqual([{element:a,text:'Court records.'}]);
 layout(scroll,rect(0,0,0,0));expect(discoverBilingualBlocks(root)).toEqual([]);
});
it('retains complete long paragraphs and uses original words even when a semantic flip has already changed their display',()=>{
 const {root,doc}=book('<p>Look <em>here</em>. '+('Another long sentence. '.repeat(210))+'</p>');
 const p=doc.querySelector('p')!,word=p.querySelector('em')!.firstChild!,original=p.textContent!.trim();
 layout(p,rect(10,40,390,60));
 const projection=createTextProjection(doc.body),off=registerOriginalText(projection);
 try{
  const r=doc.createRange();r.selectNodeContents(word);projection.apply({id:'fixture',originalRange:r,replacement:'那里'});
  expect(p.textContent).toContain('那里');expect(discoverBilingualBlocks(root)).toEqual([{element:p,text:original}]);
 }finally{off();projection.dispose();}
});
it('renders an untrusted translation beneath the source without changing its CFI, text mapping, native range, or neighboring children',()=>{
 const {root,doc}=book('<p>A little <em>song</em>.</p><p>Next.</p>');
 const p=doc.querySelector('p')!,word=p.querySelector('em')!.firstChild!,range=doc.createRange();
 range.selectNodeContents(word);
 const cfi=new EpubCFI(range,'/6/2[ch]').toString(),before=p.innerHTML,translation='一首短歌。 <img onerror=alert(1)>';
 const children=Array.from(doc.body.childNodes);renderBilingualTranslation(p,translation);
 expect(p.dataset.bilingualTranslation).toBe(translation);expect(p.innerHTML).toBe(before);
 expect(doc.head.querySelector('[data-bilingual-style]')!.textContent).not.toContain(translation);
 expect(doc.querySelector('img')).toBeNull();expect(Array.from(doc.body.childNodes)).toEqual(children);
 expect(p.querySelector('em')!.firstChild).toBe(word);
 expect(new EpubCFI(cfi).toRange(doc).toString()).toBe('song');
 expect(new EpubCFI(range,'/6/2[ch]').toString()).toBe(cfi);
 expect(collectMeaningSources(doc.body).map(s=>s.text)).toEqual(['A little song.','Next.']);
 expect(originalText(doc.body)).toBe('A little song.Next.');range.selectNodeContents(doc.body);expect(readOriginalSelection(range)).toBe('A little song.\nNext.');
 clearBilingualTranslations(root);expect(p.hasAttribute('data-bilingual-translation')).toBe(false);
 expect(doc.head.querySelector('[data-bilingual-style]')).toBeNull();expect(p.innerHTML).toBe(before);
});
it('notifies pagination once per batch, including clearing an offscreen frame, but not for identical translations',()=>{
 const {root,doc,frame}=book('<p>First.</p><p>Second.</p>'),[a,b]=doc.querySelectorAll('p');
 const frames:FrameRequestCallback[]=[];vi.spyOn(doc.defaultView!,'requestAnimationFrame').mockImplementation(fn=>{frames.push(fn);return frames.length;});
 let changes=0;doc.addEventListener('reader-bilingual-reflow',()=>changes++);
 const advance=()=>{for(const cb of frames.splice(0))cb(0);};
 renderBilingualTranslation(a,'第一。');renderBilingualTranslation(b,'第二。');advance();expect(changes).toBe(1);
 renderBilingualTranslation(a,'第一。');advance();expect(changes).toBe(1);
 layout(frame,rect(0,1000,400,200));clearBilingualTranslations(root);advance();expect(changes).toBe(2);
 expect(doc.querySelectorAll('[data-bilingual-translation]')).toHaveLength(0);
});
it('does not send prose behind a hidden tab or an inert/transparent preloaded EPUB frame even if layout boxes still exist',()=>{
 const {root,frame,doc}=book('<p>Still typeset.</p>'),p=doc.querySelector('p')!;
 layout(p,rect(10,30,350,35));
 frame.setAttribute('inert','');expect(discoverBilingualBlocks(root)).toEqual([]);
 frame.removeAttribute('inert');frame.style.opacity='0';expect(discoverBilingualBlocks(root)).toEqual([]);
 frame.style.opacity='1';root.querySelector('[data-reading-body]')!.setAttribute('aria-hidden','true');
 expect(discoverBilingualBlocks(root)).toEqual([]);
});
it('keeps authored sentence spans paired separately and leaves markup-only annotation controls out',()=>{
 const {root,doc}=book('<p><span epub:type="z3998:sentence">First <em>line</em>.</span> <span epub:type="z3998:sentence">Second one.</span><span role="button">Action</span></p>');
 const p=doc.querySelector('p')!,[a,b]=p.querySelectorAll('span');layout(p,rect(10,40,350,70));
 layout(a,rect(10,40,350,35));layout(b,rect(10,75,350,35));
 expect(discoverBilingualBlocks(root)).toEqual([{element:a,text:'First line.'},{element:b,text:'Second one.'}]);
});
it('removes a stale translation for a recycled element without touching its neighbor or losing authored attributes on cleanup',()=>{
 const {root,doc}=book('<p data-bilingual-translation="publisher metadata">First.</p><p>Second.</p>'),[a,b]=doc.querySelectorAll('p');
 renderBilingualTranslation(a,'一');renderBilingualTranslation(b,'二');
 renderBilingualTranslation(a,'');
 expect(a.dataset.bilingualTranslation).toBe('publisher metadata');
 expect(b.dataset.bilingualTranslation).toBe('二');expect(doc.head.querySelector('[data-bilingual-style]')).not.toBeNull();
 clearBilingualTranslations(root);
 expect(doc.head.querySelector('[data-bilingual-style]')).toBeNull();expect(a.dataset.bilingualTranslation).toBe('publisher metadata');
});
it('reads the captured paragraph when sentence/annotation markup has replaced its live text nodes',()=>{
 const {root,doc}=book('<p>A source phrase.</p>'),p=doc.querySelector('p')!;
 layout(p,rect(10,30,350,35));const projection=createTextProjection(doc.documentElement),off=registerOriginalText(projection);
 try{
  p.innerHTML='<span data-reader-action-underline="true">A source</span> phrase.<span>display-only decoration</span>';
  expect(discoverBilingualBlocks(root)).toEqual([{element:p,text:'A source phrase.'}]);
 }finally{off();projection.dispose();}
});
it('does not upload far-away loose text just because its enclosing chapter also owns a visible paragraph',()=>{
 const {root,doc}=book('<section>Secret endnote<p>Visible prose.</p></section>');
 const section=doc.querySelector('section')!,p=doc.querySelector('p')!;
 layout(section,rect(0,0,1000,180));layout(p,rect(15,40,300,30));
 const endnote=section.firstChild!;
 Object.defineProperty(doc.defaultView!.Range.prototype,'getClientRects',{configurable:true,
  value:function(this:Range){return this.commonAncestorContainer===endnote?[rect(820,40,130,25)]:[];}});
 expect(discoverBilingualBlocks(root)).toEqual([{element:p,text:'Visible prose.'}]);
});
