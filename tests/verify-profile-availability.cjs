const a=require('assert/strict'),{chromium}=require('playwright'),{pathToFileURL}=require('url'),{resolve}=require('path');
(async()=>{const b=await chromium.launch({headless:true,...require('./browser.cjs')});try{
const p=await b.newPage({viewport:{width:1480,height:960}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
await p.goto(pathToFileURL(resolve('dist/index.html')).href);await p.waitForFunction(()=>document.querySelector('#run').dataset.state==='complete');
await p.selectOption('#preset','clusters');await p.waitForFunction(()=>document.querySelector('#run').dataset.state==='complete');await p.keyboard.press('p');
a.ok(await p.locator('[data-layout=profiles]').isDisabled());a.ok(await p.locator('#nodes-layout-range').isEnabled());
await p.locator('#nodes-layout-range').evaluate(e=>{e.value=4;e.dispatchEvent(new Event('input',{bubbles:true}));});
a.equal(await p.locator('#nodes-layout-range').inputValue(),'3.5');a.ok(await p.locator('.layout-blocked-tip').isVisible());await p.screenshot({path:'.test-output/profile-blocked.png'});
await p.locator('#nodes-layout-range').dispatchEvent('change');a.equal(await p.locator('[data-layout=timing]').getAttribute('aria-pressed'),'true');a.equal(await p.locator('#nodes-layout-range').inputValue(),'3');
await p.keyboard.press('Escape');await p.locator('#amplitude').evaluate(e=>{for(const d of document.querySelectorAll('details'))d.open=true;});await p.fill('#amplitude','3');await p.click('#run');await p.waitForFunction(()=>document.querySelector('#run').dataset.state==='complete');await p.keyboard.press('p');a.ok(await p.locator('[data-layout=profiles]').isEnabled());
await p.keyboard.press('Escape');await p.selectOption('#preset','hopfield');await p.waitForFunction(()=>document.querySelector('#run').dataset.state==='complete');await p.keyboard.press('p');a.ok(await p.locator('[data-layout=profiles]').isEnabled());
await p.keyboard.press('Escape');await p.selectOption('#preset','ei');await p.waitForFunction(()=>document.querySelector('#run').dataset.state==='complete');await p.keyboard.press('p');
a.ok(await p.locator('[data-layout=timing]').isDisabled());a.ok(await p.locator('[data-layout=profiles]').isDisabled());
await p.locator('#nodes-layout-range').evaluate(e=>{e.value=4;e.dispatchEvent(new Event('input',{bubbles:true}));});a.equal(await p.locator('#nodes-layout-range').inputValue(),'2.5');
a.equal(await p.locator('#nodes-layout').evaluate(e=>e.style.getPropertyValue('--layout-blocked-position')),'3');await p.screenshot({path:'.test-output/ei-layout-blocked.png'});
await p.locator('#nodes-layout-range').dispatchEvent('change');a.equal(await p.locator('[data-layout=connectivity]').getAttribute('aria-pressed'),'true');a.equal(await p.locator('#nodes-layout-range').inputValue(),'2');
a.deepEqual(errors,[]);console.log('PASS default Clustered blocked, range clamp + tooltip, release to TimeFlow, changed input and Hopfield available; E/I double block and release to Connectivity.');
}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
