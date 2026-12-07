const a=require('assert/strict'),{chromium}=require('playwright'),{pathToFileURL}=require('url'),{resolve}=require('path'),fs=require('fs'),{execFileSync}=require('child_process');
(async()=>{const browser=await chromium.launch({headless:true,...require('./browser.cjs')});try{
const p=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
await p.goto(pathToFileURL(resolve('dist/index.html')).href);await p.waitForFunction(()=>document.querySelector('#run').dataset.state==='complete');
await p.evaluate(()=>{const run=NeuroResponse.run;NeuroResponse.run=async(...args)=>{const data=await run(...args);window.lastAnalysis=data;window.lastResult=args[0];return data;};});
await p.selectOption('#preset','random');await p.waitForFunction(()=>document.querySelector('#run').dataset.state==='complete');await p.fill('#n','48');await p.fill('#m','4');await p.click('#run');await p.waitForFunction(()=>document.querySelector('#run').dataset.state==='complete');
await p.keyboard.press('p');await p.click('[data-layout=timing]');await p.waitForFunction(()=>document.querySelector('.nodes-card').dataset.layoutState==='settled');
const expected=await p.evaluate(()=>lastAnalysis.edges.map(e=>[e.lag<0?e.j:e.i,e.lag<0?e.i:e.j,Math.abs(e.lag).toFixed(1)]));
const rows=await p.locator('.response-metrics tbody tr').evaluateAll(rows=>rows.map(r=>[...r.cells].map(c=>c.textContent)));
a.equal(rows.length,expected.length);for(const [i,j,lag] of expected)a.ok(rows.some(r=>r[0]===`N${i+1} ${Number(lag)===0?'↔':'→'} N${j+1}`&&r[2]===lag));
await p.locator('#nodes-time').fill('200');await p.locator('#nodes-time').dispatchEvent('input');await p.screenshot({path:'.test-output/timeflow-v2-48.png'});
a.equal(await p.locator('#response-layout option[value=rastermap]').count(),0);a.equal(await p.locator('#rastermap-export').count(),0);
await p.keyboard.press('Escape');await p.selectOption('#preset','hopfield');await p.waitForFunction(()=>document.querySelector('#run').dataset.state==='complete');await p.keyboard.press('p');await p.click('[data-layout=profiles]');await p.waitForFunction(()=>document.querySelector('.nodes-card').dataset.layoutState==='settled');
a.equal(await p.locator('#nodes-edges').getAttribute('data-mode'),'none');a.equal(await p.locator('#probe-template option').count(),2);a.ok(await p.evaluate(()=>lastAnalysis.maxActivity>.5));await p.screenshot({path:'.test-output/hopfield-profiles-v2.png'});
await p.selectOption('#probe-template','1');await p.waitForFunction(()=>document.querySelector('.nodes-card').dataset.layoutState==='settled');a.ok(await p.evaluate(()=>lastAnalysis.maxActivity>.5));
await p.selectOption('#probe-mode','frame');await p.locator('#nodes-activity-table [data-neuron="1"] button').click();await p.waitForFunction(()=>document.querySelector('#probe-source')?.textContent==='Stimulus: N1');
await p.click('#nodes-edges');a.equal(await p.locator('#nodes-edges').getAttribute('data-mode'),'overview');a.deepEqual(errors,[]);
console.log('PASS exact lag-list/layout edge agreement, Rastermap removed from web UI, Hopfield probe choice and default None.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
