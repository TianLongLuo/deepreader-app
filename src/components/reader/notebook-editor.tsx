'use client';

import {useLayoutEffect,useRef} from 'react';
import {notebookLimit} from './notebook-session';

function sizeToText(field:HTMLTextAreaElement) {
  const scroller=field.closest<HTMLElement>('.notebook-scroll'),top=scroller?.scrollTop??0;
  field.style.height='0px';
  field.style.height=field.scrollHeight+'px';
  if(scroller && scroller.scrollTop!==top) scroller.scrollTop=top;
}

/** One native writing surface: the browser owns selection, composition, paste and undo. */
export function NotebookEditor({value,onChange}:{value:string;onChange:(next:string)=>void}) {
  const input=useRef<HTMLTextAreaElement>(null);
  const fallback=()=>!globalThis.CSS?.supports?.('field-sizing','content');
  useLayoutEffect(()=>{
    const field=input.current;
    if(field&&fallback())sizeToText(field);
  },[value]);
  useLayoutEffect(()=>{
    const field=input.current,parent=field?.parentElement;
    if(!field||!parent||!fallback())return;
    // Only width changes alter wrapping. Observing height here would create a resize loop.
    if(typeof ResizeObserver==='undefined'){
      const resize=()=>sizeToText(field);
      window.addEventListener('resize',resize);
      return ()=>window.removeEventListener('resize',resize);
    }
    let lastWidth=-1;
    const observer=new ResizeObserver(([entry])=>{
      if(entry && entry.contentRect.width!==lastWidth){lastWidth=entry.contentRect.width;sizeToText(field);}
    });
    observer.observe(parent);
    return ()=>observer.disconnect();
  },[]);
  return <textarea ref={input} className="notebook-text" aria-label="笔记正文" rows={1}
    value={value} onChange={event=>onChange(event.currentTarget.value)} maxLength={notebookLimit}
    placeholder="写下此刻的想法…" />;
}
