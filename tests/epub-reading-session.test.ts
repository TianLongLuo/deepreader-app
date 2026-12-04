// @vitest-environment jsdom
import {expect,it,vi} from 'vitest';
import {createEpubReadingSession} from '@/components/reader/epub-reading-session';
import {createReadingRestoreController} from '@/components/reader/reading-restore';
vi.mock('@/components/reader/epub-engine-adapter',()=>({reflowAtCanonicalAnchor:async(port:any,cfi:string)=>{await port.display(cfi);port.reportLocation();}}));
it('uses the requested chapter source anchor, not an intermediate neighboring relocation',async()=>{
 const a='epubcfi(/6/4!/4/2/1:0)',target='epubcfi(/6/6!/4/2/1:0)',events=new Map<string,(v:any)=>void>(),displayed:string[]=[];
 const emit=(cfi:string)=>events.get('relocated')?.({start:{cfi},end:{cfi}});
 const port:any={views:()=>[],manager:{settings:{}},geometry:()=>({buffer:1200}),display:async(t:string)=>{displayed.push(t);events.get('rendered')?.({});emit(t.startsWith('epubcfi(')?t:a);},reportLocation:()=>emit(displayed.at(-1)?.startsWith('epubcfi(')?displayed.at(-1)!:a),nextFrame:async()=>{}};
 const runtime:any={port,ready:async()=>{},on:(n:string,f:any)=>events.set(n,f),off:(n:string)=>events.delete(n),content:{register:()=>{},deregister:()=>{}},percentage:()=>60,anchorForTarget:()=>target};
 const restore=createReadingRestoreController(),session=createEpubReadingSession({runtime,restore,onPhase:()=>{},onProgress:()=>{},onContents:()=>()=>{},onScroll:()=>{}});
 await session.restoreTo({location:'c3.xhtml',percentage:0},'initial');expect(displayed).toEqual(['c3.xhtml',target]);expect(restore.lastConfirmed()?.location).toBe(target);session.dispose();
});
it('resolves a loaded requested source without waiting for a blank intermediate viewport relocation',async()=>{
 const target='epubcfi(/6/4!/4/2/1:0)',events=new Map<string,(v:any)=>void>(),displayed:string[]=[];
 const emit=()=>events.get('relocated')?.({start:{cfi:target},end:{cfi:target}});
 const port:any={views:()=>[],manager:{settings:{}},geometry:()=>({buffer:1200}),display:async(t:string)=>{displayed.push(t);events.get('rendered')?.({});if(t.startsWith('epubcfi('))emit();},reportLocation:()=>{if(displayed.at(-1)?.startsWith('epubcfi('))emit();},nextFrame:()=>new Promise(r=>setTimeout(r,1))};
 const runtime:any={port,ready:async()=>{},on:(n:string,f:any)=>events.set(n,f),off:(n:string)=>events.delete(n),content:{register:()=>{},deregister:()=>{}},percentage:()=>30,anchorForTarget:()=>target};
 const restore=createReadingRestoreController(),session=createEpubReadingSession({runtime,restore,onPhase:()=>{},onProgress:()=>{},onContents:()=>()=>{},onScroll:()=>{}});
 await session.restoreTo({location:'c2.xhtml',percentage:0},'initial');expect(displayed).toEqual(['c2.xhtml',target]);expect(restore.lastConfirmed()?.location).toBe(target);session.dispose();
},7000);
it('rebinds newly loaded lifetimes before readiness and confirms no intermediate progress',async()=>{
 const events=new Map<string,(v:any)=>void>();let hook:(c:any)=>any=()=>{};let release!:()=>void;
 const gate=new Promise<void>(r=>release=r),progress=vi.fn(),rebind=vi.fn(async()=>{await gate;});
 const iframe=document.createElement('iframe');document.body.append(iframe);const doc=iframe.contentDocument!;doc.body.innerHTML='<p>CAT returned</p>';
 const port:any={views:()=>[{document:doc,layout:{format:async()=>{}},contents:{resizeCheck:()=>{}},expand:()=>{}}],manager:{settings:{}},geometry:()=>({buffer:1200}),reportLocation:()=>{},nextFrame:async()=>{}};
 const runtime:any={port,ready:async()=>{},on:(n:string,f:any)=>events.set(n,f),off:(n:string)=>events.delete(n),content:{register:(f:any)=>hook=f,deregister:()=>{}},percentage:()=>40};
 const restore=createReadingRestoreController(),cfi='epubcfi(/6/2!/4/2/1:0)',gen=restore.begin({location:cfi,percentage:40},'initial');for(const p of ['displayed','projection-rebound','geometry-stable','rendered'] as const)restore.mark(gen,p);restore.relocated(gen,{start:cfi,end:cfi},()=>true);
 const session=createEpubReadingSession({runtime,restore,onPhase:()=>{},onProgress:progress,onContents:()=>()=>{},onScroll:()=>{}});session.setRebind(rebind);session.setProjectionEnabled(true);
 const loading=hook({document:doc,window:iframe.contentWindow,cfiFromRange:()=>cfi,addStylesheetCss:()=>{}});
 expect(rebind).toHaveBeenCalledTimes(1);expect(session.phase()).toBe('restoring');events.get('relocated')?.({start:{cfi},end:{cfi}});expect(progress).not.toHaveBeenCalled();release();await loading;expect(session.phase()).toBe('ready');session.dispose();iframe.remove();
});

function restoreFixture(options:{initialReport?:boolean;finalReport?:boolean;ready?:()=>Promise<unknown>;displayDelay?:number;percentage?:(cfi:string)=>number;isAnchorVisible?:(cfi:string)=>boolean}={}){
 const anchor={location:'epubcfi(/6/2!/4/2/1:12)',percentage:42};
 const start='epubcfi(/6/2!/4/2/1:0)',end='epubcfi(/6/2!/4/2/1:30)';
 const events=new Map<string,(value:unknown)=>void>();let displays=0;
 const emit=(startCfi=start,endCfi=end)=>events.get('relocated')?.({start:{cfi:startCfi},end:{cfi:endCfi}});
 const port:any={views:()=>[],manager:{settings:{}},geometry:()=>({buffer:1200}),display:async()=>{
  if(++displays===1){if(options.displayDelay)await new Promise(resolve=>setTimeout(resolve,options.displayDelay));events.get('rendered')?.({});if(options.initialReport)emit();}
 },reportLocation:()=>{if(options.finalReport)emit();},nextFrame:()=>new Promise(resolve=>setTimeout(resolve,16))};
 const runtime:any={port,ready:options.ready??(async()=>{}),on:(n:string,f:(value:unknown)=>void)=>events.set(n,f),off:(n:string)=>events.delete(n),content:{register:()=>{},deregister:()=>{}},percentage:options.percentage??(()=>40),isAnchorVisible:options.isAnchorVisible};
 const restore=createReadingRestoreController(),onProgress=vi.fn(),session=createEpubReadingSession({runtime,restore,onPhase:()=>{},onProgress,onContents:()=>()=>{},onScroll:()=>{}});
 return {anchor,restore,session,onProgress,emit};
}

it('does not use a pre-reflow relocation as the final visibility proof',async()=>{
 vi.useFakeTimers();
 const {anchor,restore,session}=restoreFixture({initialReport:true}),previous={location:'epubcfi(/6/2!/4/2/1:6)',percentage:33};
 try{
  restore.seedConfirmed(previous);
  const operation=session.restoreTo(anchor,'flow').then(()=>null,error=>error);
  await vi.advanceTimersByTimeAsync(5100);
  expect(await operation).toMatchObject({name:'EpubRestoreTimeoutError',stage:'viewport-proof'});
  expect(restore.lastConfirmed()).toEqual(previous);
 }finally{session.dispose();vi.useRealTimers();}
});

it('does not replace the exact restored position with a duplicate mapped viewport start',async()=>{
 const {anchor,restore,session,onProgress,emit}=restoreFixture({finalReport:true});
 try{
  await session.restoreTo(anchor,'flow');
  emit(); // epub.js may publish the same report again on the next frame.
  expect(restore.lastConfirmed()).toEqual(anchor);
  expect(onProgress).toHaveBeenCalledExactlyOnceWith(anchor,true);
  const next='epubcfi(/6/2!/4/2/1:40)';
  emit(next,'epubcfi(/6/2!/4/2/1:60)');
  expect(restore.lastConfirmed()?.location).toBe(next);
 }finally{session.dispose();}
});

it('proves an exact, visible post-reflow anchor that native text mapping omits',async()=>{
 vi.useFakeTimers();
 const witness=vi.fn(()=>true);
 const {anchor,restore,session}=restoreFixture({isAnchorVisible:witness});
 try{
  const operation=session.restoreTo(anchor,'initial').then(()=>null,error=>error);
  await vi.advanceTimersByTimeAsync(5100);
  expect(await operation).toBeNull();
  expect(witness).toHaveBeenCalledWith(anchor.location);
  expect(restore.lastConfirmed()).toEqual(anchor);
 }finally{session.dispose();vi.useRealTimers();}
});

it('loads the saved chapter before validating its exact offset, without writing the chapter start',async()=>{
 const saved={location:'epubcfi(/6/4!/4/2/1:99999)',percentage:50};
 const events=new Map<string,(value:unknown)=>void>();const display=vi.fn(async()=>{events.get('rendered')?.({});});
 const isAnchorValid=vi.fn(()=>false);
 const runtime:any={port:{display,manager:{settings:{}},views:()=>[],geometry:()=>({buffer:1200}),reportLocation:()=>{},nextFrame:()=>new Promise(resolve=>setTimeout(resolve,16))},
  ready:async()=>{},on:(name:string,fn:(value:unknown)=>void)=>events.set(name,fn),off:(name:string)=>events.delete(name),content:{register:()=>{},deregister:()=>{}},
  percentage:()=>0,displayTargetForAnchor:()=> '1',isAnchorValid};
 const restore=createReadingRestoreController(),onProgress=vi.fn(),session=createEpubReadingSession({runtime,restore,onPhase:()=>{},onProgress,onContents:()=>()=>{},onScroll:()=>{}});
 vi.useFakeTimers();
 try{
  restore.seedConfirmed(saved);
  const operation=session.restoreTo(saved,'initial').then(()=>null,error=>error);
  await vi.advanceTimersByTimeAsync(5100);
  expect(await operation).toMatchObject({name:'InvalidEpubAnchorError'});
  expect(display).toHaveBeenCalledExactlyOnceWith('1');
  expect(isAnchorValid).toHaveBeenCalledExactlyOnceWith(saved.location);
  expect(onProgress).not.toHaveBeenCalled();
  expect(restore.lastConfirmed()).toEqual(saved);
 }finally{session.dispose();vi.useRealTimers();}
});

it('bounds startup separately, without a stale startup timer aborting a later display',async()=>{
 vi.useFakeTimers();
 const stalled=restoreFixture({ready:()=>new Promise(()=>{})});
 const slow=restoreFixture({ready:()=>new Promise(resolve=>setTimeout(resolve,4000)),displayDelay:4000,finalReport:true});
 try{
  const waiting=stalled.session.restoreTo(stalled.anchor,'initial').then(()=>null,error=>error);
  const recovering=slow.session.restoreTo(slow.anchor,'initial').then(()=>null,error=>error);
  await vi.advanceTimersByTimeAsync(8100);
  expect(await waiting).toMatchObject({name:'EpubRestoreTimeoutError',stage:'engine-ready'});
  expect(await recovering).toBeNull();
  expect(slow.restore.lastConfirmed()).toEqual(slow.anchor);
 }finally{stalled.session.dispose();slow.session.dispose();vi.useRealTimers();}
});

it('does not dispatch an exact native display before its matching chapter can be validated',async()=>{
 vi.useFakeTimers();
 const saved={location:'epubcfi(/6/4!/4/2/1:22)',percentage:50};
 const events=new Map<string,(value:unknown)=>void>();const order:string[]=[];
 const display=vi.fn(async(cfi:string)=>{order.push(cfi);events.get('rendered')?.({});});
 const port={display,manager:{settings:{}},views:()=>[],geometry:()=>({buffer:1200}),reportLocation:()=>{},nextFrame:()=>new Promise<void>(resolve=>setTimeout(resolve,16))};
 const isAnchorValid=vi.fn<()=>boolean|null>().mockImplementationOnce(()=>null).mockImplementationOnce(()=>null).mockImplementation(()=>{order.push('validated');return true;});
 const runtime:any={port,ready:async()=>{},on:(name:string,fn:(value:unknown)=>void)=>events.set(name,fn),off:(name:string)=>events.delete(name),content:{register:()=>{},deregister:()=>{}},
  percentage:()=>0,displayTargetForAnchor:()=> '1',isAnchorValid,isAnchorVisible:()=>true};
 const restore=createReadingRestoreController(),session=createEpubReadingSession({runtime,restore,onPhase:()=>{},onProgress:()=>{},onContents:()=>()=>{},onScroll:()=>{}});
 try{
  const operation=session.restoreTo(saved,'flow');
  await vi.advanceTimersByTimeAsync(100);await operation;
  expect(order).toEqual(['1','validated',saved.location]);
  expect(restore.lastConfirmed()).toEqual(saved);
 }finally{session.dispose();vi.useRealTimers();}
});

it('recalculates percentage for a new exact jump but keeps the same saved anchor on reflow',async()=>{
 const percentage=vi.fn(()=>61);
 const {anchor,restore,session,onProgress}=restoreFixture({finalReport:true,percentage});
 const previous={location:'epubcfi(/6/2!/4/2/1:0)',percentage:0};
 try{
  restore.seedConfirmed(previous);
  await session.restoreTo({...anchor,percentage:previous.percentage},'initial');
  const exact={...anchor,percentage:61};
  expect(restore.lastConfirmed()).toEqual(exact);
  expect(onProgress).toHaveBeenLastCalledWith(exact,true);
  expect(percentage).toHaveBeenCalledExactlyOnceWith(exact.location);
  percentage.mockReturnValue(5);
  await session.restoreTo(exact,'flow');
  expect(restore.lastConfirmed()).toEqual(exact);
  expect(percentage).toHaveBeenCalledTimes(1);
 }finally{session.dispose();}
});

it('retains the supplied percentage if the exact destination is not yet indexed',async()=>{
 const {anchor,restore,session}=restoreFixture({finalReport:true,percentage:()=>NaN});
 try{
  restore.seedConfirmed({location:'epubcfi(/6/2!/4/2/1:0)',percentage:0});
  await session.restoreTo(anchor,'initial');
  expect(restore.lastConfirmed()).toEqual(anchor);
 }finally{session.dispose();}
});
