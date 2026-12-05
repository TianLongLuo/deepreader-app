// @vitest-environment jsdom
import React,{useState} from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {NotebookEditor} from '@/components/reader/notebook-editor';
import ReaderNotebook from '@/components/reader/reader-notebook';
import {notebookLimit} from '@/components/reader/notebook-session';

afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();localStorage.clear();});
function Harness({initial=''}:{initial?:string}) {
 const [value,set]=useState(initial);
 // Exercise the user-facing notebook surface, not the database's markdown field name.
 return <><NotebookEditor value={value} onChange={set}/><output>{value}</output></>;
}
const field=()=>screen.getByRole('textbox',{name:'笔记正文'}) as HTMLTextAreaElement;
it('opens an empty book directly onto one writable page, without modes, block actions or source labels',()=>{
 render(<Harness/>);const box=field();expect(box.tagName).toBe('TEXTAREA');expect(box.value).toBe('');expect(box.placeholder).toBeTruthy();
 expect(box.maxLength).toBe(notebookLimit);expect(screen.queryByRole('button')).toBeNull();expect(screen.queryByText(/块编辑|源码|Markdown/i)).toBeNull();
 fireEvent.change(box,{target:{value:'第一句。'}});expect(screen.getByRole('status').textContent).toBe('第一句。');
});
it('preserves legacy text, formatting characters, blank lines and pasted multiline edits literally',()=>{
 const legacy='# Viaje\n\n- [ ] 笔记  \n> **hola**\n<script>example</script>\n';const changed=vi.fn();
 const {rerender}=render(<NotebookEditor value={legacy} onChange={changed}/>);const box=field();
 expect(box.value).toBe(legacy);expect(changed).not.toHaveBeenCalled();expect(screen.queryByRole('heading')).toBeNull();expect(screen.queryByRole('checkbox')).toBeNull();
 expect(fireEvent.paste(box,{clipboardData:{getData:()=>'/otra\n第二行'}})).toBe(true);
 const next=legacy+'/otra\n第二行';fireEvent.change(box,{target:{value:next}});expect(changed).toHaveBeenLastCalledWith(next);
 rerender(<NotebookEditor value={next} onChange={changed}/>);expect(field()).toBe(box);expect(box.value).toBe(next);
});
it('leaves Enter, IME composition and undo to the native text editor',()=>{
 render(<Harness/>);const box=field();box.focus();fireEvent.compositionStart(box);expect(fireEvent.keyDown(box,{key:'Enter',isComposing:true,keyCode:229})).toBe(true);
 fireEvent.change(box,{target:{value:'在阅读时'}});fireEvent.compositionEnd(box,{data:'在阅读时'});
 expect(fireEvent.keyDown(box,{key:'Enter'})).toBe(true);fireEvent.change(box,{target:{value:'在阅读时\n换行。'}});expect(fireEvent.keyDown(box,{key:'z',ctrlKey:true})).toBe(true);
 expect(screen.getByRole('status').textContent).toBe('在阅读时\n换行。');expect(document.activeElement).toBe(box);
});
it('refits a long note on width changes without moving the caret or losing a backward selection',()=>{
 let notify:ResizeObserverCallback|undefined;
 class Observer {constructor(cb:ResizeObserverCallback){notify=cb;}observe(){}disconnect(){}unobserve(){}}
 vi.stubGlobal('ResizeObserver',Observer);
 render(<Harness initial={'Una nota larga. '.repeat(90)}/>);const box=field();box.focus();box.setSelectionRange(6,19,'backward');
 Object.defineProperty(box,'scrollHeight',{configurable:true,value:540});
 expect(notify).toBeTypeOf('function');notify!([{target:box.parentElement!,contentRect:new DOMRect(0,0,230,120),borderBoxSize:[],contentBoxSize:[],devicePixelContentBoxSize:[]}],new Observer(()=>{}));
 expect(parseFloat(box.style.height)).toBeGreaterThanOrEqual(540);expect([box.selectionStart,box.selectionEnd,box.selectionDirection]).toEqual([6,19,'backward']);expect(document.activeElement).toBe(box);
});
it('continues to autosave and inserts a selection as ordinary multiline text without adding Markdown markup',async()=>{
 const saved:string[]=[];const original='# Antes\n  ';
 vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>{
  if(init?.method==='PUT')saved.push(JSON.parse(String(init.body)).markdown);
  return {ok:true,json:async()=>({markdown:saved.at(-1)??original,revision:'r'+saved.length})};
 }));
 const close=vi.fn();render(<ReaderNotebook userId="ana" documentId="synthetic" title="Mi libro" open onClose={close} quote={'Uno\nDos'}/>);
 const box=await screen.findByRole('textbox',{name:'笔记正文'}) as HTMLTextAreaElement;expect(box.value).toBe(original);
 fireEvent.compositionStart(box);expect(fireEvent.keyDown(box,{key:'Escape'})).toBe(true);fireEvent.compositionEnd(box);
 fireEvent.keyDown(box,{key:'Escape',keyCode:229});expect(close).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'插入所选原文'}));expect(box.value).toBe(original+'\n\nUno\nDos');
 const expected=box.value+'\n读后感';fireEvent.change(box,{target:{value:expected}});
 await waitFor(()=>expect(saved.at(-1)).toBe(expected),{timeout:2500});
});
