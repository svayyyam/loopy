// Shared by the scrubbable browser canvas and the local FFmpeg render.
export const looks={
 story:{label:'Field notes',hint:'Serif headline · drawn underline',accent:'#ffe396'},
 studio:{label:'On record',hint:'Sliding lower third · name & role',accent:'#ffab79'},
 kinetic:{label:'Beat type',hint:'Bold word reveals · live highlights',accent:'#cbff49'}
};
export const colors={gold:'#ffe396',lime:'#cbff49',peach:'#ffab79',ice:'#96e5ff',white:'#fff'};
const clamp=v=>Math.max(0,Math.min(1,v));
const ease=v=>1-(1-clamp(v))**3;
const box=(c,x,y,w,h,r,fill)=>{
 c.fillStyle=fill;c.beginPath();c.roundRect(x,y,w,h,r);c.fill();
};
function layout(c,text,max,size,font){
 const words=text.trim().split(/\s+/);
 let lines=[];
 for(;size>=16;size-=1){
   c.font=font(size);
   lines=[''];
   for(const word of words){
     const line=lines.at(-1),extra=line?line+' '+word:word;
     if(line&&c.measureText(extra).width>max)lines.push(word);
     else lines[lines.length-1]=extra;
   }
   if(lines.length<=2&&lines.every(s=>c.measureText(s).width<=max))break;
 }
 return {lines,size:Math.max(size,16)};
}
export function paint(ctx,model,time){
 const {width,height}=ctx.canvas,unit=Math.min(width,height)/720;
 const w=width/unit,h=height/unit,land=w>=h;
 const {look,accent,title,kicker,start,end,side,captionArea,cues,motion}=model;
 const color=colors[accent];
 ctx.clearRect(0,0,width,height);
 ctx.save();ctx.scale(unit,unit);ctx.textBaseline='middle';
 if(title&&time>=start&&time<end){
   const intro=motion?ease((time-start)/420):1;
   const exit=motion?ease((end-time)/280):1;
   const right=side==='right',left=right?w*.54:w*.063;
   const max=land?w*.345:w*.84;
   const x=land?left:w*.07;
   const middle=look==='studio'?(captionArea==='lower'?.56:.75):captionArea==='lower'?(land?.33:.23):.68;
   const y=h*middle;
   ctx.save();
   const shade=ctx.createLinearGradient(...(land?[right?w:0,0,right?w*.35:w*.65,0]:[0,middle<.5?0:h,0,middle<.5?h*.53:h*.47]));
   shade.addColorStop(0,'rgba(9,8,17,.76)');shade.addColorStop(1,'rgba(10,8,16,0)');
   ctx.globalAlpha=intro*exit;ctx.fillStyle=shade;ctx.fillRect(0,0,w,h);
   const kinetic=look==='kinetic',name=look==='studio';
   const {lines,size}=layout(ctx,kinetic?title.toUpperCase():title,max-20,name?56:kinetic?82:78,
     s=>look==='story'?'italic bold '+s+'px Georgia':'900 '+s+'px Arial');
   const step=size*1.08;
   const top=y-lines.length*step/2;
   if(name){
     ctx.save();
     ctx.beginPath();ctx.rect(x-16,top-56,(max+30)*intro,lines.length*step+74);ctx.clip();
     box(ctx,x-16,top-56,max+30,lines.length*step+74,6,'#13131df2');
     box(ctx,x-16,top-56,7,lines.length*step+74,3,color);
     ctx.restore();
   }
   ctx.save();ctx.font='bold 19px Arial';
   const small=kicker.toUpperCase().split('').join(' ');
   const tagY=top-25;
   if(kicker){
     box(ctx,x,tagY-5,10,10,5,color);ctx.fillStyle=color;
     ctx.fillText(small,x+22,tagY,max-32);
   }
   ctx.restore();
   for(const [i,line] of lines.entries()){
     const reveal=motion?ease((time-start-70*i)/450):1;
     ctx.save();ctx.globalAlpha=reveal*exit;
     ctx.translate(x+(name?-42*(1-reveal):0),top+(i+.5)*step+(1-reveal)*34-(1-exit)*12);
     ctx.fillStyle=kinetic&&i===lines.length-1?color:'#fffdf5';
     ctx.shadowColor='#08091670';ctx.shadowBlur=10;
     if(kinetic){
       let dx=0;
       for(const [j,word] of line.split(' ').entries()){
         const p=motion?ease((time-start-100*i-55*j)/250):1;
         ctx.save();ctx.globalAlpha=p*exit;
         ctx.fillText(word,dx,24*(1-p),max-20);ctx.restore();
         dx+=ctx.measureText(word+' ').width;
       }
     }else ctx.fillText(line,0,0,max-20);
     ctx.restore();
   }
   if(look==='story'){
     const progress=motion?ease((time-start-180)/560):1;
     const yy=top+lines.length*step+15;
     ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=5;ctx.lineCap='round';
     for(let n=0;n<=progress*100;n++){
       const p=n/100;
       ctx.lineTo(x+p*max*.64,yy-12*p+4*Math.sin(5*p));
     }
     ctx.stroke();
   }
   ctx.restore();
 }
 const cue=cues.find(r=>r.start<=time&&r.end>time);
 if(cue){
   const max=w*.8;
   const {lines,size}=layout(ctx,cue.text,max-30,land?39:45,s=>'bold '+s+'px Arial');
   const y=h*(captionArea==='lower'?.81:.17);
   const lift=motion?14*(1-ease((time-cue.start)/150)):0;
   let index=0;
   for(const [i,line] of lines.entries()){
     const length=Math.min(max-30,ctx.measureText(line).width);
     const top=y+(i-(lines.length-1)/2)*size*1.34+lift;
     let x=w*.49-length/2;
     box(ctx,x-14,top-size*.675,length+28,size*1.35,9,'rgba(11,12,19,.88)');
     for(const word of line.split(' ')){
       const token=cue.words?.[index++];
       ctx.fillStyle=token&&time>=token.start&&time<token.end?color:'white';
       ctx.fillText(word,x,top+1,max-30);
       x+=ctx.measureText(word+' ').width;
     }
   }
 }
 ctx.restore();
}
