import {describe,it,expect,vi} from 'vitest';
import {personalizeFamilyOrder} from '@/server/reading-assistant/word-parts-family-order';
import type {WordPartsGuide} from '@/lib/word-parts/types';
const root:WordPartsGuide={lemma:'inspect',source:'editorial',parts:[{text:'spect',kind:'root',gloss:['看','look'],family:['spectator','spectacle','inspection','spectral'].map(word=>({word,gloss:[word,word]}))}]};
const user={id:'me',workspaceId:'mine'};
describe('private, optional anchor ordering',()=>{
 it('puts words recently recognized by this reader first; leaves shared and fallback ordering untouched',async()=>{
  const read=vi.fn().mockResolvedValue([
   {lemma:'spectacle',cards:[{logs:[{rating:'again'}]}]},
   {lemma:'inspection',cards:[{logs:[{rating:'good'}]}]},
  ]);
  const result=await personalizeFamilyOrder(root,user,read);
  expect(result.parts[0].family?.map(x=>x.word)).toEqual(['inspection','spectator','spectacle','spectral']);
  expect(root.parts[0].family?.[0].word).toBe('spectator');
  const query=read.mock.calls[0][0];
  expect(query.where).toMatchObject({userId:'me',workspaceId:'mine',sourceLanguage:'en',lemma:{in:['spectator','spectacle','inspection','spectral']}});
  expect(query.select.cards.select.logs).toMatchObject({where:{userId:'me',workspaceId:'mine'},take:1,orderBy:[{reviewedAt:'desc'},{id:'desc'}],select:{rating:true}});
 });
 it('never blocks the dictionary when personal evidence is absent',async()=>{
  const read=vi.fn().mockRejectedValue(Error('optional DB read'));
  expect(await personalizeFamilyOrder(root,{id:'u',workspaceId:null},read)).toBe(root);
  expect(await personalizeFamilyOrder({...root,parts:[]},user,read)).toMatchObject({parts:[]});
  expect(read).not.toHaveBeenCalled();
  expect(await personalizeFamilyOrder(root,user,read)).toBe(root);
 });
});
it('never uses English review history to order a Spanish family',async()=>{
 const read=vi.fn().mockResolvedValue([]);
 await personalizeFamilyOrder(root,user,read,'es');
 expect(read.mock.calls[0][0].where.sourceLanguage).toBe('es');
});
