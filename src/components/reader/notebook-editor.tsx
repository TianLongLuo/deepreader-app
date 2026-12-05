'use client';
import React,{Fragment,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Braces,Code2,ListChecks,ListMinus,Plus,Quote,TextCursorInput,Heading2} from 'lucide-react';
import {notebookLimit} from './notebook-session';

type Block={id:number;raw:string};
const fence=String.fromCharCode(96).repeat(3);
const commands=[['标题','## ',Heading2],['清单','- [ ] ',ListChecks],['列表','- ',ListMinus],['引用','> ',Quote],['代码',fence+'\n\n'+fence,Braces]] as const;
function split(source:string):string[]{
 const out:string[]=[];let open:string[]|null=null;
 for(const line of source.split('\n')){
  if(open){open.push(line);if(line.trim()===fence){out.push(open.join('\n'));open=null;}}
  else if(line.startsWith(fence))open=[line];else out.push(line);
 }
 if(open)out.push(open.join('\n'));
 return out;
}
function Inline({raw}:{raw:string}){
 // No innerHTML, remote embeds or executable links. Preserve unsupported Markdown.
 return <>{raw.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g).map((p,i)=>p.startsWith('**')&&p.endsWith('**')?<strong key={i}>{p.slice(2,-2)}</strong>:p.length>1&&p.startsWith('*')&&p.endsWith('*')?<em key={i}>{p.slice(1,-1)}</em>:p.length>1&&p.startsWith('`')&&p.endsWith('`')?<code key={i}>{p.slice(1,-1)}</code>:<Fragment key={i}>{p}</Fragment>)}</>;
}
function Preview({raw}:{raw:string}){
 const h=raw.match(/^(#{1,6})\s+([\s\S]*)/);if(h)return React.createElement(('h'+h[1].length) as 'h1',null,<Inline raw={h[2]}/>);
 if(raw.startsWith(fence))return <pre><code>{raw.split('\n').slice(1,raw.endsWith('\n'+fence)?-1:undefined).join('\n')}</code></pre>;
 if(/^>\s?/.test(raw))return <blockquote><Inline raw={raw.replace(/^>\s?/gm,'')}/></blockquote>;
 const list=raw.match(/^([-*+]|\d+[.)])\s+([\s\S]*)$/);if(list)return <p><span aria-hidden="true">{list[1].length===1?'•':list[1]} </span><Inline raw={list[2]}/></p>;
 return <p><Inline raw={raw||'\u00a0'}/></p>;
}
function fitBlock(el:HTMLTextAreaElement){
 el.style.height='1px';el.style.height=Math.max(44,el.scrollHeight+2)+'px';
}
export function MarkdownNotebookEditor({markdown,onChange}:{markdown:string;onChange:(v:string)=>void}){
 const [source,setSource]=useState(false);const next=useRef(0),make=(raw:string):Block=>({id:++next.current,raw});
 const [blocks,setBlocks]=useState<Block[]>(()=>split(markdown).map(make));
 const last=useRef(markdown),input=useRef<HTMLTextAreaElement>(null),composing=useRef(false),caret=useRef<number|null>(null);
 const blockNodes=useRef(new Map<number,HTMLElement>());
 const [active,setActive]=useState<number|null>(null),[menu,setMenu]=useState(false);
 useEffect(()=>{if(markdown!==last.current){last.current=markdown;setBlocks(split(markdown).map(make));setActive(null);setMenu(false);}},[markdown]);
 useLayoutEffect(()=>{const el=input.current;if(el){fitBlock(el);if(caret.current!==null){el.focus({preventScroll:true});el.setSelectionRange(caret.current,caret.current);caret.current=null;}}},[blocks,active]);
 // Width, not only typing, changes the number of wrapped lines in an active block.
 useLayoutEffect(()=>{
  const el=input.current,parent=el?.parentElement;if(!el||!parent)return;
  if(typeof ResizeObserver==='undefined'){const resize=()=>fitBlock(el);window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize);}
  let lastWidth=-1;
  const observer=new ResizeObserver(entries=>{const width=entries[0]?.contentRect.width;if(width!==undefined&&width!==lastWidth){lastWidth=width;fitBlock(el);}});
  observer.observe(parent);return()=>observer.disconnect();
 },[active]);
 function update(list:Block[]){const raw=list.map(x=>x.raw).join('\n');if(raw.length>notebookLimit)return false;last.current=raw;setBlocks(list);onChange(raw);return true;}
 function write(index:number,raw:string){return update(blocks.map((b,i)=>i===index?{...b,raw}:b));}
 const edit=(b:Block,at=b.raw.length)=>{caret.current=at;setMenu(false);setActive(b.id);};
 function add(raw='',position?:number){
  const i=blocks.findIndex(b=>b.id===active);
  const reuse=i>=0&&(blocks[i].raw==='/'||!blocks[i].raw)?i:blocks.length===1&&!blocks[0].raw?0:blocks.length;
  const b=make(raw);const at=reuse===blocks.length&&i>=0?i+1:reuse;const list=[...blocks];list.splice(at,reuse===blocks.length?0:1,b);
  if(update(list))edit(b,position??raw.length);
 }
 function key(e:React.KeyboardEvent<HTMLTextAreaElement>,b:Block,i:number){
  if(composing.current||e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return;
  const el=e.currentTarget,a=el.selectionStart,z=el.selectionEnd,raw=b.raw;
  if(e.key==='Escape'){e.stopPropagation();setActive(null);setMenu(false);requestAnimationFrame(()=>blockNodes.current.get(b.id)?.focus({preventScroll:true}));return;}
  if(e.key==='Backspace'&&a===0&&z===0&&i>0){e.preventDefault();const previous=blocks[i-1];const list=[...blocks];list.splice(i-1,2,{...previous,raw:previous.raw+raw});if(update(list))edit(previous,previous.raw.length);return;}
  if(e.key!=='Enter'||e.shiftKey||e.altKey||e.ctrlKey||e.metaKey)return;
  if(raw.startsWith(fence)){if(raw.trim()===fence){e.preventDefault();caret.current=fence.length+1;write(i,fence+'\n\n'+fence);}return;}
  e.preventDefault();
  const prefix=/^(\s*)(- \[[ xX]\]\s+|[-*+]\s+|>\s+|(\d+)([.)])\s+)/.exec(raw);
  if(prefix&&raw.trimEnd()===prefix[0].trimEnd()){caret.current=0;write(i,'');return;}
  const continuation=prefix?prefix[1]+(prefix[3]?String(Number(prefix[3])+1)+prefix[4]+' ':prefix[2].replace(/\[[xX]\]/,'[ ]')):'';
  const following=make(continuation+raw.slice(z)),list=[...blocks];list.splice(i,1,{...b,raw:raw.slice(0,a)},following);
  if(update(list))edit(following,continuation.length);
 }
 function switchMode(toSource:boolean){setActive(null);setMenu(false);setSource(toSource);}
 return <div className="notebook-editor">
  <div className="notebook-tools"><div role="group" aria-label="笔记编辑模式" className="notebook-segment">
   <button type="button" aria-pressed={!source} onClick={()=>switchMode(false)}><TextCursorInput size={15}/>块编辑</button>
   <button type="button" aria-pressed={source} onClick={()=>switchMode(true)}><Code2 size={16}/>Markdown 源码</button>
  </div>{!source&&<button className="notebook-plus" type="button" aria-label="插入笔记块" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Plus size={20}/></button>}</div>
  {!source&&(menu||blocks.some(b=>b.id===active&&b.raw==='/'))&&<div role="group" aria-label="插入块类型" className="notebook-palette">{commands.map(([name,prefix,Icon])=><button type="button" key={name} onClick={()=>add(prefix,name==='代码'?4:undefined)}><Icon size={16}/>{name}</button>)}</div>}
  {source?<textarea className="notebook-source" aria-label="Markdown 源码" value={markdown} maxLength={notebookLimit} onChange={e=>onChange(e.target.value)} placeholder="直接书写或粘贴 Markdown…"/>:
  <div className="notebook-blocks">{blocks.map((b,i)=>{
   const task=/^(\s*[-*+]\s+\[)([ xX])(\]\s*)([\s\S]*)/.exec(b.raw);
   return <div className="notebook-block" key={b.id}>{active===b.id?<textarea ref={input} rows={1} aria-label="编辑笔记块" maxLength={notebookLimit-(markdown.length-b.raw.length)}
    placeholder="写笔记，或输入 / 插入内容" value={b.raw} onChange={e=>write(i,e.target.value)} onKeyDown={e=>key(e,b,i)}
    onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}}
    onBlur={e=>{composing.current=false;if(!e.relatedTarget||!(e.relatedTarget as HTMLElement).closest('.notebook-plus,.notebook-palette,.notebook-block'))setActive(null);}}/>:<>
    {task&&<input type="checkbox" aria-label={task[4]||'待办事项'} checked={task[2]!==' '} onChange={()=>write(i,task[1]+(task[2]===' '?'x':' ')+task[3]+task[4])}/>}
    <div role="button" tabIndex={0} ref={el=>{if(el)blockNodes.current.set(b.id,el);else blockNodes.current.delete(b.id);}} aria-label={!markdown?'写第一段笔记':!b.raw.trim()?'编辑空段落 '+(i+1):undefined} className="notebook-block-view" onClick={()=>edit(b)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();edit(b);}}}>
    {!markdown?<span className="notebook-placeholder">写下你的第一段笔记…</span>:<Preview raw={task?task[4]:b.raw}/>}</div>
   </>}</div>;
  })}{markdown&&<button type="button" className="notebook-add" onClick={()=>add()}><Plus size={15}/>添加段落</button>}</div>}
 </div>;
}
