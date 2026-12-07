import {readContextualWordLines} from '@/lib/contextual-word-lines';

export default function ContextualWordExplanation({text}:{text:string}){
 const lines=readContextualWordLines(text).filter(({label})=>label==='词义'||label==='语境');
 return <div lang="zh-Hans" className="text-[13px]/[1.6] [overflow-wrap:anywhere]">
  {lines.length?lines.map(({label,body})=>{
   if(label!=='词义')return <p key={label}>{body}</p>;
   const note=body.search(/[（(]/u);
   const end=note<0?body.length:note;
   return <p key={label}>{end>0&&<strong className="font-semibold">{body.slice(0,end)}</strong>}{body.slice(end)}</p>;
  }):text.split('\n').map(line=>line.trim()).filter(body=>body&&!/^点拨\s*[:：]/u.test(body))
      .slice(0,2).map((body,i)=><p key={i}>{body}</p>)}
 </div>;
}
