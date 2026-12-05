// Deterministic, exhaustive comparison on the shipped English lexicon and on
// wordfreq-large rank 3,001–15,000 (fixed slice, no selection by affix/success).
// .runtime/frequency is needed for the offline audit only. No network.
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import {englishWordFormation} from '../../src/lib/english-word-formation';
import {resolveWordParts} from '../../src/lib/word-parts/resolve';
import {lookupDerivationalParts} from '../../src/server/reading-assistant/derivational-data';
import {verifiedInflection} from '../../src/server/reading-assistant/verified-inflection';
import {readWordPartsEvidence} from '../../src/server/reading-assistant/word-parts-index';

function bucket(){
  return {lookups:0, legacyAny:0, legacySemantic:0, semanticNow:0, directNow:0,
    normalizedNow:0, storyOnlyNow:0, newSemantic:0, noLongerSemantic:0,
    lemmas:new Set<string>()};
}
async function main(){
 const dir=join(process.cwd(),'public/dictionaries/wiktionary-compact-2026-09-27/en');
 const rankSlice=new Set<string>(JSON.parse(execFileSync('.runtime/frequency/bin/python',['-c',
   'import json;from wordfreq import top_n_list;print(json.dumps(top_n_list("en",15000,wordlist="large")[3000:15000]))'
 ],{encoding:'utf8'})));
 const all=bucket(), band=bucket();
 for(const file of readdirSync(dir).sort()){
   if(!file.endsWith('.bin'))continue;
   const shard=JSON.parse(gunzipSync(readFileSync(join(dir,file))).toString()) as Record<string,[string,string,string[],string[]]>;
   for(const [word,record] of Object.entries(shard)){
     // Keep only dictionary entries legal for the addressable English graph.
     if(!/^[a-z]{1,64}$/.test(word))continue;
     const teaching=englishWordFormation(word,'en','en');
     const old=teaching?null:lookupDerivationalParts(word);
     const oldMeaning=Boolean((teaching&&word!=='bonuses') || (old&&old.affix!=='ly'));
     const legacyAny=Boolean(teaching||old||verifiedInflection(word,record[3]));
     const guide=resolveWordParts(word,'en',await readWordPartsEvidence(word));
     const useful=Boolean(guide?.parts.length);
     const buckets=rankSlice.has(word)?[all,band]:[all];
     for(const b of buckets) {
       b.lookups++;b.legacyAny+=Number(legacyAny);b.legacySemantic+=Number(oldMeaning);b.semanticNow+=Number(useful);
       b.storyOnlyNow+=Number(Boolean(guide?.story&&!useful));
       if(guide&&useful){
         b.lemmas.add(guide.lemma);if(guide.lemma===word)b.directNow++;else b.normalizedNow++;
       }
       b.newSemantic+=Number(!oldMeaning&&useful);b.noLongerSemantic+=Number(oldMeaning&&!useful);
     }
   }
 }
 for(const [corpus,b] of [['all ASCII English entries',all],['wordfreq-large 3001–15000 (eligible Wiktionary matches)',band]] as const){
   console.log(corpus,JSON.stringify({...b,lemmas:b.lemmas.size}));
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
