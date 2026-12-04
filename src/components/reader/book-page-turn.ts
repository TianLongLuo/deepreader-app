import {projectAdjacentPage} from './book-page-preview';

/** Visual only. The EPUB session remains the sole owner of navigation and progress. */
export type PageTurnStyle='curl'|'fade'|'none';
type Direction=-1|1;
type Options={surface:()=>HTMLElement|null;enabled:()=>boolean;style:()=>PageTurnStyle;onTurn:(direction:Direction)=>unknown};
type Press={owner:Document|HTMLElement;id:number;x:number;y:number;at:number;width:number;dir?:Direction};
const clamp=(n:number,lo=0,hi=1)=>Math.min(hi,Math.max(lo,n));
const lockedDistance=12;
const blockedTarget='a,button,input,textarea,select,[role="button"],[contenteditable]:not([contenteditable="false"]),[data-reader-flip-control]';

function paperColor(surface:HTMLElement):string{
  const win=surface.ownerDocument.defaultView;
  // Resolve the reading theme, not the OS theme. This also supports sepia paper.
  let node=surface.firstElementChild?.firstElementChild??surface;
  while(node&&win){
    const color=win.getComputedStyle(node).backgroundColor;
    if(color&&color!=='transparent'&&color!=='rgba(0, 0, 0, 0)')return color;
    if(!node.parentElement)break;
    node=node.parentElement;
  }
  return 'Canvas';
}

function createLeaf(surface:HTMLElement,dir:Direction,style:'curl'|'fade',originY:number){
  const host=surface.parentElement!;
  const doc=surface.ownerDocument;
  const originals={
    transform:surface.style.transform,transformOrigin:surface.style.transformOrigin,
    clipPath:surface.style.clipPath,opacity:surface.style.opacity,
  };
  const restore=()=>{Object.assign(surface.style,originals);};
  const layer=doc.createElement('div'),fold=doc.createElement('div'),shadow=doc.createElement('div');
  layer.dataset.bookPageTurn=style;layer.setAttribute('aria-hidden','true');layer.inert=true;
  Object.assign(layer.style,{position:'absolute',inset:'0',zIndex:'1',overflow:'hidden',pointerEvents:'none',contain:'strict'});
  const width=surface.clientWidth||surface.getBoundingClientRect().width||1,height=surface.clientHeight||700;
  let preview:HTMLElement|null=null;
  if(style==='curl'){
    // Native ranges are an enhancement only. Older WebViews or unavailable geometry
    // must still get the same functional paper turn, without a partial neighbour.
    try{preview=projectAdjacentPage(surface,dir);}catch(error){if(!(error instanceof DOMException))throw error;}
    if(preview)host.insertBefore(preview,surface);
    const paper=paperColor(surface);
    // A changing asymmetrical crease, bowed illuminated back, and soft cast shadow.
    // The *actual* typeset page tilts underneath; no iframe clone or book text snapshot.
    const angle=dir===1?'90deg':'270deg';
    Object.assign(fold.style,{position:'absolute',top:'-12%',height:'124%',left:0,width:`${width}px`,transformOrigin:'0 50%',
      backgroundColor:paper,backgroundImage:`linear-gradient(${angle},rgba(0,0,0,.30),rgba(0,0,0,.08) 13%,rgba(255,255,255,.16) 34%,rgba(255,255,255,.30) 60%,rgba(0,0,0,.07) 92%,rgba(0,0,0,.17))`});
    Object.assign(shadow.style,{position:'absolute',top:'-12%',height:'124%',left:0,width:`${width}px`,transformOrigin:'0 50%',
      backgroundImage:`linear-gradient(${angle},rgba(0,0,0,.26),transparent 100%)`});
    layer.append(shadow,fold);
  }
  host.append(layer);
  let incoming=false;
  const bottom=originY>=.5;
  function paint(p:number){
    const arc=Math.sin(Math.PI*p);
    if(style==='fade'){
      surface.style.opacity=String(incoming?clamp(.42+(p-.45)/.55*.58):1-.58*clamp(p/.45));
      return;
    }
    const soft=Math.max(0,arc);
    const pos=dir===1?1-p:p;
    const bend=soft*.085*(bottom?1:-1)*dir;
    const top=clamp(pos+bend),base=clamp(pos-bend);
    const front=dir===1?`polygon(0 0,${top*100}% 0,${base*100}% 100%,0 100%)`:`polygon(${top*100}% 0,100% 0,100% 100%,${base*100}% 100%)`;
    if(!incoming){
      surface.style.clipPath=front;
      surface.style.transformOrigin=dir===1?'0 50%':'100% 50%';
      surface.style.transform=`perspective(${Math.round(width*2)}px) rotateY(${dir*soft*7}deg) translateX(${-dir*soft*3}px)`;
    }
    const w=width*(.025+.155*soft)*soft;
    const crease=pos*width;
    const slant=(top-base)*width/height;
    const orient=(element:HTMLElement,x:number,scale:number)=>{
      element.style.transform=`matrix(${scale},0,${-slant},1,${x},0)`;
    };
    orient(fold,dir===1?crease-w:crease,w/width);
    const shadeWidth=w*.8;
    orient(shadow,dir===1?crease:crease-shadeWidth,shadeWidth/width);
    shadow.style.opacity=String(soft);
  }
  return {paint,showIncoming(){restore();preview?.remove();incoming=true;},dispose(){restore();preview?.remove();layer.remove();}};
}

export function createBookPageTurn(options:Options){
  let leaf:ReturnType<typeof createLeaf>|null=null;
  let schedule:ReturnType<typeof setTimeout>|null=null,epoch=0,active=false,destroyed=false;
  let press:Press|null=null,clickHost:object|null=null,clickUntil=0;
  let visualProgress=0,pendingTurn:Direction|null=null;
  const bindings=new Set<()=>void>();
  const isEnabled=()=>!destroyed&&options.enabled();
  const reduced=()=>typeof window!=='undefined'&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function clearMotion(){
    epoch++;if(schedule!==null)clearTimeout(schedule);schedule=null;leaf?.dispose();leaf=null;visualProgress=0;pendingTurn=null;active=false;
  }
  function cancel(){press=null;clearMotion();}
  function begin(dir:Direction,y=.8){
    clearMotion();active=true;
    const surface=options.surface(),mode=options.style();
    if(surface?.parentElement&&mode!=='none'&&!reduced()){
      leaf=createLeaf(surface,dir,mode,y);leaf.paint(0);
    }
  }
  // One timer chain per turn; no React render, reader geometry change, capture, or layout read per frame.
  function tween(to:number,ms:number,end:()=>void){
    const start=Date.now(),from=visualProgress,token=epoch;
    const frame=()=>{
      if(token!==epoch)return;
      if(!isEnabled()){cancel();return;}
      const t=clamp((Date.now()-start)/ms),ease=1-Math.pow(1-t,2.4);
      visualProgress=from+(to-from)*ease;leaf?.paint(visualProgress);
      if(t>=1){schedule=null;end();}
      else schedule=setTimeout(frame,Math.min(16,Math.max(1,ms-(Date.now()-start))));
    };
    frame();
  }
  function commit(dir:Direction){
    if(!isEnabled()){cancel();return;}
    const layer=leaf;pendingTurn=null;
    // Never run rendition.next/prev on transformed source geometry. The incoming curl
    // touches only the decorative fold; restoration, study anchoring and CFI stay native.
    layer?.showIncoming();
    try{options.onTurn(dir);}finally{
      if(layer&&layer===leaf&&!reduced())tween(1,options.style()==='fade'?95:150,clearMotion);else clearMotion();
    }
  }
  function finish(dir:Direction){
    pendingTurn=dir;
    if(!leaf||reduced()){commit(dir);return;}
    // A tap gets one short lift. Drag already has lift, so navigate on release.
    if(visualProgress>=.12){commit(dir);return;}
    tween(.45,options.style()==='fade'?65:88,()=>commit(dir));
  }
  function turn(dir:Direction){
    if(!isEnabled())return;
    // Rapid key repeats and edge taps retain every requested turn. Finish the outstanding
    // turn exactly once, drop only its decoration, and do not add another animation delay.
    if(active){
      if(press?.dir)return;
      const due=pendingTurn;clearMotion();if(due!==null)options.onTurn(due);
      if(isEnabled())options.onTurn(dir);return;
    }
    begin(dir);finish(dir);
  }
  function bindTarget(doc:Document,host:Document|HTMLElement,edges:boolean):()=>void{
    if(destroyed)return ()=>{};
    const root=doc.documentElement;
    const sheet=doc.createElement('style');
    sheet.textContent=edges?'[data-reader-page-edge]{touch-action:pan-y pinch-zoom}':'html[data-reader-flow="paginated"],html[data-reader-flow="paginated"] body{touch-action:pan-y pinch-zoom}';
    doc.head?.append(sheet);
    const selected=()=>{const s=doc.defaultView?.getSelection();return Boolean(s?.rangeCount&&!s.isCollapsed);};
    const down=(e:PointerEvent)=>{
      if(!isEnabled())return;
      if(!e.isPrimary){cancel();return;}
      const hit=e.target as Element|null;
      if(!hit?.closest||e.button!==0||e.altKey||e.metaKey||e.shiftKey||e.ctrlKey||selected())return;
      if(edges?!hit.closest('[data-reader-page-edge]'):(e.pointerType!=='touch'&&e.pointerType!=='pen')||Boolean(hit.closest(blockedTarget)))return;
      clickHost=null;
      if(press||pendingTurn!==null)return;
      if(active)clearMotion();
      press={owner:host,id:e.pointerId,x:e.screenX,y:e.screenY,at:Date.now(),width:Math.max(100,options.surface()?.clientWidth||doc.defaultView?.innerWidth||400)};
      if(edges){try{hit.setPointerCapture(e.pointerId);}catch{}}
    };
    const move=(e:PointerEvent)=>{
      const p=press;if(!p||p.owner!==host||e.pointerId!==p.id)return;
      if(!isEnabled()||selected()){cancel();return;}
      const dx=e.screenX-p.x,dy=e.screenY-p.y;
      if(!p.dir){
        if(Math.abs(dy)>lockedDistance&&Math.abs(dy)>Math.abs(dx)||Date.now()-p.at>420){cancel();return;}
        if(Math.abs(dx)<lockedDistance||Math.abs(dx)<Math.abs(dy)*1.55)return;
        p.dir=dx<0?1:-1;
        const h=options.surface()?.clientHeight||700;
        begin(p.dir,clamp(e.clientY/h));clickHost=host;clickUntil=Date.now()+800;
      }
      if(e.cancelable)e.preventDefault();
      visualProgress=clamp(-dx*p.dir/p.width,0,.9);
      leaf?.paint(visualProgress);
    };
    const up=(e:PointerEvent)=>{
      const p=press;if(!p||p.owner!==host||p.id!==e.pointerId)return;press=null;
      if(!p.dir)return;
      clickHost=host;clickUntil=Date.now()+550;
      const travel=(p.x-e.screenX)*p.dir,elapsed=Math.max(1,Date.now()-p.at);
      const swipe=travel>=Math.min(p.width*.24,110)||travel>=32&&travel/elapsed>=.32;
      if(swipe&&isEnabled()&&!selected())finish(p.dir);
      else if(leaf&&isEnabled())tween(0,125,clearMotion);else clearMotion();
    };
    const click=(e:MouseEvent)=>{if(clickHost===host&&e.detail>0&&Date.now()<=clickUntil){clickHost=null;e.preventDefault();e.stopImmediatePropagation();}};
    const interrupted=()=>{if(press)cancel();};
    const events:{[key:string]:EventListener}={pointerdown:down as EventListener,pointermove:move as EventListener,pointerup:up as EventListener,pointercancel:interrupted,contextmenu:interrupted,click:click as EventListener};
    for(const [name,listener] of Object.entries(events))host.addEventListener(name,listener,{capture:true,passive:false});
    const off=()=>{if(press?.owner===host)cancel();sheet.remove();for(const [name,listener] of Object.entries(events))host.removeEventListener(name,listener,true);bindings.delete(off);};
    bindings.add(off);return off;
  }
  // The reader controller may be constructed during SSR or in React StrictMode render:
  // attach global interruption listeners lazily, and remove them with the final binding.
  let globalOff:(()=>void)|null=null;
  function scopedBind(doc:Document,host:Document|HTMLElement,edges:boolean){
    if(!globalOff&&typeof window!=='undefined'&&!destroyed){
      const win=window;win.addEventListener('resize',cancel);win.addEventListener('blur',cancel);
      globalOff=()=>{win.removeEventListener('resize',cancel);win.removeEventListener('blur',cancel);};
    }
    const off=bindTarget(doc,host,edges);
    return ()=>{off();if(!bindings.size){globalOff?.();globalOff=null;cancel();}};
  }
  return {turn,cancel,bind:(doc:Document)=>scopedBind(doc,doc,false),bindEdges:(container:HTMLElement)=>scopedBind(container.ownerDocument,container,true),
    dispose(){destroyed=true;cancel();for(const off of [...bindings])off();globalOff?.();globalOff=null;}};
}
