import { expect, it } from 'vitest';
import { floatingPanelLayout } from '@/components/reader/floating-study-layout';
const intersects=(a:any,b:any)=>a.left<b.right&&a.left+a.width>b.left&&a.top<b.bottom&&a.top+a.height>b.top;
it('floats on the opposite side without reserving a reading column',()=>{
 const anchor={left:1000,right:1100,top:240,bottom:280};
 const panel=floatingPanelLayout(1200,800,{width:620,height:650},'left',anchor);
 expect(panel.width).toBe(620);expect(panel.left+panel.width).toBe(anchor.left-12);expect(intersects(panel,anchor)).toBe(false);
});
it('uses space below a full-width paragraph rather than covering it',()=>{
 const anchor={left:20,right:1180,top:30,bottom:180};
 const panel=floatingPanelLayout(1200,800,{width:620,height:760},'left',anchor);
 expect(panel.top).toBeGreaterThanOrEqual(192);expect(intersects(panel,anchor)).toBe(false);expect(panel.top+panel.height).toBeLessThanOrEqual(788);
});
it('keeps a phone reading area unchanged and fits the floating panel above or below the word',()=>{
 const anchor={left:180,right:235,top:150,bottom:180};
 const panel=floatingPanelLayout(390,650,{width:620,height:760},'left',anchor);
 expect(panel.width).toBeLessThanOrEqual(366);expect(intersects(panel,anchor)).toBe(false);expect(panel.height).toBeGreaterThan(250);
});
it('clamps invalid or oversized saved sizes to the viewport',()=>{
 const p=floatingPanelLayout(900,650,{width:NaN,height:Infinity},'right');
 expect(Number.isFinite(p.width)&&Number.isFinite(p.height)).toBe(true);expect(p.left+p.width).toBeLessThanOrEqual(888);
});
it('keeps controls usable when a long paragraph fills the viewport',()=>{
 const panel=floatingPanelLayout(390,650,{width:620,height:760},'right',{left:24,right:366,top:35,bottom:610});
 expect(panel.width).toBeGreaterThanOrEqual(280);expect(panel.height).toBeGreaterThanOrEqual(180);expect(panel.top+panel.height).toBeLessThanOrEqual(638);
});
it('prefers a usable nonoverlapping rectangle to a larger unusable narrow one',()=>{
 const anchor={left:250,right:950,top:250,bottom:550};
 const panel=floatingPanelLayout(1200,800,{width:620,height:760},'left',anchor);
 expect(panel.crowded).not.toBe(true);expect(intersects(panel,anchor)).toBe(false);expect(panel.width).toBe(620);expect(panel.height).toBe(226);
});

const wordMode={flow:'paginated',kind:'word'} as const;
const verticalWord={flow:'vertical',kind:'word'} as const;
const requested={width:360,height:340};
it.each([wordMode,verticalWord])('places a lookup just under the selected word in $flow reading, independently of the requested side',mode=>{
 const a={left:523,right:567,top:312,bottom:336};
 for(const side of ['left','right'] as const){
  const p=floatingPanelLayout(1400,900,requested,side,a,mode);
  expect(p.left).toBe(a.left);expect(p.top).toBe(a.bottom+12);
  expect(p.width).toBe(requested.width);expect(intersects(p,a)).toBe(false);
 }
});
it.each([wordMode,verticalWord])('flips above and towards the left for a word at the bottom right in $flow reading',mode=>{
 const a={left:1125,right:1168,top:743,bottom:765};
 const p=floatingPanelLayout(1200,800,requested,'right',a,mode);
 expect(p.left+p.width).toBe(a.right);expect(p.top+p.height).toBe(a.top-12);
 expect(p.top).toBeGreaterThanOrEqual(12);expect(intersects(p,a)).toBe(false);
});
it.each([wordMode,verticalWord])('anchors a phone lookup to the word instead of the bottom of the screen in $flow reading',mode=>{
 const a={left:32,right:76,top:64,bottom:86};
 const p=floatingPanelLayout(390,720,{width:600,height:700},'right',a,mode);
 expect(p.top).toBe(98);expect(p.left).toBeGreaterThanOrEqual(12);
 expect(p.left).toBeLessThanOrEqual(a.right);expect(p.left+p.width).toBeLessThanOrEqual(378);
 expect(p.height).toBeLessThanOrEqual(300);expect(intersects(p,a)).toBe(false);
});
it('shrinks the card into the larger vertical gap rather than obscuring its word',()=>{
 const a={left:174,right:218,top:178,bottom:206};
 const p=floatingPanelLayout(400,398,{width:600,height:700},'left',a,wordMode);
 expect(p.top).toBe(218);expect(p.top+p.height).toBeLessThanOrEqual(386);
 expect(p.height).toBeGreaterThan(115);expect(intersects(p,a)).toBe(false);
});
it('uses adjacent side space for a very short viewport when a vertical card could show only its header',()=>{
 const a={left:250,right:300,top:52,bottom:78};
 const p=floatingPanelLayout(980,146,requested,'right',a,wordMode);
 expect(p.left).toBe(a.right+12);expect(p.height).toBe(122);
 expect(p.top).toBe(12);expect(intersects(p,a)).toBe(false);
});
it('keeps an unmeasured or offscreen lookup inside the current reader',()=>{
 for(const a of [undefined,{left:-100,right:-5,top:100,bottom:125}]){
  const p=floatingPanelLayout(480,500,{width:NaN,height:Infinity},'right',a,verticalWord);
  expect(p.left).toBeGreaterThanOrEqual(0);expect(p.top).toBeGreaterThanOrEqual(0);
  expect(p.left+p.width).toBeLessThanOrEqual(480);expect(p.top+p.height).toBeLessThanOrEqual(500);
 }
});
