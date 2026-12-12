'use strict';
const $=id=>document.getElementById(id),canvas=$('canvas'),ctx=canvas.getContext('2d',{alpha:false}),wave=$('wave'),wc=wave.getContext('2d'),clamp=(n,a,b)=>Math.max(a,Math.min(b,n)),sleep=ms=>new Promise(r=>setTimeout(r,ms));
let audioCtx,buffer=null,mono=null,peaks=[],envelope=new Float32Array(0),envHz=500,rollLow=36,rollHigh=84,rollBack=5,cover=null,tracks=[],template='player',start=0,end=0,position=0,source=null,playing=false,playStart=0,playOffset=0,rendering=false,cancelled=false,downloadURL='',dragStart=null,raf=0;
const templates=[['player','Player'],['spectrum','Spectrum'],['midi','MIDI Reactive'],['piano','Piano roll']];
const effects=[['pulse','Pulsation'],['flash','Flash lumineux'],['particles','Particules'],['distort','Déformation'],['color','Couleur'],['off','Désactivé']];
const formatTime=t=>{t=Math.max(0,t);return String(Math.floor(t/60)).padStart(2,'0')+':'+(t%60).toFixed(2).padStart(5,'0')};
const status=t=>$('status').textContent=t;
const getAudioCtx=()=>audioCtx||(audioCtx=new (window.AudioContext||window.webkitAudioContext)());
function readOffset(){let v=Number($('offset').value.trim().replace(/−/g,'-').replace(',','.'));return Number.isFinite(v)?v:0}
function settings(){return {accent:$('accent').value,bg:$('background').value,title:$('title').value.trim(),artist:$('artist').value.trim(),intensity:Number($('intensity').value)/100,offset:readOffset(),waveZoom:Number($('waveZoom').value)||3,cover,template,start,end}}
function updateZoom(){let z=Number($('waveZoom').value)||3;$('waveZoomValue').value=z.toLocaleString('fr-FR')+'× · '+(18/z).toLocaleString('fr-FR',{maximumFractionDigits:2})+' s'}
function updateTemplateUI(){$('waveZoomControl').hidden=template!=='player'}
function computeEnvelope(b){
 let count=Math.max(2,Math.ceil(b.duration*envHz));let result=new Float32Array(count),channels=Array.from({length:b.numberOfChannels},(_,ch)=>b.getChannelData(ch));let width=b.sampleRate/envHz;
 for(let i=0;i<count;i++){let lo=Math.floor(i*width),hi=Math.min(b.length,Math.max(lo+1,Math.floor((i+1)*width))),peak=0,sum=0,n=0;
  for(let ch of channels){for(let j=lo;j<hi;j++){let v=ch[j];peak=Math.max(peak,Math.abs(v));sum+=v*v;n++}}
  result[i]=Math.max(0,Math.min(1,.68*peak+.32*Math.sqrt(sum/Math.max(1,n))));
 }return result
}
function envelopeAt(t){if(!buffer||t<0||t>=buffer.duration||!envelope.length)return 0;let k=t*envHz,i=Math.floor(k),f=k-i,a=envelope[Math.min(i,envelope.length-1)],b=envelope[Math.min(i+1,envelope.length-1)];return a+(b-a)*f}
function smoothPath(g,points,move=true){if(!points.length)return;if(move)g.moveTo(points[0][0],points[0][1]);else g.lineTo(points[0][0],points[0][1]);for(let i=1;i<points.length-1;i++){let a=points[i],b=points[i+1];g.quadraticCurveTo(a[0],a[1],(a[0]+b[0])/2,(a[1]+b[1])/2)}let last=points[points.length-1];g.lineTo(last[0],last[1])}
function waveform(g,t,s){
 const x0=65,x1=1015,cy=1430,half=143,span=18/s.waveZoom,n=960,top=[],bottom=[];
 for(let i=0;i<=n;i++){let p=i/n,at=t+(p-.5)*span,valid=buffer&&at>=0&&at<buffer.duration;let v=valid?envelopeAt(at):0;
  if(!buffer){v=(.14+.26*Math.abs(Math.sin(i*.065)+.55*Math.cos(i*.13)))*Math.pow(Math.sin(Math.PI*p),.5)}
  let edge=Math.min(1,p/.19,(1-p)/.19),fade=Math.max(0,edge);let h=Math.pow(v,.73)*half*Math.min(2,s.intensity)*fade;
  let x=x0+(x1-x0)*p;top.push([x,cy-h]);bottom.push([x,cy+h]);
 }
 const color=s.accent,fill=g.createLinearGradient(x0,0,x1,0),line=g.createLinearGradient(x0,0,x1,0);
 fill.addColorStop(0,color+'00');fill.addColorStop(.21,color+'26');fill.addColorStop(.79,color+'26');fill.addColorStop(1,color+'00');
 line.addColorStop(0,color+'00');line.addColorStop(.2,color+'ff');line.addColorStop(.8,color+'ff');line.addColorStop(1,color+'00');
 g.save();if(buffer){let clipL=clamp(x0+(.5-t/span)*(x1-x0),x0,x1),clipR=clamp(x0+(.5+(buffer.duration-t)/span)*(x1-x0),x0,x1);g.beginPath();g.rect(clipL,cy-half*2-15,Math.max(0,clipR-clipL),half*4+30);g.clip()}g.beginPath();smoothPath(g,top);smoothPath(g,bottom.reverse(),false);g.closePath();g.fillStyle=fill;g.fill();g.strokeStyle=line;g.lineWidth=2.6;g.lineJoin='round';g.lineCap='round';g.stroke();g.restore();g.save();
 // The waveform passes under a stationary central playhead; no other time labels.
 const play=g.createLinearGradient(0,cy-half-20,0,cy+half+20);play.addColorStop(0,'#ffffff00');play.addColorStop(.18,'#ffffffa0');play.addColorStop(.82,'#ffffffa0');play.addColorStop(1,'#ffffff00');g.strokeStyle=play;g.lineWidth=3;g.beginPath();g.moveTo(540,cy-half-20);g.lineTo(540,cy+half+20);g.stroke();g.restore()
}
function updateRollRange(){let low=127,high=0,back=0,count=0;for(let tr of tracks){for(let n of tr.notes){low=Math.min(low,n.note);high=Math.max(high,n.note);back=Math.max(back,n.duration);count++}}if(count){let width=Math.max(11,high-low+4),center=(high+low)/2;rollLow=Math.max(0,Math.floor(center-width/2));rollHigh=Math.min(127,Math.max(rollLow+11,Math.ceil(center+width/2)));if(rollHigh===127)rollLow=Math.min(rollLow,116)}else{rollLow=48;rollHigh=72}rollBack=Math.max(5,back+1)}
function pianoRoll(g,t,s){
 const left=65,right=1015,top=105,head=1320,bottom=1455,speed=440,step=(right-left)/(rollHigh-rollLow+1),colors=[s.accent,'#65bbff','#ff7a96','#dca7ff','#fbc966'];
 g.save();g.beginPath();g.rect(left,top,right-left,bottom-top);g.clip();
 let line=g.createLinearGradient(left,0,right,0);line.addColorStop(0,'#ffffff00');line.addColorStop(.2,'#ffffff35');line.addColorStop(.8,'#ffffff35');line.addColorStop(1,'#ffffff00');g.fillStyle=line;g.fillRect(left,head,right-left,2);
 for(let j=0;j<tracks.length;j++){let tr=tracks[j];if(tr.effect==='off')continue;for(let n of nearby(tr.notes,t-s.offset,rollBack,(head-top)/speed+.15)){
  let dt=n.time+s.offset-t,yStart=head-dt*speed,yEnd=head-(dt+n.duration)*speed;
  if(yStart<top||yEnd>bottom||n.note<rollLow||n.note>rollHigh)continue;
  let active=dt<=0&&dt+n.duration>0,opacity=clamp(.24+n.velocity*.6+(active?.15:0),0,1),y=Math.max(top,yEnd),h=Math.max(7,Math.min(bottom,yStart)-y),w=Math.max(4,step*.76);
  let x=left+(n.note-rollLow+.5)*step-w/2;let color=colors[j%colors.length];let fade=clamp((yStart-top)/160,0,1)*clamp((bottom-yEnd)/110,0,1);
  g.globalAlpha=opacity*fade;rounded(g,x,y,w,h,Math.min(w/2,12),color);if(active){g.globalAlpha=.7*fade;rounded(g,x,y,w,Math.min(7,h),Math.min(w/2,4),'#ffffff')}
 }
 }g.restore();
}
const main=document.querySelector('main');
document.querySelectorAll('.panel-tabs button').forEach(button=>button.onclick=()=>{main.classList.toggle('show-right',button.dataset.panel==='right');document.querySelectorAll('.panel-tabs button').forEach(b=>{b.classList.toggle('active',b===button);b.setAttribute('aria-pressed',String(b===button))})});
$('offsetMinus').onclick=()=>{$('offset').value=String(Math.round((readOffset()-1)*100)/100);draw(ctx,position)};
$('offsetPlus').onclick=()=>{$('offset').value=String(Math.round((readOffset()+1)*100)/100);draw(ctx,position)};
$('offset').onchange=()=>{$('offset').value=String(readOffset());draw(ctx,position)};

function rounded(g,x,y,w,h,r,fill){g.fillStyle=fill;g.beginPath();g.roundRect(x,y,w,h,r);g.fill()}
function cropCover(g,img,x,y,w,h){const s=Math.max(w/img.width,h/img.height),iw=img.width*s,ih=img.height*s;g.save();g.beginPath();g.rect(x,y,w,h);g.clip();g.drawImage(img,x+(w-iw)/2,y+(h-ih)/2,iw,ih);g.restore()}
function txt(g,text,x,y,size,color,weight=500,align='left',max=900){g.font=weight+' '+size+'px system-ui, sans-serif';g.textAlign=align;g.fillStyle=color;g.fillText(text,x,y,max)}
function hash(x){return (Math.sin(x*127.1+78.233)*43758.5453)%1+1}
let fftSize=1024,fftR=new Float32Array(fftSize),fftI=new Float32Array(fftSize);
function features(t){if(!mono||!buffer)return {rms:.2+Math.sin(t*5)*.09,bands:Array.from({length:36},(_,i)=>(.25+.18*Math.sin(t*3+i*.8))*(1-i/48))};let idx=Math.floor(t*buffer.sampleRate),sum=0;for(let i=0;i<fftSize;i++){let j=0,k=i;for(let b=0;b<10;b++){j=(j<<1)|(k&1);k>>=1}let sample=mono[idx+i-fftSize/2]||0;sum+=sample*sample;fftR[j]=sample*(.5-.5*Math.cos(2*Math.PI*i/(fftSize-1)));fftI[j]=0}
for(let n=2;n<=fftSize;n*=2){let half=n/2,ang=-2*Math.PI/n;for(let i=0;i<half;i++){let c=Math.cos(ang*i),s=Math.sin(ang*i);for(let j=i;j<fftSize;j+=n){let k=j+half,r=fftR[k]*c-fftI[k]*s,q=fftR[k]*s+fftI[k]*c;fftR[k]=fftR[j]-r;fftI[k]=fftI[j]-q;fftR[j]+=r;fftI[j]+=q}}}
let bands=[];for(let i=0;i<36;i++){let lo=Math.max(1,Math.floor(Math.pow(fftSize/2,i/36))),hi=Math.max(lo+1,Math.floor(Math.pow(fftSize/2,(i+1)/36))),m=0;for(let j=lo;j<hi;j++)m=Math.max(m,Math.hypot(fftR[j],fftI[j])/fftSize*4);bands.push(clamp(Math.sqrt(m)*2,0,1))}return {rms:Math.sqrt(sum/fftSize),bands}}
function nearby(notes,t,back=1,ahead=0){let l=0,r=notes.length;while(l<r){let m=(l+r)>>1;if(notes[m].time<t-back)l=m+1;else r=m}let a=[];while(l<notes.length&&notes[l].time<=t+ahead)a.push(notes[l++]);return a}
function eventsAt(t,s){let e={pulse:0,flash:0,particles:[],distort:0,color:0};for(let tr of tracks){if(tr.effect==='off')continue;for(let n of nearby(tr.notes,t-s.offset,1.3)){let dt=t-s.offset-n.time,v=n.velocity;switch(tr.effect){case 'pulse':e.pulse=Math.max(e.pulse,v*Math.exp(-dt*8));break;case 'flash':e.flash=Math.max(e.flash,v*Math.exp(-dt*18));break;case 'particles':e.particles.push({...n,dt});break;case 'distort':e.distort=Math.max(e.distort,v*Math.exp(-dt*4));break;case 'color':e.color=Math.max(e.color,v*Math.exp(-dt*2));break}}}return e}
function draw(g,t,s=settings(),mode=s.template){let W=1080,H=1920;g.save();g.setTransform(g.canvas.width/W,0,0,g.canvas.height/H,0,0);g.fillStyle=s.bg;g.fillRect(0,0,W,H);const f=features(t),ev=eventsAt(t,s),amp=clamp((f.rms*1.7+ev.pulse*.5)*s.intensity,0,1);let accent=s.accent;
if(ev.color>.05){g.fillStyle='hsla('+((t*60)%360)+',85%,55%,'+(ev.color*.28*s.intensity)+')';g.fillRect(0,0,W,H)}
let glow=g.createRadialGradient(540,850,40,540,850,850);glow.addColorStop(0,accent+Math.round(clamp(amp*.13,0,.4)*255).toString(16).padStart(2,'0'));glow.addColorStop(1,s.bg+'00');g.fillStyle=glow;g.fillRect(0,0,W,H);

if(mode==='player'){
 if(s.cover){g.save();g.beginPath();g.roundRect(120,260,840,840,32);g.clip();cropCover(g,s.cover,120,260,840,840);g.restore()}
 else{rounded(g,120,260,840,840,32,'#ffffff0d');g.save();g.translate(540,680);for(let i=0;i<16;i++){g.rotate(.15);g.strokeStyle=accent+Math.round((.09+i*.035)*255).toString(16).padStart(2,'0');g.lineWidth=3;g.beginPath();g.ellipse(0,0,260+amp*25,130+i*12,0,0,Math.PI*2);g.stroke()}g.restore()}
 waveform(g,t,s);
 txt(g,s.title,90,1205,69,'#fff',800);txt(g,s.artist,90,1264,35,'#b1b1b8',500);
}else if(mode==='spectrum'){
 g.save();g.translate(540,840);g.strokeStyle=accent+'40';g.lineWidth=3;g.beginPath();g.arc(0,0,260,0,Math.PI*2);g.stroke();for(let i=0;i<72;i++){let angle=i/72*2*Math.PI-Math.PI/2,b=f.bands[i%36],r=265+ev.pulse*30*s.intensity,h=20+b*235*s.intensity+Math.sin(i*.7+t*4)*ev.distort*28*s.intensity;g.strokeStyle=accent;g.lineWidth=10;g.lineCap='round';g.beginPath();g.moveTo(Math.cos(angle)*r,Math.sin(angle)*r);g.lineTo(Math.cos(angle)*(r+h),Math.sin(angle)*(r+h));g.stroke()}if(s.cover){g.beginPath();g.arc(0,0,205,0,Math.PI*2);g.clip();cropCover(g,s.cover,-205,-205,410,410)}else{g.strokeStyle=accent+'45';g.lineWidth=2;g.beginPath();g.arc(0,0,150,0,Math.PI*2);g.stroke()}g.restore();txt(g,s.title,540,1450,64,'#fff',800,'center');txt(g,s.artist,540,1515,32,'#b1b1b8',500,'center');
}else if(mode==='midi'){
 g.save();g.translate(540,850);g.rotate(t*.14);let power=clamp(ev.pulse*s.intensity+amp*.35,0,1.8);for(let i=0;i<9;i++){g.save();g.rotate(i*.26+t*.1);g.strokeStyle=accent+Math.round((.18+i*.06)*255).toString(16).padStart(2,'0');g.lineWidth=4+power*7;g.beginPath();let r=225+i*20+power*65;for(let j=0;j<=6;j++){let a=j/6*Math.PI*2,rr=r*(1+Math.sin(j*3+t*4)*ev.distort*.32*s.intensity);let x=Math.cos(a)*rr,y=Math.sin(a)*rr;j?g.lineTo(x,y):g.moveTo(x,y)}g.stroke();g.restore()}g.restore();for(let n of ev.particles){for(let i=0;i<7;i++){let a=hash(n.note*19+i)*Math.PI*2,r=80+n.dt*(300+i*45);g.fillStyle=accent+Math.round(clamp(1-n.dt,0,1)*190).toString(16).padStart(2,'0');g.beginPath();g.arc(540+Math.cos(a)*r,850+Math.sin(a)*r,7+n.velocity*10,0,Math.PI*2);g.fill()}}txt(g,s.title,540,1450,64,'#fff',800,'center');txt(g,s.artist,540,1515,32,'#b1b1b8',500,'center');
}else{
 pianoRoll(g,t,s);txt(g,s.title,540,1585,64,'#fff',800,'center');txt(g,s.artist,540,1650,35,'#b1b1b8',500,'center');
}
 if(mode!=='midi'&&ev.particles.length){for(let n of ev.particles){for(let i=0;i<5;i++){let a=hash(n.note*19+i)*Math.PI*2,r=30+n.dt*(350+i*55);g.fillStyle=accent+Math.round(clamp(1-n.dt,0,1)*190).toString(16).padStart(2,'0');g.beginPath();g.arc(540+Math.cos(a)*r,840+Math.sin(a)*r,5+n.velocity*9,0,Math.PI*2);g.fill()}}}if(ev.flash>.02){g.fillStyle='rgba(255,255,255,'+clamp(ev.flash*.28*s.intensity,0,.65)+')';g.fillRect(0,0,W,H)}
 g.restore();
}
function renderThumbs(){for(let [id,label] of templates){let b=document.createElement('button');b.className='template'+(id===template?' active':'');let c=document.createElement('canvas');c.width=180;c.height=112;let g=c.getContext('2d');g.fillStyle='#121218';g.fillRect(0,0,180,112);g.fillStyle='#c7ff63';g.strokeStyle='#c7ff63';if(id==='player'){g.fillStyle='#32353a';g.fillRect(62,11,56,52);g.fillStyle='#b9ff63';g.beginPath();for(let i=0;i<=100;i++){let x=40+i,y=83+Math.sin(i*.4)*Math.sin(i/100*Math.PI)*9;i?g.lineTo(x,y):g.moveTo(x,y)}g.stroke();g.fillRect(89,71,1,25)}else if(id==='spectrum'){for(let i=0;i<40;i++){let a=i/40*Math.PI*2,r=23,h=8+Math.abs(Math.sin(i*2))*15;g.beginPath();g.moveTo(90+Math.cos(a)*r,56+Math.sin(a)*r);g.lineTo(90+Math.cos(a)*(r+h),56+Math.sin(a)*(r+h));g.stroke()}}else if(id==='midi'){for(let i=0;i<6;i++){g.save();g.translate(90,56);g.rotate(i*.23);g.strokeRect(-19-i*4,-19-i*4,38+i*8,38+i*8);g.restore()}}else{for(let i=0;i<12;i++){g.fillStyle=i%2?'#79cfff':'#c7ff63';g.fillRect(28+i*10,10+(i*29)%65,7,18+(i*7)%22)}}b.append(c,document.createTextNode(label));b.onclick=()=>{template=id;updateTemplateUI();document.querySelectorAll('.template').forEach(x=>x.classList.toggle('active',x===b));draw(ctx,position)};$('templates').append(b)}}
renderThumbs();updateTemplateUI();updateZoom();
function renderTracks(){updateRollRange();$('tracks').replaceChildren();tracks.forEach((tr,i)=>{let row=document.createElement('div');row.className='track';let head=document.createElement('div');head.className='track-head';let name=document.createElement('strong');name.textContent=tr.name;let del=document.createElement('button');del.textContent='×';del.title='Supprimer la piste';del.onclick=()=>{tracks.splice(i,1);renderTracks();draw(ctx,position)};head.append(name,del);let desc=document.createElement('small');desc.textContent=tr.notes.length+' notes';let select=document.createElement('select');select.setAttribute('aria-label','Effet de '+tr.name);for(let [id,label] of effects){let opt=document.createElement('option');opt.value=id;opt.textContent=label;select.append(opt)}select.value=tr.effect;select.onchange=()=>{tr.effect=select.value;draw(ctx,position)};row.append(head,desc,select);$('tracks').append(row)})}
function drawWave(){wc.clearRect(0,0,wave.width,wave.height);if(!peaks.length)return;let top=[],bottom=[],h=wave.height/2;for(let i=0;i<peaks.length;i++){let x=i/(peaks.length-1)*wave.width,y=peaks[i]*h*.93;top.push([x,h-y]);bottom.push([x,h+y])}wc.beginPath();smoothPath(wc,top);smoothPath(wc,bottom.reverse(),false);wc.closePath();wc.fillStyle='#89899455';wc.fill();wc.strokeStyle='#a0a0af';wc.lineWidth=1.5;wc.stroke()}
function updateUI(){let d=buffer?.duration||0;$('time').textContent=formatTime(position)+' / '+formatTime(d);$('duration').textContent=(end-start).toFixed(2).replace('.',',')+' s';$('seek').value=position;$('playhead').style.left=(d?position/d*100:0)+'%';$('selection').style.left=(d?start/d*100:0)+'%';$('selection').style.width=(d?(end-start)/d*100:100)+'%'}
function updateTrim(a,b){if(!buffer)return;stop();start=clamp(a,0,Math.max(0,buffer.duration-.05));end=clamp(b,start+.05,buffer.duration);position=clamp(position,start,end);$('start').value=start.toFixed(2);$('end').value=end.toFixed(2);updateUI();draw(ctx,position)}
async function loadAudio(file){if(!file||rendering)return;stop();status('Analyse de '+file.name+'…');try{let b=await getAudioCtx().decodeAudioData(await file.arrayBuffer());if(b.duration<.05)throw Error('L’audio est trop court');buffer=b;mono=new Float32Array(b.length);for(let ch=0;ch<b.numberOfChannels;ch++){let a=b.getChannelData(ch);for(let i=0;i<a.length;i++)mono[i]+=a[i]/b.numberOfChannels}peaks=Array.from({length:440},(_,i)=>{let p=0,lo=Math.floor(i*mono.length/440),hi=Math.floor((i+1)*mono.length/440);for(let j=lo;j<hi;j++)p=Math.max(p,Math.abs(mono[j]));return p});envelope=computeEnvelope(b);start=0;end=b.duration;position=0;$('audioName').textContent=file.name+' · '+formatTime(b.duration);if(!$('title').value)$('title').value=file.name.replace(/\.[^/.]+$/,'');for(let id of ['start','end','seek','play','reset','export'])$(id).disabled=false;for(let id of ['start','end','seek'])$(id).max=b.duration;$('start').value=0;$('end').value=b.duration.toFixed(2);drawWave();updateUI();draw(ctx,0);status('Audio prêt. Sélectionne ton extrait.')}catch(e){status('Import impossible : '+e.message)}}
$('audio').onchange=e=>loadAudio(e.target.files[0]);const drop=$('audioDrop');drop.ondragover=e=>{e.preventDefault();drop.classList.add('drag')};drop.ondragleave=()=>drop.classList.remove('drag');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('drag');loadAudio(e.dataTransfer.files[0])};
$('midi').onchange=async e=>{if(rendering)return;for(let file of e.target.files){try{let parsed=parseMIDI(await file.arrayBuffer(),file.name);for(let t of parsed)tracks.push({...t,effect:effects[tracks.length%5][0]});status(parsed.length?file.name+' : '+parsed.length+' piste(s) importée(s).':'Aucune note dans '+file.name)}catch(err){status('MIDI : '+err.message)}}e.target.value='';renderTracks();draw(ctx,position)};
$('cover').onchange=async e=>{let file=e.target.files[0];if(!file)return;try{cover=await createImageBitmap(file);$('coverName').textContent=file.name;draw(ctx,position)}catch{status('Image non prise en charge.')}};
$('clearCover').onclick=()=>{cover=null;$('cover').value='';$('coverName').textContent='Optionnelle';draw(ctx,position)};
for(let id of ['title','artist','accent','background','intensity','offset','waveZoom'])$(id).oninput=()=>{$('intensityValue').value=$('intensity').value+' %';updateZoom();draw(ctx,position)};
function stop(){if(playing&&audioCtx)position=clamp(playOffset+audioCtx.currentTime-playStart,start,end);playing=false;cancelAnimationFrame(raf);if(source){source.onended=null;try{source.stop()}catch{}source.disconnect();source=null}$('play').textContent='▶';updateUI();draw(ctx,position)}
function loop(){if(!playing)return;position=clamp(playOffset+audioCtx.currentTime-playStart,start,end);updateUI();draw(ctx,position);if(position>=end)stop();else raf=requestAnimationFrame(loop)}
async function play(){if(!buffer||rendering)return;if(playing){stop();return}await getAudioCtx().resume();if(position<start||position>=end-.015)position=start;source=audioCtx.createBufferSource();source.buffer=buffer;source.connect(audioCtx.destination);playStart=audioCtx.currentTime;playOffset=position;playing=true;source.start(playStart,position,end-position);source.onended=()=>{stop();position=end;updateUI();draw(ctx,position)};$('play').textContent='Ⅱ';loop()}
$('play').onclick=play;$('seek').oninput=e=>{let target=Number(e.target.value);stop();position=target;updateUI();draw(ctx,position)};$('start').onchange=()=>updateTrim(Number($('start').value),end);$('end').onchange=()=>updateTrim(start,Number($('end').value));$('reset').onclick=()=>updateTrim(0,buffer.duration);
$('waveWrap').onpointerdown=e=>{if(!buffer||rendering)return;stop();let r=e.currentTarget.getBoundingClientRect();dragStart=clamp((e.clientX-r.left)/r.width,0,1)*buffer.duration;e.currentTarget.setPointerCapture(e.pointerId)};
$('waveWrap').onpointerup=e=>{if(dragStart===null)return;let r=e.currentTarget.getBoundingClientRect(),at=clamp((e.clientX-r.left)/r.width,0,1)*buffer.duration;if(Math.abs(at-dragStart)>.15)updateTrim(Math.min(at,dragStart),Math.max(at,dragStart));else{position=at;updateUI();draw(ctx,position)}dragStart=null};
$('waveWrap').onpointermove=e=>{if(dragStart===null)return;let r=e.currentTarget.getBoundingClientRect(),at=clamp((e.clientX-r.left)/r.width,0,1)*buffer.duration;$('selection').style.left=Math.min(dragStart,at)/buffer.duration*100+'%';$('selection').style.width=Math.abs(at-dragStart)/buffer.duration*100+'%'};
$('waveWrap').onpointercancel=()=>{dragStart=null;updateUI()};
function chunkCopy(chunk){let a=new Uint8Array(chunk.byteLength);chunk.copyTo(a);return {data:a,key:chunk.type==='key',timestamp:chunk.timestamp}}
const copyBuffer=x=>x?new Uint8Array(x instanceof ArrayBuffer?x:x.buffer.slice(x.byteOffset,x.byteOffset+x.byteLength)):null;
function progress(p,message){$('progress').value=clamp(p,0,1);status(message+' · '+Math.round(p*100)+' %')}
function ensure(){if(cancelled)throw Error('Rendu annulé.')}
async function fastMP4(c,g,s,w,h,fps,bitrate){
 if(!window.VideoEncoder||!window.AudioEncoder||!window.AudioData||!window.VideoFrame)throw Error('WebCodecs non disponible');
 let vconf={codec:fps===60?'avc1.420034':'avc1.420033',width:w,height:h,bitrate,framerate:fps,latencyMode:'realtime',avc:{format:'avc'},hardwareAcceleration:'prefer-hardware'};
 let vSupport=await VideoEncoder.isConfigSupported(vconf);if(!vSupport.supported){vconf.hardwareAcceleration='no-preference';vSupport=await VideoEncoder.isConfigSupported(vconf)}if(!vSupport.supported)throw Error('Encodeur H.264 indisponible');
 const rate=48000,channels=Math.min(2,buffer.numberOfChannels),ac={codec:'mp4a.40.2',sampleRate:rate,numberOfChannels:channels,bitrate:192000};
 if(!(await AudioEncoder.isConfigSupported(ac)).supported)throw Error('Encodeur AAC indisponible');
 let video=[],audio=[],avcc,asc,err=null;
 const ve=new VideoEncoder({output:(x,m)=>{video.push(chunkCopy(x));if(m?.decoderConfig?.description)avcc=copyBuffer(m.decoderConfig.description)},error:e=>err=e});
 const ae=new AudioEncoder({output:(x,m)=>{audio.push(chunkCopy(x));if(m?.decoderConfig?.description)asc=copyBuffer(m.decoderConfig.description)},error:e=>err=e});
 try{
 ve.configure(vconf);ae.configure(ac);
 let dur=s.end-s.start,frames=Math.ceil(dur*fps);
 for(let i=0;i<frames;i++){ensure();if(err)throw err;draw(g,s.start+i/fps,s);let ts=Math.round(i*1e6/fps),next=Math.round((i+1)*1e6/fps);let frame=new VideoFrame(c,{timestamp:ts,duration:next-ts});ve.encode(frame,{keyFrame:i%(fps*2)===0});frame.close();while(ve.encodeQueueSize>8){ensure();if(err)throw err;await sleep(4)}if(i%6===0){progress(i/frames*.83,'Encodage H.264');await sleep(0)}}
 await ve.flush();if(err)throw err;ensure();video.sort((a,b)=>a.timestamp-b.timestamp);
 const samples=Math.ceil(dur*rate),frameSize=1024,step=buffer.sampleRate/rate;let src=Array.from({length:channels},(_,ch)=>buffer.getChannelData(ch));for(let i=0;i<samples;i+=frameSize){ensure();if(err)throw err;let n=Math.min(frameSize,samples-i),pcm=new Float32Array(frameSize*channels);for(let j=0;j<n;j++){let at=s.start*buffer.sampleRate+(i+j)*step,k=Math.floor(at),f=at-k;for(let ch=0;ch<channels;ch++){let a=src[ch];pcm[ch*frameSize+j]=(a[k]||0)*(1-f)+(a[k+1]||0)*f}}
 let data=new AudioData({format:'f32-planar',sampleRate:rate,numberOfFrames:frameSize,numberOfChannels:channels,timestamp:Math.round(i/rate*1e6),data:pcm});ae.encode(data);data.close();while(ae.encodeQueueSize>25){ensure();if(err)throw err;await sleep(4)}if(i%(frameSize*20)===0){progress(.83+i/samples*.15,'Encodage audio AAC');await sleep(0)}}
 await ae.flush();if(err)throw err;audio.sort((a,b)=>a.timestamp-b.timestamp);ensure();progress(.99,'Assemblage MP4');return muxMP4({video,audio,w,h,fps,rate,channels,avcc,asc});
 }finally{if(ve.state!=='closed')ve.close();if(ae.state!=='closed')ae.close()}
}
function recorderType(format){if(!window.MediaRecorder)return null;let candidates=format==='mp4'?['video/mp4;codecs=avc1.420033,mp4a.40.2','video/mp4;codecs=avc1,mp4a.40.2','video/mp4']:['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'];return candidates.find(x=>MediaRecorder.isTypeSupported(x))||null}
async function realtimeExport(c,g,s,fps,bitrate,format){
 const type=recorderType(format);if(!type)throw Error(format==='mp4'?'Ce navigateur ne peut pas encoder en MP4. Essaie Chrome/Edge récent ou le format WebM.':'Encodeur WebM indisponible.');
 let ac=getAudioCtx();await ac.resume();let dest=ac.createMediaStreamDestination(),src=ac.createBufferSource();src.buffer=buffer;src.connect(dest);let stream=c.captureStream(fps);for(let tr of dest.stream.getAudioTracks())stream.addTrack(tr);let rec=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:bitrate,audioBitsPerSecond:192000}),chunks=[],failure;
 let done=new Promise((res,rej)=>{rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};rec.onerror=e=>{failure=e.error||Error('Enregistrement échoué');rej(failure)};rec.onstop=()=>res(new Blob(chunks,{type:rec.mimeType||type}))});
 try{draw(g,s.start,s);rec.start(250);let began=ac.currentTime;src.start(began,s.start,s.end-s.start);while(ac.currentTime-began<s.end-s.start){ensure();if(failure)throw failure;let elapsed=ac.currentTime-began;draw(g,s.start+elapsed,s);progress(elapsed/(s.end-s.start),'Export temps réel');await sleep(1000/fps*.75)}rec.stop();return await done}finally{try{src.stop()}catch{}src.disconnect();if(rec.state!=='inactive')rec.stop();for(let tr of stream.getTracks())tr.stop()}
}
$('cancel').onclick=()=>{cancelled=true;status('Annulation du rendu…')};
$('export').onclick=async()=>{
 if(!buffer||rendering)return;stop();rendering=true;cancelled=false;let s=settings(),fps=Number($('fps').value),w=Number($('resolution').value),h=Math.round(w*16/9),bitrate=Number($('bitrate').value),format=$('format').value;
 let c=document.createElement('canvas');c.width=w;c.height=h;let g=c.getContext('2d',{alpha:false});
 let controls=[...document.querySelectorAll('input,select,button')].filter(el=>el.id!=='cancel'),states=controls.map(el=>el.disabled);controls.forEach(el=>el.disabled=true);$('cancel').hidden=false;$('download').hidden=true;$('progress').hidden=false;$('progress').value=0;
 try{let blob;if(format==='mp4'){try{blob=await fastMP4(c,g,s,w,h,fps,bitrate)}catch(e){ensure();if(!recorderType('mp4'))throw Error(e.message+'. MP4 indisponible ici ; choisis WebM ou un autre navigateur.');status('Encodage accéléré indisponible. Export MP4 en temps réel…');blob=await realtimeExport(c,g,s,fps,bitrate,'mp4')}}else blob=await realtimeExport(c,g,s,fps,bitrate,'webm');ensure();if(!blob.size)throw Error('Le fichier vidéo est vide');if(downloadURL)URL.revokeObjectURL(downloadURL);downloadURL=URL.createObjectURL(blob);let safe=s.title.replace(/[^\p{L}\p{N}\-_. ]/gu,'_').trim()||'pulse';$('download').href=downloadURL;$('download').download=safe+'.'+format;$('download').textContent='Télécharger · '+(blob.size/1048576).toFixed(1)+' Mo';$('download').hidden=false;progress(1,'Vidéo prête');$('download').click();
 }catch(e){status(e.message||'Rendu impossible.')}finally{rendering=false;controls.forEach((el,i)=>el.disabled=states[i]);$('cancel').hidden=true;$('progress').hidden=true;draw(ctx,position)}
};
draw(ctx,0);updateUI();
