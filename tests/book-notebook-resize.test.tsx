// @vitest-environment jsdom
import React from 'react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,act} from '@testing-library/react';
import {NotebookResizeGrip} from '@/components/reader/notebook-resize-grip';

function viewport(width:number) {
 Object.defineProperty(window,'innerWidth',{configurable:true,value:width});
 act(()=>window.dispatchEvent(new Event('resize')));
}
function mount(userId='reader-1') {
 const view=render(<div data-book-notebook-open="true"><article data-study-layout=""/><aside id="reader-notebook"><NotebookResizeGrip userId={userId}/></aside></div>);
 const root=view.container.firstElementChild as HTMLElement;
 const grip=()=>screen.getByRole('separator',{name:'调整笔记宽度'});
 const width=()=>Number.parseInt(root.style.getPropertyValue('--book-notebook-width'));
 return {...view,root,grip,width};
}
function pointer(target:EventTarget,type:string,x:number,id=1) {
 const e=new MouseEvent(type,{clientX:x,bubbles:true,cancelable:true,button:0});
 Object.defineProperty(e,'pointerId',{value:id});Object.defineProperty(e,'isPrimary',{value:true});act(()=>target.dispatchEvent(e));
}
beforeEach(()=>{localStorage.clear();viewport(1200);});
afterEach(()=>{cleanup();vi.restoreAllMocks();});

it('shows a vertical labelled separator, moves the actual pane with the pointer and persists only after release',()=>{
 const {root,grip,width}=mount();const g=grip();
 expect(g.getAttribute('aria-orientation')).toBe('vertical');
 expect(g.getAttribute('aria-controls')).toBe('reader-notebook');
 expect(width()).toBe(336); const events:number[]=[];
 root.addEventListener('book-notebook-resize:start',()=>events.push(width()));
 root.addEventListener('book-notebook-resize:commit',()=>events.push(width()));
 const capture=vi.fn(),release=vi.fn();g.setPointerCapture=capture;g.releasePointerCapture=release;
 pointer(g,'pointerdown',864);expect(capture).toHaveBeenCalledWith(1);
 const cover=root.querySelector('[data-notebook-resize-preview]');expect(cover).toBeTruthy();
 pointer(cover!,'pointermove',724);pointer(cover!,'pointermove',700,8);
 expect(width()).toBe(476);expect(events).toEqual([336]);expect(g.getAttribute('aria-valuenow')).toBe('476');
 expect(root.hasAttribute('data-notebook-resizing')).toBe(true);expect(localStorage.length).toBe(0);
 pointer(cover!,'pointerup',724);expect(events).toEqual([336,476]);expect(width()).toBe(476);expect(release).toHaveBeenCalledWith(1);expect(root.hasAttribute('data-notebook-resizing')).toBe(false);
 expect(root.querySelector('[data-notebook-resize-preview]')).toBeNull();
});
it.each(['pointercancel','lostpointercapture','Escape','blur'])('cancels %s without changing layout, closing the notebook, or persisting a partial width',reason=>{
 const esc=vi.fn();const {root,grip,width}=mount();root.addEventListener('keydown',esc);
 const g=grip();pointer(g,'pointerdown',850);pointer(g,'pointermove',640);
 if(reason==='Escape')fireEvent.keyDown(g,{key:reason});else if(reason==='blur')fireEvent(window,new Event('blur'));else pointer(g,reason,600);
 expect(root.querySelector('[data-notebook-resize-preview]')).toBeNull();
 expect(root.hasAttribute('data-notebook-resizing')).toBe(false);expect(width()).toBe(336);expect(localStorage.length).toBe(0);expect(esc).not.toHaveBeenCalled();
});
it('remembers only the user’s chosen width across books, clamps on zoom without losing it and restores the mobile bottom sheet',()=>{
 const one=mount();const g=one.grip();
 fireEvent.keyDown(g,{key:'ArrowLeft'});expect(one.width()).toBeGreaterThan(336);
 fireEvent.keyDown(g,{key:'End'});const chosen=one.width();expect(chosen).toBe(880);expect(chosen).toBe(Number(g.getAttribute('aria-valuemax')));
 viewport(810);expect(one.width()).toBeLessThan(chosen);expect(810-one.width()).toBe(320);
 viewport(390);expect(screen.queryByRole('separator')).toBeNull();
 viewport(1200);expect(one.width()).toBe(chosen);
 one.unmount();const another=mount('reader-2');expect(another.width()).toBe(336);another.unmount();
 const otherBook=mount();expect(otherBook.width()).toBe(chosen);const handle=otherBook.grip();
 fireEvent.keyDown(handle,{key:'Home'});expect(otherBook.width()).toBe(220);expect(otherBook.width()).toBe(Number(handle.getAttribute('aria-valuemin')));
 fireEvent.keyDown(handle,{key:'ArrowRight'});expect(otherBook.width()).toBe(Number(handle.getAttribute('aria-valuemin')));
});
it('keeps the editor selection and focus during mouse resizing; double-click restores the automatic width',()=>{
 const {root,grip,width}=mount();const g=grip();
 const editor=document.createElement('textarea');editor.value='Estas son mis notas.';root.querySelector('aside')!.append(editor);editor.focus();
 editor.setSelectionRange(1,8,'backward');pointer(g,'pointerdown',864);pointer(g,'pointermove',774);pointer(g,'pointerup',774);
 expect(width()).toBe(426);expect(document.activeElement).toBe(editor);expect([editor.selectionStart,editor.selectionEnd,editor.selectionDirection]).toEqual([1,8,'backward']);
 fireEvent.doubleClick(g);expect(width()).toBe(336);expect(localStorage.length).toBe(0);
 viewport(1400);expect(width()).toBe(392);
});
