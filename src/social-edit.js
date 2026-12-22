import {createCanvas} from '@napi-rs/canvas';

const heights={reel:1920,feed:1350,square:1080};
const grades={
  clean:'eq=contrast=1.035:saturation=1.025',
  editorial:'eq=contrast=1.045:saturation=0.93:gamma=1.04,colorbalance=rs=0.025:bs=-0.025:bh=0.025',
  punch:'eq=contrast=1.085:saturation=1.14,unsharp=5:5:0.35'
};

export function socialPlan(value,fail){
  if(!value||!Object.hasOwn(grades,value.style)||!Object.hasOwn(heights,value.format)||
    !['left','center','right'].includes(value.focus)||!Array.isArray(value.lines)||value.lines.length!==3||
    value.lines.some(s=>typeof s!=='string'||s.length>42||/[<>\u0000-\u001f]/.test(s)))
    fail(400,'Choose a look, crop and three short caption lines.');
  return {type:'social',style:value.style,format:value.format,focus:value.focus,lines:value.lines.map(s=>s.trim())};
}

// The output clock follows the existing cut. Simulate camera movement inside
// each shot, with a fixed focus point and a dedicated space for platform UI.
function framing({style,format,focus},i,seconds){
  const height=heights[format], x={left:0.18,center:0.5,right:0.82}[focus];
  const filters=[`scale=1080:${height}:force_original_aspect_ratio=increase,crop=1080:${height}:(iw-ow)*${x}:(ih-oh)*0.45,setsar=1`];
  if(style!=='clean'){
    const frames=Math.max(1,Math.round(seconds*25)-1);
    const ease=`(0.5-0.5*cos(PI*min(on/${frames},1)))`;
    const z=style==='editorial'?['1+0.05*','1.05-0.05*','1+0.035*'][i]+ease:
      ['1+0.13*min(on/6,1)','1.12-0.12*','1+0.09*'][i]+(i?ease:'');
    filters.push(`scale=2160:${height*2},zoompan=z='${z}':x='(iw-iw/zoom)*${x}':y='(ih-ih/zoom)*0.45':d=1:s=1080x${height}:fps=25`);
  }
  return filters.concat(grades[style]).join(',');
}

function typography(text,{style,format},scale){
  const height=heights[format],canvas=createCanvas(1080,height),ctx=canvas.getContext('2d');
  const type=style==='editorial'?'Georgia':'Arial',max=796;
  const parts=text.split(/\s+/);
  let lines=[text],size=Math.round((style==='punch'?81:70)*scale/100);
  for(;size>=38;size-=2){
    ctx.font='bold '+size+'px '+type;
    const measure=s=>ctx.measureText(s).width;
    if(measure(text)<=max){lines=[text];break;}
    lines=parts.slice(1).map((_,i)=>[parts.slice(0,i+1).join(' '),parts.slice(i+1).join(' ')])
      .sort((a,b)=>Math.max(...a.map(measure))-Math.max(...b.map(measure)))[0];
    if(lines&&lines.every(l=>measure(l)<=max))break;
  }
  if(size<38)throw Error('Line too wide');
  const step=Math.ceil(size*1.22);
  const bottom=height*(format==='reel'?0.73:0.82);
  ctx.textBaseline='middle';
  for(const [i,line] of lines.entries()){
    const w=ctx.measureText(line).width,y=bottom-(lines.length-1-i)*step;
    const accent=style==='punch'&&i===lines.length-1;
    const x=style==='editorial'?103:508-w/2;
    ctx.fillStyle=accent?'#F5E4A5':'rgba(17,14,22,.87)';
    ctx.beginPath();ctx.roundRect(x-22,y-step/2,w+44,step-2,style==='editorial'?3:15);ctx.fill();
    ctx.fillStyle=accent?'#1D1A1F':style==='editorial'?'#fff2ce':'#fff';
    ctx.fillText(line,x,y+2);
  }
  return canvas.toBuffer('image/png');
}

const stamp=ms=>new Date(ms).toISOString().slice(11,23).replace('.',',');
export async function socialFilters({write,inputs,filters,clips,picture,caption}){
  const look=picture.social;
  let offset=0;
  const entries=[];
  for(const [i,c] of clips.entries()){
    const ms=c.end-c.start,line=look.lines[i]||caption;
    const name='caption'+i+'.png';
    await write(name,typography(line,look,picture.scale));
    inputs.push('-i',name);
    const lift=look.style==='clean'?'0':"24*pow(max(0,1-t/0.18),3)";
    const {from,to}=picture.windows?.[i]||{from:0,to:ms};
    const enable=picture.windows?`:enable='gte(t,${from/1000})*lt(t,${to/1000})'`:'';
    const resize=picture.small?',scale=540:960':'';
    filters.push(`[v${i}]${framing(look,i,ms/1000)}[framed${i}]`,
      `[framed${i}][${3+i}:v]overlay=y='${lift}':eof_action=repeat${enable}${resize}[shot${i}]`);
    entries.push({start:offset+from,end:offset+to,line});
    offset+=ms;
  }
  filters.push('[shot0][a0][shot1][a1][shot2][a2]concat=n=3:v=1:a=1[out][audio]');
  return end=>entries.map(({start,end:until,line},i)=>`${i+1}\n${stamp(start)} --> ${stamp(Math.min(end,until))}\n${line}\n`).join('\n');
}
