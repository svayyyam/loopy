import {createCanvas} from '@napi-rs/canvas';

const stamp=ms=>new Date(ms).toISOString().slice(11,23).replace('.',',');
export const subtitleTrack=cues=>cues.map(({start,end,text},i)=>
  `${i+1}\n${stamp(start)} --> ${stamp(end)}\n${text}\n`).join('\n');

// All text is rasterized locally, never interpolated into a filter expression.
function plate(text,pack){
  const canvas=createCanvas(720,240),ctx=canvas.getContext('2d');
  const folio=pack==='folio',relay=pack==='relay';
  const words=text.split(/\s+/);
  let lines,size;
  for(size=relay?54:48;size>=26;size-=2){
    ctx.font=(folio?'italic bold ':'bold ')+size+'px '+(folio?'Georgia':'Arial');
    const width=s=>ctx.measureText(s).width;
    const pairs=words.slice(1).map((_,n)=>[words.slice(0,n+1).join(' '),words.slice(n+1).join(' ')]);
    lines=width(text)<=556?[text]:pairs.sort((a,b)=>Math.max(...a.map(width))-Math.max(...b.map(width)))[0];
    if(lines&&lines.every(s=>width(s)<=556))break;
  }
  if(size<26)throw Error('Caption too wide');
  ctx.textBaseline='middle';
  const step=size*1.18;
  for(const [i,line] of lines.entries()){
    const w=Math.ceil(ctx.measureText(line).width),y=120+(i-(lines.length-1)/2)*step;
    const x=folio?76:Math.round((692-w)/2);
    ctx.fillStyle=relay&&!i?'#dfff55':folio?'#fff1d7':'rgba(11,14,26,.91)';
    ctx.beginPath();ctx.roundRect(x-17,y-step/2-2,w+34,step+4,relay?12:3);ctx.fill();
    ctx.fillStyle=relay&&i?'#fff':folio||relay?'#171421':'#fff9ec';
    ctx.fillText(line,x,y+1);
    if(folio){ctx.fillStyle='#be411d';ctx.fillRect(x-23,y-step/2-2,6,step+4);}
    if(!folio&&!relay&&i===lines.length-1){
      ctx.fillStyle='#f4bd70';ctx.fillRect(x,y+step/2+6,Math.min(w,88),4);
    }
  }
  return canvas.toBuffer('image/png');
}

const grades={
  nocturne:'eq=contrast=1.055:saturation=0.87,colorbalance=bs=0.05:rs=-0.02:rh=0.045,vignette=PI/6',
  folio:'eq=contrast=1.03:gamma=1.04:saturation=0.89,colorbalance=rs=0.04:bh=-0.05',
  relay:'eq=saturation=1.12:contrast=1.065,unsharp=5:5:0.35'
};
function camera({pack,motion},i,frames,height){
  if(motion==='still')return grades[pack];
  const strength=motion==='full'?1:0.45;
  const ease=`(0.5-0.5*cos(PI*min(on/${frames-1},1)))`;
  const zoom=pack==='relay'?`1+${0.14*strength}*pow(max(0,1-on/9),3)`:
    pack==='folio'?`${1+0.1*strength}`:`1+${0.09*strength}*${i%2?'(1-'+ease+')':ease}`;
  const focus=pack==='folio'?(i%2?'(1-'+ease+')':ease):'0.5';
  const fade=pack==='nocturne'&&motion==='full'?',fade=in:n=4,fade=out:s='+(frames-4)+':n=4':'';
  return `scale=1440:${height*2},format=yuv444p,zoompan=z='${zoom}':x='(iw-iw/zoom)*${focus}':y='(ih-ih/zoom)*0.48':d=1:s=720x${height}:fps=25,format=yuv420p,${grades[pack]}${fade}`;
}

export async function renderStudio({write,read,ffmpeg,probe},clips,{settings,cues,format,focus},lockedAudio){
  const height=format==='feed'?900:1280;
  const anchor=focus==='left'?0.15:focus==='right'?0.85:0.5;
  const framing=focus==='fit'?
    `scale=720:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=720:${height}:(ow-iw)/2:(oh-ih)/2:color=0x15131b`:
    `scale=720:${height}:force_original_aspect_ratio=increase,crop=720:${height}:(iw-ow)*${anchor}:(ih-oh)*0.5`;
  const cameraSettings=focus==='fit'?{...settings,motion:'still'}:settings;
  const inputs=[],filters=[],video=[],audio=[];
  let total=0;
  for(const [i,{media,start,end}] of clips.entries()){
    const file=i+'.mp4',frames=(end-start)/40;
    total+=frames;
    await write(file,media);
    inputs.push('-threads','2','-protocol_whitelist','file','-f','mov','-ss',String(start/1000),'-t',String((end-start)/1000),'-i',file);
    filters.push(
      `[${i}:v:0]setpts=PTS-STARTPTS,fps=25,${framing},setsar=1,tpad=stop_mode=clone:stop_duration=1,trim=end_frame=${frames},${camera(cameraSettings,i,frames,height)}[v${i}]`,
      `[${i}:a:0]asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,apad,atrim=end_sample=${frames*1920},asetpts=N/SR/TB[a${i}]`);
    video.push(`[v${i}]`);
    audio.push(`[a${i}]`);
  }
  // Separate frame/sample clocks prevent per-segment AAC padding and timestamp
  // discontinuities from extending the picture or moving the next caption.
  filters.push(video.join('')+`concat=n=${clips.length}:v=1:a=0,settb=1/25,setpts=N[track0]`,
    audio.join('')+`concat=n=${clips.length}:v=0:a=1,asetpts=N/SR/TB[audio]`);
  for(const [i,{text,start,end}] of cues.entries()){
    const file='cue'+i+'.png';
    await write(file,plate(text,settings.pack));
    inputs.push('-i',file);
    const f=start/40,span=(end-start)/40;
    const amount=settings.motion==='still'?0:settings.motion==='full'?1:0.4;
    const travel=`${amount}*pow(max(0,1-(n-1-${f})/${Math.min(7,span-1)}),3)`;
    const y=settings.position==='upper'?(height===900?96:144):(height===900?510:776);
    const xy=settings.pack==='folio'?`x='-18*${travel}':y=${y}`:
      `x=0:y='${y}+${settings.pack==='relay'?65:27}*${travel}'`;
    // overlay's n is 1-based in x/y; use presentation time for half-open cue gates.
    filters.push(`[track${i}][${clips.length+i}:v]overlay=${xy}:enable='gte(t,${start/1000})*lt(t,${end/1000})'[track${i+1}]`);
  }
  await ffmpeg(['-filter_complex_threads','3',...inputs,'-filter_complex',filters.join(';'),'-map','[track'+cues.length+']','-map','[audio]',
    '-c:v','libx264','-threads','4','-preset','veryfast','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart','sequence.mp4']);
  let file='sequence.mp4';
  if(lockedAudio){
    await write('base.mp4',lockedAudio);
    await ffmpeg(['-i',file,'-i','base.mp4','-map','0:v','-map','1:a:0','-c','copy','-movflags','+faststart','locked.mp4']);
    file='locked.mp4';
  }
  const streams=await probe(file);
  const v=streams.find(s=>s.codec_name==='h264'),a=streams.find(s=>s.codec_name==='aac');
  if(!a||v?.width!==720||v.height!==height||v.r_frame_rate!=='25/1'||Number(v.nb_frames)!==total||
    !(Math.abs(Number(a.duration)-total/25)<=0.045))throw Error('Incomplete Studio render '+JSON.stringify([v?.nb_frames,total,v?.r_frame_rate,v?.height,a?.duration]));
  return {mp4:await read(file),srt:subtitleTrack(cues)};
}
