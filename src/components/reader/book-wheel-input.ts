/** A desktop trackpad's two-finger swipe produces WheelEvents (not touch/pointer
 * events). The wheel API doesn't expose finger release or a standard momentum phase. */
type Direction=-1|1;
type Binding=Document|HTMLElement;
type Burst={last:number;native:boolean;turned:boolean;x:number;y:number;absX:number;absY:number};
const pause=240;
const editable='input,textarea,select,[contenteditable]:not([contenteditable="false"]),[data-reader-native-scroll]';

function ownsNestedScroll(target:Element|null,root:Binding,x:number,y:number){
  if(target?.closest(editable))return true;
  const axis=Math.abs(x)>=Math.abs(y)?'X':'Y';
  // Respect independently scrollable exhibits, code listings and tables in a publication.
  for(let el=target as HTMLElement|null;el&&el!==root&&el!==el.ownerDocument.body&&el!==el.ownerDocument.documentElement;el=el.parentElement){
    const over=axis==='X'?el.scrollWidth>el.clientWidth+1:el.scrollHeight>el.clientHeight+1;
    if(over){const css=el.ownerDocument.defaultView?.getComputedStyle(el);if(css&&/^(auto|scroll|overlay)$/.test(css[axis==='X'?'overflowX':'overflowY']))return true;}
  }
  return false;
}

// timeStamp is relative to the target document's origin in modern engines. Normalize it
// across chapter iframes so a busy main thread cannot split a single physical gesture.
function generationTime(e:WheelEvent,doc:Document){
  const perf=doc.defaultView?.performance??performance;
  return e.timeStamp>1e12?e.timeStamp:perf.timeOrigin+(e.timeStamp>0?e.timeStamp:perf.now());
}
export function createBookWheelInput({enabled,onTurn,clock=generationTime}:{
  enabled:()=>boolean;onTurn:(direction:Direction)=>void;clock?:(e:WheelEvent,doc:Document)=>number;
}){
  // Shared across active chapter documents AND the host gutter: when the engine
  // moves a spread under the pointer, trailing events are still the SAME gesture.
  let burst:Burst|null=null;
  const reset=()=>{burst=null;};
  function bind(scope:Binding){
    const doc=scope.nodeType===9?scope as Document:(scope as HTMLElement).ownerDocument;
    const guard=doc.createElement('style');guard.dataset.readerWheelGuard='';
    guard.textContent='html,body,.epub-container{overscroll-behavior-x:contain}';
    doc.head?.append(guard);
    const wheel=(e:WheelEvent)=>{
      if(!enabled()){reset();return;}
      // Read deltaMode before deltas: browsers can expose different units to legacy listeners.
      const mode=e.deltaMode,win=doc.defaultView;
      const x=e.deltaX*(mode===1?16:mode===2?Math.max(1,win?.innerWidth??800):1);
      const y=e.deltaY*(mode===1?16:mode===2?Math.max(1,win?.innerHeight??600):1);
      if(!Number.isFinite(x)||!Number.isFinite(y)||(!x&&!y))return;
      const time=clock(e,doc),fresh=!burst||time-burst.last>pause;
      if(fresh)burst={last:time,native:!e.cancelable,turned:false,x:0,y:0,absX:0,absY:0};
      const gesture=burst!;gesture.last=Math.max(gesture.last,time);
      const target=(e.target as Node|null)?.nodeType===1?e.target as Element:null;
      const selection=doc.getSelection();
      if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||e.defaultPrevented||(selection&&!selection.isCollapsed)||
        (fresh&&ownsNestedScroll(target,scope,x,y)))gesture.native=true;
      if(gesture.native)return;
      // Cancel from the first fractional delta, before it can scroll the columns
      // or start browser back/forward. Momentum remains owned even after a turn.
      if(e.cancelable)e.preventDefault();
      if(gesture.turned)return;
      gesture.x+=x;gesture.y+=y;gesture.absX+=Math.abs(x);gesture.absY+=Math.abs(y);
      const distance=gesture.absX>=gesture.absY*1.5&&Math.abs(gesture.x)>=48?gesture.x:
        gesture.absY>=gesture.absX*1.5&&Math.abs(gesture.y)>=70?gesture.y:0;
      if(distance){gesture.turned=true;onTurn(distance>0?1:-1);}
    };
    scope.addEventListener('wheel',wheel as EventListener,{capture:true,passive:false});
    return ()=>{scope.removeEventListener('wheel',wheel as EventListener,true);guard.remove();};
  }
  return {bind,reset};
}
