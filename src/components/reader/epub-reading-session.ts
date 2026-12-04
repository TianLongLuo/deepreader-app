import {EpubCFI} from 'epubjs';
import {createCanonicalCfiScope} from './scoped-cfi-adapter';
import {createTextProjection,type TextProjection} from './text-projection';
import {registerOriginalText} from './original-text';
import {formatLoadedEpubView,reflowAtCanonicalAnchor,type EpubReflowPort} from './epub-engine-adapter';
import type {createReadingRestoreController,RestoreReason} from './reading-restore';
import type {ReadingProgressSnapshot} from './progress-sync';
export type SessionContents={document:Document;window:Window;cfiFromRange:(range:Range)=>string;cfiFromNode:(node:Node)=>string;addStylesheetCss:(css:string,key:string)=>void};
export type SessionRuntime={port:EpubReflowPort;ready():Promise<unknown>;on(name:string,fn:(value:unknown)=>void):void;off(name:string,fn:(value:unknown)=>void):void;
 content:{register(fn:(contents:SessionContents)=>void|Promise<void>):void;deregister(fn:(contents:SessionContents)=>void|Promise<void>):void};percentage(cfi:string):number;anchorForTarget?:(target:string)=>string|null;
 displayTargetForAnchor?:(cfi:string)=>string;isAnchorValid?:(cfi:string)=>boolean|null;isAnchorVisible?:(cfi:string)=>boolean};
export class InvalidEpubAnchorError extends Error {
 constructor(message='EPUB source anchor is no longer valid'){super(message);this.name='InvalidEpubAnchorError';}
}
type EpubRestoreStage='engine-ready'|'display'|'source-anchor'|'viewport-proof';
export class EpubRestoreTimeoutError extends Error {
 constructor(readonly stage:EpubRestoreStage){super('EPUB restore timed out');this.name='EpubRestoreTimeoutError';}
}
const containsAnchor=(range:{start:string;end:string},anchor:string)=>{
 try{const cfi=new EpubCFI();return cfi.compare(range.start,anchor)<=0&&cfi.compare(anchor,range.end)<=0;}catch{return false;}
};
/** Only source-safe transactions may confirm progress; every owned event is detached on rebuild. */
export function createEpubReadingSession(input:{runtime:SessionRuntime;restore:ReturnType<typeof createReadingRestoreController>;onPhase:()=>void;onProgress:(snapshot:ReadingProgressSnapshot,restored?:true)=>void;onContents:(contents:SessionContents)=>()=>void;onScroll:()=>void}){
 const {runtime,restore}=input,scope=createCanonicalCfiScope(EpubCFI),cleanup:Array<()=>void>=[],contents=new Map<Document,{contents:SessionContents;off:()=>void}>(),projections=new Map<Document,{projection:TextProjection;off:()=>void}>();
 let disposed=false,transaction:AbortController|null=null,gen=restore.generation(),rendered=false,lastRange:{start:string;end:string}|null=null,locationVersion=0,projectionEnabled=false,scroller:HTMLElement|undefined;
 let rebinding=0;const lifetime=new AbortController();
 let rebind:((signal:AbortSignal)=>Promise<void>)|undefined;
 const active=()=>!disposed;
 function listen(name:string,fn:(value:unknown)=>void){runtime.on(name,fn);cleanup.push(()=>runtime.off(name,fn));}
 function prune(){const loaded=new Set(runtime.port.views().map(v=>v.document));for(const [doc,entry] of contents){const frame=entry.contents.window.frameElement;if(!loaded.has(doc)||!frame?.isConnected){entry.off();contents.delete(doc);const p=projections.get(doc);p?.off();projections.delete(doc);}}}
 function ensureProjection(content:SessionContents){
  const old=projections.get(content.document);if(old)return old.projection;
  const projection=createTextProjection(content.document.documentElement,{layout:'stable'}),offOriginal=registerOriginalText(projection),offCfi=scope.register(projection);
  projections.set(content.document,{projection,off:()=>{offCfi();offOriginal();projection.dispose();}});return projection;
 }
 const onContent=async(content:SessionContents)=>{
  if(!active())return;const doc=content.document;if(contents.has(doc))return;
  if(projectionEnabled)ensureProjection(content);
  contents.set(doc,{contents:content,off:input.onContents(content)});
  if(projectionEnabled&&rebind){
   rebinding++;input.onPhase();const before=projections.get(doc)?.projection.epoch;
   try{
    await rebind(lifetime.signal);lifetime.signal.throwIfAborted();
    // Ordinary native navigation does not enter restoreTo. Reapply before the
    // content hook resolves/rendered emits, then correct this new view's size.
    if(projections.get(doc)?.projection.epoch!==before){
     const view=runtime.port.views().find(v=>v.document===doc);
     if(view){await formatLoadedEpubView(view,lifetime.signal);await runtime.port.nextFrame();}
    }
   }catch(error){if(active()){restore.fail(gen,error);input.onPhase();}}
   finally{rebinding--;if(active())input.onPhase();}
  }
  if(!active())return;
  const container=runtime.port.manager.container;
  if(container&&container!==scroller){scroller=container;const scroll=()=>{if(active()){input.onScroll();prune();}};container.addEventListener('scroll',scroll,{passive:true});cleanup.push(()=>container.removeEventListener('scroll',scroll));}
 };
 runtime.content.register(onContent);cleanup.push(()=>runtime.content.deregister(onContent));
 listen('rendered',()=>{if(active()){rendered=true;restore.mark(gen,'rendered');input.onPhase();}});
 listen('displayerror',error=>{if(active()&&transaction){transaction.abort(error instanceof Error?error:new Error('EPUB display failed'));}});
 listen('relocated',value=>{
  if(!active())return;const event=value as {start?:{cfi?:string;percentage?:number};end?:{cfi?:string}};
  if(!event.start?.cfi||!event.end?.cfi)return;
  const duplicate=lastRange?.start===event.start.cfi&&lastRange.end===event.end.cfi;
  lastRange={start:event.start.cfi,end:event.end.cfi};locationVersion++;
  // Reports during display/reflow (including the report proving restoration) are
  // viewport observations, not a new user progress point.
  if(!transaction&&!duplicate&&rebinding===0){
   const percentage=runtime.percentage(event.start.cfi),snapshot={location:event.start.cfi,percentage:Number.isFinite(percentage)?Math.max(0,Math.min(100,percentage)):Math.max(0,Math.min(100,(event.start.percentage??0)*100))};
   if(restore.confirmProgress(gen,snapshot))input.onProgress(snapshot);
  }
  const geometry=runtime.port.geometry();if(geometry)runtime.port.manager.settings.offset=geometry.buffer;
  input.onPhase();
 });
 function wait<T>(operation:PromiseLike<T>|T,signal:AbortSignal):Promise<T>{return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(signal.reason);return;}const cancel=()=>reject(signal.reason);signal.addEventListener('abort',cancel,{once:true});
  Promise.resolve(operation).then(resolve,reject).finally(()=>signal.removeEventListener('abort',cancel));
 });}
 async function bounded<T>(owner:AbortController,stage:EpubRestoreStage,run:()=>Promise<T>):Promise<T>{
  owner.signal.throwIfAborted();const timer=setTimeout(()=>owner.abort(new EpubRestoreTimeoutError(stage)),5000);
  try{return await wait(run(),owner.signal);}finally{clearTimeout(timer);}
 }
 async function until(test:()=>boolean,signal:AbortSignal){while(!test()){await wait(runtime.port.nextFrame(),signal);}}
 async function requestLocation(signal:AbortSignal){await wait(runtime.port.reportLocation(),signal);}
 return {
  port:runtime.port,
  phase:()=>rebinding>0?'restoring':restore.phase(),
  contents:()=>[...contents.values()].map(c=>c.contents),
  projections:()=>[...projections.values()].map(p=>p.projection),
  projection: (doc:Document)=>projections.get(doc)?.projection,
  cfiCounts:()=>scope.diagnostics(),
  range:()=>lastRange?{...lastRange}:null,
  setRebind(callback:typeof rebind){rebind=callback;},
  setProjectionEnabled(enabled:boolean){projectionEnabled=enabled;if(enabled){for(const entry of contents.values())ensureProjection(entry.contents);}else{for(const entry of projections.values())entry.off();projections.clear();}},
  async restoreTo(snapshot:ReadingProgressSnapshot,reason:RestoreReason){
   if(!active())return;transaction?.abort();const current=new AbortController();transaction=current;
   const priorLocation=restore.lastConfirmed()?.location;
   gen=restore.begin(snapshot,reason);input.onPhase();const signal=current.signal;
   try{
    await bounded(current,'engine-ready',()=>runtime.ready());
    const version=locationVersion,isCfi=snapshot.location.startsWith('epubcfi(');
    // Load the chapter without resolving the saved node/offset inside epub.js.
    // An out-of-date offset can throw inside its native display queue.
    const target=isCfi&&runtime.displayTargetForAnchor?runtime.displayTargetForAnchor(snapshot.location):snapshot.location;
    await bounded(current,'display',()=>runtime.port.display(target));
    if(!isCfi){
     const requested=runtime.anchorForTarget?.(snapshot.location);
     if(runtime.anchorForTarget&&!requested)throw new Error('Requested EPUB source anchor is not loaded');
     if(!runtime.anchorForTarget&&locationVersion===version){
      await bounded(current,'source-anchor',async()=>{await requestLocation(signal);await until(()=>locationVersion>version,signal);});
     }
     const anchor=requested??lastRange?.start;
     if(!anchor)throw new Error('EPUB did not report a source anchor');
     const percentage=runtime.percentage(anchor);
     snapshot={location:anchor,percentage:Number.isFinite(percentage)?Math.max(0,Math.min(100,percentage)):snapshot.percentage};
     gen=restore.begin(snapshot,reason);
    }
    const validate=runtime.isAnchorValid;
    if(validate){
     let valid=validate(snapshot.location);
     if(valid===null)await bounded(current,'source-anchor',()=>until(()=>(valid=validate(snapshot.location))!==null,signal));
     if(!valid)throw new InvalidEpubAnchorError();
    }
    restore.mark(gen,'displayed');
    await wait(rebind?.(signal),signal);restore.mark(gen,'projection-rebound');
    await reflowAtCanonicalAnchor(runtime.port,snapshot.location,signal);prune();
    signal.throwIfAborted();restore.mark(gen,'geometry-stable');if(rendered)restore.mark(gen,'rendered');
    // Only the settled viewport can prove containment. Text mapping cannot
    // describe an image-only page or every visible caret/boundary.
    if(runtime.isAnchorVisible?.(snapshot.location))restore.proveAnchorVisible(gen,snapshot.location);
    if(restore.phase()!=='ready'){
     const settledVersion=locationVersion;
     await bounded(current,'viewport-proof',async()=>{
      await requestLocation(signal);
      await until(()=>{
       if(restore.phase()==='error')throw new Error('EPUB failed to finish rendering');
       if(locationVersion>settledVersion&&lastRange)restore.relocated(gen,lastRange,containsAnchor);
       return restore.phase()==='ready';
      },signal);
     });
    }
    signal.throwIfAborted();
    let confirmed=restore.lastConfirmed();
    // A jump often carries the old UI percentage until the exact destination
    // is proved. Recalculate for that destination, not the viewport's start.
    if(isCfi&&confirmed&&priorLocation&&priorLocation!==confirmed.location){
     const percentage=runtime.percentage(confirmed.location);
     if(Number.isFinite(percentage)){
      const updated={...confirmed,percentage:Math.max(0,Math.min(100,percentage))};
      if(restore.confirmProgress(gen,updated))confirmed=updated;
     }
    }
    if(confirmed)input.onProgress(confirmed,true);input.onPhase();
   }catch(error){
    if(active()&&transaction===current){
     const failure=signal.aborted?signal.reason:error;
     if(!signal.aborted||failure?.name!=='AbortError'){restore.fail(gen,failure);input.onPhase();throw failure;}
    }
   }finally{if(transaction===current)transaction=null;}
  },
  dispose(){if(disposed)return;disposed=true;lifetime.abort();transaction?.abort();for(const off of cleanup.splice(0))off();for(const entry of contents.values())entry.off();contents.clear();for(const entry of projections.values())entry.off();projections.clear();scope.dispose();runtime.port.dispose?.();},
 };
}
