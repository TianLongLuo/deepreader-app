// Full-stack smoke test. Use ONLY against a disposable local Next server and DB.
// DEEPREADER_DISPOSABLE_QA=1 node scripts/qa/reader-basics.http.mjs http://127.0.0.1:4297
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import JSZip from 'jszip';

const base = new URL(process.argv[2]);
if (process.env.DEEPREADER_DISPOSABLE_QA !== '1' || base.protocol !== 'http:' ||
    base.hostname !== '127.0.0.1' || !base.port || base.username || base.password)
  throw Error('Start a disposable loopback server with its own storage and database first.');
const endpoint = (path, opts = {}) => fetch(new URL(path, base), { ...opts, redirect: 'error', signal: AbortSignal.timeout(20000) });
const password = randomUUID();
const identity = () => ({ email: 'basics-' + randomUUID() + '@example.test', password });
async function session(action, identity) {
  const res = await endpoint('/api/auth/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(identity) });
  assert.equal(res.status, 200, 'synthetic ' + action);
  const cookie = res.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie?.startsWith('session_token='));
  return cookie;
}
async function api(cookie, path, method = 'GET', payload, status = 200) {
  const res = await endpoint(path, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  assert.equal(res.status, status, [method, path].join(' '));
  return res;
}
const epub = new JSZip();
epub.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
epub.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
epub.file('book.opf','<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Reader basics</dc:title><dc:identifier id="uid">urn:reader:basics</dc:identifier><dc:language>es</dc:language></metadata><manifest><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="chapter"/></spine></package>');
epub.file('chapter.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Basis</title></head><body><p>La casa tiene dos puertas.</p><p>The house has two doors.</p></body></html>');
const alice = identity(), bob = identity();
let cookie = await session('signup', alice);
const other = await session('signup', bob);
const form = new FormData();
form.set('file', new Blob([await epub.generateAsync({ type:'nodebuffer' })], { type:'application/epub+zip' }), 'Reader-basics.epub');
const upload = await endpoint('/api/documents/upload', { method:'POST', headers:{ Cookie:cookie }, body:form });
assert.equal(upload.status, 200, 'import synthetic EPUB');
const id = (await upload.json()).document.id, doc = '/api/documents/'+id, reading = doc+'/reading';
const location = 'epubcfi(/6/2[chapter]!/4/2/1:3)', nextLocation = 'epubcfi(/6/2[chapter]!/4/4/1:0)';
const mark = { kind:'bookmark', location, text:'Primer párrafo' };
const post = async body => (await (await api(cookie, reading, 'POST', body, 201)).json()).item;
const bookmark = await post(mark);
assert.equal((await post(mark)).id, bookmark.id, 'double bookmark');
const note = await post({ kind:'note', text:'La casa tiene dos puertas.', location, note:'留意冠词' });
const markdown = '## 看书\n\nmañana · mañana\n- [ ] 再读一遍';
const page = await (await api(cookie, doc+'/notebook', 'PUT', {markdown,revision:null})).json();
await api(cookie, doc+'/notebook', 'PUT', {markdown:'stale',revision:null},409);
await api(cookie, reading,'PATCH',{location:nextLocation,percentage:71});
const vocab = '/api/study/vocabulary?q=casa';
for (const [word,source] of [['through','en'],['casa','es']]) {
  for (const language of ['zh','en']) {
    const path = '/api/dictionary?'+new URLSearchParams({word,language:source,definitionLanguage:language});
    const data = await (await api(cookie,path)).json();
    assert.equal(data.word, word); assert.equal(data.definitionLanguage,language);
    assert.equal(data.sourceLanguage,source);
    const definitions = data.meanings.flatMap(m => m.definitions.map(d => d.definition)).join(' ');
    assert.match(definitions, language === 'zh' ? /\p{Script=Han}/u : /[a-z]{3}/i);
    if(word==='casa' && language==='zh'){
      const save = {kind:'word',text:word,location,note:JSON.stringify({...data,context:'La casa tiene dos puertas.'})};
      assert.equal((await post(save)).id,(await post(save)).id,'repeat vocabulary capture');
    }
  }
}
await api(cookie,'/api/auth/logout','POST');
cookie = await session('login',alice);
const persisted = await (await api(cookie,reading)).json();
assert.equal(persisted.progress.location,nextLocation);
assert.deepEqual(persisted.items.map(item=>item.kind).sort(),['bookmark','note','word']);
assert.equal(persisted.items.find(item=>item.id===bookmark.id).location,location);
assert.equal(persisted.items.find(item=>item.id===note.id).note,'留意冠词');
assert.deepEqual(await (await api(cookie,doc+'/notebook')).json(),page);
const words = await (await api(cookie,vocab)).json();
assert.deepEqual(words.items.map(i=>[i.word,i.sourceLanguage]),[['casa','es']]);
assert.equal((await (await api(other,vocab)).json()).items.length,0);
for(const path of [reading,doc+'/notebook','/api/notes/export?documentId='+id])await api(other,path,'GET',undefined,404);
const zip = await JSZip.loadAsync(await (await api(cookie,'/api/notes/export?documentId='+id)).arrayBuffer(),{checkCRC32:true});
const files=Object.values(zip.files).filter(file=>!file.dir); assert.equal(files.length,1);
const exported=await files[0].async('string');
for(const part of [markdown,'La casa tiene dos puertas.','留意冠词'])assert.ok(exported.includes(part),'missing text in Markdown export');
await api(cookie, reading+'?entryId='+bookmark.id, 'DELETE');
const remaining = await (await api(cookie,reading)).json();
assert.equal(remaining.progress.location,nextLocation);
assert.deepEqual(remaining.items.map(i=>i.kind).sort(),['note','word']);
console.log('PASS: EPUB upload; bookmark deduplication, re-login, independent progress and targeted deletion; note/quote Unicode Markdown ZIP; four real offline dictionary directions; vocabulary capture; two-account isolation.');
