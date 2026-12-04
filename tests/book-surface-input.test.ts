// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {installBookSurfaceInput,markBookWhitespace,paragraphHandleHit,paperBlankTurn} from '@/components/reader/book-surface-input';
const offs:(()=>void)[]=[];
function setup(){
 document.body.innerHTML='<main><div id="paper"><p data-reader-interactive>Un mot</p><a href="#">Link</a><button>Button</button></div></main>';
 const blank=vi.fn(),turn=vi.fn(),escape=vi.fn(),busy=vi.fn(()=>false);
 offs.push(installBookSurfaceInput(document,{within:()=>document.querySelector('main'),blank,turn,escape,busy}));
 return {blank,turn,escape,busy,paper:document.querySelector('#paper')!};
}
afterEach(()=>{offs.splice(0).forEach(f=>f());document.getSelection()?.removeAllRanges();document.body.replaceChildren()});
it('toggles chrome only from blank paper; text, links, controls and selected text keep their own action',()=>{
 const {blank,paper}=setup();const click=(target:Element)=>target.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
 click(paper);click(paper.querySelector('p')!);click(paper.querySelector('a')!);click(paper.querySelector('button')!);
 const r=document.createRange();r.selectNodeContents(paper.querySelector('p')!);document.getSelection()?.addRange(r);click(paper);
 expect(blank).toHaveBeenCalledTimes(1);
});
it('a tap that dismissed an existing panel does not also summon chrome; a new tap works',()=>{
 const {blank,busy,paper}=setup();busy.mockReturnValue(true);
 paper.dispatchEvent(new Event('pointerdown',{bubbles:true}));busy.mockReturnValue(false);
 paper.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
 paper.dispatchEvent(new Event('pointerdown',{bubbles:true}));paper.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
 expect(blank).toHaveBeenCalledTimes(1);
});
it('turns from paper arrow keys but not from controls, modified shortcuts, or after dispose',()=>{
 const {turn,escape,paper}=setup();const key=(t:Element,k:string,shiftKey=false)=>t.dispatchEvent(new KeyboardEvent('keyup',{key:k,shiftKey,bubbles:true,cancelable:true}));
 key(paper,'ArrowRight');key(paper.querySelector('button')!,'ArrowRight');key(paper,'ArrowLeft',true);key(paper,'Escape');
 expect(turn.mock.calls).toEqual([[1]]);expect(escape).toHaveBeenCalledOnce();offs.pop()?.();key(paper,'ArrowLeft');expect(turn).toHaveBeenCalledOnce();
});

it('uses unused paragraph line space for chrome without stealing its leading analysis handle',()=>{
 const {blank,paper}=setup();const paragraph=paper.querySelector('p')!;
 expect(paragraphHandleHit([{left:40,right:280,top:50,bottom:140}],32,58)).toBe(true);
 expect(paragraphHandleHit([{left:40,right:280,top:50,bottom:140}],260,140)).toBe(false);
 paragraph.addEventListener('click',markBookWhitespace);
 paragraph.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));expect(blank).toHaveBeenCalledOnce();
});

it('enlarges only the empty page margins on a phone, never the scroll surface or the middle of a page',()=>{
 const bounds={left:0,right:390,top:0,bottom:844};expect(paperBlankTurn('paginated',38,360,bounds)).toBe(-1);
 expect(paperBlankTurn('paginated',352,360,bounds)).toBe(1);expect(paperBlankTurn('paginated',160,360,bounds)).toBe(0);
 expect(paperBlankTurn('vertical',38,360,bounds)).toBe(0);expect(paperBlankTurn('paginated',38,8,bounds)).toBe(0);
});
it('uses the physical touch contact when Chromium retargets a blank-margin tap onto a nearby clickable paragraph',()=>{
 const {paper,blank}=setup(),p=paper.querySelector('p')!,paragraphClick=vi.fn();
 p.addEventListener('click',paragraphClick);
 Object.defineProperty(document,'elementFromPoint',{configurable:true,value:()=>paper});
 const pointer=(name:string)=>{const e=new Event(name,{bubbles:true});Object.assign(e,{pointerId:1,pointerType:'touch',isPrimary:true,clientX:12,clientY:120});p.dispatchEvent(e);};
 pointer('pointerdown');pointer('pointerup');
 p.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1,clientX:24,clientY:120}));
 expect(paragraphClick).not.toHaveBeenCalled();expect(blank).toHaveBeenCalledOnce();
 Reflect.deleteProperty(document,'elementFromPoint');
});
