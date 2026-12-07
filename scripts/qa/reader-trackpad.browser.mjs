/** Trusted Chromium wheel events through the real EPUB iframe, synthetic books only.
 * The browser does not expose macOS momentum metadata, so send a long decaying sequence. */
export async function runReaderTrackpadQA(page, base='http://127.0.0.1:3018'){
  const origin=new URL(base);
  if(origin.protocol!=='http:'||origin.hostname!=='127.0.0.1')throw Error('Loopback reader fixture only');
  const context=await page.context().browser().newContext({viewport:{width:1152,height:788}});
  const test=await context.newPage();
  const result={};
  const assert=(yes,message,state)=>{if(!yes)throw Error(message+': '+JSON.stringify(state));};
  const ready=()=>test.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready'&&window.qa?.savedProgress()?.location,null,{timeout:12000});
  const stats=()=>test.evaluate(()=>{
    const stage=document.querySelector('.epub-container');
    return {x:stage.scrollLeft,y:stage.scrollTop,step:qa.geometry()?.screenStep,axis:qa.geometry()?.axis,cfi:qa.savedProgress()?.location,href:location.href};
  });
  const resetWheelTrace=()=>test.evaluate(()=>{
    window.wheelTrace=[];
    for(const scope of [document,...Array.from(document.querySelectorAll('iframe'),f=>f.contentDocument).filter(Boolean)]){
      scope.addEventListener('wheel',e=>{
        if(e.isTrusted)window.wheelTrace.push({frame:scope!==document,claimed:e.defaultPrevented,ctrl:e.ctrlKey});
        // Do not change the system/browser zoom while testing. Record the reader's
        // decision first; this unrelated bubble listener then absorbs only the test pinch.
        if(e.ctrlKey)e.preventDefault();
      },{passive:false});
    }
  });
  const pause=ms=>test.waitForTimeout(ms);
  const point=()=>test.evaluate(()=>{const s=document.querySelector('.epub-container').getBoundingClientRect();return {x:s.left+s.width*.53,y:s.top+s.height*.53};});
  const gesture=async(x,y,n=1,gap=20)=>{for(let i=0;i<n;i++){await test.mouse.wheel(x,y);await pause(gap);}};
  try{
    await test.goto(origin.origin+'/?lang=en&case=wheel-synthetic-'+Date.now());await ready();await pause(280);await resetWheelTrace();
    const first=await stats(),pos=await point();await test.mouse.move(pos.x,pos.y);
    await gesture(9,1,8,16);
    // Do not leave an idle gap here: this same gesture continues over the parent gutter.
    await test.mouse.move(2,pos.y);for(let i=0;i<18;i++)await gesture(34-i,0,1,36);
    await pause(380);const once=await stats();assert(Math.abs(once.x-first.x-first.step)<4,'horizontal/long inertia must turn exactly one spread',{first,once});
    await test.mouse.move(pos.x,pos.y);await gesture(-14,1,5);await pause(440);
    const back=await stats();assert(Math.abs(back.x-first.x)<3&&back.href===first.href,'reverse must go back exactly one spread',{first,back});
    await gesture(-75,0);await pause(430);const boundary=await stats();assert(boundary.x===back.x&&boundary.href===first.href,'book boundary escaped',{boundary});
    await gesture(13,12,12);await pause(360);const diagonal=await stats();assert(diagonal.x===boundary.x&&diagonal.cfi===boundary.cfi,'diagonal unexpectedly turned',{diagonal});
    const cdp=await context.newCDPSession(test);await cdp.send('Input.dispatchMouseEvent',{type:'mouseWheel',...pos,deltaX:0,deltaY:90,modifiers:2});await pause(320);await cdp.detach();
    const trace=await test.evaluate(()=>window.wheelTrace);assert(trace.some(e=>e.frame&&e.claimed)&&trace.some(e=>!e.frame&&e.claimed)&&trace.some(e=>e.ctrl&&!e.claimed),'gesture path or pinch ownership incorrect',trace);
    // Put the pointer on the book once. Each swipe has a decaying tail,
    // with far less than the old 240 ms wait between separate gestures.
    await test.mouse.move(pos.x,pos.y);
    async function swipes(direction,count){
      for(let i=0;i<count;i++){
        for(const delta of [20,32,45,36,25,17,11,8,5,3,2])await gesture(delta*direction,1,1,16);
        if(i<count-1)await pause(90);
      }
      await pause(430);
      return stats();
    }
    const forward=await swipes(1,3);
    assert(Math.abs(forward.x-first.x-3*first.step)<4,'three distinct stationary-pointer swipes must turn exactly three spreads',{first,forward});
    const reverse=await swipes(-1,3);
    assert(Math.abs(reverse.x-first.x)<4,'three reverse swipes must return without moving the pointer',{first,forward,reverse});
    result.paginated={oneSpread:once.x-first.x,returned:back.x,consecutiveForward:3,consecutiveReverse:3,boundaryStayed:true,diagonalIgnored:true,pinchPassthrough:true};
    await test.evaluate(()=>localStorage.setItem('deepreader-reading:fixture-reader',JSON.stringify({version:1,preferences:{flow:'vertical',semanticFlip:false,targets:{en:'en',es:'en'}}})));
    await test.reload();await ready();await test.waitForFunction(()=>qa.geometry()?.axis==='vertical',null,{timeout:7000});await resetWheelTrace();const vert=await stats(),vp=await point();
    await test.mouse.move(vp.x,vp.y);await test.mouse.wheel(0,425);
    await test.waitForFunction(y=>document.querySelector('.epub-container').scrollTop>y+50,vert.y,{timeout:2500});
    const verticalTrace=await test.evaluate(()=>window.wheelTrace);assert(verticalTrace.some(e=>e.frame&&!e.claimed),'vertical wheel intercepted',verticalTrace);
    result.vertical={native:true,scrolled:(await stats()).y-vert.y};return result;
  }finally{await context.close();}
}
