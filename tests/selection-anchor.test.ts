import {expect,it} from 'vitest';
import {createAnchorHandle,wordLookupAnchor} from '@/components/reader/selection-anchor';
import {floatingPanelLayout} from '@/components/reader/floating-study-layout';
it('still anchors paragraph analysis to the whole paragraph, including iframe coordinates',()=>{
 const element={isConnected:true,getBoundingClientRect:()=>({left:80,right:640,top:140,bottom:440,width:560,height:300}),ownerDocument:{defaultView:{frameElement:{getBoundingClientRect:()=>({left:20,top:40})}},createRange:()=>{throw Error('word range should not set paragraph clearance');}}} as unknown as HTMLElement;
 const handle=createAnchorHandle(element);
 const anchor=handle.measure()!;
 expect(anchor).toEqual({left:100,right:660,top:180,bottom:480});
 const panel=floatingPanelLayout(1400,900,{width:360,height:480},'right',anchor);
 expect(panel.left).toBeGreaterThanOrEqual(anchor.right+12);
 handle.dispose();expect(handle.measure()).toBeNull();
});

import {JSDOM} from 'jsdom';
import {createTextProjection} from '@/components/reader/text-projection';
import {registerOriginalText} from '@/components/reader/original-text';
import {collectMeaningSources,sourceRange} from '@/components/reader/meaning-text-source';
it('remeasures the source span after each projection epoch instead of retaining display offsets',()=>{
 const win=new JSDOM('<p>CAT after.</p>').window,doc=win.document,el=doc.querySelector('p')!;
 Object.defineProperty(win.Range.prototype,'getBoundingClientRect',{value:function(this:Range){return {left:this.startOffset,right:this.endOffset,top:0,bottom:20,width:this.endOffset-this.startOffset,height:20};}});
 const p=createTextProjection(doc.documentElement),off=registerOriginalText(p);
 try{
  const s=collectMeaningSources(doc.body)[0],word=sourceRange(s,4,9),handle=createAnchorHandle(el,word);
  expect(handle.measure()?.left).toBe(4);
  p.apply({id:'cat',originalRange:sourceRange(s,0,3),replacement:'a small animal'});
  expect(handle.measure()?.left).toBe(15);
  p.restoreAll();expect(handle.measure()?.left).toBe(4);handle.dispose();
 }finally{off();p.dispose();}
});


const rectangle=(left:number,top:number,right:number,bottom:number)=>({left,top,right,bottom,width:right-left,height:bottom-top} as DOMRect);
it('selects the clicked fragment of a wrapped word, not its paragraph, and follows that line as the page moves',()=>{
 const doc=new JSDOM('<p>extraordinarily lengthy text</p>').window.document,p=doc.querySelector('p')!;
 const word=doc.createRange();word.setStart(p.firstChild!,0);word.setEnd(p.firstChild!,15);
 let shift=0;
 Object.defineProperty(doc.defaultView!.Range.prototype,'getClientRects',{value:()=>[rectangle(760,130+shift,837,149+shift),rectangle(42,160+shift,89,179+shift)]});
 p.getBoundingClientRect=()=>rectangle(42,55,940,560);
 const {anchor,anchorHandle}=wordLookupAnchor(p,word,{x:70,y:174});
 expect(anchor).toEqual({left:42,top:160,right:89,bottom:179});
 shift=-30;expect(anchorHandle.measure()).toEqual({...anchor,top:130,bottom:149});
 anchorHandle.dispose();expect(anchorHandle.measure()).toBeNull();
});
it('converts only the word bounds from iframe CSS pixels, including scaled borders, without adding page scroll',()=>{
 const outer=new JSDOM('<iframe></iframe>').window.document,f=outer.querySelector('iframe')!;
 f.getBoundingClientRect=()=>rectangle(80,90,680,690);
 for(const [k,v] of Object.entries({offsetWidth:400,offsetHeight:400,clientLeft:2,clientTop:4}))Object.defineProperty(f,k,{value:v});
 const doc=f.contentDocument!;doc.body.innerHTML='<p>foo</p>';const p=doc.querySelector('p')!,r=doc.createRange();r.selectNodeContents(p);
 Object.defineProperty(doc.defaultView!.Range.prototype,'getClientRects',{value:()=>[rectangle(12,20,50,32)]});
 const {anchor,anchorHandle}=wordLookupAnchor(p,r,{x:35,y:22});
 expect(anchor).toEqual({left:101,top:126,right:158,bottom:144});expect(anchorHandle.measure()).toEqual(anchor);
});
it('falls back to the pointer rather than the paragraph when the range has no painted fragment',()=>{
 const doc=new JSDOM('<p>hello.</p>').window.document,p=doc.querySelector('p')!;
 p.getBoundingClientRect=()=>rectangle(10,20,1010,620);
 const r=doc.createRange();r.selectNodeContents(p);const {anchor,anchorHandle}=wordLookupAnchor(p,r,{x:378,y:211});
 expect(anchor).toEqual({left:378,top:211,right:378,bottom:211});expect(anchorHandle.measure()).toBeNull();
});
