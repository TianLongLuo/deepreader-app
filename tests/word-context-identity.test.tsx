// @vitest-environment jsdom
import {useLayoutEffect, useRef} from 'react';
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import WordLookupContent from '@/components/reader/word-lookup-content';
import {useReaderStore} from '@/hooks/use-reader-store';

afterEach(()=>{cleanup();vi.unstubAllGlobals();});

it('drops old context and follow-up on the first commit even for the same word and location with a different neighbour', async()=>{
 useReaderStore.setState({sourceLanguage:'en',explanationLanguage:'English',bilingualMode:false});
 const send=(value:object)=>new TextEncoder().encode(JSON.stringify({requestId:'fixture',...value})+'\n');
 let seen=0,resolvePending!:ReadableStreamDefaultController<Uint8Array>;
 vi.stubGlobal('fetch',async(url:string)=>{
  if(url.startsWith('/api/dictionary'))return Response.json({word:'bank',meanings:[]});
  const n=++seen;
  return new Response(new ReadableStream<Uint8Array>({start(c){
   c.enqueue(send({type:'start',cached:false}));
   if(n===1){c.enqueue(send({type:'complete',value:{answer:'Old completed interpretation.'}}));c.close();}
   else if(n===2)c.enqueue(send({type:'delta',text:'Old follow-up draft.'}));
   else resolvePending=c;
  }}),{headers:{'content-type':'application/x-ndjson'}});
 });
 const firstCommit:string[]=[];
 function Harness({previousText}:{previousText:string}) {
  const ref=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{firstCommit.push(ref.current!.textContent!);},[previousText]);
  return <div ref={ref}><WordLookupContent userId="context-fixture" workspaceId="workspace" documentId="book"
   selection={{text:'bank',contextText:'We saw the bank.',previousText,nextText:'They pointed.',location:'p'}}
   entries={[]} pronunciation={{notice:'',play:()=>{}}} onSave={async()=>{}}/></div>;
 }
 const view=render(<Harness previousText="They were rowing."/>);
 await screen.findByText('Old completed interpretation.');
 fireEvent.click(screen.getByRole('button',{name:'收藏单词'}));await screen.findByText('已加入生词');
 fireEvent.click(screen.getByText('例句'));await screen.findByText('Old follow-up draft.');
 view.rerender(<Harness previousText="They needed cash."/>);
 expect(firstCommit.at(-1)).not.toContain('Old completed interpretation.');
 expect(firstCommit.at(-1)).not.toContain('Old follow-up draft.');
 expect(firstCommit.at(-1)).not.toContain('已加入生词');
 expect(screen.queryByText('Old follow-up draft.')).toBeNull();
 await act(async()=>{resolvePending.enqueue(send({type:'complete',value:{answer:'New interpretation.'}}));resolvePending.close();});
 await screen.findByText('New interpretation.');
});

it('keeps a live answer when only the popup anchor moves and restarts for changed settings',async()=>{
 useReaderStore.setState({sourceLanguage:'en',explanationLanguage:'English',bilingualMode:false});
 const calls:{signal:AbortSignal;finish:()=>void}[]=[];
 vi.stubGlobal('fetch',async(url:string,init:RequestInit)=>{
  if(url.startsWith('/api/dictionary'))return Response.json({word:'bank',meanings:[]});
  return new Response(new ReadableStream<Uint8Array>({start(c){
   const n=calls.length+1;
   const send=(event:object)=>c.enqueue(new TextEncoder().encode(JSON.stringify({requestId:'fixture-'+n,...event})+'\n'));
   send({type:'start',cached:false});send({type:'delta',text:'Progress '+n});
   calls.push({signal:init.signal!,finish(){send({type:'complete',value:{answer:'Final '+n}});c.close();}});
  }}),{headers:{'content-type':'application/x-ndjson'}});
 });
 const show=(location:string,epoch:string)=><WordLookupContent userId="u" workspaceId="w" documentId="book" aiEpoch={epoch}
  selection={{text:'bank',location,contextText:'We saw the bank.',previousText:'They rowed.'}} entries={[]}
  pronunciation={{notice:'',play:()=>{}}} onSave={async()=>{}}/>;
 const page=render(show('a','v1'));await screen.findByText('Progress 1');
 for(let i=0;i<4;i++)page.rerender(show('moved-'+i,'v1'));
 expect(calls).toHaveLength(1);expect(calls[0].signal.aborted).toBe(false);
 await act(async()=>{calls[0].finish();});await screen.findByText('Final 1');
 page.rerender(show('moved-again','v1'));expect(screen.getByText('Final 1')).toBeTruthy();
 page.rerender(show('moved-again','v2'));await screen.findByText('Progress 2');
 expect(screen.queryByText('Final 1')).toBeNull();expect(calls).toHaveLength(2);
 await act(async()=>{calls[1].finish();});await screen.findByText('Final 2');
});
