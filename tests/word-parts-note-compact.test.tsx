// @vitest-environment jsdom
import {afterEach, expect, it} from 'vitest';
import {cleanup, fireEvent, render, screen, within} from '@testing-library/react';
import WordPartsNote from '@/components/reader/word-parts-note';
import type {WordPartsGuide} from '@/lib/word-parts/types';

afterEach(cleanup);
const inspection:WordPartsGuide = {
 lemma:'inspection',source:'editorial',parts:[
  {kind:'prefix',text:'in-',gloss:['向内','in']},
  {kind:'root',text:'spect',gloss:['看','look'],family:[{word:'spectator',gloss:['观众','spectator']}]},
  {kind:'suffix',text:'-ion',gloss:['过程、状态或结果','action, state or result']}],
 meaning:['往里看，仔细检查','look inside and examine closely'],
 story:['一条核实过的补充。','A reviewed note.'],
};
it('keeps the whole memory cue on the disclosure and the full family behind it, even for a single known relative',()=>{
 render(<WordPartsNote word="inspection" language="zh" guide={inspection}/>);
 const control=screen.getByRole('button',{name:/spect/});
 expect(control.textContent).toContain('往里看，仔细检查');
 expect(control.textContent).toContain('-ion');
 expect(control.textContent).not.toMatch(/过程、状态或结果|观众/);
 expect(within(control).getByText('spect').closest('strong')).toBeTruthy();
 expect(screen.queryByText('spectator')).toBeNull();
 expect(screen.queryByText('一条核实过的补充。')).toBeNull();
 fireEvent.click(control);
 expect(control.getAttribute('aria-expanded')).toBe('true');
 const panel=document.getElementById(control.getAttribute('aria-controls')!)!;
 expect(within(panel).getByText('spectator').lang).toBe('en');
 expect(within(panel).queryByText('一条核实过的补充。')).toBeNull();
 fireEvent.click(control);
 expect(control.getAttribute('aria-expanded')).toBe('false');
 expect(screen.queryByRole('list')).toBeNull();
});
it('ignores a bare grammatical boundary, but keeps meaning-changing suffixes in the line',()=>{
 const bare:WordPartsGuide={lemma:'agitation',source:'morphynet',parts:[
  {kind:'base',text:'agitate'},{kind:'suffix',text:'-ion',gloss:['过程、状态或结果','action or result']}]};
 const view=render(<WordPartsNote word="agitation" language="zh" guide={bare}/>);
 expect(screen.queryByRole('group')).toBeNull();
 view.rerender(<WordPartsNote word="hopeless" language="en" guide={{...bare,lemma:'hopeless',parts:[
  {kind:'base',text:'hope'},{kind:'suffix',text:'-less',gloss:['没有','without']} ]}}/>);
 expect(screen.getByRole('group').textContent).toMatch(/hope.*-less.*without/);
});
