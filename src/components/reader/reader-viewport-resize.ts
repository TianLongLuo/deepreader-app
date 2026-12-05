import {NOTEBOOK_RESIZE_START,NOTEBOOK_RESIZE_COMMIT} from './notebook-resize-grip';

/** epub.js can report an incidental location after its parent changes size.
 * Capture the last confirmed source before the splitter starts moving; consume it once,
 * rather than triggering a second restore in the following ResizeObserver delivery. */
export function watchReaderViewport<T>({root,paper,readAnchor,onSize,reflow,
 measure=()=>[paper.clientWidth,paper.clientHeight],
 observe=(el,notify)=>{const ro=new ResizeObserver(notify);ro.observe(el);return ()=>ro.disconnect();}
}:{root:HTMLElement;paper:HTMLElement;readAnchor:()=>T|null;onSize:()=>void;reflow:(anchor:T|null)=>Promise<void>|void;
 measure?:()=>[number,number];observe?:(el:HTMLElement,notify:()=>void)=>()=>void}){
 let before:T|null=null, resizing=false, [width,height]=measure();onSize();
 // Native window resize and splitter keyboard autorepeat arrive in bursts. Doing
 // parallel native displays races epub.js's queue even if the JS promise is aborted.
 let timer:ReturnType<typeof setTimeout>|undefined,busy=false,disposed=false,pending:{at:T|null}|null=null;
 const schedule=()=>{clearTimeout(timer);timer=setTimeout(()=>{timer=undefined;void drain();},100);};
 const drain=async()=>{
  if(disposed||resizing||busy||!pending)return;
  const job=pending;pending=null;busy=true;
  try{await reflow(job.at);}finally{busy=false;if(!disposed&&pending&&!timer)schedule();}
 };
 const update=(explicit:boolean,anchor?:T|null)=>{
  const [w,h]=measure();if(w===width&&h===height)return;
  width=w;height=h;onSize();if(!w||!h)return;
  const at=anchor??readAnchor();
  if(!pending)pending={at};else pending.at??=at;
  // Opening/closing the notebook is a single ordinary layout change. Begin it
  // immediately: a delayed first restore would undo a new scroll after opening.
  if(!explicit&&!busy&&!timer)void drain();else schedule();
 };
 const start=()=>{resizing=true;before=readAnchor();clearTimeout(timer);timer=undefined;};
 const commit=()=>{const anchor=before;before=null;resizing=false;update(true,anchor);if(pending&&!timer)schedule();};
 root.addEventListener(NOTEBOOK_RESIZE_START,start);root.addEventListener(NOTEBOOK_RESIZE_COMMIT,commit);
 const off=observe(paper,()=>{if(!resizing)update(false);});
 return ()=>{disposed=true;clearTimeout(timer);pending=null;off();root.removeEventListener(NOTEBOOK_RESIZE_START,start);root.removeEventListener(NOTEBOOK_RESIZE_COMMIT,commit);};
}
