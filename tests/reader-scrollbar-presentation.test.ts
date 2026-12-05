import {readFileSync} from 'node:fs';
import {parse} from 'postcss';
import {expect,it} from 'vitest';

const sheet=parse(readFileSync('src/app/globals.css','utf8'));
const epub='[data-book-paper][data-paper-flow="vertical"] .epub-container', pdf='[data-pdf-text-scroll]';

it('hides the scrollbar and its reserved gutter only on the two actual reading scrollers',()=>{
 for(const selector of [epub,pdf]){
   let props:Record<string,string>={};sheet.walkRules(rule=>{if(rule.selectors.includes(selector))rule.walkDecls(d=>{props[d.prop]=d.value;});});
   expect(props).toEqual({'scrollbar-width':'none','scrollbar-gutter':'auto'});
   let hide=false;sheet.walkRules(rule=>{if(rule.selectors.includes(selector+'::-webkit-scrollbar'))rule.walkDecls('display',d=>{hide=d.value==='none';});});
   expect(hide).toBe(true);
 }
});
it('leaves native overflow, fixed/parallel pagination, the notebook and the lookup dock alone',()=>{
 sheet.walkRules(rule=>{
   if(!rule.selectors.some(s=>s.startsWith(epub)||s.startsWith(pdf)))return;
   expect(rule.selectors.every(s=>[epub,pdf,epub+'::-webkit-scrollbar',pdf+'::-webkit-scrollbar'].includes(s))).toBe(true);
   rule.walkDecls(d=>{expect(/overflow|touch-action|pointer-events|scroll-behavior|position/.test(d.prop)).toBe(false);});
 });
});
