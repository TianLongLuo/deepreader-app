/** Real Chromium/EPUB.js, synthetic EPUB and progress only. Uses the loopback reader fixture. */
export async function runEpubReadingRestoreQA(page, base = 'http://127.0.0.1:3018') {
  const origin = new URL(base);
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:') {
    throw new Error('Use the loopback reader-streaming.mjs fixture');
  }
  const reader = await page.context().newPage();
  const run = Date.now();
  const savedByPath = new Map();
  const writesByPath = new Map();
  const scenarios = [];
  const preferenceKey = 'deepreader-reading:fixture-reader';
  let initialPreferences;

  const assert = (condition, message, state) => {
    if (!condition) throw new Error(message + ': ' + JSON.stringify(state));
  };
  const ready = phase => reader.waitForFunction(
    expected => document.querySelector('[data-reading-phase]')?.dataset.readingPhase === expected,
    phase,
    {timeout: 12000}
  );
  const evidence = () => reader.evaluate(() => ({
    phase: document.querySelector('[data-reading-phase]')?.dataset.readingPhase,
    progress: window.qa.savedProgress?.(),
    range: window.qa.locationRange?.(),
    chapters: window.qa.loadedChapterIds?.(),
    alerts: [...document.querySelectorAll('[role="alert"]')].map(el => el.textContent),
  }));

  async function visit(name, flow, cfi = null) {
    const id = 'restore-' + run + '-' + name;
    const route = '/api/documents/fixture-epub-' + id + '-es/reading';
    savedByPath.set(route, cfi ? {location: cfi, percentage: 35} : null);
    await reader.evaluate(({key, flow}) => {
      localStorage.setItem(key, JSON.stringify({
        version: 1,
        preferences: {flow, semanticFlip: false, targets: {en: 'en', es: 'en'}},
      }));
    }, {key: preferenceKey, flow});
    await reader.goto(origin.origin + '/?lang=es&case=' + id);
    return () => writesByPath.get(route) ?? [];
  }

  try {
    // Start on a fixture-only JSON page so preferences can be set before mount.
    await reader.goto(origin.origin + '/__qa_stats');
    initialPreferences = await reader.evaluate(key => localStorage.getItem(key), preferenceKey);
    await reader.route('**/api/documents/*/reading', async route => {
      const path = new URL(route.request().url()).pathname;
      const method = route.request().method();
      if (method === 'GET' && savedByPath.has(path)) {
        return route.fulfill({status: 200, json: {items: [], progress: savedByPath.get(path)}});
      }
      if (method === 'PATCH' && savedByPath.has(path)) {
        const writes = writesByPath.get(path) ?? [];
        writes.push(route.request().postDataJSON());
        writesByPath.set(path, writes);
        return route.fulfill({status: 200, json: {ok: true}});
      }
      await route.continue();
    });
    await reader.setViewportSize({width: 1280, height: 800});

    await visit('source', 'paginated');
    await ready('ready');
    const source = await reader.evaluate(() => ({
      accented: window.qa.canonicalWordCFI('estación', 133),
      chapterTail: window.qa.canonicalWordCFI('haciendo', 0),
      start: window.qa.locationRange().start,
      markerPresent: [...document.querySelectorAll('iframe')].some(frame =>
        frame.contentDocument?.body?.dataset.chapter === 'qa-chapter-1' &&
        frame.contentDocument.querySelector('a#chapter-start')?.textContent === ''),
    }));
    assert(source.markerPresent, 'The fixture must contain a valid, textless EPUB anchor', source);
    const chapter = source.start.split('!')[0];
    const textlessAnchor = chapter + '!/4/2[chapter-start])';

    // Headline regression: native text mapping starts at the heading, after
    // the genuine zero-size source anchor in the same XHTML spine item.
    for (const [name, flow, anchor] of [
      ['textless-marker', 'vertical', textlessAnchor],
      ['accented-reopen', 'paginated', source.accented],
      ['end-dialogue-reopen', 'vertical', source.chapterTail],
    ]) {
      await visit(name, flow, anchor);
      try { await ready('ready'); } catch {
        throw new Error('Failed to restore ' + name + ': ' + JSON.stringify(await evidence()));
      }
      const restored = await evidence();
      assert(restored.progress?.location === anchor && restored.alerts.length === 0,
        'Restore changed the verified source anchor', {name, anchor, restored});
      // Merely opening the new Aa disclosure must not remount or navigate the book.
      await reader.getByRole('button',{name:'展开阅读工具栏',exact:true}).press('Enter');
      const aa=reader.getByRole('button',{name:'字体与版式',exact:true});
      await aa.click();
      assert(await reader.getByLabel('阅读方式',{exact:true}).inputValue()===flow,'Aa displayed the wrong flow',{name,flow});
      await reader.getByRole('button',{name:'关闭字体与版式',exact:true}).click();
      await aa.press('Escape');
      assert((await evidence()).progress?.location===anchor,'Chrome changed the reading position',{name,anchor});
      scenarios.push({name, restored: true, chromePreservedPosition:true});
    }

    for (const [name, badAnchor, button, chapterId, expectedPrefix] of [
      ['missing-node', 'epubcfi(/6/4!/4/9998/1:8)', '从本章开头继续', 'qa-chapter-2', 'epubcfi(/6/4!'],
      ['invalid-offset', 'epubcfi(/6/2!/4/4/1:99999)', '从本章开头继续', 'qa-chapter-1', 'epubcfi(/6/2!'],
      ['missing-spine', 'epubcfi(/6/996!/4/2/1:0)', '从书首继续', 'qa-chapter-1', 'epubcfi(/6/2!'],
    ]) {
      const writes = await visit(name, 'vertical', badAnchor);
      await ready('error');
      const failed = await evidence();
      assert(failed.alerts.length === 1 && failed.alerts[0] === '原阅读位置已失效',
        'Stale anchor was not distinguished from a sync/network error', {name, failed});
      // Let the normal three-second save tick pass before recovery.
      await reader.waitForTimeout(3350);
      assert(failed.progress?.location === badAnchor && writes().length === 0,
        'Failed restore wrote or overwrote saved progress', {name, failed, writes: writes()});
      await reader.getByRole('button', {name: button, exact: true}).click();
      await ready('ready');
      const restored = await evidence();
      assert(restored.alerts.length === 0 && restored.chapters.includes(chapterId) &&
        restored.progress?.location.startsWith(expectedPrefix),
      'Incorrect chapter after explicit recovery', {name, restored});
      await reader.waitForTimeout(3350);
      assert(writes().length > 0 && writes().every(w => w.location.startsWith(expectedPrefix) && w.location !== badAnchor),
        'Recovered page did not save its verified progress', {name, writes: writes()});
      scenarios.push({name, recovered: true, writes: writes().length});
    }
    return scenarios;
  } finally {
    if (initialPreferences !== undefined) {
      await reader.evaluate(({key, value}) => {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      }, {key: preferenceKey, value: initialPreferences}).catch(() => {});
    }
    await reader.close();
  }
}
