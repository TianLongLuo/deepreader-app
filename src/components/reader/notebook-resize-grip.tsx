'use client';

import {useLayoutEffect,useRef} from 'react';

export const NOTEBOOK_RESIZE_START = 'book-notebook-resize:start';
export const NOTEBOOK_RESIZE_COMMIT = 'book-notebook-resize:commit';

const clamp = (n:number,min:number,max:number) => Math.round(Math.max(min,Math.min(max,n)));
function limits(available:number) {
  // Keep a usable book column even at the smallest desktop breakpoint.
  const max=Math.max(1,available-320);
  const min=Math.min(220,max);
  return {min,max,defaultWidth:clamp(clamp(available*.28,310,445),min,max)};
}

/** Resize both panes immediately. The reader separately coalesces EPUB repagination on release. */
export function NotebookResizeGrip({userId}:{userId:string}) {
  const handle=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const grip=handle.current;
    const root=grip?.closest<HTMLElement>('[data-book-notebook-open]');
    if (!grip || !root) return;
    const key='reader:notebook-width:v1:'+encodeURIComponent(userId);
    let preferred:number|undefined;
    try {
      const raw=localStorage.getItem(key),value=Number(raw);
      if(raw && Number.isFinite(value) && value>0) preferred=value;
    } catch { /* Storage may be denied in a private window. */ }

    let bounds=limits(1200), applied=bounds.defaultWidth, measured=-1, desktop=false;
    let drag:{id:number;startX:number;startWidth:number;cover:HTMLDivElement;events:AbortController}|null=null;
    const announce=(value:number)=>{
      grip.setAttribute('aria-valuenow',String(value));
      grip.setAttribute('aria-valuetext',value+' 像素');
    };
    const resolveWidth=(x:number)=>drag?clamp(drag.startWidth+drag.startX-x,bounds.min,bounds.max):applied;
    const finish=(value?:number,reset=false)=>{
      const current=drag;
      if (current) {
        drag=null;
        current.events.abort();
        current.cover.remove();
        try { grip.releasePointerCapture?.(current.id); } catch { /* Already released by the browser. */ }
      }
      const next=value??current?.startWidth??applied;
      const detail={width:next,previousWidth:applied},changed=next!==applied && desktop;
      if(changed && !current)root.dispatchEvent(new CustomEvent(NOTEBOOK_RESIZE_START,{detail}));
      if(reset) {
        preferred=undefined;
        try { localStorage.removeItem(key); } catch { /* The automatic width still applies. */ }
      }
      if(current || changed) {
        root.style.setProperty('--book-notebook-width',next+'px');
        if(current)delete root.dataset.notebookResizing;
        if(changed && !reset){
          preferred=next;
          try { localStorage.setItem(key,String(next)); } catch { /* Reading still works without storage. */ }
        }
        applied=next;
        root.dispatchEvent(new CustomEvent(NOTEBOOK_RESIZE_COMMIT,{detail}));
      }
      announce(applied);
    };
    const measure=()=>{
      const available=Math.round(root.getBoundingClientRect().width)||window.innerWidth;
      const wide=window.innerWidth>=800;
      if(measured===available && wide===desktop)return;
      finish(); measured=available;desktop=wide;grip.hidden=!wide;
      if (!wide) return;
      bounds=limits(available);
      applied=clamp(preferred??bounds.defaultWidth,bounds.min,bounds.max);
      root.style.setProperty('--book-notebook-width',applied+'px');
      grip.setAttribute('aria-valuemin',String(bounds.min));grip.setAttribute('aria-valuemax',String(bounds.max));announce(applied);
    };
    const down=(e:PointerEvent)=>{
      if(!desktop || drag || e.button!==0 || e.isPrimary===false) return;
      e.preventDefault();e.stopPropagation();
      // A pointer resize is not a request to leave the paragraph being written.
      const active=grip.ownerDocument.activeElement;
      if(!active?.matches('textarea,input,[contenteditable="true"]') || !grip.closest('aside')?.contains(active))
        grip.focus({preventScroll:true});
      const cover=document.createElement('div'),events=new AbortController();
      cover.dataset.notebookResizePreview='';cover.dataset.readerUtility='';cover.setAttribute('aria-hidden','true');
      root.dataset.notebookResizing='';
      root.dispatchEvent(new CustomEvent(NOTEBOOK_RESIZE_START,{detail:{width:applied,previousWidth:applied}}));
      drag={id:e.pointerId,startX:e.clientX,startWidth:applied,cover,events};
      // Capture plus an iframe shield: embedded book documents must never consume the release.
      root.append(cover);
      try { grip.setPointerCapture?.(e.pointerId); } catch { /* The shield still owns pointers over the reader. */ }
      const options={capture:true,signal:events.signal};
      window.addEventListener('pointermove',event=>{
        if(event.pointerId!==e.pointerId)return;
        event.preventDefault();const next=resolveWidth(event.clientX);
        root.style.setProperty('--book-notebook-width',next+'px');announce(next);
      },options);
      window.addEventListener('pointerup',event=>{if(event.pointerId===e.pointerId){event.preventDefault();finish(resolveWidth(event.clientX));}},options);
      window.addEventListener('pointercancel',event=>{if(event.pointerId===e.pointerId)finish();},options);
      grip.addEventListener('lostpointercapture',event=>{if(event.pointerId===e.pointerId)finish();},options);
      window.addEventListener('blur',()=>finish(),options);
      window.addEventListener('keydown',event=>{
        if(event.key==='Escape' && !event.isComposing){event.preventDefault();event.stopImmediatePropagation();finish();}
      },options);
    };
    const reset=(e:Event)=>{
      if(!desktop || drag)return;
      e.preventDefault();e.stopPropagation();finish(bounds.defaultWidth,true);
    };
    const keydown=(e:KeyboardEvent)=>{
      if(!desktop || drag || e.isComposing || e.altKey || e.metaKey || e.ctrlKey) return;
      if(e.key==='Enter'){reset(e);return;}
      const step=e.shiftKey?64:16;
      const next=e.key==='ArrowLeft'?applied+step:e.key==='ArrowRight'?applied-step:e.key==='Home'?bounds.min:e.key==='End'?bounds.max:null;
      if(next===null)return;
      e.preventDefault();e.stopPropagation();finish(clamp(next,bounds.min,bounds.max));
    };
    measure();
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);
    observer?.observe(root);window.addEventListener('resize',measure);
    grip.addEventListener('pointerdown',down);grip.addEventListener('keydown',keydown);grip.addEventListener('dblclick',reset);
    return ()=>{
      finish();observer?.disconnect();window.removeEventListener('resize',measure);
      grip.removeEventListener('pointerdown',down);grip.removeEventListener('keydown',keydown);grip.removeEventListener('dblclick',reset);
    };
  },[userId]);
  return <div ref={handle} hidden className="notebook-resize-grip" role="separator" tabIndex={0}
    aria-label="调整笔记宽度" aria-orientation="vertical" aria-controls="reader-notebook"
    title="拖动或按左右方向键调整宽度；双击或按 Enter 恢复默认"/>;
}
