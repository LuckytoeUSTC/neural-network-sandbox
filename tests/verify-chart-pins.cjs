const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('url');
const {resolve}=require('path');
(async()=>{
 const browser=await chromium.launch({headless:true,...require('./browser.cjs')});
 try {
  const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(pathToFileURL(resolve(__dirname,'../dist/index.html')).href);
  const ready=()=>page.waitForFunction(()=>document.querySelector('#run').dataset.state==='complete');await ready();
  const tab=name=>page.locator(`#views button[data-view=${name}]`).click();
  for(const [view,kinds] of [['traces',['traces']],['activity',['activity']],['population',['population']],['connectivity',['connectivity','matrix']],['covariance',['cov-matrix','cov-spectrum']]]){
   for(const kind of kinds){await tab(view);await page.locator(`[data-pin-chart="${kind}"]`).waitFor();if(kind==='connectivity'){assert.equal(await page.locator('.nodes-title > button').first().getAttribute('data-pin-chart'),'connectivity');}await page.locator(`[data-pin-chart="${kind}"]`).click();await tab('compare');assert.equal(await page.locator('.cmp-side canvas').count(),2,kind);
    if(kind==='traces'){await page.locator('.cmp-side .trace-select').first().click();assert.notEqual(await page.locator('.cmp-side .trace-chart').first().getAttribute('data-highlighted'),'[]');}
   }
  }
  await tab('traces');await page.selectOption('#condition','delta');await page.locator('[data-pin-chart=traces]').click();await page.selectOption('#condition','baseline');await tab('compare');assert.equal(await page.locator('[data-cmp-focus=condition]').inputValue(),'delta');
  await tab('traces');await page.locator('.range-lock').click();await page.locator('input[name=last]').fill('500');await page.locator('input[name=last]').press('Enter');assert.equal(await page.locator('.range-lock').getAttribute('aria-pressed'),'true');
  await page.locator('.range-lock').click();await page.locator('.range-to').fill('400');await page.locator('.range-to').dispatchEvent('change');assert.equal(await page.locator('.range-lock').getAttribute('aria-pressed'),'true');
  await page.selectOption('#model','lif');await page.click('#run');await ready();await tab('compare');assert.match(await page.locator('#viz-wrap').innerText(),/Cannot compare Activity curves with Membrane potential/);assert.equal(await page.locator('.cmp-side canvas').count(),0);
  for(const view of ['traces','activity','population']){await tab(view);await page.locator('[data-pin-chart]').click();await tab('compare');assert.equal(await page.locator('.cmp-side canvas').count(),2,view);}
  assert.deepEqual(errors,[]);console.log('PASS: chart-level pins, fixed condition, trace highlights, incompatible quantities, LIF plots, endpoint relock.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
