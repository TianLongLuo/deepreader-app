/** Run with reader-bookmarks.mjs: real Next reader, real SQLite and real browser.
 * The test oracle is labelled source text on screen, not the reader's progress state.
 */
import assert from 'node:assert/strict';

async function eventually(read, matches, label) {
  const end = Date.now() + 16000;
  let last;
  do {
    last = await read();
    if (matches(last)) return last;
    await new Promise(resolve => setTimeout(resolve, 110));
  } while (Date.now() < end);
  throw Error(label + ': ' + JSON.stringify(last));
}

export async function bookmarkRoundTrip(context, base, documentId, mode) {
  assert.equal(new URL(base).hostname, '127.0.0.1');
  const isEpub = mode.startsWith('epub');
  const textPdf = mode === 'pdf-text';
  const url = base + '/reader/' + documentId;
  const reading = base + '/api/documents/' + documentId + '/reading';
  let page = await context.newPage();
  const btn = name => page.getByRole('button', {name, exact:true});
  const drawer = () => page.getByRole('region', {name:'目录与书签'});
  const ready = () => page.locator('[data-reading-phase=ready]').waitFor();
  const chrome = async () => {
    if (await page.locator('[data-reader-toolbar]').getAttribute('data-reader-toolbar') === 'hidden') {
      await btn('展开阅读工具栏').press('Enter');
    }
  };
  const pdfLocation = async () => page.evaluate(() => {
    const canvas = document.querySelector('canvas[aria-label]');
    if (canvas?.getBoundingClientRect().height) return {canvas:canvas.getAttribute('aria-label')};
    const scroller = document.querySelector('[data-pdf-text-scroll]');
    if (!scroller) return {};
    const box = scroller.getBoundingClientRect();
    return {keys:[...scroller.querySelectorAll('[data-pdf-selection-key]')].filter(el=>{
      const r=el.getBoundingClientRect();
      return r.bottom>box.top+1 && r.top<box.bottom-1;
    }).map(el=>({key:el.dataset.pdfSelectionKey,page:el.closest('[data-pdf-page-number]').dataset.pdfPageNumber}))};
  });
  const epubVisible = () => page.evaluate(() => {
    const container=document.querySelector('.epub-container')?.getBoundingClientRect();
    if (!container) return [];
    const ids=[];
    for(const frame of document.querySelectorAll('iframe')){
      const b=frame.getBoundingClientRect();
      for(const el of frame.contentDocument?.querySelectorAll('p[id^=marker]')??[]){
        const range=el.ownerDocument.createRange();
        // Paragraph bounding boxes can span columns; use actual text line rects.
        range.selectNodeContents(el);
        if (Array.from(range.getClientRects()).some(r=>r.width>0 && b.left+r.right>container.left+2 &&
          b.left+r.left<container.right-2 && b.top+r.bottom>container.top+2 && b.top+r.top<container.bottom-2)) ids.push(el.id);
      }
    }
    return ids;
  });
  // The fixture's CFI points into a single text node. Measure the actual saved
  // character, not just any line from its paragraph, after the bookmark jump.
  const visibleCharacter = (id, offset) => page.evaluate(({id,offset})=>{
    const clip=document.querySelector('.epub-container')?.getBoundingClientRect(); if(!clip)return false;
    return [...document.querySelectorAll('iframe')].some(frame=>{
      const d=frame.contentDocument, node=d?.getElementById(id)?.firstChild;
      if (!node || node.nodeType!==Node.TEXT_NODE || offset>=node.length) return false;
      const range=d.createRange(); range.setStart(node,offset);range.setEnd(node,offset+1);
      const f=frame.getBoundingClientRect();
      return [...range.getClientRects()].some(r=>r.height>0 && r.right+f.left>clip.left &&
        r.left+f.left<clip.right && r.bottom+f.top>clip.top && r.top+f.top<clip.bottom);
    });
  },{id,offset});
  const readingData = async () => {
    const response=await context.request.get(reading);
    assert.equal(response.status(),200); return response.json();
  };
  async function pdfPage(n) {
    await chrome(); await btn('字体与版式').click();
    const select=page.getByLabel('阅读排版',{exact:true});
    const desired=textPdf?'text':'original';
    if(await select.inputValue()!==desired) await select.selectOption(desired);
    await page.getByLabel('跳转页码',{exact:true}).fill(String(n)); await btn('跳转').click();
    await btn('关闭字体与版式').click();
    await eventually(pdfLocation, v=>textPdf?v.keys?.some(x=>x.page===String(n)):v.canvas?.endsWith('第 '+n+' 页'), 'PDF physical page did not appear');
  }
  async function epubTurn() {
    const old=await epubVisible(); await chrome();
    await btn(mode==='epub-vertical'?'下一屏':'下一页').click();
    await eventually(epubVisible, ids=>ids.length>0 && ids[0]!==old[0], 'EPUB did not advance');
  }
  try {
    await page.goto(url); await ready();
    if (isEpub) {
      await chrome();
      const vertical=btn('垂直阅读');
      if ((await vertical.getAttribute('aria-pressed')==='true') !== (mode==='epub-vertical')) {await vertical.click(); await ready();}
      await epubTurn(); await epubTurn();
    } else {
      await page.locator('[data-pdf-selection-key]').first().waitFor({state:'attached'}); await pdfPage(3);
      if(textPdf) {
        // A PDF parser can return a whole physical page as one reflowed paragraph.
        // Read its lower half, with page 4 still entirely below the viewport.
        const delta=await page.locator('[data-pdf-text-scroll]').evaluate(el=>{
          const next=el.querySelector('[data-pdf-page-number="4"] [data-pdf-selection-key]').getBoundingClientRect();
          return Math.round(next.top-el.getBoundingClientRect().top-1.13*el.clientHeight);
        });
        assert.ok(delta>0,'fixture requires a paragraph more than a viewport tall');
        const outer=await page.locator('[data-pdf-text-scroll]').boundingBox();
        await page.mouse.move(outer.x+outer.width/2,outer.y+outer.height/2);
        await page.mouse.wheel(0,delta);
        await page.waitForFunction(()=>{const el=document.querySelector('[data-pdf-text-scroll]'),r=el.getBoundingClientRect();
          const p=el.querySelector('[data-pdf-page-number="3"] [data-pdf-selection-key]').getBoundingClientRect(),
              n=el.querySelector('[data-pdf-page-number="4"] [data-pdf-selection-key]').getBoundingClientRect();
          return p.top<r.top-r.height*1.3 && p.bottom>=r.bottom && n.top>r.bottom;});
      }
    }
    const before=isEpub?await epubVisible():await pdfLocation();
    await chrome(); await btn('打开目录与书签').click();
    const stored=page.waitForResponse(r=>r.url()===reading && r.request().method()==='POST');
    await drawer().getByRole('button',{name:'添加书签'}).click();
    const response=await stored; assert.equal(response.status(),201,'bookmark must be persisted');
    const {item}=await response.json(); const point=item.location;
    assert.equal(item.kind,'bookmark');
    const db=(await readingData()).items.find(i=>i.id===item.id);
    assert.deepEqual([db?.text,db?.location],[item.text,point], 'fresh GET must return exact stored label and location');
    const marker=isEpub ? point.match(/\[(marker\d+)\]/)?.[1] : null;
    const offset = isEpub ? Number(point.match(/:(\d+)\)$/)?.[1]) : null;
    if(isEpub) {
      assert.ok(marker && before.includes(marker),'saved CFI is not a visible fixture paragraph: '+JSON.stringify({point,before}));
      assert.ok(Number.isInteger(offset) && await visibleCharacter(marker,offset),'saved CFI character was not on screen: '+point);
    }
    else if(textPdf) assert.ok(before.keys?.some(r=>r.key===point && r.page==='3'),'bookmark must address a visible paragraph on page 3: '+JSON.stringify({point,before}));
    else assert.equal(point,'pdf-page:'+documentId+':3');
    await btn('关闭目录与书签').press('Enter');

    if(isEpub) {
      await epubTurn(); await epubTurn();
      await eventually(epubVisible, ids=>ids.length>0&&!ids.includes(marker), 'bookmark still visible after navigation');
    } else await pdfPage(1);
    // Wait for the real periodic save, not just an in-memory navigation update.
    const away=await eventually(readingData, ({progress})=>{
      if (!progress?.location || progress.location===point) return false;
      if(isEpub) return progress.location.match(/\[(marker\d+)\]/)?.[1] &&
        !before.includes(progress.location.match(/\[(marker\d+)\]/)[1]);
      return textPdf ? progress.location.startsWith('pdf:') : progress.location==='pdf-page:'+documentId+':1';
    }, 'different progress was not persisted');
    await page.close(); page=await context.newPage(); await page.goto(url); await ready();
    if(isEpub) await eventually(epubVisible, ids=>ids.length>0&&!ids.includes(marker), 're-open must start away from the bookmark');
    else await eventually(pdfLocation, v=>textPdf?v.keys?.length>0&&!v.keys.some(x=>x.key===point):v.canvas?.endsWith('第 1 页'),'re-open started on bookmark unexpectedly');
    await chrome(); await btn('打开目录与书签').click();
    await drawer().getByRole('button').filter({has:page.getByText(item.text,{exact:true})}).click();
    await drawer().waitFor({state:'hidden'}); await ready();
    if(isEpub) {
      await eventually(()=>visibleCharacter(marker,offset), Boolean, 're-opened bookmark did not restore its actual saved character: '+point);
    }
    else await eventually(pdfLocation, v=>textPdf?v.keys?.some(x=>x.key===point&&x.page==='3'):v.canvas?.endsWith('第 3 页'),'re-opened PDF bookmark did not restore its source');
    return {mode,point,away:away.progress.location,reopened:true,visibleSource:isEpub?'character':textPdf?'paragraph':'physical page'};
  } finally { await page.close(); }
}
