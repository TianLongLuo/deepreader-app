const labels=['词义','语境','点拨'] as const;
type Label=(typeof labels)[number];
type WordRow={label:Label;body:string;end:number;closed:boolean};

/** Parse an ordered prefix, retaining source offsets for append-only deltas.
 * Missing optional rows are fine; empty markers must never become UI content. */
export function readContextualWordLines(text:string):WordRow[]{
 const rows:WordRow[]=[];
 let offset=0,prior=-1;
 const lines=text.split('\n');
 for(let i=0;i<lines.length;i++){
  const line=lines[i],start=offset;
  offset+=line.length+1;
  if(!line.trim())continue;
  const match=/^\s*(词义|语境|点拨)\s*[:：]\s*(.*?)\s*$/u.exec(line);
  if(!match)break;
  const label=match[1] as Label,index=labels.indexOf(label),body=match[2];
  if(index<=prior||(!rows.length&&index!==0)||!body)break;
  rows.push({label,body,end:start+line.trimEnd().length,closed:i<lines.length-1});
  prior=index;
 }
 return rows;
}
