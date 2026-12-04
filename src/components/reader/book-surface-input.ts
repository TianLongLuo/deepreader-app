/** The host and each EPUB document are distinct event roots. Keep navigation and
 * chrome off text, selection, and form events; never add elements to book content. */
type SurfaceInput={
  within:()=>Element|null; busy:()=>boolean; blank:(point:{clientX:number;clientY:number})=>void; escape:()=>void;
  turn:(direction:-1|1)=>void; dismiss?:()=>void;
};
const controls='a,button,input,textarea,select,summary,[contenteditable]:not([contenteditable="false"]),[role="button"],[role="dialog"],[data-reader-chrome],[data-study-panel],[data-reader-utility]';
const textSurface='p,li,blockquote,dd,dt,h1,h2,h3,h4,h5,h6,figcaption,img,svg,video,audio,table,pre,ruby,[data-reader-interactive],[data-semantic-replacement],[data-pdf-selection-key]';
// An EPUB paragraph can occupy the full column even when its last line has
// one word. Its handler resolves glyph geometry before handing true blank space here.
const whitespace=new WeakSet<Event>();
export const markBookWhitespace=(e:Event)=>{whitespace.add(e);};
export function paragraphHandleHit(rects:ArrayLike<{left:number;right:number;top:number;bottom:number}>,x:number,y:number){
 return Array.from(rects).some(r=>x>=r.left-24&&x<=r.left+6&&y>=r.top&&y<=Math.min(r.bottom,r.top+32));
}
export function paperBlankTurn(flow:'paginated'|'vertical',x:number,y:number,rect:{left:number;right:number;top:number;bottom:number}):-1|0|1{
 if(flow!=='paginated'||y<rect.top+44||y>rect.bottom-44||x<rect.left||x>rect.right)return 0;
 return x<rect.left+44?-1:x>rect.right-44?1:0;
}
export function installBookSurfaceInput(doc:Document,input:SurfaceInput){
  let used=false;
  const el=(e:Event)=>e.target && (e.target as Node).nodeType===1?e.target as Element:null;
  const selected=()=>Boolean(doc.getSelection()?.toString())||doc.documentElement.dataset.readerSelectionConsumed==='true';
  // Touch adjustment in Chromium can dispatch a click 10–20px inside a nearby
  // interactive paragraph even though the finger was on bare paper. Preserve the
  // physical hit; do not turn a scroll, long press or selection into a tap.
  let contact:{id:number;x:number;y:number;time:number;up:boolean}|null=null;
  const down=(e:PointerEvent)=>{
    used=input.busy()||selected();contact=null;
    if(e.pointerType!=='touch'||!e.isPrimary)return;
    const actual=doc.elementFromPoint?.(e.clientX,e.clientY);
    if(actual&&input.within()?.contains(actual)&&!actual.closest(controls+','+textSurface))
      contact={id:e.pointerId,x:e.clientX,y:e.clientY,time:Date.now(),up:false};
  };
  const track=(e:PointerEvent)=>{
    if(!contact||contact.id!==e.pointerId)return;
    if(Math.hypot(e.clientX-contact.x,e.clientY-contact.y)>8)contact=null;
    else if(e.type==='pointerup')contact.up=true;
  };
  const cancel=()=>{used=true;contact=null;};
  const touchClick=(e:MouseEvent)=>{
    const p=contact;contact=null;
    if(!p?.up||Date.now()-p.time>470||e.defaultPrevented||e.detail!==1||selected())return;
    const target=el(e);
    if(!target?.closest(textSurface)||target.closest(controls)||!input.within()?.contains(target))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(used||input.busy())input.dismiss?.();else input.blank({clientX:p.x,clientY:p.y});
    used=false;
  };
  const click=(event:MouseEvent)=>{
    const hadPanel=used;used=false;const target=el(event);
    if(!target||!input.within()?.contains(target)||event.defaultPrevented||event.detail>1||event.button!==0||event.shiftKey||event.metaKey||event.ctrlKey||event.altKey||target.closest(controls)||(!whitespace.has(event)&&target.closest(textSurface))||selected())return;
    if(hadPanel||input.busy()){input.dismiss?.();return;} input.blank(event);
  };
  const key=(event:KeyboardEvent)=>{
    if(event.defaultPrevented||event.isComposing||event.repeat||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    if(event.key==='Escape'){if(!el(event)?.closest('[data-reader-chrome]'))input.escape();return;}
    if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
    const target=el(event);
    if(!input.within()||target&&target!==doc.body&&target!==doc.documentElement&&!input.within()?.contains(target))return;
    if(target?.closest(controls)||input.busy()||selected())return;
    event.preventDefault();input.turn(event.key==='ArrowLeft'?-1:1);
  };
  doc.addEventListener('pointerdown',down,true);doc.addEventListener('pointercancel',cancel,true);
  doc.addEventListener('pointermove',track,{capture:true,passive:true});doc.addEventListener('pointerup',track,true);doc.addEventListener('click',touchClick,true);
  doc.addEventListener('click',click);doc.addEventListener('keyup',key);
  return ()=>{doc.removeEventListener('pointermove',track,true);doc.removeEventListener('pointerup',track,true);doc.removeEventListener('click',touchClick,true);doc.removeEventListener('pointerdown',down,true);doc.removeEventListener('pointercancel',cancel,true);doc.removeEventListener('click',click);doc.removeEventListener('keyup',key);};
}
