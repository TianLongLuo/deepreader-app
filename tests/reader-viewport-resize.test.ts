// @vitest-environment jsdom
import {test,expect,vi,beforeEach,afterEach} from 'vitest';
import {watchReaderViewport} from '@/components/reader/reader-viewport-resize';

beforeEach(()=>{vi.useFakeTimers();});afterEach(()=>{vi.useRealTimers();});

test('captures the passage before a notebook commit and ignores the duplicate observer delivery',async()=>{
 const root=document.createElement('div'),paper=document.createElement('div');root.append(paper);
 let width=920,location='original',notify=()=>{};
 const disconnect=vi.fn(),reflow=vi.fn();
 const off=watchReaderViewport({root,paper,measure:()=>[width,700],observe:(_node,cb)=>{notify=cb;return disconnect;},readAnchor:()=>location,onSize:vi.fn(),reflow});
 notify();expect(reflow).not.toHaveBeenCalled();
 root.dispatchEvent(new Event('book-notebook-resize:start'));location='transient';width=752;
 root.dispatchEvent(new Event('book-notebook-resize:commit'));notify();await vi.advanceTimersByTimeAsync(150);expect(reflow.mock.calls).toEqual([['original']]);
 root.dispatchEvent(new Event('book-notebook-resize:start'));root.dispatchEvent(new Event('book-notebook-resize:commit'));location='next chapter';width=810;notify();await vi.advanceTimersByTimeAsync(150);
 expect(reflow.mock.calls).toEqual([['original'],['next chapter']]);off();expect(disconnect).toHaveBeenCalledOnce();
 width=720;root.dispatchEvent(new Event('book-notebook-resize:commit'));expect(reflow).toHaveBeenCalledTimes(2);
});

test('always resizes the stage to the final width only once for a rapid sequence, using the pre-change CFI',async()=>{
 const root=document.createElement('div'),paper=document.createElement('div');
 let width=940,current:string|null='position';const history:unknown[]=[];
 const off=watchReaderViewport({root,paper,measure:()=>[width,700],observe:()=>()=>{},
  readAnchor:()=>current,onSize:()=>{},reflow:anchor=>{history.push([width,anchor]);}});
 for(const next of [890,840]){
  root.dispatchEvent(new Event('book-notebook-resize:start'));width=next;
  root.dispatchEvent(new Event('book-notebook-resize:commit'));current=null;
 }
 await vi.advanceTimersByTimeAsync(150);expect(history).toEqual([[840,'position']]);off();
});

test('serializes an in-flight layout restore with a later gesture and cancels pending work on unmount',async()=>{
 const root=document.createElement('div');let width=900,release!:()=>void;
 const widths:number[]=[];const off=watchReaderViewport({root,paper:root,measure:()=>[width,700],observe:()=>()=>{},readAnchor:()=>null,onSize:()=>{},
  reflow:async()=>{widths.push(width);await new Promise<void>(resolve=>{release=resolve;});}});
 const change=(w:number)=>{width=w;root.dispatchEvent(new Event('book-notebook-resize:commit'));};
 change(800);await vi.advanceTimersByTimeAsync(150);change(700);await vi.advanceTimersByTimeAsync(150);
 expect(widths).toEqual([800]);release();await vi.advanceTimersByTimeAsync(150);expect(widths).toEqual([800,700]);
 change(640);off();release();await vi.advanceTimersByTimeAsync(1000);expect(widths).toEqual([800,700]);
});

test('opens the notebook without leaving a delayed restore to undo the next scroll',()=>{
 const root=document.createElement('div');let width=960,notify=()=>{};const reflow=vi.fn();
 const off=watchReaderViewport({root,paper:root,measure:()=>[width,700],observe:(_el,cb)=>{notify=cb;return ()=>{};},readAnchor:()=>null,onSize:()=>{},reflow});
 width=740;notify();expect(reflow).toHaveBeenCalledOnce();off();
});

test('holds the pre-drag passage while the paper is resizing live and restores only at release',async()=>{
 const root=document.createElement('div');let width=900,location='anchor',notify=()=>{};const reflow=vi.fn();
 const off=watchReaderViewport({root,paper:root,measure:()=>[width,700],observe:(_el,cb)=>{notify=cb;return ()=>{};},readAnchor:()=>location,onSize:()=>{},reflow});
 root.dispatchEvent(new Event('book-notebook-resize:start'));location='intermediate';
 width=760;notify();await vi.advanceTimersByTimeAsync(350);width=620;notify();await vi.advanceTimersByTimeAsync(350);
 expect(reflow).not.toHaveBeenCalled();
 root.dispatchEvent(new Event('book-notebook-resize:commit'));notify();await vi.advanceTimersByTimeAsync(150);
 expect(reflow.mock.calls).toEqual([['anchor']]);off();
});
