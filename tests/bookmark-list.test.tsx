// @vitest-environment jsdom
import {useState} from 'react';
import {afterEach, expect, it, vi} from 'vitest';
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import BookmarkList from '@/components/reader/bookmark-list';

const marks=['One','Two','Three'].map((label,i)=>({id:'b'+i,label,location:'epubcfi('+i+')',createdAt:'2026-12-06T11:12:00Z'}));
const trash=(name:string)=>screen.getByRole('button',{name:'删除书签：'+name});
const jump=(name:string)=>screen.getByRole('button',{name:'跳转到书签：'+name});
const confirm=()=>screen.getByRole('button',{name:'确认删除'});
function setup(remove:(id:string)=>Promise<void>=async()=>{},initial=marks){
 const select=vi.fn(), onEmptyFocus=vi.fn();
 function Reader(){
  const [bookmarks,setBookmarks]=useState(initial);
  return <BookmarkList bookmarks={bookmarks} onSelect={select} onDelete={async id=>{await remove(id);setBookmarks(items=>items.filter(b=>b.id!==id));}} onEmptyFocus={onEmptyFocus} emptyState={<p>没有书签 · 跳转到页码</p>}/>;
 }
 render(<Reader/>); return {select,onEmptyFocus};
}
afterEach(cleanup);
it('separates jumping from deletion; cancellation (including Escape) restores focus',()=>{
 const remove=vi.fn(async()=>{}),{select}=setup(remove);
 fireEvent.click(jump('One')); expect(select).toHaveBeenCalledWith(marks[0]);select.mockClear();
 fireEvent.click(trash('Two'));
 expect(document.activeElement).toBe(screen.getByRole('button',{name:'取消'}));
 expect(remove).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'取消'}));
 expect(document.activeElement).toBe(trash('Two'));
 fireEvent.click(trash('Two'));fireEvent.keyDown(confirm(),{key:'Escape'});
 expect(document.activeElement).toBe(trash('Two'));expect(remove).not.toHaveBeenCalled();expect(select).not.toHaveBeenCalled();
});
it('deletes only the confirmed ID, prevents duplicate submissions, and focuses the adjacent surviving row',async()=>{
 let resolve!:()=>void;const remove=vi.fn(()=>new Promise<void>(done=>{resolve=done;}));
 const {select}=setup(remove);fireEvent.click(trash('Two'));fireEvent.click(confirm());
 expect(remove).toHaveBeenCalledExactlyOnceWith('b1');
 expect(screen.getByRole('button',{name:'正在删除…'}).hasAttribute('disabled')).toBe(true);
 fireEvent.click(screen.getByRole('button',{name:'正在删除…'}));expect(remove).toHaveBeenCalledTimes(1);
 await act(async()=>resolve());
 expect(screen.queryByText('Two',{exact:true})).toBeNull();
 expect(document.activeElement).toBe(jump('Three'));expect(jump('One')).toBeTruthy();expect(select).not.toHaveBeenCalled();
});
it('retains failed bookmarks and lets the reader retry without jumping',async()=>{
 const remove=vi.fn<((id:string)=>Promise<void>)>().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce();
 const {select}=setup(remove);fireEvent.click(trash('Three'));fireEvent.click(confirm());
 expect((await screen.findByRole('alert')).textContent).toMatch(/删除失败/);expect(jump('Three')).toBeTruthy();
 fireEvent.click(confirm());await waitFor(()=>expect(document.activeElement).toBe(jump('Two')));
 expect(remove.mock.calls).toEqual([['b2'],['b2']]);expect(select).not.toHaveBeenCalled();
});
it('keeps the caller-provided PDF empty-state controls and returns focus after deleting the last item',async()=>{
 const {onEmptyFocus}=setup(async()=>{},marks.slice(0,1));fireEvent.click(trash('One'));fireEvent.click(confirm());
 expect(await screen.findByText('没有书签 · 跳转到页码')).toBeTruthy();expect(onEmptyFocus).toHaveBeenCalledTimes(1);
});
