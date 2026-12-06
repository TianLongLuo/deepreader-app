import {describe, expect, it} from 'vitest';
import {verifiedDictionaryLemma as lemma, verifiedChineseGlossLemma as fromZh, separateEnglishApocopeGloss as splitApocope, separateChineseApocopeGloss as splitChineseApocope} from '@/server/reading-assistant/dictionary-lemma';

// The compact dictionaries provide English-language morphology metadata for
// both languages. These examples are actual records, not suffix-generations.
describe('unique dictionary-attested lookup lemmas',()=>{
 it.each([
  ['tenemos','first-person plural present indicative of tener','tener'],
  ['vimos','first-person plural preterite indicative of ver','ver'],
  ['entendieron','third-person plural preterite indicative of entender','entender'],
  ['vivimos','first-person plural present/preterite indicative of vivir','vivir'],
  ['seríamos','first-person plural conditional of ser','ser'],
  ['piensa','inflection of pensar:','pensar'],
  ['seamos','inflection of ser:','ser'],
  ['oímos','first-person plural present/preterite indicative of oi\u0301r','oír'],
  ['dímelo','second-person singular imperative of decir combined with indirect object me and direct object lo','decir'],
  ['háblame','second-person singular imperative of hablar combined with me','hablar'],
  ['teniéndolo','gerund of tener combined with lo','tener'],
  ['tenerlo','infinitive of tener combined with lo','tener'],
  ['mariposas','plural of mariposa','mariposa'],
  ['pequeñas','feminine plural of pequeño','pequeño'],
 ])('uses the indicated Spanish dictionary entry for %s',(surface,gloss,target)=>{
  expect(lemma(surface,'es',[gloss])).toBe(target);
 });
 it('coalesces compatible glosses pointing to exactly the same headword',()=>{
  expect(lemma('bonitos','es',['masculine plural of bonito','plural of bonito'])).toBe('bonito');
  expect(lemma('wrote','en',['simple past of write','(now colloquial and nonstandard) past participle of write'])).toBe('write');
  expect(lemma('dresses','en',['plural of dress','third-person singular simple present indicative of dress'])).toBe('dress');
 });
 it.each([
  ['employees','plural of employee','employee'],
  ['kept','simple past and past participle of keep','keep'],
  ['re-ran','simple past of re-run','re-run'],
  ['sneeziest','superlative form of sneezy: most sneezy','sneezy'],
  ['taller','comparative form of tall: more tall','tall'],
 ])('recognizes attested English inflections for %s',(surface,gloss,target)=>{
  expect(lemma(surface,'en',[gloss])).toBe(target);
 });
 it('rejects homographs, real independent senses, non-inflectional relations and malformed evidence',()=>{
  expect(lemma('fui','es',['first-person singular preterite indicative of ir','first-person singular preterite indicative of ser'])).toBeUndefined();
  expect(lemma('lives','en',['plural of life','third-person singular simple present indicative of live'])).toBeUndefined();
  expect(lemma('luces','es',['plural of luz','second-person singular present indicative of lucir'])).toBeUndefined();
  expect(lemma('trabajo','es',['work, job','first-person singular present indicative of trabajar'])).toBeUndefined();
  expect(lemma('saw','en',['A tool used for cutting hard substances.','simple past of see'])).toBeUndefined();
  expect(lemma('fué','es',['superseded spelling of fue, deprecated in 1952 by the Royal Spanish Academy'])).toBeUndefined();
  expect(lemma('importantly','en',['In an important manner.'])).toBeUndefined();
  expect(lemma('bonitas','es',[])).toBeUndefined();
  expect(lemma('tiene','es',['third-person singular present indicative of tener and another verb'])).toBeUndefined();
  expect(lemma('dímelo','es',['second-person singular imperative of decir combined with words borrowed from somewhere'])).toBeUndefined();
  expect(lemma('tomaré','es',['inflection of tomaré:'])).toBeUndefined();
 });
});

describe('unambiguous Chinese dictionary form-of evidence',()=>{
 it.each([
  ['hablamos','hablar 的第一人稱複數現在時/簡單過去時直陳式','hablar'],
  ['oímos','oír 的第一人称复数现在时/简单过去时直陈式','oír'],
  ['trastabillease','trastabillear 的第一人稱/第三人稱單數過去未完成時虛擬式','trastabillear'],
  ['revoloteés','revolotear 的第二人稱單數voseo現在時虛擬式','revolotear'],
  ['tangido','tangir 的過去時分詞','tangir'],
  ['sofocados','sofocado 的陽性複數','sofocado'],
 ])('recognizes written Spanish form metadata for %s',(w,gloss,base)=>{
   expect(fromZh(w,'es',[gloss])).toBe(base);
 });
 it('accepts English metadata with no independent or competing senses',()=>{
  expect(fromZh('bonuses','en',['n. bonus的复数形式'])).toBe('bonus');
  expect(fromZh('pharynges','en',['pharynx 的复数'])).toBe('pharynx');
  expect(fromZh('spilled','en',['spill的过去式和过去分词'])).toBe('spill');
  expect(fromZh('larger','en',['large的比较级'])).toBe('large');
  expect(fromZh('happiest','en',['happy的最高级'])).toBe('happy');
  expect(fromZh('biggest','en',['big的最高级'])).toBe('big');
  expect(fromZh('best','en',['good的最高级'])).toBe('good');
  expect(fromZh('outbade','en',['outbid的过去式'])).toBe('outbid');
  expect(fromZh('vertigines','en',['vertigo 的复数'])).toBe('vertigo');
 });
 it('vetoes visibly misspelled degree headwords in the shipped ECDICT records',()=>{
  expect(fromZh('hareiest','en',['hardy 的最高级'])).toBeUndefined();
  expect(fromZh('chilliset','en',['chilly 的最高级'])).toBeUndefined();
 });
 it('rejects partial, ambiguous, cross-language and non-inflectional Chinese evidence',()=>{
  expect(fromZh('shoded','en',['shoe 的过去式和过去分词','adj. 穿着鞋的'])).toBeUndefined();
  expect(fromZh('llamé','es',['第一人稱單數簡單過去時直陳式'])).toBeUndefined();
  expect(fromZh('viejitas','es',['viejito 的陰性複數','viejita 的複數'])).toBeUndefined();
  expect(fromZh('chicas','es',['chico 的陰性等價詞'])).toBeUndefined();
  expect(fromZh('cafés','es',['cafe 或 café 的複數'])).toBeUndefined();
  expect(fromZh('spilled','en',['溢出的；spill的过去式和过去分词'])).toBeUndefined();
  expect(fromZh('hablamos','en',['hablar 的第一人稱複數現在時直陳式'])).toBeUndefined();
 });
});

describe('Spanish apocopes are verified word forms, not a definition',()=>{
 it.each([
  ['cualquier','pron. cualquiera的短尾形式','cualquiera'],
  ['algún','alguno的省尾形','alguno'],
  ['buen','adj. bueno的省尾形：用在阳性单数名词前的简写形式','bueno'],
  ['gran','adj. grande的词尾省略形式','grande'],
  ['ningún','adj. ninguno的短尾形式','ninguno'],
  ['primer','adj. primero的短尾形式','primero'],
 ])('identifies a grammar-only Spanish link in Chinese for %s',(w,gloss,base)=>{
  expect(fromZh(w,'es',[gloss])).toBe(base);
  expect(fromZh(w,'en',[gloss])).toBeUndefined();
 });
 it('recognizes an English grammar-only apocope relation but leaves embedded translations intact',()=>{
  expect(lemma('cualquier','es',['(before noun) apocopic form of cualquiera'])).toBe('cualquiera');
  expect(lemma('cualquier','en',['apocopic form of cualquiera'])).toBeUndefined();
  expect(lemma('cualquier','es',['(before noun) apocopic form of cualquiera; any; whatever; whichever'])).toBeUndefined();
  expect(lemma('buen','es',['(before the noun) apocopic form of bueno (“good, fine”)'])).toBeUndefined();
 });
 it('preserves independent meanings, malformed or conflicting links even with a recognized label',()=>{
  expect(fromZh('mal','es',['adj. (malo的短尾形式)坏的\nm. 恶，疾病'])).toBeUndefined();
  expect(fromZh('san','es',['adj. 神圣的，圣洁的，善良的(santo的短尾形式)'])).toBeUndefined();
  expect(fromZh('buen','es',['adj. bueno的省尾形：好的'])).toBeUndefined();
  expect(fromZh('buen','es',['adj. bueno的省尾形','adj. 好的'])).toBeUndefined();
  expect(fromZh('primer','es',['primero的省尾形','primera的省尾形'])).toBeUndefined();
 });
});

// An exact entry may already supply its own gloss. Keep it rather than
// importing additional, inapplicable senses from its base (e.g. a surname).
describe('meaning embedded in an English Spanish-apocope entry',()=>{
 it.each([
  ['cualquier','(before noun) apocopic form of cualquiera; any; whatever; whichever','any; whatever; whichever','(before noun) apocopic form of cualquiera'],
  ['gran','(before the noun) apocopic form of grande; great, grand','great, grand','(before the noun) apocopic form of grande'],
  ['buen','(before the noun) apocopic form of bueno (“good, fine”)','good, fine','(before the noun) apocopic form of bueno'],
  ['tercer','(before the noun) apocopic form of tercero (“third”)','third','(before the noun) apocopic form of tercero'],
 ])('puts the exact sense ahead of the metadata in %s',(surface,gloss,definition,formNote)=>{
  expect(splitApocope(surface,'es',gloss)).toEqual({definition,formNote});
 });
 it('leaves grammar-only phrases, other languages and malformed entries alone',()=>{
  for(const gloss of [
   '(before noun) apocopic form of cualquiera',
   '(before noun) apocopic form of cualquiera (before a noun)',
   'any; apocopic form of cualquiera',
   'abbreviation of cualquiera; anything',
   'apocopic form of alguien (“who”) more text',
   'apocopic form of cualquier; any',
   'apocopic form of Cualquiera; any',
  ])expect(splitApocope('cualquier','es',gloss)).toBeUndefined();
  expect(splitApocope('cualquier','en','apocopic form of cualquiera; any')).toBeUndefined();
 });
});

it('extracts an explicitly quoted Chinese gloss of a Spanish short form without borrowing base-word senses',()=>{
 expect(splitChineseApocope('tercer','es','tercero (“第三”)的省尾形')).toEqual({definition:'第三',formNote:'tercero的省尾形'});
 for(const gloss of ['tercero (“第三”)的其他形式','tercero (“第三”)的省尾形；未知情况','tercero (before noun)的省尾形','tercero的省尾形']){
  expect(splitChineseApocope('tercer','es',gloss)).toBeUndefined();
 }
 expect(splitChineseApocope('tercer','en','tercero (“第三”)的省尾形')).toBeUndefined();
});
