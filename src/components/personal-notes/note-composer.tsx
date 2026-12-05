'use client';

import {useEffect,useMemo,useRef,useSyncExternalStore} from 'react';
import {Plus,Quote} from 'lucide-react';
import {createComposerSession,type EditableNote} from './composer-session';
import './note-composer.css';

export type NoteComposerProps={
  ownerKey:string;initialNote?:EditableNote;getContext?:()=>string;onSaved?:()=>void;
  selectedQuote?:string;
};
export default function NoteComposer(props:NoteComposerProps){
  return <Editor key={JSON.stringify([props.ownerKey,props.initialNote?.id])} {...props}/>;
}
function Editor({ownerKey,initialNote,getContext,onSaved,selectedQuote}:NoteComposerProps){
  const original=useRef(initialNote),input=useRef<HTMLTextAreaElement>(null);
  const session=useMemo(()=>createComposerSession(ownerKey,original.current),[ownerKey]);
  const state=useSyncExternalStore(session.subscribe,session.read,session.read);
  useEffect(()=>{
    session.restore();
    const protect=(e:BeforeUnloadEvent)=>{const s=session.read();if(s.dirty&&!s.safe){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',protect);return ()=>window.removeEventListener('beforeunload',protect);
  },[session]);
  async function save(copy=false){if(await session.save(copy))onSaved?.();}
  async function fresh(){
    const dirty=state.dirty;if(await session.fresh(getContext)){if(dirty)onSaved?.();input.current?.focus();}
  }
  return <div className="personal-note-composer" onKeyDown={e=>{
    if(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return;
    if(e.key.toLowerCase()==='s'&&(e.metaKey||e.ctrlKey)){e.preventDefault();e.stopPropagation();if(state.dirty&&!state.saving)void save();}
  }}>
    <div className="personal-note-actions"><button type="button" onClick={()=>void fresh()} disabled={!state.ready||state.saving} className="personal-note-new"><Plus size={16} aria-hidden="true"/>新建笔记</button>
      {selectedQuote&&<button type="button" className="personal-note-quote" disabled={state.saving||!state.ready} onClick={()=>{
        session.edit([state.note.body,selectedQuote.trim()].filter(Boolean).join('\n\n'),getContext);input.current?.focus();
      }}><Quote size={14} aria-hidden="true"/>插入所选原文</button>}
    </div>
    <div className="personal-note-writing">
      {state.alternates.length>0&&<details className="personal-note-alternates"><summary>其他本机草稿（{state.alternates.length}）</summary>
        {state.alternates.map(d=><button key={d.key} type="button" disabled={state.saving} onClick={()=>void session.recoverOther(d.key)}>{d.data.body.trim().slice(0,45)||'空白草稿'}</button>)}</details>}
      <textarea ref={input} aria-label="笔记正文" placeholder="写下此刻的想法…" value={state.note.body} readOnly={!state.ready||state.saving} onChange={e=>session.edit(e.currentTarget.value,getContext)}/>
      {getContext&&<p className="personal-note-context">{state.note.revision===0
        ?state.context?'已选取可见书页片段，保存后交给 DeepSeek 归类，不写入笔记。':state.context===null?'保存后，DeepSeek 会结合笔记和当前可见文字归类。':'此处没有可提取的书页文字，将仅按笔记正文分类。'
        :'这是一条独立笔记。'}</p>}
    </div>
    <div className="personal-note-bottom">
      {state.error&&<div role="alert" className="personal-note-error">{state.error}{state.conflict&&<button type="button" onClick={()=>void save(true)} disabled={state.saving}>将草稿另存为新笔记</button>}</div>}
      <div className="personal-note-save-row"><span role="status">{state.dirty&&!state.safe?'本机草稿未备份，请勿关闭此标签页':state.error?'待保存':state.message||'未开始书写'}</span>
        <button type="button" className="personal-note-save" disabled={!state.dirty||state.saving||state.conflict} onClick={()=>void save()}>保存笔记</button></div>
    </div>
  </div>;
}
