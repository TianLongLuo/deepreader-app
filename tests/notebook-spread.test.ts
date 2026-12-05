import {expect,it} from 'vitest';
import {companionSpread} from '@/components/reader/notebook-spread';

it('fits the same desktop spread instead of choosing columns from the remaining pane',()=>{
 expect(companionSpread(1450,1015,1450,'comfortable','auto')).toEqual({scale:.7,gutter:30.45});
 // The explicit double and auto modes have different native thresholds.
 expect(companionSpread(1000,550,1000,'wide','double')?.scale).toBe(.55);
 expect(companionSpread(1000,550,1000,'wide','auto')).toBeNull();
});
it('never introduces a second page on a phone, a single-column preference or an unsplit paper',()=>{
 for(const [width,space,screen] of [[390,390,390],[390,170,390],[1400,1400,1400],[1400,0,1400]]){
  expect(companionSpread(width,space,screen,'comfortable','auto')).toBeNull();
 }
 expect(companionSpread(1400,800,1400,'comfortable','single')).toBeNull();
});

it('preserves live range endpoints, author styles and the original fit state while refreshing mixed EPUB typography',async()=>{
 const {JSDOM}=await import('jsdom');
 const {chapterCompanionCss,setCompanionScale}=await import('@/components/reader/notebook-spread');
 const {window}=new JSDOM('<body style="font-size:18px">Original sentence. <p>Wrapped text.</p><div style="font-size:24px">Title</div></body>');
 try{
  const doc=window.document,body=doc.body,initial=body.outerHTML,raw=body.firstChild!,range=doc.createRange();
  range.setStart(raw,0);range.setEnd(raw,8);setCompanionScale(doc,.6);
  const sheet=doc.createElement('style');sheet.textContent=chapterCompanionCss(doc);doc.head.append(sheet);
  expect(doc.documentElement.hasAttribute('data-reader-spread-fit')).toBe(true);
  expect(doc.documentElement.style.getPropertyValue('--book-content-scale')).toBe('0.6');
  expect(body.outerHTML).toBe(initial);expect(range.startContainer).toBe(raw);expect(range.toString()).toBe('Original');
  setCompanionScale(doc,1);expect(body.outerHTML).toBe(initial);
 }finally{window.close();}
});
