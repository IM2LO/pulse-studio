/* Standard MIDI File parser: PPQ tempo maps, running status, note on/off. */
(function(root){
function parseMIDI(buffer,name='MIDI'){
 const a=new Uint8Array(buffer),d=new DataView(buffer);let p=0;const str=n=>String.fromCharCode(...a.slice(p,p+=n));const u16=()=>{let x=d.getUint16(p);p+=2;return x};const u32=()=>{let x=d.getUint32(p);p+=4;return x};const byte=()=>{if(p>=a.length)throw Error('MIDI tronqué');return a[p++]};const vlq=()=>{let v=0,b;for(let i=0;i<4;i++){b=byte();v=v*128+(b&127);if(!(b&128))return v}throw Error('Valeur MIDI invalide')};
 if(str(4)!=='MThd')throw Error('Fichier MIDI invalide');let h=u32(),start=p,fmt=u16(),num=u16(),division=u16();p=start+h;if(fmt>1)throw Error('MIDI format 2 non pris en charge');
 let tempos=[{tick:0,us:500000}],raw=[];
 for(let i=0;i<num;i++){if(str(4)!=='MTrk')throw Error('Piste MIDI invalide');let len=u32(),end=p+len;if(end>a.length)throw Error('Piste MIDI tronquée');let tick=0,last=0,trackName='',channels=new Map();
 while(p<end){tick+=vlq();let status=byte();if(status<128){if(!last)throw Error('Running status invalide');p--;status=last}
 if(status===255){let type=byte(),n=vlq();if(p+n>end)throw Error('Méta-événement invalide');if(type===0x51&&n===3)tempos.push({tick,us:a[p]*65536+a[p+1]*256+a[p+2]});if(type===3)trackName=new TextDecoder().decode(a.slice(p,p+n));p+=n;if(type===47)break;continue}
 if(status===0xf0||status===0xf7){let n=vlq();p+=n;last=0;continue}if(status>=0xF0)throw Error('Événement MIDI non pris en charge');last=status;let ch=status&15,kind=status&240,note=byte(),vel=(kind===192||kind===208)?0:byte();
 if(kind===0x90||kind===0x80){if(!channels.has(ch))channels.set(ch,{notes:[],open:new Map()});let c=channels.get(ch);if(kind===0x90&&vel>0){let ev={tick,note,velocity:vel,endTick:tick};c.notes.push(ev);if(!c.open.has(note))c.open.set(note,[]);c.open.get(note).push(ev)}else {let q=c.open.get(note);if(q?.length)q.shift().endTick=tick}}
 }
 p=end;for(let [ch,c] of channels){if(c.notes.length)raw.push({name:(trackName||name.replace(/\.[^.]+$/,''))+(channels.size>1?' · Ch '+(ch+1):''),notes:c.notes.map(n=>({...n,endTick:n.endTick>n.tick?n.endTick:n.tick+Math.max(1,division/4)}))})}
 }
 tempos.sort((x,y)=>x.tick-y.tick);let seconds=0,lastTick=0,tempo=500000;for(let t of tempos){seconds+=(t.tick-lastTick)*tempo/(division*1e6);t.sec=seconds;lastTick=t.tick;tempo=t.us}
 function sec(tick){if(division&0x8000){let fps=256-(division>>8);return tick/((fps===29?29.97:fps)*(division&255))}let l=0,r=tempos.length;while(l+1<r){let m=(l+r)>>1;if(tempos[m].tick<=tick)l=m;else r=m}let t=tempos[l];return t.sec+(tick-t.tick)*t.us/(division*1e6)}
 return raw.map(t=>({name:t.name,notes:t.notes.map(n=>({time:sec(n.tick),duration:Math.max(.03,sec(n.endTick)-sec(n.tick)),note:n.note,velocity:n.velocity/127})).sort((a,b)=>a.time-b.time)}));
}
root.parseMIDI=parseMIDI;if(typeof module!=='undefined')module.exports={parseMIDI};
})(typeof window==='undefined'?globalThis:window);
