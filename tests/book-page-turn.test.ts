// @vitest-environment jsdom
import {afterEach,describe,expect,it,vi} from 'vitest';
import {createBookPageTurn, type PageTurnStyle} from '@/components/reader/book-page-turn';

type Direction = -1 | 1;
function fixture(style:PageTurnStyle='curl', reduced=false) {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia',()=>({matches:reduced,addEventListener(){},removeEventListener(){}}));
  const host=document.createElement('div'),surface=document.createElement('div'),word=document.createElement('span'),edge=document.createElement('button');
  edge.dataset.readerPageEdge='next'; word.textContent='occasion';surface.append(word);host.append(surface,edge);document.body.append(host);
  Object.defineProperty(surface,'clientWidth',{value:400});
  const turn=vi.fn<(d:Direction)=>void>(),flags={ready:true};
  const control=createBookPageTurn({surface:()=>surface,enabled:()=>flags.ready,style:()=>style,onTurn:turn});
  control.bind(document);control.bindEdges(host);
  return {host,surface,word,edge,control,turn,flags};
}
function pointer(el:Element,name:string,x:number,y=100,overrides:Record<string,unknown>={}){
  const e=new Event(name,{bubbles:true,cancelable:true});for(const [k,v] of Object.entries({clientX:x,screenX:x,clientY:y,screenY:y,pointerId:1,isPrimary:true,pointerType:'touch',button:0,...overrides}))Object.defineProperty(e,k,{value:v});
  el.dispatchEvent(e); return e;
}
afterEach(()=>{window.getSelection()?.removeAllRanges();vi.runAllTimers();vi.useRealTimers();vi.unstubAllGlobals();document.body.innerHTML='';});
describe('page turn',()=>{
 it('turns once on an intentional drag, makes real text follow the finger without changing its layout, then restores the live surface',()=>{
   const {host,surface,word,control,turn}=fixture();
   pointer(word,'pointerdown',310);pointer(word,'pointermove',245);
   expect(host.querySelector('[data-book-page-turn]')).not.toBeNull();
   expect(surface.style.transform).not.toBe('');expect(word.textContent).toBe('occasion');expect(turn).not.toHaveBeenCalled();
   pointer(word,'pointerup',190);vi.runAllTimers();expect(turn.mock.calls).toEqual([[1]]);expect(surface.style.transform).toBe('');
   expect(host.querySelector('[data-book-page-turn]')).toBeNull();control.dispose();
 });
 it('leaves taps, vertical gestures, mouse selection and long presses alone',()=>{
   const {word,control,turn,host}=fixture();
   pointer(word,'pointerdown',200);pointer(word,'pointerup',202);pointer(word,'pointerdown',200);pointer(word,'pointermove',178,142);pointer(word,'pointerup',101,155);
   pointer(word,'pointerdown',320,100,{pointerType:'mouse'});pointer(word,'pointerup',180,100,{pointerType:'mouse'});
   pointer(word,'pointerdown',320);vi.advanceTimersByTime(540);pointer(word,'pointermove',210);pointer(word,'pointerup',140);
   vi.runAllTimers();expect(turn).not.toHaveBeenCalled();expect(host.querySelector('[data-book-page-turn]')).toBeNull();control.dispose();
 });
 it('rolls a page back when released near the starting point and consumes only the click created by dragging',()=>{
   const {word,control,turn}=fixture();
   pointer(word,'pointerdown',310);pointer(word,'pointermove',220);pointer(word,'pointerup',307);
   const click=()=>new MouseEvent('click',{bubbles:true,cancelable:true,detail:1});
   expect(word.dispatchEvent(click())).toBe(false);vi.runAllTimers();expect(turn).not.toHaveBeenCalled();
   pointer(word,'pointerdown',120);pointer(word,'pointerup',120);expect(word.dispatchEvent(click())).toBe(true);control.dispose();
 });
 it('drags from the transparent edge with a mouse and avoids a click-driven second turn',()=>{
   const {edge,control,turn}=fixture('none');
   pointer(edge,'pointerdown',365,100,{pointerType:'mouse'});pointer(edge,'pointermove',275,100,{pointerType:'mouse'});pointer(edge,'pointerup',190,100,{pointerType:'mouse'});
   expect(edge.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}))).toBe(false);vi.runAllTimers();expect(turn.mock.calls).toEqual([[1]]);control.dispose();
 });
 it('does not animate reduced motion or instant mode and never changes the source DOM',()=>{
   for(const [style,reduce] of [['curl',true],['none',false]] as const){const {control,turn,host,surface}=fixture(style,reduce);
     control.turn(-1);expect(turn.mock.calls).toEqual([[-1]]);expect(surface.style.transform).toBe('');expect(host.querySelector('[data-book-page-turn]')).toBeNull();control.dispose();}
 });
 it('cancels unfinished navigation on resize, disabled flow, second contact, selection or teardown',()=>{
   const {control,turn,word,flags}=fixture();
   pointer(word,'pointerdown',300);pointer(word,'pointermove',240);pointer(word,'pointerdown',235,100,{pointerId:2,isPrimary:false});pointer(word,'pointerup',185);
   pointer(word,'pointerdown',300);pointer(word,'pointermove',240);window.dispatchEvent(new Event('resize'));pointer(word,'pointerup',185);
   const r=document.createRange();r.selectNodeContents(word);window.getSelection()!.addRange(r);
   pointer(word,'pointerdown',300);pointer(word,'pointermove',240);pointer(word,'pointerup',150);
   window.getSelection()!.removeAllRanges();control.turn(1);flags.ready=false;vi.runAllTimers();
   flags.ready=true;control.turn(-1);control.dispose();vi.runAllTimers();expect(turn).not.toHaveBeenCalled();
 });
 it('does not swallow distinct quick turns while either half of a curl is playing',()=>{
   const {control,turn,host}=fixture();control.turn(1);vi.advanceTimersByTime(20);control.turn(1);vi.advanceTimersByTime(15);control.turn(-1);
   vi.runAllTimers();expect(turn.mock.calls).toEqual([[1],[1],[-1]]);expect(host.querySelector('[data-book-page-turn]')).toBeNull();control.dispose();
 });
 it('returns the current text to its exact original presentation on a cancelled touch',()=>{
   const {word,surface,control}=fixture();surface.style.transform='translateZ(0)';surface.style.opacity='.9';
   pointer(word,'pointerdown',320);pointer(word,'pointermove',205);pointer(word,'pointercancel',200);
   expect(surface.style.transform).toBe('translateZ(0)');expect(surface.style.opacity).toBe('0.9');control.dispose();
 });
 it('uses fade without rotating the surface and never leaves the rendering engine transformed at commit',()=>{
   const {control,surface,turn}=fixture('fade');let atCommit='unknown';turn.mockImplementation(()=>{atCommit=surface.style.transform;});
   control.turn(1);vi.advanceTimersByTime(40);expect(surface.style.transform).toBe('');vi.runAllTimers();expect(atCommit).toBe('');expect(surface.style.opacity).toBe('');control.dispose();
 });
});
