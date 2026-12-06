// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {projectAdjacentPage} from '@/components/reader/book-page-preview';
function box(left:number,top:number,width:number,height:number){return {left,top,right:left+width,bottom:top+height,width,height,x:left,y:top,toJSON(){return this;}};}
function fixture(){
 const surface=document.createElement('div'),stage=document.createElement('div'),frame=document.createElement('iframe');
 stage.className='epub-container';document.body.append(surface);surface.append(stage);stage.append(frame);
 const book=frame.contentDocument!;book.body.innerHTML='<p>Source</p><p>Quiet water.</p>';
 vi.spyOn(surface,'getBoundingClientRect').mockReturnValue(box(0,0,400,600));
 vi.spyOn(stage,'getBoundingClientRect').mockReturnValue(box(20,10,360,560));vi.spyOn(frame,'getBoundingClientRect').mockReturnValue(box(20,10,1080,560));
 let scan=0;
 const proto=Object.getPrototypeOf(book.createRange());
 Object.defineProperty(proto,'getClientRects',{configurable:true,value:function(this:Range){scan++;const t=this.startContainer;
 return [t.textContent?.includes('Quiet')?box(385,45,76,23):box(23,35,55,23)];}});
 book.querySelectorAll('p').forEach(p=>{vi.spyOn(p,'getBoundingClientRect').mockReturnValue(p.textContent==='Source'?box(12,10,100,50):box(375,12,332,55));});
 return {surface,stage,frame,book,scan:()=>scan};
}
afterEach(()=>{document.body.replaceChildren();vi.restoreAllMocks();});
it('projects only already typeset text from the adjacent screen, mapped into the identical local page rectangle',()=>{
 const {surface,book}=fixture();const before=book.body.innerHTML;const leaf=projectAdjacentPage(surface,1,{budgetMs:1000});
 expect(leaf?.textContent).toBe('Quiet water.');expect(leaf?.getAttribute('aria-hidden')).toBe('true');expect(leaf?.inert).toBe(true);
 const line=leaf!.querySelector('span')!;expect(line.style.left).toBe('45px');expect(line.style.top).toBe('55px');expect(book.body.innerHTML).toBe(before);
});
it('keeps the paper blank when the neighboring viewport is not rendered or when budget is exhausted (never a partial reconstruction)',()=>{
 const {surface,frame}=fixture();expect(projectAdjacentPage(surface,-1)).toBe(null);
 expect(projectAdjacentPage(surface,1,{maxRuns:0,budgetMs:1000})).toBe(null);frame.remove();expect(projectAdjacentPage(surface,1)).toBe(null);
});
it('uses neutral paper for unsupported assets instead of obscuring or fabricating part of the next page',()=>{
 const {surface,book}=fixture();const image=book.createElement('img');book.body.append(image);
 vi.spyOn(image,'getBoundingClientRect').mockReturnValue(box(385,100,55,68));expect(projectAdjacentPage(surface,1,{budgetMs:1000})).toBe(null);
});
it('leaves the curl back neutral instead of painting only half of a bilingual page',()=>{
 const {surface,book}=fixture();book.querySelectorAll('p')[1].setAttribute('data-reader-bilingual-active','on');
 expect(projectAdjacentPage(surface,1,{budgetMs:1000})).toBeNull();
});
