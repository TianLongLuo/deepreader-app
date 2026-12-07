// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {createElement,useEffect,useRef,StrictMode} from 'react';
import {cleanup,fireEvent,render,screen,waitFor,act} from '@testing-library/react';
import {EpubCFI} from 'epubjs';
import ReaderLayout from '@/components/reader/reader-layout';
import {bookReaderGutter} from '@/components/reader/epub-reader-presentation';
const fixture=vi.hoisted(()=>({instances:[] as ReturnType<typeof makeRendition>[],writes:[] as {location:string;percentage:number}[],hold:false,budgets:[] as any[],props:[] as Array<unknown>,styles:[] as Array<unknown>}));
const anchor='epubcfi(/6/2[ch1]!/4/2/1:4)',end='epubcfi(/6/2[ch1]!/4/2/1:16)';
function makeRendition(doc:Document){
 const hooks=new Set<(contents:unknown)=>void>(),events=new Map<string,Set<(value:unknown)=>void>>();let size=600;
 const content={document:doc,window:doc.defaultView!,addStylesheetCss:()=>{},cfiFromRange:(r:Range)=>new EpubCFI(r,'/6/2[ch1]').toString()};
 doc.body.innerHTML='<p>CAT after CAT. Book paragraph with sufficient prose.</p>';
 const view={document:doc,contents:{...content,resizeCheck:()=>{}},section:{index:0},layout:{delta:1200,format:()=>{}},displayed:true,rendered:true,expand:()=>{},width:()=>1200,height:()=>size,iframe:doc.defaultView!.frameElement};
 Object.defineProperty(doc.defaultView!.Range.prototype,'getBoundingClientRect',{configurable:true,value:()=>new DOMRect()});
 const emit=(name:string,value:unknown)=>events.get(name)?.forEach(fn=>fn(value));
 const rendition={content,hooks:{content:{register:(fn:(c:unknown)=>void)=>{hooks.add(fn);},deregister:(fn:(c:unknown)=>void)=>{hooks.delete(fn);}}},on:(name:string,fn:(value:unknown)=>void)=>{if(!events.has(name))events.set(name,new Set());events.get(name)!.add(fn);},off:(name:string,fn:(v:unknown)=>void)=>{events.get(name)?.delete(fn);},book:{ready:Promise.resolve(),loaded:{metadata:Promise.resolve({language:'en',layout:'reflowable'})},locations:{generate:async()=>{},percentageFromCfi:()=>.3},section:()=>({href:'ch1.xhtml',index:0})},themes:{register:()=>{},select:()=>{}},annotations:{remove:()=>{},underline:()=>{}},manager:{settings:{offset:0},layout:{delta:1200},container:doc.defaultView!.frameElement!.parentElement!,scrollTop:0,scrollLeft:0,check:async()=>{},update:async()=>{},scrollBy:()=>{}},views:()=>({all:()=>[view]}),getContents:()=>[content],reportLocation:()=>{emit('relocated',{start:{cfi:anchor,percentage:.3},end:{cfi:end}});},display:async()=>{if(fixture.hold)await new Promise(()=>{});for(const fn of hooks)fn(content);emit('rendered',view);emit('displayed',view);rendition.reportLocation();},next:vi.fn(),prev:vi.fn(),emit,hooksCount:()=>hooks.size,listenersCount:()=>[...events.values()].reduce((n,set)=>n+set.size,0),changeSize:()=>size++};
 return rendition;
}
vi.mock('react-reader',()=>({ReactReaderStyle:{readerArea:{}},ReactReader:(props:{getRendition:(r:unknown)=>void;epubOptions?:{flow?:string};location?:string|number;tocChanged?:(toc:unknown[])=>void;readerStyles?:unknown})=>{
 fixture.props.push(props.location);fixture.styles.push(props.readerStyles);
 const iframe=useRef<HTMLIFrameElement>(null);
 useEffect(()=>{const r=makeRendition(iframe.current!.contentDocument!);fixture.instances.push(r);props.getRendition(r);props.tocChanged?.([{id:"test-ch1",label:"Test chapter",href:"ch1.xhtml"}]);void r.display();},[]);
 return createElement('iframe',{ref:iframe,'data-fixture-flow':props.epubOptions?.flow});
}}));
vi.mock('next/link',()=>({default:(props:Record<string,unknown>)=>createElement('a',props)}));
vi.mock('@/components/reader/study-dock',()=>({default:({children,panel,open,anchor}:{children:unknown;panel:unknown;open:boolean;anchor?:unknown})=>createElement('div',{'data-reading-body':true,'data-lookup-geometry':open?JSON.stringify(anchor):undefined},children as never,open?panel as never:null)}));
vi.mock('@/components/reader/reader-utilities',()=>({default:()=>null}));
vi.mock('@/components/reader/word-lookup-content',()=>({default:({selection}:{selection?:{contextTargetOffset?:number;contextText?:string;text?:string}})=>createElement('div',{'data-testid':'word-panel','data-context-offset':selection?.contextTargetOffset,'data-context-text':selection?.contextText,'data-word':selection?.text})}));
vi.mock('@/components/reader/explanation-panel',()=>({default:()=>createElement('div',{'data-testid':'grammar-panel'})}));
vi.mock('@/components/reader/pdf-original-view',()=>({default:()=>null}));
vi.mock('@/hooks/use-meaning-group-reading',()=>({useMeaningGroupReading:(input:any)=>{fixture.budgets.push(input.budget);return ({unsupported:false,skipped:0,retry:()=>{},pending:0,ready:0,failed:0,blocked:false,deferred:0,retryAt:null});}}));
beforeEach(()=>{
 fixture.instances=[];fixture.budgets=[];fixture.props=[];fixture.styles=[];fixture.writes=[];fixture.hold=false;localStorage.clear();
 vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
 vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue({left:0,right:1200,top:0,bottom:700,width:1200,height:700,x:0,y:0,toJSON:()=>{}});
 vi.stubGlobal('fetch',async(_url:string,options?:RequestInit)=>{if(options?.method==='PATCH'){fixture.writes.push(JSON.parse(String(options.body)));return Response.json({ok:true});}return Response.json({items:[],progress:{location:anchor,percentage:30}});});
});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();});
const mount=()=>render(createElement(ReaderLayout,{document:{id:'book',title:'Fixture',fileType:'EPUB',language:'en'},currentUser:{id:'user',email:'fixture@example.test'}}));
function openBar(){
 const trigger=screen.queryByRole('button',{name:'展开阅读工具栏',});
 // A pointing-device click carries a click count; detail=0 is reserved for keyboard/AT activation.
 if(trigger)fireEvent.click(trigger,{detail:1});
}
function readingOption(label:string){
 openBar();
 const aa=screen.getByRole('button',{name:'字体与版式',});
 if(aa.getAttribute('aria-expanded')!=='true')fireEvent.click(aa);
 return screen.getByLabelText(label);
}
it('rebuilds three independent flow instances and pauses progress writes until each restore is verified',async()=>{
 const view=mount();await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')==='ready'?'ready':view.container.querySelector('[role=alert]')?.textContent).toBe('ready'));
 const select=readingOption('阅读方式');
 fixture.hold=true;fireEvent.change(select,{target:{value:'vertical'}});
 await waitFor(()=>expect(fixture.instances).toHaveLength(2));
 expect(fixture.instances[0].hooksCount()).toBe(0);expect(fixture.instances[0].listenersCount()).toBe(0);
 expect(view.container.querySelector('iframe')?.getAttribute('data-fixture-flow')).toBe('scrolled-continuous');
 fireEvent(window,new Event('pagehide'));expect(fixture.writes).toEqual([]);
 act(()=>fixture.instances[0].emit('relocated',{start:{cfi:'epubcfi(/6/2[ch1]!/4/2/1:0)',percentage:0},end:{cfi:end}}));
 expect(fixture.writes).toEqual([]);
 fixture.hold=false;fireEvent.change(select,{target:{value:'paginated'}});
 await waitFor(()=>expect(fixture.instances).toHaveLength(3));await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')==='ready'?'ready':view.container.querySelector('[role=alert]')?.textContent).toBe('ready'));
 expect(fixture.instances[1].hooksCount()).toBe(0);expect(fixture.instances[2].hooksCount()).toBe(1);
 fireEvent(window,new Event('pagehide'));await waitFor(()=>expect(fixture.writes).toContainEqual({location:anchor,percentage:30}));
});
it('leaves vertical wheel native and keeps paginated wheel page turns',async()=>{
 const view=mount();await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')==='ready'?'ready':view.container.querySelector('[role=alert]')?.textContent).toBe('ready'));
 let r=fixture.instances[0];const pageWheel=new r.content.window.WheelEvent('wheel',{deltaY:100,cancelable:true});r.content.document.dispatchEvent(pageWheel);
 expect(pageWheel.defaultPrevented).toBe(true);await waitFor(()=>expect(r.next).toHaveBeenCalledTimes(1));
 fireEvent.change(readingOption('阅读方式'),{target:{value:'vertical'}});await waitFor(()=>expect(fixture.instances).toHaveLength(2));await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')==='ready'?'ready':view.container.querySelector('[role=alert]')?.textContent).toBe('ready'));
 r=fixture.instances[1];const verticalWheel=new r.content.window.WheelEvent('wheel',{deltaY:100,cancelable:true});r.content.document.dispatchEvent(verticalWheel);expect(verticalWheel.defaultPrevented).toBe(false);expect(r.next).not.toHaveBeenCalled();
});
it('routes a Mac horizontal wheel burst over EPUB text and the outside paper gutter to just one native page turn',async()=>{
 const view=mount();
 await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 const r=fixture.instances[0],body=view.container.querySelector('[data-reading-body]')!;
 const start=new r.content.window.WheelEvent('wheel',{deltaX:7,deltaY:1,cancelable:true});
 r.content.document.dispatchEvent(start);expect(start.defaultPrevented).toBe(true);
 for(const x of [18,31,52,36,12])body.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaX:x,deltaY:1}));
 await waitFor(()=>expect(r.next).toHaveBeenCalledTimes(1));expect(r.prev).not.toHaveBeenCalled();
});
it('switches the scrollbar presentation scope on the actual EPUB paper without hiding pagination controls',async()=>{
 const view=mount();await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 const paper=()=>view.container.querySelector('[data-book-paper]');
 expect(paper()?.getAttribute('data-paper-flow')).toBe('paginated');
 fireEvent.change(readingOption('阅读方式'),{target:{value:'vertical'}});
 await waitFor(()=>expect(paper()?.getAttribute('data-paper-flow')).toBe('vertical'));
 fireEvent.change(readingOption('阅读方式'),{target:{value:'paginated'}});
 await waitFor(()=>expect(paper()?.getAttribute('data-paper-flow')).toBe('paginated'));
});
it('offers an explicit restore retry without overwriting the saved anchor on display failure',async()=>{
 const view=mount();await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 fixture.hold=true;fireEvent.change(readingOption('阅读方式'),{target:{value:'vertical'}});await waitFor(()=>expect(fixture.instances).toHaveLength(2));
 act(()=>fixture.instances[1].emit('displayerror',new Error('broken display')));
 await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('error'));
 expect(screen.getByRole('alert').textContent).toBe('阅读位置暂未恢复');
 expect(screen.queryByText(/阅读同步失败|稍后将自动重试/)).toBeNull();
 fireEvent(window,new Event('pagehide'));expect(fixture.writes).toEqual([]);
 fixture.hold=false;fireEvent.click(screen.getByRole('button',{name:'重试阅读定位'}));
 await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 expect(fixture.instances).toHaveLength(3);
 fireEvent(window,new Event('pagehide'));await waitFor(()=>expect(fixture.writes).toContainEqual({location:anchor,percentage:30}));
});

it('keeps the shared AI budget usable after React Strict Mode effect replay',async()=>{
 const view=render(createElement(StrictMode,null,createElement(ReaderLayout,{document:{id:'book',title:'Fixture',fileType:'EPUB',language:'en'},currentUser:{id:'user',email:'fixture@example.test'}})));
 await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 const budget=fixture.budgets.at(-1);expect(budget).toBeDefined();await expect(budget.submit({id:'click',kind:'semantic-flip',rank:0,run:async()=> 'ready'}).result).resolves.toBe('ready');
});

it('flip mode closes a pinned grammar panel and suppresses old Enter and selection listeners',async()=>{
 const view=mount();await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 fireEvent.click(readingOption('整段分析'));
 const doc=fixture.instances[0].content.document,p=doc.querySelector('p')!;fireEvent.keyDown(p,{key:'Enter'});await waitFor(()=>expect(screen.getByTestId('grammar-panel')).toBeTruthy());
 fireEvent.click(readingOption('语义翻牌'));await waitFor(()=>expect(screen.queryByTestId('grammar-panel')).toBeNull());
 fireEvent.keyDown(p,{key:'Enter'});const r=doc.createRange();r.selectNodeContents(p);doc.defaultView!.getSelection()!.addRange(r);fireEvent.mouseUp(p);
 expect(screen.queryByTestId('grammar-panel')).toBeNull();expect(screen.queryByTestId('word-panel')).toBeNull();
});

it('replaces one occurrence, keeps copy canonical and Alt+Enter restores a whole translated phrase',async()=>{
 const calls:string[]=[];vi.stubGlobal('fetch',async(url:string,options?:RequestInit)=>{calls.push(url);if(url==='/api/semantic-flip')return new Response([JSON.stringify({type:'start',requestId:'r',cached:false}),JSON.stringify({type:'complete',requestId:'r',value:{replacement:'a feline animal',provider:'fixture',model:'fixture'}})].join('\n'),{headers:{'Content-Type':'application/x-ndjson'}});return Response.json({items:[],progress:{location:anchor,percentage:30}});});
 const view=mount();await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 fireEvent.click(readingOption('语义翻牌'));const doc=fixture.instances[0].content.document,p=doc.querySelector('p')!,range=doc.createRange();range.setStart(p.firstChild!,0);range.setEnd(p.firstChild!,3);
 (doc as any).caretRangeFromPoint=()=>range;Object.defineProperty(doc.defaultView!.Range.prototype,'getClientRects',{configurable:true,value:()=>[{left:0,right:100,top:0,bottom:40,width:100,height:40}]});
 fireEvent.click(p,{clientX:10,clientY:10});await waitFor(()=>expect(doc.querySelector('[data-semantic-replacement]')?.getAttribute('data-semantic-replacement')).toBe('a feline animal'));expect(p.textContent).toBe('CAT after CAT. Book paragraph with sufficient prose.');await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 expect(view.container.querySelector('.sr-only [lang=en]')?.textContent).toBe('CAT');
 const translated=doc.createRange();translated.setStart(p.firstChild!,0);translated.setEnd(p.firstChild!,3);doc.defaultView!.getSelection()!.removeAllRanges();doc.defaultView!.getSelection()!.addRange(translated);
 const setData=vi.fn(),copy=new doc.defaultView!.Event('copy',{bubbles:true,cancelable:true});Object.defineProperty(copy,'clipboardData',{value:{setData}});doc.dispatchEvent(copy);expect(setData).toHaveBeenCalledWith('text/plain','CAT');expect(copy.defaultPrevented).toBe(true);
 fireEvent.keyDown(p,{key:'Enter',altKey:true});await waitFor(()=>expect(doc.querySelector('[data-semantic-replacement]')).toBeNull());expect(calls.filter(u=>u==='/api/semantic-flip')).toHaveLength(1);expect(calls.filter(u=>/dictionary|explain-text|reading-assistant/.test(u))).toEqual([]);
});

it('does not feed href navigation into a second ReactReader display owner',async()=>{
 const view=mount();await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 openBar();fireEvent.click(screen.getByRole('button',{name:'打开目录与书签'}));fireEvent.click(screen.getByRole('button',{name:'Test chapter'}));await act(async()=>{await new Promise(r=>setTimeout(r,80));});
 expect(fixture.props).not.toContain('ch1.xhtml');
});
it('removes the legacy paragraph title and hover treatment while semantic mode is enabled',async()=>{
 const view=mount();await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 fireEvent.click(readingOption('整段分析'));
 const doc=fixture.instances[0].content.document,p=doc.querySelector('p')!;
 expect(p.title).toContain('点击单词');
 fireEvent.change(readingOption('阅读方式'),{target:{value:'vertical'}});await waitFor(()=>expect(fixture.instances).toHaveLength(2));
 fireEvent.click(readingOption('语义翻牌'));
 const current=fixture.instances[1].content.document;await waitFor(()=>expect(current.querySelector('p')!.title).toBe(''));
 expect(current.documentElement.dataset.readerSemanticFlip).toBe('true');
 fireEvent.mouseEnter(current.querySelector('p')!);expect(current.querySelector('p')!.dataset.readerHovered).not.toBe('true');
 fireEvent.click(readingOption('语义翻牌'));await waitFor(()=>expect(current.querySelector('p')!.title).toContain('点击单词'));
});

it('removes built-in arrow glyphs, wires blank edge navigation, and excludes vertical reading',async()=>{
 const view=mount();await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 expect(fixture.styles.at(-1)).toMatchObject({arrow:{display:'none'},reader:{left:bookReaderGutter('comfortable','auto','paginated'),right:bookReaderGutter('comfortable','auto','paginated')}});
 const edge=screen.getByRole('button',{name:'下一页（点击页边）'}),r=fixture.instances[0];
 const press=()=>{for(const type of ['pointerdown','pointerup']){const e=new Event(type,{bubbles:true});for(const [key,value]of Object.entries({pointerId:1,pointerType:'mouse',button:0,isPrimary:true,clientX:5,clientY:100}))Object.defineProperty(e,key,{value});fireEvent(edge,e);}fireEvent.click(edge,{detail:1});};
 const selection=r.content.document.createRange();selection.selectNodeContents(r.content.document.querySelector('p')!);r.content.window.getSelection()!.addRange(selection);press();expect(r.next).not.toHaveBeenCalled();
 r.content.window.getSelection()!.removeAllRanges();press();await waitFor(()=>expect(r.next).toHaveBeenCalledTimes(1));
 await waitFor(()=>expect(view.container.querySelector('[data-book-page-turn]')).toBeNull());
 fireEvent.click(screen.getByRole('button',{name:'上一页（点击页边）'}),{detail:0});await waitFor(()=>expect(r.prev).toHaveBeenCalledTimes(1));
 fireEvent.change(readingOption('阅读方式'),{target:{value:'vertical'}});await waitFor(()=>expect(fixture.instances).toHaveLength(2));
 expect(view.container.querySelector('[data-reader-page-edge]')).toBeNull();
});

it('removes paragraph focus targets in flip mode while retaining word click and restoring paragraph hover on exit',async()=>{
 const calls:string[]=[];vi.stubGlobal('fetch',async(url:string,options?:RequestInit)=>{calls.push(url);if(url==='/api/semantic-flip')return new Response([JSON.stringify({type:'start',requestId:'r',cached:false}),JSON.stringify({type:'complete',requestId:'r',value:{replacement:'a feline',provider:'fixture',model:'fixture'}})].join('\n'),{headers:{'Content-Type':'application/x-ndjson'}});return Response.json({items:[],progress:{location:anchor,percentage:30}});});
 const view=mount();await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 fireEvent.click(readingOption('整段分析'));
 const doc=fixture.instances[0].content.document,p=doc.querySelector('p')!;
 fireEvent.mouseEnter(p);expect(p.dataset.readerHovered).toBe('true');expect(p.tabIndex).toBe(0);
 p.focus();expect(doc.activeElement).toBe(p);fireEvent.click(readingOption('语义翻牌'));
 await waitFor(()=>expect(p.hasAttribute('tabindex')).toBe(false));
 expect(doc.activeElement).not.toBe(p);expect(p.title).toBe('');
 fireEvent.mouseEnter(p);fireEvent.mouseLeave(p);expect(p.dataset.readerHovered).toBe('false');expect(p.dataset.readerActive).toBe('false');
 const r=doc.createRange();r.setStart(p.firstChild!,0);r.setEnd(p.firstChild!,3);(doc as any).caretRangeFromPoint=()=>r;Object.defineProperty(doc.defaultView!.Range.prototype,'getClientRects',{configurable:true,value:()=>[{left:0,right:100,top:0,bottom:40,width:100,height:40}]});
 fireEvent.click(p,{clientX:10,clientY:10});await waitFor(()=>expect(calls).toContain('/api/semantic-flip'));expect(screen.queryByTestId('grammar-panel')).toBeNull();
 fireEvent.click(readingOption('语义翻牌'));await waitFor(()=>expect(p.tabIndex).toBe(0));fireEvent.mouseEnter(p);expect(p.dataset.readerHovered).toBe('true');
 fireEvent.keyDown(p,{key:'Enter'});await waitFor(()=>expect(screen.getByTestId('grammar-panel')).toBeTruthy());
});

it('drops PDF whole-paragraph hover and focus rings in flip mode and restores them on exit',async()=>{
 vi.stubGlobal('fetch',async(url:string)=>url.endsWith('/text')?Response.json({pageCount:1,paragraphs:[{id:'pdfp',orderIndex:0,pageNumber:1,text:'CAT after CAT. Book paragraph with sufficient prose.'}]}):Response.json({items:[],progress:null}));
 const view=render(createElement(ReaderLayout,{document:{id:'pdfbook',title:'PDF Fixture',fileType:'PDF',language:'en'},currentUser:{id:'user',email:'fixture@example.test'}}));
 await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 const paragraph=view.container.querySelector<HTMLElement>('[data-pdf-selection-key]')!;
 expect(paragraph.className).not.toMatch(/hover:bg-|focus-visible:ring/);expect(paragraph.tabIndex).toBe(-1);expect(screen.queryByRole('button',{name:'分析本段结构与语法'})).toBeNull();
 fireEvent.click(readingOption('整段分析'));
 expect(paragraph.className).toContain('hover:bg-muted');expect(paragraph.className).toContain('focus-visible:ring-2');
 fireEvent.click(readingOption('语义翻牌'));
 expect(paragraph.className).not.toMatch(/(?:hover:bg-|focus-visible:ring|\bring-1\b)/);
 fireEvent.mouseMove(paragraph);expect(screen.queryByTestId('grammar-panel')).toBeNull();
 fireEvent.click(readingOption('语义翻牌'));expect(paragraph.className).toContain('hover:bg-muted');expect(paragraph.className).toContain('focus-visible:ring-2');
});

it('changes the real preferences from the top bar without visiting Aa, and both presentations stay in sync',async()=>{
 const view=mount();
 await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 openBar();
 const meaning=screen.getByRole('button',{name:'意群阅读'}),flip=screen.getByRole('button',{name:'语义翻牌'}),vertical=screen.getByRole('button',{name:'垂直阅读'});
 const wasMeaning=meaning.getAttribute('aria-pressed')==='true';
 fireEvent.click(meaning);expect(meaning.getAttribute('aria-pressed')).toBe(String(!wasMeaning));
 fireEvent.click(flip);expect(flip.getAttribute('aria-pressed')).toBe('true');
 fireEvent.click(vertical);
 await waitFor(()=>expect(view.container.querySelector('iframe')?.getAttribute('data-fixture-flow')).toBe('scrolled-continuous'));
 expect(vertical.getAttribute('aria-pressed')).toBe('true');
 expect((readingOption('阅读方式') as HTMLSelectElement).value).toBe('vertical');
 expect((readingOption('意群阅读') as HTMLInputElement).checked).toBe(!wasMeaning);
 expect((readingOption('语义翻牌') as HTMLInputElement).checked).toBe(true);
 fireEvent.click(readingOption('语义翻牌'));expect(flip.getAttribute('aria-pressed')).toBe('false');
});

it('keeps an EPUB paragraph plain by default, opts in from Aa, and immediately dismisses an active analysis when disabled',async()=>{
 const view=mount();await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 const doc=fixture.instances[0].content.document,p=doc.querySelector('p')!;
 fireEvent.mouseEnter(p);fireEvent.keyDown(p,{key:'Enter'});
 expect(p.hasAttribute('tabindex')).toBe(false);expect(p.dataset.readerHovered).not.toBe('true');
 expect(screen.queryByTestId('grammar-panel')).toBeNull();
 fireEvent.click(readingOption('整段分析'));fireEvent.mouseEnter(p);expect(p.dataset.readerHovered).toBe('true');
 fireEvent.keyDown(p,{key:'Enter'});await waitFor(()=>expect(screen.getByTestId('grammar-panel')).toBeTruthy());
 fireEvent.click(readingOption('整段分析'));expect(screen.queryByTestId('grammar-panel')).toBeNull();
 expect(screen.queryByTestId('word-panel')).toBeNull();expect(p.dataset.readerActive).not.toBe('true');
});

it.each(['touch handles','keyboard','mouse drag'])('inserts only selected PDF prose across two pages into the notebook with %s (no analysis or click required)',async mode=>{
 const blocks=[
  {id:'quote1',orderIndex:0,pageNumber:1,text:'First sentence ends here.'},
  {id:'quote2',orderIndex:1,pageNumber:2,text:'Second sentence starts here.'},
 ];
 vi.stubGlobal('fetch',async(url:string)=>Response.json(url.endsWith('/text')?{pageCount:2,paragraphs:blocks}:url.endsWith('/notebook')?{markdown:'',revision:null}:{items:[],progress:null}));
 const view=render(createElement(ReaderLayout,{document:{id:'pdfquote',title:'PDF Quote',fileType:'PDF',language:'en'},currentUser:{id:'user',email:'fixture@example.test'}}));
 await waitFor(()=>expect(view.container.querySelectorAll('[data-pdf-selection-key]')).toHaveLength(2));
 openBar();fireEvent.click(screen.getByRole('button',{name:'笔记'}),{detail:1});
 const note=await screen.findByRole('textbox',{name:'笔记正文'}) as HTMLTextAreaElement;
 const [one,two]=Array.from(view.container.querySelectorAll('[data-pdf-selection-key]')).map(el=>document.createTreeWalker(el,NodeFilter.SHOW_TEXT).nextNode() as Text);
 const sel=document.getSelection()!,range=document.createRange();range.setStart(one,6);range.setEnd(two,15);sel.removeAllRanges();sel.addRange(range);
 if(mode==='touch handles')fireEvent(document,new Event('selectionchange'));
 else if(mode==='keyboard')fireEvent.keyUp(two.parentElement!,{key:'ArrowRight',shiftKey:true});
 else fireEvent.pointerUp(two.parentElement!,{pointerType:'mouse'});
 const insert=await screen.findByRole('button',{name:'插入所选原文'});
 if(mode==='touch handles'){
   // Some touch browsers finish handle selection with a compatibility click on the end word.
   const wordHit=vi.spyOn(await import('@/components/reader/study-interaction'),'wordAtPoint');
   fireEvent.click(two.parentElement!,{clientX:10,clientY:10});expect(wordHit).not.toHaveBeenCalled();
 }
 expect(screen.queryByTestId('grammar-panel')).toBeNull();expect(screen.queryByTestId('word-panel')).toBeNull();
 expect(sel.getRangeAt(0).startContainer).toBe(one);expect(sel.getRangeAt(0).endContainer).toBe(two);
 fireEvent.click(insert);
 expect(note.value).toBe('sentence ends here.\nSecond sentence');
 sel.removeAllRanges();
});

it('moves focus to Aa after keyboard toolbar activation but never schedules that move after a pointer click',async()=>{
 const view=mount();await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 const frames:FrameRequestCallback[]=[];
 const schedule=vi.spyOn(window,'requestAnimationFrame').mockImplementation(cb=>{frames.push(cb);return 1;});
 try{
   const reveal=screen.getByRole('button',{name:'展开阅读工具栏'});
   reveal.focus();fireEvent.click(reveal,{detail:0});
   const aa=screen.getByRole('button',{name:'字体与版式'});
   act(()=>{frames.splice(0).forEach(cb=>cb(0));});
   expect(document.activeElement).toBe(aa);
   fireEvent.keyDown(aa,{key:'Escape'});expect(document.activeElement).toBe(reveal);
   openBar();expect(frames).toHaveLength(0);
 }finally{schedule.mockRestore();}
});

it.each(['click','selection'])('anchors an EPUB %s to the word, in outer viewport coordinates',async mode=>{
 const view=mount();await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
 const doc=fixture.instances[0].content.document,p=doc.querySelector('p')!;
 const word=doc.createRange();word.setStart(p.firstChild!,10);word.setEnd(p.firstChild!,13);
 Object.defineProperty(doc.defaultView!.Range.prototype,'getClientRects',{configurable:true,value:()=>[new DOMRect(46,123,55,21)]});
 doc.defaultView!.frameElement!.getBoundingClientRect=()=>new DOMRect(20,30,900,600);
 if(mode==='selection'){
   const sel=doc.getSelection()!;sel.removeAllRanges();sel.addRange(word);
   fireEvent.mouseUp(p,{clientX:94,clientY:135});
 }else{
   Object.defineProperty(doc,'caretRangeFromPoint',{configurable:true,value:()=>word});
   fireEvent.click(p,{clientX:74,clientY:132});
 }
 const panel=await screen.findByTestId('word-panel');
 expect(panel.getAttribute('data-context-offset')).toBe('10');
 expect(panel.getAttribute('data-word')).toBe('CAT');
 expect(panel.getAttribute('data-context-text')).toBe('CAT after CAT. Book paragraph with sufficient prose.');
 expect(JSON.parse(view.container.querySelector('[data-lookup-geometry]')!.getAttribute('data-lookup-geometry')!)).toEqual({left:66,top:153,right:121,bottom:174});
});

it('anchors an explicitly selected PDF word to its range even when the release is outside the word',async()=>{
 vi.stubGlobal('fetch',async(url:string)=>Response.json(url.endsWith('/text')?{pageCount:1,paragraphs:[{id:'words',orderIndex:0,pageNumber:1,text:'First sentence ends here.'}]}:{items:[],progress:null}));
 const view=render(createElement(ReaderLayout,{document:{id:'pdflookup',title:'PDF',fileType:'PDF',language:'en'},currentUser:{id:'user',email:'fixture@example.test'}}));
 await waitFor(()=>expect(view.container.querySelector('[data-pdf-selection-key]')).toBeTruthy());
 const el=view.container.querySelector('[data-pdf-selection-key]')!,txt=document.createTreeWalker(el,NodeFilter.SHOW_TEXT).nextNode()!;
 const r=document.createRange();r.setStart(txt,6);r.setEnd(txt,14);
 const sel=document.getSelection()!;sel.removeAllRanges();sel.addRange(r);
 const previous=Object.getOwnPropertyDescriptor(Range.prototype,'getClientRects');
 Object.defineProperty(Range.prototype,'getClientRects',{configurable:true,value:function(this:Range){return this.startOffset===6&&this.endOffset===14?[new DOMRect(32,138,70,18)]:[];}});
 try{
   fireEvent.click(el,{clientX:250,clientY:210});const panel=await screen.findByTestId('word-panel');
   expect(panel.getAttribute('data-context-offset')).toBe('6');
   expect(panel.getAttribute('data-context-text')).toBe('First sentence ends here.');
   expect(JSON.parse(view.container.querySelector('[data-lookup-geometry]')!.getAttribute('data-lookup-geometry')!)).toEqual({left:32,top:138,right:102,bottom:156});
 }finally{
   sel.removeAllRanges();
   if(previous)Object.defineProperty(Range.prototype,'getClientRects',previous);else Reflect.deleteProperty(Range.prototype,'getClientRects');
 }
});

it('deletes only the chosen bookmark from the contents drawer, without navigating; it stays gone after reopening the book',async()=>{
 const rows=[
  {id:'mark+2',kind:'bookmark',text:'二号',location:end,note:null,createdAt:'2026-12-01T12:00:02Z'},
  {id:'mark-1',kind:'bookmark',text:'一号',location:anchor,note:null,createdAt:'2026-12-01T12:00:01Z'}];
 const deleted:string[]=[];
 vi.stubGlobal('fetch',async(url:string,options?:RequestInit)=>{
  if(url.startsWith('/api/documents/book/reading?') && options?.method==='DELETE'){
   deleted.push(url);const id=new URL(url,'http://localhost').searchParams.get('entryId');
   const i=rows.findIndex(r=>r.id===id);if(i<0)return Response.json({error:'Entry not found'},{status:404});
   rows.splice(i,1);return Response.json({success:true});
  }
  return Response.json({items:rows,progress:{location:anchor,percentage:30}});
 });
 const open=async(view:ReturnType<typeof mount>)=>{
  await waitFor(()=>expect(view.container.querySelector('[data-reading-phase]')?.getAttribute('data-reading-phase')).toBe('ready'));
  openBar();fireEvent.click(screen.getByRole('button',{name:'打开目录与书签'}));
 };
 const view=mount();await open(view);const r=fixture.instances.at(-1)!;const display=vi.spyOn(r,'display');
 fireEvent.click(await screen.findByRole('button',{name:'删除书签：二号'}));
 fireEvent.click(screen.getByRole('button',{name:'取消'}));expect(deleted).toEqual([]);
 fireEvent.click(screen.getByRole('button',{name:'删除书签：二号'}));
 fireEvent.click(screen.getByRole('button',{name:'确认删除'}));
 await waitFor(()=>expect(screen.queryByRole('button',{name:'删除书签：二号'})).toBeNull());
 expect(deleted).toEqual(['/api/documents/book/reading?entryId=mark%2B2']);
 expect(display).not.toHaveBeenCalled();expect(screen.getByRole('button',{name:'删除书签：一号'})).toBeTruthy();
 view.unmount();const restored=mount();await open(restored);
 expect(await screen.findByRole('button',{name:'删除书签：一号'})).toBeTruthy();
 expect(screen.queryByRole('button',{name:'删除书签：二号'})).toBeNull();
});
