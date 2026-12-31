/** Lists every padding, margin, gap and corner that is not on the scale in DESIGN.md. BASE=http://localhost:3000 node scripts/design-audit.mjs [details.json] */
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
const BASE = process.env.BASE ?? 'http://localhost:3000';
const pages=['/','/device','/how-it-works','/technology','/proof','/privacy','/terms','/roadmap','/creator','/nowhere'];
const b=await chromium.launch(); const all={}; let total=0;
for (const [w,h] of [[1440,900],[768,1024],[390,844]]) {
  const c=await b.newContext({viewport:{width:w,height:h},reducedMotion:'reduce',serviceWorkers:'block'});
  for (const u of pages) { const p=await c.newPage(); await p.goto(BASE + u); await p.waitForTimeout(300);
    const r=await p.evaluate(()=>{
      const px=(v)=>{const d=document.createElement('div');d.style.cssText='position:absolute;width:'+v;document.body.append(d);const x=d.getBoundingClientRect().width;d.remove();return x;};
      const scale=[0,1,2,3,4,8,12,16,20,24,32,40,48,64,96,128,px('var(--pad-panel)'),px('var(--section)'),px('var(--gutter)'),innerWidth*.056];
      const ok=(n)=>scale.some((s)=>Math.abs(Math.abs(n)-s)<.6);
      const corners=[0,8,12,16,24]; const out={}, colours={}, lefts={};
      for(const e of document.querySelectorAll('main *, header *, footer *, header, footer')){ const s=getComputedStyle(e); if(!e.getClientRects().length||e.closest('svg')&&e.tagName!=='svg')continue;
        const m=e.computedStyleMap(); const name=(e.classList[0]?'.'+e.classList[0]:(e.parentElement?.classList[0]?'.'+e.parentElement.classList[0]+'>':'')+e.tagName.toLowerCase());
        const hit=(k,v)=>{const q=name+' '+k+' '+v;out[q]=(out[q]??0)+1;};
        for(const k of ['padding-top','padding-right','padding-bottom','padding-left','margin-top','margin-right','margin-bottom','margin-left','row-gap','column-gap']){const v=m.get(k);if(v?.unit==='px'&&!ok(v.value)&&!(k.endsWith('gap')&&!/grid|flex/.test(s.display)))hit(k,+v.value.toFixed(1));}
        const rad=parseFloat(s.borderTopLeftRadius); if(rad&&!corners.includes(rad)&&rad<100&&s.borderTopLeftRadius!=='50%')hit('radius',rad);
        for(const d of ['Top','Bottom','Left','Right']) if(parseFloat(s['border'+d+'Width'])>0&&s['border'+d+'Style']!=='none') colours[s['border'+d+'Color']]=(colours[s['border'+d+'Color']]??0)+1;
      }
      for(const e of document.querySelectorAll('main h1, main h2, main section > *')){const x=Math.round(e.getBoundingClientRect().left);lefts[x]=(lefts[x]??0)+1;}
      return {off:out,colours,lefts};});
    all[w+u]=r; total+=Object.values(r.off).reduce((a,b)=>a+b,0); console.log(w+u,Object.keys(r.off).length,JSON.stringify(r.colours),JSON.stringify(r.lefts)); await p.close(); }
  await c.close(); }
console.log('off-scale computed values',total); if (process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(all,null,1)); await b.close();
