import {FormattedText} from '@/components/ui/formatted-text';
import {readContextualWordLines} from '@/lib/contextual-word-lines';

export default function ContextualWordExplanation({text}:{text:string}){
 const lines=readContextualWordLines(text);
 if(!lines.length)return <FormattedText text={text}/>;
 return <div lang="zh-Hans" className="space-y-2 [overflow-wrap:anywhere]">
  {lines.map(({label,body})=>label==='词义'
   ?<p key={label} className="text-lg leading-snug"><strong className="font-semibold">{body}</strong></p>
   :label==='语境'
    ?<p key={label} className="text-sm leading-relaxed">{body}</p>
    :<p key={label} className="rounded-lg bg-muted px-3 py-2 text-sm leading-relaxed text-muted-foreground">{body}</p>)}
 </div>;
}
