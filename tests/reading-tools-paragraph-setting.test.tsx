// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import ReadingTools from '@/components/reader/reading-tools';
import {ReadingModeControls} from '@/components/reader/reading-mode-controls';
import {useReadingPreferences} from '@/components/reader/reading-preferences';

const noop=()=>{};
function Both({supported=true,flip=false}:{supported?:boolean;flip?:boolean}){
 const {preferences,setParagraphAnalysis}=useReadingPreferences('utility-paragraph-reader');
 return <>
  <section aria-label="Aa"><ReadingModeControls format={supported?'epub-reflowable':'pdf-original'} preferences={preferences} sourceLanguage="en" busy={false} status="" onFlow={noop} onFlip={noop} onTarget={noop} onRetry={noop} onParagraphAnalysis={setParagraphAnalysis}/></section>
  <ReadingTools initialTab="settings" documentId="test" selection={null} open embedded entries={[]} onSave={async()=>{}} onDelete={async()=>{}} onRestoreSelection={noop} onJump={noop} onOpen={noop} onClose={noop} onQuote={noop}
   paragraphAnalysis={supported?{checked:preferences.paragraphAnalysis,paused:flip,onChange:setParagraphAnalysis}:undefined}/>
 </>;
}
afterEach(()=>{cleanup();localStorage.clear();vi.restoreAllMocks();});
it('uses the same preference from Aa and reading tools, and only advertises actions that will work',()=>{
 const {rerender}=render(<Both/>);const tools=within(screen.getByRole('complementary',{name:'阅读工具'})),aa=within(screen.getByRole('region',{name:'Aa'})), box=()=>tools.getByRole('checkbox',{name:'整段分析'}) as HTMLInputElement;
 expect(box().checked).toBe(false);fireEvent.click(tools.getByRole('button',{name:'AI 阅读'}));expect(tools.queryByText(/点击段落标记/)).toBeNull();
 fireEvent.click(tools.getByRole('button',{name:'设置'}));fireEvent.click(box());
 const first=aa.getByRole('checkbox',{name:'整段分析'}) as HTMLInputElement;expect(first.checked).toBe(true);
 fireEvent.click(tools.getByRole('button',{name:'AI 阅读'}));expect(tools.getByText(/点击段落标记/)).toBeTruthy();
 rerender(<Both flip/>);expect(tools.queryByText(/点击段落标记/)).toBeNull();expect(tools.getByText(/语义翻牌/)).toBeTruthy();
 fireEvent.click(tools.getByRole('button',{name:'设置'}));expect(box().checked).toBe(true);fireEvent.click(first);expect(box().checked).toBe(false);
 expect(JSON.parse(localStorage.getItem('deepreader-reading:utility-paragraph-reader')!).preferences.paragraphAnalysis).toBe(false);
 rerender(<Both supported={false}/>);expect(tools.queryByRole('checkbox',{name:'整段分析'})).toBeNull();
});
