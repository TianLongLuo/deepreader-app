// @vitest-environment jsdom
import {afterEach, expect, it} from 'vitest';
import {createElement} from 'react';
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {readingFlowOptions} from '@/components/reader/reading-flow';
import {readReadingPreferences, useReadingPreferences} from '@/components/reader/reading-preferences';
import {bookReaderGutter, bookSingleMeasure, bookTypographyCss} from '@/components/reader/epub-reader-presentation';
import {BookAppearanceControls} from '@/components/reader/book-appearance-controls';
import {useReaderStore} from '@/hooks/use-reader-store';
const original = useReaderStore.getState();
afterEach(()=>{cleanup();localStorage.clear();useReaderStore.setState(original);});
it('starts new readers in book serif; an existing v1 record keeps its previous type and options',()=>{
 expect(readReadingPreferences('new',localStorage)).toMatchObject({bookFont:'serif',pageWidth:'comfortable',spread:'auto',pageTurn:'curl'});
 const saved={flow:'vertical',semanticFlip:true,autoPronounce:true,targets:{en:'zh',es:'es'}};
 localStorage.setItem('deepreader-reading:old',JSON.stringify({version:1,preferences:saved}));
 expect(readReadingPreferences('old',localStorage)).toMatchObject({...saved,bookFont:'system',pageWidth:'comfortable',spread:'auto',pageTurn:'curl'});
 localStorage.setItem('deepreader-reading:invalid',JSON.stringify({version:1,preferences:{...saved,spread:'unsafe',pageTurn:'spin',pageWidth:'110%',bookFont:'url()'}}));
 expect(readReadingPreferences('invalid',localStorage)).toMatchObject({...saved,spread:'auto',pageTurn:'curl',pageWidth:'comfortable',bookFont:'system'});
});
it('uses real native columns in pagination, never forces two narrow columns in a small viewport',()=>{
 expect(readingFlowOptions('paginated','auto')).toMatchObject({spread:'auto',minSpreadWidth:1040});
 expect(readingFlowOptions('paginated','single').spread).toBe('none');
 expect(readingFlowOptions('paginated','double')).toMatchObject({spread:'auto',minSpreadWidth:840});
 expect(readingFlowOptions('vertical','double').spread).toBe('none');
});
it('sets a centered readable measure in outer gutters; type styles never alter EPUB column geometry',()=>{
 expect(bookReaderGutter('narrow','single','paginated')).toContain(bookSingleMeasure('narrow'));
 expect(bookReaderGutter('comfortable','double','vertical')).toBe(bookReaderGutter('comfortable','single','paginated'));
 expect(bookReaderGutter('wide','double','paginated')).not.toBe(bookReaderGutter('wide','single','paginated'));
 const css=bookTypographyCss({bookFont:'serif',fontSize:24,lineHeight:1.9});
 expect(css).toContain('Georgia'); expect(css).toContain('24px'); expect(css).toContain('1.9'); expect(css).not.toMatch(/width|column|overflow|transform/);
});
function App({id,format}:{id:string;format:'epub-reflowable'|'pdf-original'|'epub-fixed'|'pdf-text'}){
 return createElement(BookAppearanceControls,{controller:useReadingPreferences(id),format});
}
it('stores appearance per reader while sharing paper, type size, and leading with existing controls',()=>{
 const view=render(createElement(App,{id:'style-alice',format:'epub-reflowable'}));
 expect((screen.getByLabelText('正文字体') as HTMLSelectElement).value).toBe('serif');
 fireEvent.change(screen.getByLabelText('正文字体'),{target:{value:'system'}});
 fireEvent.change(screen.getByLabelText('页宽'),{target:{value:'narrow'}});
 fireEvent.change(screen.getByLabelText('分页布局'),{target:{value:'single'}});
 fireEvent.change(screen.getByLabelText('翻页效果'),{target:{value:'fade'}});
 fireEvent.click(screen.getByRole('button',{name:'增大字号'}));
 fireEvent.click(screen.getByRole('button',{name:'夜间'}));
 fireEvent.change(screen.getByLabelText('行距'),{target:{value:'2'}});
 expect(useReaderStore.getState()).toMatchObject({fontSize:19,lineHeight:2,theme:'dark'});
 expect(readReadingPreferences('style-alice',localStorage)).toMatchObject({bookFont:'system',pageWidth:'narrow',spread:'single',pageTurn:'fade'});
 view.rerender(createElement(App,{id:'style-bob',format:'epub-reflowable'}));
 expect((screen.getByLabelText('正文字体') as HTMLSelectElement).value).toBe('serif');
 view.rerender(createElement(App,{id:'style-alice',format:'epub-reflowable'}));
 expect((screen.getByLabelText('翻页效果') as HTMLSelectElement).value).toBe('fade');
 act(()=>window.dispatchEvent(new StorageEvent('storage',{key:'deepreader-reading:style-alice',newValue:JSON.stringify({version:1,preferences:{...readReadingPreferences('style-alice',localStorage),flow:'vertical'}})})));
 expect(screen.queryByLabelText('翻页效果')).toBeNull(); expect(screen.queryByLabelText('分页布局')).toBeNull(); expect(screen.getByLabelText('正文字体')).toBeTruthy();
});
it.each(['epub-fixed','pdf-original'] as const)('does not promise reflow for %s',format=>{
 render(createElement(App,{id:'fixed',format}));expect(screen.queryByLabelText('正文字体')).toBeNull();expect(screen.queryByLabelText('翻页效果')).toBeNull();
});
