// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import WordLookupContent from '@/components/reader/word-lookup-content';
import {useReaderStore} from '@/hooks/use-reader-store';

afterEach(()=>{cleanup();vi.unstubAllGlobals();});

const fixture=()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:true});
 const fetcher=vi.fn(async(url:string)=>{
  if(!url.startsWith('/api/dictionary?'))return Response.json({error:'offline'},{status:503});
  const word=new URL(url,'https://fixture.test').searchParams.get('word')!;
  return Response.json({word,sourceLanguage:'es',definitionLanguage:'zh',definitionLemma:'tener',
   phonetic:'/teˈnemos/',audioUrl:'/audio/tenemos.mp3',meanings:[{partOfSpeech:'verb',definitions:[{definition:'有'}]}]});
 });
 vi.stubGlobal('fetch',fetcher);
 const play=vi.fn(),outerClick=vi.fn(),onSave=vi.fn();
 render(<div onClick={outerClick}><WordLookupContent userId="popup-controls" documentId="book"
  selection={{text:'Tenemos',contextText:'Tenemos libros.',location:'p1'}} entries={[]} pronunciation={{notice:'',play}} onSave={onSave}/></div>);
 return {play,outerClick,onSave,fetcher};
};

it('plays the selected form once from each native control without saving or restarting lookup',async()=>{
 const {play,outerClick,onSave,fetcher}=fixture();
 const ipa=await screen.findByLabelText(/^音标 /);
 const word=within(screen.getByRole('heading',{name:'Tenemos'})).getByRole('button',{name:'Tenemos'});
 const speaker=screen.getByRole('button',{name:'朗读单词'});
 const before=fetcher.mock.calls.length;
 expect(play).not.toHaveBeenCalled();
 for(const button of [word,ipa,speaker]){
  expect(button.tagName).toBe('BUTTON');
  button.focus();
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
 }
 expect(play.mock.calls).toEqual(Array(3).fill(['Tenemos','es','/audio/tenemos.mp3']));
 expect(outerClick).not.toHaveBeenCalled();
 expect(onSave).not.toHaveBeenCalled();
 expect(fetcher).toHaveBeenCalledTimes(before);
});

it('lets keyboard users focus the lookup scroller separately from its controls',async()=>{
 fixture();
 await screen.findByLabelText(/^音标 /);
 const scroll=screen.getByRole('region',{name:'查词内容'});
 expect(scroll.tabIndex).toBe(0);
 scroll.focus();
 expect(document.activeElement).toBe(scroll);
 expect(scroll.contains(screen.getByRole('region',{name:'语境解析'}))).toBe(true);
});
