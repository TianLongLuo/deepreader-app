import {describe,expect,it} from 'vitest';
import {resolveWordParts as resolve} from '@/lib/word-parts/resolve';
const en=(word:string, opts?:Parameters<typeof resolve>[2])=>resolve(word,'en',opts);
describe('learner-facing word parts: useful default, silence otherwise',()=>{
 it.each(['constructing','constructed','constructions','irreversibly','spectacular','incredible','unbelievable','unbelievably','transported','spectators','misunderstandings'])('reaches a semantic clue for %s, not its last letters',word=>{
  const guide=en(word);expect(guide?.parts.length).toBeGreaterThan(0);
  expect(guide?.parts.map(p=>p.text)).not.toContain('-ing');expect(guide?.parts.map(p=>p.text)).not.toContain('-ly');
 });
 it('distinguishes an opaque lexeme from a transparent outer prefix',()=>{
  expect(en('understand')).toBeNull();
  const guide=en('misunderstanding')!;expect(guide.parts.map(p=>p.text)).toEqual(['mis-','understand']);
 });
 it.each(['apple','book','water','table','happy','happyishxx','take','splash','sushi','company','companies','quickly','walked','walking','books','__proto__','constructor','not a word'])('is quiet for %s without useful evidence',word=>{
  expect(en(word)).toBeNull();
 });
 it('does not confuse historical explanation with a modern split',()=>{
  expect(en('disaster')?.parts).toEqual([]);expect(en('disaster')?.story?.[0]).toMatch(/星/);
  expect(en('bonuses')?.parts).toEqual([]);expect(en('bonuses')?.story?.[0]).toMatch(/奖金/);
  expect(resolve('incredible','es')).toBeNull();
 });
 it('does not suppress a separately reviewed family for a frequently used root word',()=>{
  expect(en('predict',{basicWords:['predict']})?.parts.find(p=>p.family?.length)).toBeTruthy();
 });
 it('derives helpful surface forms from offline evidence, not from guessed spelling',()=>{
  const connected={lemmas:['resourceful'],derivations:{resourceful:{base:'resource',affix:'ful',type:'suffix'} as const}};
  expect(en('resourcefully',connected)?.lemma).toBe('resourceful');
  expect(en('resourcefully',connected)?.parts.map(p=>p.text)).toEqual(['resource','-ful']);
  expect(en('unrecordedly')).toBeNull();
  expect(en('rarely',{derivations:{rarely:{base:'rare',affix:'ly',type:'suffix'}}})).toBeNull();
  expect(en('politeness',{derivations:{politeness:{base:'crime',affix:'ness',type:'suffix'}}})).toBeNull();
 });
 it('honors verified stop words even if there is an attested outer boundary',()=>{
  expect(en('business',{basicWords:['business'],derivations:{business:{base:'busy',affix:'ness',type:'suffix'}}})).toBeNull();
 });
});
it.each([
 ['disappearing','disappear','dis-'],['unthinkable','unthinkable','think'],
 ['misguided','misguided','mis-'],['impractical','impractical','im-'],
 ['unemployment','unemployment','employment'],['deactivation','deactivation','de-'],
 ['impossibilities','impossibility','im-'],['uncharacteristically','uncharacteristic','un-'],
])('shows a traceable modern meaning for the reading word %s', (surface,lemma,component)=>{
 const guide=en(surface);expect(guide?.lemma).toBe(lemma);expect(guide?.parts.map(p=>p.text)).toContain(component);
});
