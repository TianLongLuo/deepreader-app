import {describe,it,expect} from 'vitest';
import {projectLemmaSenses,projectSurfaceParts} from '@/server/reading-assistant/project-lemma-senses';

const project=(lemma:string,original:string,lang:'en'|'es',def:'zh'|'en',baseParts:string[],surface:string[],lines:string[])=>
 projectLemmaSenses(lemma,lang,def,[original,'',baseParts,lines],surface,lines);
describe('a verified lemma does not verify every merged dictionary sense',()=>{
 it('declines uppercase collisions instead of teaching DRESS the medical acronym for dresses',()=>{
  expect(project('dress','DRESS','en','en',['noun','verb'],['noun','verb'],['(medicine) acronym of drug reaction with eosinophilia and systemic symptoms.','(transitive)','(reflexive, intransitive, obsolete) To prepare (oneself); to make ready.','(countable)'])).toEqual([]);
 });
 it('omits aliases, proper names and POS-only placeholders even when the headword matches',()=>{
  expect(project('sign','sign','en','en',['noun'],['noun'],['(heraldry) A heraldic sign.','A surname.','(countable)','(texting) Initialism of something.'])).toEqual(['(heraldry) A heraldic sign.']);
 });
 it('keeps the meaning of common single-class Spanish verbs without a translation rule',()=>{
  expect(project('hablar','hablar','es','zh',['verb'],['verb'],['說話；交談','說，講（某種語言）'])).toEqual(['說話；交談','說，講（某種語言）']);
  expect(project('remeter','remeter','es','en',['verb'],['verb'],['to reinsert','to tuck'])).toEqual(['to reinsert','to tuck']);
 });
 it('keeps only the attested surface POS for Chinese tagged glosses, including multiline ECDICT records',()=>{
  const senses=['vi. 去, 走, 达到','vt. 以...打赌','n. 去, 尝试'];
  expect(project('go','go','en','zh',[],['verb'],senses)).toEqual(senses.slice(0,2));
  expect(project('country','country','en','zh',[],['noun'],['n. 国家, 乡村\na. 乡下的','[计] 一个命令'])).toEqual(['n. 国家, 乡村']);
  expect(project('ver','ver','es','zh',['verb','noun'],['verb'],['vt. 看见，查看','vi. 有视力','m. 视觉，样子'])).toEqual(['vt. 看见，查看','vi. 有视力']);
 });
 it('keeps a word with an unlabeled technical translation without conflating known incompatible parts',()=>{
  expect(project('defragment','defragment','en','zh',[],['verb'],['[计] 消除碎化程序'])).toEqual(['[计] 消除碎化程序']);
  expect(project('sample','sample','en','en',['adj'],['verb'],['illustrative'])).toEqual([]);
 });
 it('is conservative on merged senses even if several bear a plausible interpretation',()=>{
  expect(project('ser','ser','es','zh',['verb','noun'],['verb'],['是','生物','价值'])).toEqual([]);
  expect(project('ser','ser','es','en',['verb','noun'],['verb'],['(copulative) to be','a being, organism','value, worth'])).toEqual(['(copulative) to be']);
  expect(project('hello','hello','en','en',['noun','verb'],[],['a greeting','To greet.'])).toEqual([]);
 });
 it('does not infer a verb in contradiction with the only declared POS, and keeps a noun identifiable in mixed classes',()=>{
  expect(project('named','named','en','en',['name'],['verb'],['To be named after a village.'])).toEqual([]);
  expect(project('country','country','en','en',['noun','adj'],['noun'],['A large area regarded as distinct from other areas.','Rural.'])).toEqual(['A large area regarded as distinct from other areas.']);
 });
 it('does not borrow a merged surname or unrelated abbreviation bundled with a real sense',()=>{
  expect(project('bueno','bueno','es','zh',['adj','name'],['adj'],['好','bueno/na\nadj. 好的，有用的','姓氏'])).toEqual(['adj. 好的，有用的']);
 });
});
describe('surface part of speech comes from attested grammar, not suffix guessing',()=>{
 it('uses reliable existing surface labels',()=>{
  expect(projectSurfaceParts(['det'],['cualquiera的短尾形式'])).toEqual(['det']);
  expect(projectSurfaceParts(['noun','verb'],['plural of dress','third-person singular simple present indicative of dress'])).toEqual(['noun','verb']);
 });
 it('recovers the verbal surface of went from the Chinese grammar and handles traditional forms',()=>{
  expect(projectSurfaceParts([],['go的过去式'])).toEqual(['verb']);
  expect(projectSurfaceParts(['unknown'],['hablar 的第一人稱複數現在時直陳式'])).toEqual(['verb']);
  expect(projectSurfaceParts([],['simple past of go'])).toEqual(['verb']);
  expect(projectSurfaceParts([],['n. foo的复数形式'])).toEqual(['noun']);
 });
 it('does not guess the surface POS from unknown relation types or generic Spanish plural alone',()=>{
  expect(projectSurfaceParts([],['plural of cualquiera'])).toEqual([]);
  expect(projectSurfaceParts([],['unknown'])).toEqual([]);
 });
});
