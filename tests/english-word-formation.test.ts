import {describe,expect,it} from 'vitest';
import {englishWordFormation as hint} from '@/lib/english-word-formation';
import {verifiedInflection} from '@/server/reading-assistant/verified-inflection';

describe('word formation, not spelling guesses',()=>{
 it('explains the clicked plural in the selected dictionary language',()=>{
  expect(hint(' Bonuses ','en','zh')).toBe('bonus（奖金） + -es（名词复数）');
  expect(hint('bonuses','en','en')).toMatch(/bonus.*-es.*plural/i);
 });
 it('glosses roots and affixes, not just the whole definition',()=>{
  expect(hint('portable','en','zh')).toMatch(/port.*携带.*-able/);
  expect(hint('microscope','en','en')).toMatch(/micro-.*small.*-scope/);
 });
 it.each(['corner','businesslikeq','through','length of time','__proto__','constructor','toString',''])('does not guess or render placeholders for %s',word=>{
  expect(hint(word,'en','zh')).toBeNull();
 });
 it('hides Spanish and mismatched or unsupported enrichment',()=>{
  const meta={word:'careless',kind:'derivation',base:'care',affix:'less',type:'suffix'} as const;
  expect(hint('bonuses','es','zh')).toBeNull();
  expect(hint('careless','en','zh',meta)).toMatch(/care.*-less.*没有/);
  expect(hint('through','en','zh',meta)).toBeNull();
 });
 it('only accepts unambiguous inflections attested by dictionary records',()=>{
  const evidence=verifiedInflection('capabilities',['plural of capability']);
  expect(evidence).toBeTruthy();
  expect(hint('capabilities','en','zh',evidence)).toBe('capability → capabilities（名词复数）');
  const regular=verifiedInflection('cobwebs',['plural of cobweb']);
  expect(hint('cobwebs','en','en',regular)).toMatch(/cobweb.*-s.*plural/);
  expect(verifiedInflection('axes',['plural of axis','plural of axe'])).toBeUndefined();
  expect(verifiedInflection('saw',['A cutting tool.','simple past of see'])).toBeUndefined();
  expect(verifiedInflection('news',['Reports of current events.'])).toBeUndefined();
 });
});
