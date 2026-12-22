import {renderStudio} from './studio-render.js';
import {socialFilters} from './social-edit.js';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm,writeFile,readFile,link} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCanvas} from '@napi-rs/canvas';

const execute=promisify(execFile);
export async function scratch(work,timeout=25000){
  const cwd=await mkdtemp(join(tmpdir(),'loopy-'));
  const command=(name,args)=>execute(name,['-v','error',...args],{cwd,timeout,killSignal:'SIGKILL'});
  try{
    return await work({cwd,link:(from,to)=>link(join(cwd,from),join(cwd,to)),
      write:(name,data)=>writeFile(join(cwd,name),data),
      read:name=>readFile(join(cwd,name)),
      ffmpeg:args=>command('ffmpeg',['-nostdin','-xerror',...args]),
      probe:async name=>JSON.parse((await command('ffprobe',['-protocol_whitelist','file','-f','mov','-show_streams','-of','json',name])).stdout).streams
    });
  }finally{await rm(cwd,{recursive:true,force:true});}
}

function label(text,y,background){
  const canvas=createCanvas(540,960), ctx=canvas.getContext('2d');
  if(background){ctx.fillStyle=background;ctx.fillRect(0,0,540,960);}
  ctx.font='bold 36px Arial';
  ctx.textAlign='center';
  ctx.fillStyle='#14121e';
  ctx.fillRect(22,y-48,496,78);
  ctx.fillStyle='white';
  ctx.fillText(text,270,y+4,462);
  return canvas.toBuffer('image/png');
}

export function ingest(bytes,demo){
  return scratch(async ({write,read,ffmpeg,probe})=>{
    if(demo){
      await write('card.png',label('LOOPY TEST 0'+demo,430,['#7843df','#098874','#bf4054'][demo-1]));
      await ffmpeg(['-loop','1','-i','card.png','-f','lavfi','-i','sine=frequency='+220*demo,
        '-vf',"drawbox=x=40:y=550:w=460:h=6:color=white:t=fill,drawbox=x=40:y=578:w=90:h=12:color=white:t=fill:enable='lt(t,0.5)',drawbox=x=225:y=578:w=90:h=12:color=white:t=fill:enable='between(t,0.5,1)',drawbox=x=410:y=578:w=90:h=12:color=white:t=fill:enable='gte(t,1)'",
        '-t',String(1+demo*0.5),'-pix_fmt','yuv420p','-c:v','libx264','-c:a','aac','clip.mp4']);
      bytes=await read('clip.mp4');
    }else await write('clip.mp4',bytes);
    const streams=await probe('clip.mp4');
    const video=streams.find(s=>s.codec_type==='video');
    const duration=Math.floor(Number(video?.duration)*1000);
    if(video?.codec_name!=='h264'||!streams.some(s=>s.codec_name==='aac')||
       !(duration>=500&&duration<=30000)||video.width*video.height>2073600)throw Error('Unsupported clip');
    return {bytes,duration};
  });
}

function largeCaption(text){
  const canvas=createCanvas(540,960),ctx=canvas.getContext('2d');
  ctx.font='bold 45px Arial';
  ctx.textAlign='center';
  const width=s=>ctx.measureText(s).width;
  let lines=[text];
  if(width(text)>402){
    const splits=Array.from(text,(_,i)=>i).filter(i=>text[i]===' ')
      .map(i=>[text.slice(0,i),text.slice(i+1)])
      .sort((a,b)=>Math.max(...a.map(width))-Math.max(...b.map(width)));
    if(!splits.length||splits[0].some(line=>width(line)>402))throw Error('Caption too wide');
    lines=splits[0];
  }
  ctx.fillStyle='#10151b';
  ctx.fillRect(32,625,434,lines.length*54+22);
  ctx.fillStyle='white';
  lines.forEach((line,i)=>ctx.fillText(line,249,679+54*i));
  return canvas.toBuffer('image/png');
}

export function render(clips,caption,picture={scale:100},lockedAudio){
  if(picture.studio)return scratch(io=>renderStudio(io,clips,picture.studio,lockedAudio),120000);
  if(picture.opening){
    const source=clips.find(c=>c.asset===picture.opening.asset);
    if(!source||!lockedAudio)throw Error('Missing locked source');
    clips=[{...source,...picture.opening},...clips.slice(1)];
  }
  return scratch(async ({write,read,ffmpeg,probe})=>{
    const inputs=[], filters=[];
    let total=0;
    for(const [i,{media,start,end}] of clips.entries()){
      const name=i+'.mp4', duration=(end-start)/1000;
      total+=end-start;
      await write(name,media);
      inputs.push('-protocol_whitelist','file','-f','mov','-ss',String(start/1000),'-t',String(duration),'-i',name);
      filters.push(
        `[${i}:v:0]setpts=PTS-STARTPTS,fps=25,${picture.social?'':'scale=540:960:force_original_aspect_ratio=increase,crop=540:960,setsar=1,'}format=yuv420p,tpad=stop_mode=clone:stop_duration=1,trim=duration=${duration}[v${i}]`,
        `[${i}:a:0]asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration=${duration}[a${i}]`);
    }
    let subtitles;
    if(picture.social)subtitles=await socialFilters({write,inputs,filters,clips,picture,caption});
    else {
    await write('text.png',picture.scale===125?largeCaption(caption):label(caption,685));
    filters.push('[v0][a0][v1][a1][v2][a2]concat=n=3:v=1:a=1[v][audio]','[v][3:v]overlay[out]');
    inputs.push('-i','text.png');
    }
    await ffmpeg([...inputs,'-filter_complex',filters.join(';'),'-map','[out]','-map','[audio]',
      '-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart','out.mp4']);
    const streams=await probe('out.mp4');
    const video=streams.find(s=>s.codec_name==='h264');
    const ms=Math.floor(Number(video?.duration)*1000);
    if(!(Math.abs(ms-total)<=80)||!streams.some(s=>s.codec_name==='aac'))throw Error('Incomplete render');
    if(picture.windows){
      const expected=picture.small?[540,960]:[1080,{reel:1920,feed:1350,square:1080}[picture.social.format]];
      if(video.width!==expected[0]||video.height!==expected[1]||video.r_frame_rate!=='25/1')throw Error('Unexpected timeline format');
    }
    const end=new Date(Math.min(ms,total)).toISOString().slice(11,23).replace('.',',');
    if(lockedAudio){
      await write('locked.mp4',lockedAudio);
      await ffmpeg(['-i','out.mp4','-i','locked.mp4','-map','0:v:0','-map','1:a:0','-c','copy','-movflags','+faststart','final.mp4']);
      const signature=streams=>streams.map(({codec_name,start_time,duration,nb_frames})=>[codec_name,start_time,duration,nb_frames]);
      if(JSON.stringify(signature(await probe('locked.mp4')))!==JSON.stringify(signature(await probe('final.mp4'))))
        throw Error('Locked stream timing changed');
    }
    return {mp4:await read(lockedAudio?'final.mp4':'out.mp4'),srt:subtitles?subtitles(Math.min(ms,total)):`1\n00:00:00,000 --> ${end}\n${caption}\n`};
  });
}

// Bump the preset when the filter changes and the renderer when encoding changes.
export const warmVersion={renderer:'reel-grade-1',preset:'warm-1'};
export function warm(mp4){
  return scratch(async ({write,read,probe,ffmpeg})=>{
    await write('base.mp4',mp4);
    await ffmpeg(['-i','base.mp4','-map','0:v:0','-map','0:a:0',
      '-vf','lutyuv=u=val-14:v=val+12','-fps_mode','passthrough',
      '-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p','-c:a','copy',
      '-movflags','+faststart','warm.mp4']);
    const signature=streams=>streams.map(({codec_name,width,height,start_time,duration,nb_frames})=>
      [codec_name,width,height,start_time,duration,nb_frames]);
    const before=signature(await probe('base.mp4')),after=signature(await probe('warm.mp4'));
    if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Grade changed stream timing');
    return read('warm.mp4');
  });
}

// Decode only the requested source positions inside a validated clip window.
export function sampleWindow(bytes,times){
  return scratch(async ({write,read,ffmpeg})=>{
    await write('source.mp4',bytes);
    const images=[];
    for(const ms of times){
      const name=ms+'.jpg';
      const {stderr}=await ffmpeg(['-loglevel','info','-copyts','-protocol_whitelist','file','-f','mov','-ss',String(ms/1000),'-i','source.mp4',
        '-map','0:v:0','-frames:v','1','-vf','showinfo,scale=224:396:force_original_aspect_ratio=increase,crop=224:396','-q:v','3',name]);
      const pts=Number(stderr.match(/pts_time:([^ ]+)/)?.[1]);
      if(!Number.isFinite(pts))throw Error('Missing video timestamp');
      images.push({ms:Math.round(pts*1000),image:(await read(name)).toString('base64')});
    }
    return images;
  });
}

// Local only. Analyse the saved render, never infer words or scene semantics.
export function inspectSound(bytes){
  return scratch(async({write,probe,ffmpeg})=>{
    await write('review.mp4',bytes);
    const streams=await probe('review.mp4');
    const v=streams.find(s=>s.codec_type==='video');
    const {stderr}=await ffmpeg(['-loglevel','info','-i','review.mp4','-vn','-af',
      'silencedetect=noise=-40dB:d=0.3,ebur128=peak=true','-f','null','-']);
    const summary=stderr.split('Summary:').at(-1);
    const integrated=summary.match(/I:\s+(-?[\d.]+) LUFS/)?.[1];
    const peak=summary.match(/Peak:\s+(-?[\d.]+) dBFS/)?.[1];
    const quiet=[];
    let from;
    for(const [,edge,time] of stderr.matchAll(/silence_(start|end):\s*([\d.]+)/g)){
      const ms=Math.min(Math.round(Number(v.duration)*1000),Math.round(Number(time)*1000));
      if(edge==='start')from=ms;
      else if(from!==undefined){quiet.push([from,ms]);from=undefined;}
    }
    return {width:v.width,height:v.height,frames:Number(v.nb_frames),integrated:integrated||null,peak:peak||null,quiet};
  });
}
