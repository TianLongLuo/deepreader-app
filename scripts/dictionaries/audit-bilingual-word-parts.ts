// Full union by language, NOT the sum of dictionary records. Measures the same
// resolver/visibility condition as the real lookup. Runs offline, no user data.
// tsx scripts/dictionaries/audit-bilingual-word-parts.ts [--write|--check]
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import {resolveIndexedWordParts} from '../../src/server/reading-assistant/word-parts-index';
import {hasSemanticCue} from '../../src/lib/word-parts/display';
import {dictionaryWordSchema} from '../../src/server/reading-assistant/dictionary';
import source from './sources.json';
import chinese from './chinese-sources.json';

async function main(){
 const dir=join(process.cwd(),'public/dictionaries');
 const output:Record<string,unknown>={sources:[source.version,chinese.version],units:'distinct shipped lookup keys, not dictionary definitions or unique lemmas'};
 for(const lang of ['en','es'] as const){
  const n={englishGlossKeys:0,chineseGlossKeys:0,unique:0,checked:0,outsideLookupSyntax:0,
   semanticDirect:0,semanticViaLemma:0,formOnly:0,storyOnly:0,noShownAnalysis:0};
  for(let i=0;i<256;i++){
   const shard=i.toString(16).padStart(2,'0');
   const english=Object.keys(JSON.parse(gunzipSync(readFileSync(join(dir,source.version,lang,shard+'.bin'))).toString()));
   const zh=Object.keys(JSON.parse(readFileSync(join(dir,chinese.version,lang,shard+'.json'),'utf8')));
   n.englishGlossKeys+=english.length;n.chineseGlossKeys+=zh.length;
   const keys=new Set([...english,...zh]);n.unique+=keys.size;
   for(const key of keys){
    const parsed=dictionaryWordSchema.safeParse(key);
    if(!parsed.success){n.outsideLookupSyntax++;continue;}
    n.checked++;
    const g=await resolveIndexedWordParts(parsed.data,lang);
    if(g&&hasSemanticCue(g,lang)){
     if(parsed.data===g.lemma)n.semanticDirect++;else n.semanticViaLemma++;
    }else if(g?.formOf)n.formOnly++;
    else if(g?.story)n.storyOnly++;
    else n.noShownAnalysis++;
   }
  }
  if(n.unique!==n.checked+n.outsideLookupSyntax || n.checked!==n.semanticDirect+n.semanticViaLemma+n.formOnly+n.storyOnly+n.noShownAnalysis)throw Error('Coverage mismatch: '+lang);
  output[lang]=n;
 }
 const result=JSON.stringify(output,null,2)+'\n';
 const out=join(dir,'word-parts-coverage.json');
 if(process.argv.includes('--write'))writeFileSync(out,result);
 if(process.argv.includes('--check')&&readFileSync(out,'utf8')!==result)throw Error('Stale word-parts coverage: run the full audit with --write and inspect the diff');
 process.stdout.write(result);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
