// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import StudyDock from '@/components/reader/study-dock';
import {floatingPanelLayout,type StudyAnchor} from '@/components/reader/floating-study-layout';
import {useReaderStore} from '@/hooks/use-reader-store';
import type {AnchorHandle} from '@/components/reader/selection-anchor';

const first={left:130,right:184,top:124,bottom:150}, second={left:763,right:809,top:520,bottom:548};
const input=(anchor:StudyAnchor,handle?:AnchorHandle)=><StudyDock panel={null} open side="right" title="查词" onClose={()=>{}} anchor={anchor} anchorHandle={handle}>书页</StudyDock>;
const getBox=()=>{const {style}=screen.getByRole('region',{name:'查词'});return Object.fromEntries(['left','top','width','height'].map(k=>[k,parseFloat(style.getPropertyValue(k))]));};
beforeEach(()=>{
 useReaderStore.setState({studyPinned:false});
 vi.stubGlobal('innerWidth',1200);vi.stubGlobal('innerHeight',820);
 vi.stubGlobal('ResizeObserver',class{observe(){} disconnect(){}});
 vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue(new DOMRect(0,0,1200,820));
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();});
it('uses the new click snapshot when the live word Range has no rectangle',()=>{
 const handle={measure:()=>null,focus:vi.fn(),dispose:vi.fn()};
 const view=render(input(first,handle));
 expect(getBox()).toMatchObject(floatingPanelLayout(1200,820,{width:360,height:480},'right',first,{flow:'paginated',kind:'word'}));
 view.rerender(input(second,{...handle}));
 expect(getBox()).toMatchObject(floatingPanelLayout(1200,820,{width:360,height:480},'right',second,{flow:'paginated',kind:'word'}));
});
it('pins the dragged word card in place when the next word is clicked, and resumes following when unpinned',()=>{
 const view=render(input(first));
 fireEvent.keyDown(screen.getByLabelText('拖动学习浮窗'),{key:'ArrowRight'});
 const moved=getBox();fireEvent.click(screen.getByRole('button',{name:'固定浮窗'}));
 expect(getBox()).toEqual(moved);
 view.rerender(input(second));expect(getBox()).toEqual(moved);
 fireEvent.click(screen.getByRole('button',{name:'取消固定'}));expect(getBox()).not.toEqual(moved);
});
it('keeps the card within the visible portion of a zoomed and panned viewport',()=>{
 const vv=Object.assign(new EventTarget(),{offsetLeft:520,offsetTop:260,width:390,height:380});
 vi.stubGlobal('visualViewport',vv);
 render(input({left:564,right:604,top:320,bottom:345}));
 const b=getBox();expect(b.left).toBeGreaterThanOrEqual(520);expect(b.left+b.width).toBeLessThanOrEqual(910);expect(b.top).toBeGreaterThanOrEqual(260);expect(b.top+b.height).toBeLessThanOrEqual(640);
});

it('still reanchors a pinned paragraph after the source moves',()=>{
 vi.useFakeTimers();
 try{
  let source=first;
  const h={measure:()=>source,focus:vi.fn(),dispose:vi.fn()};
  render(<StudyDock open side="right" kind="paragraph" title="查词" onClose={()=>{}} anchor={first} anchorHandle={h} panel={null}>书页</StudyDock>);
  fireEvent.click(screen.getByRole('button',{name:'固定浮窗'}));
  fireEvent.keyDown(screen.getByLabelText('拖动学习浮窗'),{key:'ArrowRight'});
  const moved=getBox();source=second;act(()=>vi.advanceTimersByTime(200));
  expect(getBox()).not.toEqual(moved);
 }finally{vi.useRealTimers();}
});
