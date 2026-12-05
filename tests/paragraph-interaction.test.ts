// @vitest-environment jsdom
import {afterEach, expect, it, vi} from 'vitest';
import {
  EPUB_PARAGRAPH_INTERACTION_CSS,
  paragraphAnalysisEnabled,
  registerParagraphAnalysis,
  syncParagraphAnalysis,
} from '@/components/reader/paragraph-interaction';

const release: (() => void)[] = [];
afterEach(() => {
  release.splice(0).forEach(off => off());
  document.documentElement.removeAttribute('data-reader-paragraph-analysis');
  document.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

function paragraph(markup='A new <em>word</em>.') {
  const el = document.createElement('p');
  el.dataset.readerInteractive = 'true';
  el.innerHTML = markup;
  document.body.append(el);
  return el;
}

it('starts with normal prose: no analysis tooltip, tab stop, visual handle, or changes to the text', () => {
  const el = paragraph();
  const firstNode = el.firstChild;
  release.push(registerParagraphAnalysis(el));
  expect(paragraphAnalysisEnabled(document)).toBe(false);
  expect(el.hasAttribute('title')).toBe(false);
  expect(el.hasAttribute('tabindex')).toBe(false);
  expect(el.firstChild).toBe(firstNode);
  expect(el.dataset.readerInteractive).toBe('true');
});

it('updates mounted paragraphs and late chapter content; disabling clears stale focus and highlight, not the selection', () => {
  const el = paragraph();
  release.push(registerParagraphAnalysis(el));
  syncParagraphAnalysis(document, true);
  const next = paragraph('Second paragraph.');
  release.push(registerParagraphAnalysis(next));
  expect(paragraphAnalysisEnabled(document)).toBe(true);
  expect(el.title).toContain('Enter');
  expect(next.tabIndex).toBe(0);

  el.focus();
  expect(document.activeElement).toBe(el);
  el.dataset.readerHovered = el.dataset.readerActive = 'true';
  const range = document.createRange();
  range.selectNodeContents(next);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  expect(document.getSelection()!.toString()).toBe('Second paragraph.');
  syncParagraphAnalysis(document, false);
  expect(document.getSelection()!.toString()).toBe('Second paragraph.');
  for(const item of [el,next]){
    expect(item.hasAttribute('tabindex')).toBe(false);
    expect(item.hasAttribute('title')).toBe(false);
    expect(item.dataset.readerActive).not.toBe('true');
    expect(item.dataset.readerHovered).not.toBe('true');
  }
  document.getSelection()!.removeAllRanges();
  syncParagraphAnalysis(document,true);
  next.focus();
  syncParagraphAnalysis(document,false);
  expect(document.activeElement).not.toBe(next);
});

it('restores publisher attributes on disable or disposal without touching descendant links or another book document', () => {
  const el = paragraph('<a href="#note" title="Footnote">footnote</a>');
  el.setAttribute('title','Publisher note');
  el.setAttribute('tabindex','2');
  const other = document.implementation.createHTMLDocument('Other chapter');
  const otherPara = other.createElement('p');
  other.body.append(otherPara);
  release.push(registerParagraphAnalysis(otherPara));
  const off = registerParagraphAnalysis(el);
  syncParagraphAnalysis(document, true);
  syncParagraphAnalysis(document, false);
  expect(el.title).toBe('Publisher note');
  expect(el.tabIndex).toBe(2);
  syncParagraphAnalysis(document, true);
  off();
  expect(el.title).toBe('Publisher note');
  expect(el.tabIndex).toBe(2);
  expect(el.querySelector('a')!.title).toBe('Footnote');
  expect(otherPara.hasAttribute('tabindex')).toBe(false);
  syncParagraphAnalysis(document, true);
  expect(el.tabIndex).toBe(2);
});

it('does not paint outlines or generate a handle unless the chapter opted in; word highlighting stays independent', () => {
  const sheet = document.createElement('style');
  document.head.append(sheet);
  release.push(()=>sheet.remove());
  sheet.textContent = EPUB_PARAGRAPH_INTERACTION_CSS;
  const rules = Array.from(sheet.sheet!.cssRules) as CSSStyleRule[];
  const el = paragraph();
  el.dataset.readerHovered = 'true';
  el.dataset.readerActive = 'true';
  const painted = rules.filter(rule => rule.style?.getPropertyValue('box-shadow'));
  const handle = rules.filter(rule => rule.style?.getPropertyValue('content'));
  expect(painted.length).toBeGreaterThan(0);
  expect(handle.length).toBeGreaterThan(0);
  expect(painted.every(rule=>!el.matches(rule.selectorText))).toBe(true);
  expect(handle.every(rule=>!el.matches(rule.selectorText.replace(/::before$/,'')))).toBe(true);
  expect(rules.some(rule=>rule.selectorText==='::highlight(reader-hover-word)')).toBe(true);
  syncParagraphAnalysis(document,true);
  expect(painted.some(rule=>el.matches(rule.selectorText))).toBe(true);
  expect(handle.some(rule=>el.matches(rule.selectorText.replace(/::before$/,'')))).toBe(true);
});

it('does not revisit all chapter paragraphs on an unchanged preference or word lookup', () => {
  const el=paragraph();
  release.push(registerParagraphAnalysis(el));
  syncParagraphAnalysis(document,true);
  const read=vi.spyOn(el,'getAttribute');
  try {
    syncParagraphAnalysis(document,true);
    expect(read).not.toHaveBeenCalled();
  } finally {read.mockRestore();}
});
