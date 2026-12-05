// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {createBookWheelInput} from '@/components/reader/book-wheel-input';

const owned:Array<()=>void>=[];
function fixture(){
 const frame=document.createElement('iframe'),gutter=document.createElement('section');
 document.body.append(frame,gutter);const chapter=frame.contentDocument!,p=chapter.createElement('p');p.textContent='Una página.';chapter.body.append(p);
 const onTurn=vi.fn(),settings={ready:true,time:0};
 const input=createBookWheelInput({enabled:()=>settings.ready,onTurn,clock:()=>settings.time});
 const offHost=input.bind(gutter),offBook=input.bind(chapter);owned.push(offHost,offBook);
 return {gutter,p,chapter,onTurn,settings,offHost,offBook,input,send(x:number,y:number,extra:WheelEventInit={},target:EventTarget=p){
   const e=new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaX:x,deltaY:y,...extra});target.dispatchEvent(e);return e.defaultPrevented;
 }};
}
afterEach(()=>{for(const off of owned.splice(0))off();document.body.replaceChildren();});
it('accumulates tiny horizontal pixel deltas and suppresses browser history from the very first tick',()=>{
 const f=fixture();for(let i=0;i<8;i++){f.settings.time+=12;expect(f.send(9,1)).toBe(true);}
 expect(f.onTurn.mock.calls).toEqual([[1]]);f.settings.time+=340;for(let i=0;i<5;i++)f.send(-13,1);expect(f.onTurn.mock.calls).toEqual([[1],[-1]]);
});
it('consumes long inertial tails, even across the iframe → outer gutter, and rearms only after quiet',()=>{
 const f=fixture();f.send(72,4);for(let i=0;i<27;i++){f.settings.time+=54;expect(f.send(42-i,0,{},i%2?f.gutter:f.p)).toBe(true);}
 expect(f.onTurn).toHaveBeenCalledTimes(1);f.settings.time+=300;f.send(-5,0,{deltaMode:1},f.gutter);expect(f.onTurn.mock.calls).toEqual([[1],[-1]]);
});
it('ignores genuinely diagonal and subthreshold back-and-forth movement, and separates vertical paginated wheel intent',()=>{
 const f=fixture();for(let i=0;i<20;i++)f.send(12,11);expect(f.onTurn).not.toHaveBeenCalled();
 f.settings.time+=300;for(let i=0;i<8;i++){f.send(20,1);f.send(-20,-1);}expect(f.onTurn).not.toHaveBeenCalled();
 f.settings.time+=400;expect(f.send(1,100)).toBe(true);expect(f.onTurn.mock.calls).toEqual([[1]]);
 f.settings.time+=350;f.send(0,-1,{deltaMode:2});expect(f.onTurn.mock.calls).toEqual([[1],[-1]]);
});
it('preserves browser pinch/zoom and modifier gestures, including the unmodified tail of a pinch',()=>{
 const f=fixture();for(const flag of ['ctrlKey','metaKey','shiftKey','altKey']){
   f.settings.time+=400;expect(f.send(100,0,{[flag]:true})).toBe(false);
   f.settings.time+=10;expect(f.send(110,0)).toBe(false);
 }
 expect(f.onTurn).not.toHaveBeenCalled();
});
it('preserves native interaction for selection, inner scrollable content, form elements, and disabled reading states',()=>{
 const f=fixture();const r=f.chapter.createRange();r.selectNodeContents(f.p);f.chapter.getSelection()!.addRange(r);expect(f.send(100,0)).toBe(false);
 f.chapter.getSelection()!.removeAllRanges();f.settings.time+=350;
 const inner=f.chapter.createElement('pre');f.p.append(inner);inner.style.overflowX='auto';Object.defineProperties(inner,{clientWidth:{value:100},scrollWidth:{value:350}});
 expect(f.send(100,0,{},inner)).toBe(false);f.settings.time+=350;
 const input=f.chapter.createElement('input');f.p.append(input);expect(f.send(100,0,{},input)).toBe(false);f.settings.ready=false;f.settings.time+=350;expect(f.send(100,0)).toBe(false);
 expect(f.onTurn).not.toHaveBeenCalled();
});
it('cleans up wheel listeners and CSS guarding browser history for the page and iframe; vertical mode need not install either',()=>{
 const f=fixture();expect(document.querySelector('[data-reader-wheel-guard]')).not.toBeNull();expect(f.chapter.querySelector('[data-reader-wheel-guard]')).not.toBeNull();
 f.offHost();f.offBook();expect(document.querySelector('[data-reader-wheel-guard]')).toBeNull();expect(f.chapter.querySelector('[data-reader-wheel-guard]')).toBeNull();
 expect(f.send(160,0)).toBe(false);expect(f.send(160,0,{},f.gutter)).toBe(false);expect(f.onTurn).not.toHaveBeenCalled();
});
it('does not turn a native/non-cancelable or already-claimed gesture into two navigation actions',()=>{
 const f=fixture();expect(f.send(120,0,{cancelable:false})).toBe(false);expect(f.send(130,0)).toBe(false);
 f.settings.time+=400;const e=new WheelEvent('wheel',{deltaX:120,cancelable:true,bubbles:true});e.preventDefault();f.p.dispatchEvent(e);expect(f.onTurn).not.toHaveBeenCalled();
});
it('uses event-generation time, not handler delivery delay, to group momentum while a busy reader paints',()=>{
 const scope=document.createElement('section');document.body.append(scope);const onTurn=vi.fn();
 const input=createBookWheelInput({enabled:()=>true,onTurn});owned.push(input.bind(scope));
 const perf=vi.spyOn(performance,'now');const tick=(generated:number,delivered:number)=>{
   perf.mockReturnValue(delivered);const e=new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaX:82});Object.defineProperty(e,'timeStamp',{value:generated});scope.dispatchEvent(e);
 };
 try{tick(210,210);tick(258,530);tick(298,846);expect(onTurn.mock.calls).toEqual([[1]]);tick(828,906);expect(onTurn).toHaveBeenCalledTimes(2);}finally{perf.mockRestore();}
});
