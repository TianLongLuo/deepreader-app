// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import ReaderToolbar from '@/components/reader/reader-toolbar';
import StudyDock from '@/components/reader/study-dock';

afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();});
it('keeps the study scrollport in the page stack, below the separately opened reader controls',()=>{
 vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
 vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue(new DOMRect(0,0,390,740));
 const noop=()=>{};
 const {container}=render(<div>
  <ReaderToolbar title="图书" immersive={false} appearanceControls={<label>整段分析<input type="checkbox" /></label>}
   onPrevious={noop} onNext={noop} onBookmark={noop} onContents={noop} onFullscreen={noop}/>
  <StudyDock open side="right" title="段落解析" kind="paragraph" onClose={noop} panel={<div>内容</div>}>书页</StudyDock>
 </div>);
 fireEvent.click(screen.getByRole('button',{name:'展开阅读工具栏'}));fireEvent.click(screen.getByRole('button',{name:'字体与版式'}));
 const region=screen.getByRole('region',{name:'段落解析'}),setting=screen.getByRole('checkbox',{name:'整段分析'}),layout=region.closest<HTMLElement>('[data-study-layout]')!;
 const chrome=setting.closest<HTMLElement>('[data-reader-chrome]')!;
 expect(layout.parentElement).toBe(chrome.parentElement);expect(container.contains(chrome)).toBe(true);
 // A nested z-index (including the dock’s resize shield) must never escape above Aa.
 expect(getComputedStyle(layout).isolation).toBe('isolate');
});
