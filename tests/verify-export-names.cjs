const a=require('node:assert/strict');require('../dist/export-name.js');const E=global.NeuroExport;
const c={topology:'random',n:48,total:1000,waveform:'pulse',amplitude:.45,onset:120,width:36,targets:'1',networkSeed:31242};
const n=E.name('nodes-activity.gif',c,{layout:'timeflow',condition:'delta',territory:true},'random');
a.match(n,/random_nodes-activity_n48_t1000ms_stim-pulse-a0.45-on120-w36-to1_timeflow_delta/);a.ok(n.length<255);a.doesNotMatch(n,/[<>:"/\\|?*]/);
a.equal(E.hash({a:1,b:2}),E.hash({b:2,a:1}));
for(const change of [{networkSeed:1},{n:49},{total:2000},{amplitude:.5},{events:'different'},{cycleRepeat:'on',repeatDuration:500,gap:40}])a.notEqual(n,E.name('nodes-activity.gif',{...c,...change},{layout:'timeflow',condition:'delta',territory:true},'random'));
a.notEqual(E.name('x.gif',c,{positions:[[0,1]]}),E.name('x.gif',c,{positions:[[1,0]]}));
const {chromium}=require('playwright'),{pathToFileURL}=require('url'),{resolve}=require('path');
(async()=>{const b=await chromium.launch({headless:true,...require('./browser.cjs')});try{const p=await b.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(pathToFileURL(resolve('dist/index.html')).href);await p.waitForFunction(()=>document.querySelector('#run').dataset.state==='complete');
async function download(id){const event=p.waitForEvent('download');await p.click(id);return (await event).suggestedFilename();}
const initial=await download('#save-config');a.match(initial,/ring_experiment_n12_t1000ms/);
await p.locator('#n').fill('48');const modified=await download('#save-config');a.match(modified,/ring_experiment_n48_/);a.notEqual(initial,modified);
const data=await download('#save-data');a.match(data,/ring_recordings_n12_/);
await p.keyboard.press('p');
await p.evaluate(()=>{const original=NeuroGIF.control;NeuroGIF.control=options=>{window.exportGifOptions=options;return original(options);};});
await p.click('[data-layout=connectivity]');await p.waitForFunction(()=>document.querySelector('.nodes-card').dataset.layoutState==='settled');
const gif=await p.evaluate(()=>window.exportGifOptions.filename());a.match(gif,/connectivity/);a.match(gif,/\.gif$/);const exported=p.waitForEvent('download');await p.getByRole('button',{name:'Download activity GIF',exact:true}).click();const actual=(await exported).suggestedFilename();a.equal(actual,gif);a.deepEqual(errors,[]);console.log('PASS filenames: stable hash, parameter changes, form versus completed run, GIF layout.');console.log(initial);console.log(gif);
}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
