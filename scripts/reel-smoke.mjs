import {chromium} from 'playwright';
import {createApp} from '../src/app.js';
import {mkdirSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

const {server,db}=createApp({database:':memory:'});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome'});
  const context=await browser.newContext(); const page=await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror',console.error);
  page.on('response',r=>{if(r.status()>=400)console.log(r.status(),r.url());});
  const user=await page.request.post(base+'/api/register',{data:{email:'reel@example.test',name:'Demo',password:'fixture password 123',role:'creator'}});
  assert.ok(user.ok());
  const open=async()=>{
    await page.goto(base);
    await page.locator('[data-agent=spark]').click();
    await page.locator('[data-reel]').click();
  };
  const click=text=>page.getByRole('button',{name:text,exact:true}).click();
  const edit=async text=>{
    await page.locator('.spark-reel input[type=text]').fill(text);
    await click('Save caption');
  };
  await open();
  await click('Make first cut');
  await page.getByText(/Your first cut is ready/).waitFor();
  const play=async()=>{
    await page.locator('.spark-reel video').evaluate(async v=>{v.muted=true;await v.play();});
    await page.waitForFunction(()=>document.querySelector('.spark-reel video').currentTime>0.4);
  };
  await play();
  await edit('Approved second cut');
  await click('Approve v2');
  await page.getByText('Export approved v2').waitFor();
  await play();
  await edit('New third cut');
  await page.getByText(/Preview v3 is ready/).waitFor();
  await click('Export approved v2');
  await page.getByText('Download MP4').waitFor();
  await open();
  await page.getByText(/Preview v3 is ready/).waitFor();
  assert.equal(await page.locator('.spark-reel input[type=text]').inputValue(),'New third cut');
  mkdirSync('artifacts/reel',{recursive:true});
  await page.setViewportSize({width:390,height:844});
  const editor=page.locator('.spark-reel');
  await editor.screenshot({path:'artifacts/reel/editor.png'});
  assert.ok(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth));
  for(const ext of ['MP4','SRT']){
    const [download]=await Promise.all([page.waitForEvent('download'),page.getByText('Download '+ext).click()]);
    await download.saveAs('artifacts/reel/'+download.suggestedFilename());
  }
  const mp4='artifacts/reel/spark-v2.mp4';
  const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,width,height,duration:format=duration','-of','json',mp4]));
  console.log(info);
  assert.deepEqual(info.streams.map(s=>s.codec_name),['h264','aac']);
  assert.equal(info.streams[0].width,540);
  assert.equal(info.streams[0].height,960);
  assert.ok(Math.abs(info.format.duration-6)<0.1);
  const srt=readFileSync('artifacts/reel/spark-v2.srt','utf8');
  console.log(srt);
  assert.match(srt,/^1\n00:00:00,000 --> 00:00:0(\d,\d{3})\nApproved second cut\n$/);
  assert.ok(Number(srt.split(' --> ')[1].slice(6,12).replace(',','.'))<=Number(info.streams[0].duration));
  assert.ok(readFileSync(mp4).equals(db.prepare('SELECT mp4 FROM reel_jobs WHERE version=2').get().mp4));
  execFileSync('ffmpeg',['-v','error','-xerror','-i',mp4,'-f','null','-']);
  console.log('PASS playback, v2 export after v3, reload, downloads and decode');
  if(process.argv.includes('--director'))await (await import('./director-check.mjs')).checkDirector({page,base,db,open,click,play});
}finally{
  await browser?.close();
  await new Promise(r=>server.close(r));
  db.close();
}
