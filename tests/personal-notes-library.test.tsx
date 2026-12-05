// @vitest-environment jsdom
import React from 'react';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {SWRConfig} from 'swr';
import Library from '@/components/personal-notes/notes-library';
vi.mock('@/components/personal-notes/note-composer',()=>({default:()=> <textarea aria-label="笔记正文"/>}));
beforeEach(()=>{vi.stubGlobal('React',React);vi.stubGlobal('fetch',vi.fn(async(input)=>{return Response.json({total:1,notes:[{id:'unit',body:'一次散步的想法\n今天学到的事。',revision:1,status:'classified',category:'观点',createdAt:'2026-12-01T10:00:00Z',updatedAt:'2026-12-01T10:00:00Z'}],categories:['观点']})}));Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(){this.open=true}});Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(){this.open=false;this.dispatchEvent(new Event('close'))}});});
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
it('filters the personal collection and edits a note without a book',async()=>{render(<SWRConfig value={{provider:()=>new Map(),dedupingInterval:0}}><Library ownerKey="isolated"/></SWRConfig>);
 const row=await screen.findByRole('button',{name:/一次散步的想法/});fireEvent.click(row);expect(screen.getByRole('dialog')).toBeTruthy();expect(screen.getByLabelText('笔记正文')).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'关闭编辑器'}));
 fireEvent.change(screen.getByLabelText('按分类筛选'),{target:{value:'观点'}});await waitFor(()=>expect(vi.mocked(fetch).mock.calls.some(([u])=>decodeURIComponent(String(u)).includes('category=观点'))).toBe(true));
 expect(screen.getByRole('button',{name:'导出筛选结果'})).toBeTruthy();expect(screen.getByRole('button',{name:'导出全部'})).toBeTruthy();});
