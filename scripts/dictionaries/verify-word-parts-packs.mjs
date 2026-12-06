// A missing optional runtime shard should not break a definition. In contrast,
// a release MUST fail if the advertised offline corpus is missing or changed.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
const root=new URL('../../public/dictionaries/',import.meta.url);
const hash=b=>createHash('sha256').update(b).digest('hex');
for(const [dir,expected,field,count] of [
 ['word-parts-en-extra','1b852950f42f204c3dd42371fa59060a6f7816992cca7e294efe1ae0e311b3cb','shards',16],
 ['word-parts-forms-v1','26a0e8cbb2d96e5ea99fcd06d024589327eeaee85b7c0b975e9bbb0e19135c42','shards',16],
 ['word-parts-es','4f4a697ddd020126a9300187256189bd967e8012ebebcd1e63429abb9100b1a0','artifacts',257],
]){
 const dirURL=new URL(dir+'/',root),buf=readFileSync(new URL('manifest.json',dirURL));
 if(hash(buf)!==expected)throw Error('Incorrect word-parts release manifest: '+dir);
 const manifest=JSON.parse(buf),files=manifest[field];
 if(dir==='word-parts-en-extra'){
  const veto=readFileSync(new URL('legacy-agent-veto.json',dirURL));
  if(hash(veto)!==manifest.legacyAgentVeto.sha256||JSON.parse(veto).length!==manifest.legacyAgentVeto.entries)throw Error('Stale ambiguity filters');
 }
 if(Object.keys(files).length!==count)throw Error('Incomplete word-parts evidence: '+dir);
 for(const [name,record] of Object.entries(files)){
  if(!/^(?:en-[a-f0-9]|[a-f0-9]{1,2}|lexicon)\.json\.gz$/.test(name))throw Error('Invalid shard name');
  const bytes=readFileSync(new URL(name,dirURL));
  if(bytes.length!==record.bytes||hash(bytes)!==record.sha256)throw Error('Damaged word-parts shard: '+dir+'/'+name);
  if(!JSON.parse(gunzipSync(bytes,{maxOutputLength:2_000_000})))throw Error('Empty pack '+name);
 }
 if(!readFileSync(new URL('NOTICE.txt',dirURL),'utf8').includes('CC BY-SA'))throw Error('Missing word-parts attribution: '+dir);
 console.log('Verified offline word-parts pack: '+dir+' ('+count+' data files)');
}
