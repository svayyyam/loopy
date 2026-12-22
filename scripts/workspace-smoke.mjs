import {chromium} from 'playwright';
import {createApp} from '../src/app.js';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync} from 'node:fs';
mkdirSync('artifacts',{recursive:true});
const dir=mkdtempSync('artifacts/desk-');
console.log(dir);
const {server,db}=createApp({model:async({input})=>{
 if(input.request==='Wait')await new Promise(resolve=>setTimeout(resolve,3500));
 if(input.request==='Fail')throw Error('Fixture failure');
 return 'Fixture response for '+input.request;
}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({channel:'chrome'});
const errors=[];
try{
 for(const width of [390,1440])for(const role of ['creator','brand']){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce',hasTouch:width===390});
  page.setDefaultTimeout(20000);
  page.on('pageerror',e=>errors.push(e.message));
  const get=s=>page.locator(s).first(),click=s=>get(s).click();
  const register=await page.request.post(url+'/api/register',{data:{name:role,email:role+width+'@example.test',password:'test workspace 123',role}});
  const {csrf}=await register.json();
  if(role==='brand'){
   const r=await page.request.post(url+'/api/campaigns',{headers:{'X-CSRF-Token':csrf},data:{title:'Tea launch',goal:'Product trials',brief:'Food creators in Delhi',budget:5000,deadline:'2030-09-12'}});
   assert.equal(r.status(),201);
  }
  await page.goto(url);
  await click('[data-agent='+(role==='creator'?'spark':'kin')+']');
  const trigger=role==='creator'?'[data-reel]':'[data-board]';
  await get(trigger).press('Enter');
  if(width===1440){
   await click('[data-expand]');
   assert.ok(await get('.agent-desk').isHidden());
   await click('[data-expand]');
   await get('.agent-desk').waitFor();
  }
  const check=async()=>{
    assert.ok(await get('.agent-desk').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const contrast=await get('.desk-intro').evaluate(el=>{
      const luminance=rgb=>rgb.map(c=>c/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
      const rgb=s=>s.match(/\d+/g).slice(0,3).map(Number);
      const css=getComputedStyle(el);
      return Math.min(...css.backgroundImage.match(/rgb\([^)]+\)/g).map(color=>(luminance(rgb(color))+.05)/(luminance(rgb(css.color))+.05)));
    });
    assert.ok(contrast>=4.5);
    console.log('intro contrast',contrast);
    await page.screenshot({path:dir+'/'+role+width+'.png'});
  };
  if(role==='creator'){
   await click('.look-book summary');
   await page.waitForFunction(()=>[...document.querySelectorAll('.look-grid video')].length===3);
   await page.evaluate(()=>Promise.all([...document.querySelectorAll('.look-grid video')].map(v=>{const i=new Image();i.src=v.poster;return i.decode();})));
   await check();
   for(const look of ['Clean','Editorial','Punch']){
    const button=get('[data-sample='+look+']');
    await button.press('Enter');
    await page.waitForFunction(name=>document.querySelector('[data-sample='+name+'] video').currentTime>0.1,look);
    await button.press('Space');
    assert.ok(await button.locator('video').evaluate(v=>v.paused));
   }
   await click('[data-remix=editorial]');
   await click('[data-packing]');
   await get('[data-studio]:enabled').waitFor();
   assert.equal(await get('[data-look]').inputValue(),'editorial');
   assert.equal(await get('[data-format]').inputValue(),'feed');
   await get('[data-line]').fill('A pocket-sized studio');
   await click('[data-studio]');
   if(width===390)await click('[data-chat]');
   await get('#agent-message').fill('Wait');
   await get('#agent-message').press('Enter');
   await get('[data-cancel]').waitFor();
   assert.equal(await get('.is-working img').evaluate(el=>getComputedStyle(el).animationName),'none');
   await click('[data-switch=kin]');
   await get('#agent-message').fill('Kin test');
   await get('#agent-message').press('Enter');
   await get('.agent-answer').waitFor();
   assert.equal(await get('.agent-answer').innerText(),'Fixture response for Kin test');
   await click('[data-switch=spark]');
   await click('[data-cancel]');
   await get('[data-retry]').waitFor();
   await click(trigger);
   await get('[data-apply]:enabled').waitFor();
   const pid=await get('[data-apply]').getAttribute('data-apply');
   const bytes=await (await page.request.get(url+'/api/reels/proposals/'+pid+'/preview')).body();
   await click('[data-apply]');await click('[data-approve]');await click('[data-export]');
   const href=await get('.spark-reel a[download]').getAttribute('href');
   assert.deepEqual(await (await page.request.get(url+href)).body(),bytes);
  }else{
   await get('[data-plan-brief]').fill('Delhi food creators · iced tea');
   await get('[data-calendar]').fill('2030-09-10 · Show the pour');
   await click('[data-plan-save]');
   await page.getByText('Saved version 1.',{exact:false}).waitFor();
   await check();
   await click('.kin-board [data-close]');await click(trigger);
   assert.match(await get('[data-calendar]').inputValue(),/Show the pour/);
   await click('.kin-board [data-close]');
   await get('#agent-message').fill('Fail');await get('#agent-message').press('Enter');
   await get('[data-retry]').waitFor();
  }
  console.log(role,width,'ok');
  await page.close();
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();server.close();db.close();}
