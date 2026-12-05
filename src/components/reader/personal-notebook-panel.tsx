'use client';
import {useEffect,useRef,useState} from 'react';
import {NotebookPen,X,ArrowUpRight} from 'lucide-react';
import Link from 'next/link';
import NoteComposer from '../personal-notes/note-composer';
import {NotebookResizeGrip} from './notebook-resize-grip';
export default function PersonalNotebookPanel({ownerKey,userId,open,onClose,quote,getContext}:{ownerKey:string,userId:string,open:boolean,onClose:()=>void,quote?:string,getContext:()=>string}){
 const [visited,setVisited]=useState(false),heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{if(open){setVisited(true);heading.current?.focus({preventScroll:true})}},[open]);
 if(!open&&!visited)return null;
 return <aside id="reader-notebook" data-reader-utility="" className="book-notebook" hidden={!open} aria-labelledby="reader-notebook-title" onKeyDown={e=>{
  e.stopPropagation();if(e.key==='Escape'&&!e.nativeEvent.isComposing&&e.nativeEvent.keyCode!==229){e.preventDefault();onClose()}
 }}>
 {open&&<NotebookResizeGrip userId={userId}/>}
 <header className="notebook-header"><div><p><NotebookPen size={15} aria-hidden="true"/>私人手记</p><h2 ref={heading} id="reader-notebook-title" tabIndex={-1}>我的笔记</h2></div>
 <Link className="notebook-link" href="/notes" aria-label="查看全部笔记">全部笔记 <ArrowUpRight size={13}/></Link>
 <button type="button" className="notebook-close" aria-label="关闭书籍笔记" onClick={onClose}><X size={19}/></button></header>
 <NoteComposer ownerKey={ownerKey} selectedQuote={quote} getContext={getContext}/>
 </aside>;
}
