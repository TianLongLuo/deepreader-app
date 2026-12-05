// @vitest-environment jsdom
import React,{useState} from 'react';
import {afterEach,expect,it} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {MarkdownNotebookEditor} from '@/components/reader/notebook-editor';
afterEach(cleanup);
function Harness({initial=''}:{initial?:string}){const [value,set]=useState(initial);return <><MarkdownNotebookEditor markdown={value} onChange={set}/><output>{value}</output></>}
it('renders headings, tasks, inline markup and fenced code as text, never HTML',()=>{
 const {container}=render(<Harness initial={'# 海边\n- [ ] 复习\n> **注意**\n```js\n<img onerror=alert(1)>\n```'}/>);
 expect(screen.getByRole('heading',{name:'海边'})).toBeTruthy();fireEvent.click(screen.getByRole('checkbox',{name:'复习'}));expect(container.querySelector('output')?.textContent).toContain('- [x] 复习');expect(container.querySelector('strong')?.textContent).toBe('注意');expect(container.querySelector('pre')?.textContent).toContain('<img');expect(container.querySelector('img')).toBeNull();
});
it('lets the reader write without selecting book text, continue lists and edit the whole Markdown source',()=>{
 const {container}=render(<Harness/>);fireEvent.click(screen.getByRole('button',{name:'写第一段笔记'}));let box=screen.getByRole('textbox',{name:'编辑笔记块'});fireEvent.change(box,{target:{value:'- hola'}});(box as HTMLTextAreaElement).setSelectionRange(6,6);fireEvent.keyDown(box,{key:'Enter'});
 expect(container.querySelector('output')?.textContent).toBe('- hola\n- ');fireEvent.click(screen.getByRole('button',{name:'Markdown 源码'}));box=screen.getByRole('textbox',{name:'Markdown 源码'});fireEvent.change(box,{target:{value:'## México\n¡Hola!'}});fireEvent.click(screen.getByRole('button',{name:'块编辑'}));expect(screen.getByRole('heading',{name:'México'})).toBeTruthy();
});
it('does not split the block while an IME composition is active',()=>{
 const {container}=render(<Harness/>);fireEvent.click(screen.getByRole('button',{name:'写第一段笔记'}));const box=screen.getByRole('textbox',{name:'编辑笔记块'});fireEvent.change(box,{target:{value:'输入'}});fireEvent.compositionStart(box);fireEvent.keyDown(box,{key:'Enter',isComposing:true});expect(container.querySelector('output')?.textContent).toBe('输入');
});
it('refits an active long block after narrowing the notebook without touching its selection',()=>{
 let notify:ResizeObserverCallback|undefined;
 const previous=globalThis.ResizeObserver;
 class Observer {
  constructor(cb:ResizeObserverCallback){notify=cb;}
  observe(){} disconnect(){} unobserve(){}
 }
 globalThis.ResizeObserver=Observer;
 try {
  const text='Una nota larga sobre este capítulo. '.repeat(20);render(<Harness initial={text}/>);
  fireEvent.click(screen.getByRole('button',{name:/Una nota larga/}));const box=screen.getByRole('textbox',{name:'编辑笔记块'}) as HTMLTextAreaElement;
  box.setSelectionRange(6,19,'forward');Object.defineProperty(box,'scrollHeight',{configurable:true,value:540});
  expect(notify).toBeTypeOf('function');
  notify!([{target:box.parentElement!,contentRect:new DOMRect(0,0,230,120),borderBoxSize:[],contentBoxSize:[],devicePixelContentBoxSize:[]}],new Observer(()=>{}));
  expect(parseFloat(box.style.height)).toBeGreaterThanOrEqual(540);expect(box.selectionStart).toBe(6);expect(box.selectionEnd).toBe(19);expect(document.activeElement).toBe(box);
 }finally{globalThis.ResizeObserver=previous;}
});
