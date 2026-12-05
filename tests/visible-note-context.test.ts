// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {visibleNoteContext,registerPdfContext} from '@/components/reader/visible-note-context';
afterEach(()=>{document.body.replaceChildren();vi.restoreAllMocks();});
type Box={x:number;y:number;text:string};
const rect=(x:number,y:number,w:number,h:number)=>new DOMRect(x,y,w,h);
function box(el:Element,r:DOMRect){vi.spyOn(el,'getBoundingClientRect').mockReturnValue(r);}
function contents(root:Element,items:Box[]){
 const doc=root.ownerDocument,positions=new Map<Text,Box>();
 for(const item of items){const p=doc.createElement('p');p.setAttribute('data-pdf-selection-key',item.text);p.textContent=item.text;root.append(p);positions.set(p.firstChild as Text,item);}
 Object.defineProperty(doc.defaultView!.Range.prototype,'getClientRects',{configurable:true,value:function(this:Range){
  const item=positions.get(this.startContainer as Text);if(!item)return [];
  return Array.from({length:this.endOffset-this.startOffset},(_,i)=>rect(item.x+(this.startOffset+i)*8,item.y,8,10));
 }});
}
function surface(markup:string){document.body.innerHTML='<main><div data-reading-body>'+markup+'</div></main>';const root=document.querySelector('main')!;
 box(root.querySelector('[data-reading-body]')!,rect(0,0,160,80));return root;}
it('reads both visible EPUB columns, clips a single text node across a column boundary, and ignores preloaded chapters',()=>{
 const root=surface('<div data-book-paper><div class="epub-container"><iframe></iframe><iframe></iframe></div></div>');
 for(const s of ['[data-book-paper]','.epub-container'])box(root.querySelector(s)!,rect(0,0,160,80));
 const [f,other]=root.querySelectorAll('iframe');box(f,rect(-160,0,480,80));box(other,rect(320,0,160,80));
 contents(f.contentDocument!.body,[{x:8,y:10,text:'Before'},{x:160,y:10,text:'Left'},{x:240,y:10,text:'Right'},{x:304,y:38,text:'OKSecret'}]);
 contents(other.contentDocument!.body,[{x:0,y:10,text:'After'}]);
 expect(visibleNoteContext(root,'epub')).toBe('Left Right OK');
});
it('clips vertical EPUB pages and a mobile notebook covering the lower part of the viewport',()=>{
 const root=surface('<div data-book-paper><iframe></iframe></div>');box(root.querySelector('[data-book-paper]')!,rect(0,0,160,80));const f=root.querySelector('iframe')!;box(f,rect(0,-400,160,800));
 const sheet=document.createElement('aside');sheet.id='reader-notebook';root.append(sheet);box(sheet,rect(0,45,160,35));
 contents(f.contentDocument!.body,[{x:10,y:300,text:'Previous'},{x:10,y:410,text:'Now'},{x:10,y:460,text:'Covered'},{x:10,y:600,text:'Later'}]);
 expect(visibleNoteContext(root,'epub')).toBe('Now');
});
it('reads only visible PDF prose, not the surrounding page labels, title, or text behind an unseen canvas',()=>{
 const root=surface('<div data-pdf-text-scroll><h1>Metadata title</h1></div>');const scroll=root.querySelector('[data-pdf-text-scroll]')!;box(scroll,rect(0,0,160,80));
 contents(scroll,[{x:4,y:-12,text:'Previous'},{x:4,y:30,text:'Current'},{x:4,y:110,text:'Next'}]);
 expect(visibleNoteContext(root,'pdf-text')).toBe('Current');expect(visibleNoteContext(root,'pdf-original',2)).toBe('');
});
it('does not use stale, offscreen, or unlabeled text from the original PDF; returns nothing for a scan',()=>{
 const root=surface('<div data-pdf-canvas-scroll><canvas></canvas></div>');const c=root.querySelector('canvas')!,s=c.parentElement!;
 box(s,rect(0,0,160,80));box(c,rect(0,-80,160,240));
 const forget=registerPdfContext(c,2,160,240,[{left:0,top:5,right:48,bottom:15,text:'Earlier'},{left:0,top:100,right:48,bottom:110,text:'Here'},{left:0,top:205,right:48,bottom:215,text:'Later'}]);
 expect(visibleNoteContext(root,'pdf-original',1)).toBe('');expect(visibleNoteContext(root,'pdf-original',2)).toBe('Here');
 forget();expect(visibleNoteContext(root,'pdf-original',2)).toBe('');
});
