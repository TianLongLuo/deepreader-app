// @vitest-environment jsdom
import {afterEach,expect,it} from 'vitest';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import WordPartsNote from '@/components/reader/word-parts-note';
import type {WordPartsGuide} from '@/lib/word-parts/types';
afterEach(cleanup);
it('announces Spanish lexemes in Spanish while the memory cue follows the chosen definition language',()=>{
 const guide:WordPartsGuide={lemma:'relectura',source:'editorial',parts:[
  {kind:'prefix',text:'re-',gloss:['再','again']},{kind:'base',text:'lectura',gloss:['阅读','reading'],family:[{word:'leer',gloss:['读','read']}]}],meaning:['再读一遍','reading again']};
 render(<WordPartsNote guide={guide} word="relecturas" sourceLanguage="es" language="zh"/>);
 const cue=screen.getByRole('button',{name:/阅读/});expect(within(cue).getByText('lectura').lang).toBe('es');
 fireEvent.click(cue);expect(screen.getByText('leer').lang).toBe('es');
 expect(screen.getByText('relectura').lang).toBe('es');
});
it('presents a confirmed inflection as a lemma, never as a decomposition',()=>{
 const guide:WordPartsGuide={lemma:'tener',parts:[],source:'wiktionary',formOf:{lemma:'tener',label:['原形','Base form']}};
 render(<WordPartsNote word="tenemos" sourceLanguage="es" language="zh" guide={guide}/>);
 expect(screen.getByText('tener').lang).toBe('es');expect(screen.queryByRole('group',{name:'构词'})).toBeNull();
});
