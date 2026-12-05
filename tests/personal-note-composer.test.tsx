// @vitest-environment jsdom
import React from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import NoteComposer from '@/components/personal-notes/note-composer';

afterEach(()=>{cleanup();localStorage.clear();vi.unstubAllGlobals();});
const field=()=>screen.getByRole('textbox',{name:'笔记正文'}) as HTMLTextAreaElement;
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
const write=(value:string)=>fireEvent.change(field(),{target:{value}});
const saved=(id:string,body:string,revision=1)=>Response.json({note:{id,body,revision,category:null,status:'pending',createdAt:'x',updatedAt:'x'}});
it('keeps one draft while pages turn, sends the first visible excerpt only on explicit save and captures a distinct page for a new note',async()=>{
 const posts:{id:string;body:string;revision:number;context?:string}[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit)=>{expect(url).toBe('/api/notes');const p=JSON.parse(String(init.body));posts.push(p);return saved(p.id,p.body,p.revision+1);}));
 let page='Page A';const context=vi.fn(()=>page);
 const view=render(<NoteComposer ownerKey="work:ana" getContext={context}/>);
 page='Page B';write('My thought');page='Page C';view.rerender(<NoteComposer ownerKey="work:ana" getContext={context}/>);
 write('My thought\ncontinued');expect(posts).toHaveLength(0);expect(context).toHaveBeenCalledTimes(1);
 click('新建笔记');await waitFor(()=>expect(field().value).toBe(''));expect(posts[0]).toEqual({id:expect.any(String),body:'My thought\ncontinued',context:'Page B',revision:0});
 page='Page D';write('Next');click('保存笔记');await waitFor(()=>expect(posts).toHaveLength(2));
 expect(posts[1]).toEqual({id:expect.any(String),body:'Next',context:'Page C',revision:0});expect(posts[1].id).not.toBe(posts[0].id);
});
it('restores unsynced body and its original excerpt after failure and never opens another owner’s local draft',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockRejectedValueOnce(new Error('offline')).mockImplementation(async (_u,init)=>{const p=JSON.parse(init.body);return saved(p.id,p.body);}));
 const a=render(<NoteComposer ownerKey="one" getContext={()=>'original page'}/>);write('私密草稿');click('新建笔记');
 await screen.findByRole('alert');expect(field().value).toBe('私密草稿');a.unmount();
 const b=render(<NoteComposer ownerKey="two" getContext={()=>'unrelated'}/>);expect(field().value).toBe('');b.unmount();
 render(<NoteComposer ownerKey="one" getContext={()=>'unrelated'}/>);expect(field().value).toBe('私密草稿');click('保存笔记');
 await waitFor(()=>expect(fetch).toHaveBeenCalledTimes(2));expect(JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body)).context).toBe('original page');
});
it('does not overwrite a newer server revision; offers saving the local conflict as a separate note',async()=>{
 const id='91a6acf3-c56c-4489-9378-778446abf75a';const posts:{id:string;body:string;revision:number}[]=[];
 vi.stubGlobal('fetch',vi.fn(async (_url:string,init?:RequestInit)=>{if(!init?.body)return saved(id,'Remote',4);const p=JSON.parse(String(init.body));posts.push(p);return posts.length===1?new Response(null,{status:409}):saved(p.id,p.body);}));
 render(<NoteComposer ownerKey="owner" initialNote={{id,body:'Old',revision:3}}/>);write('My edit');click('保存笔记');
 await screen.findByRole('alert');click('将草稿另存为新笔记');await waitFor(()=>expect(posts.length).toBe(2));
 expect(posts[0]).toMatchObject({id,revision:3});expect(posts[1]).toMatchObject({body:'My edit',revision:0});expect(posts[1].id).not.toBe(id);
});
