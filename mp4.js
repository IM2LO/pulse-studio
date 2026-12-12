/* Small ISO BMFF muxer for sequential AVC (no B frames) and AAC-LC samples. */
(function(root){
const bytes=(...x)=>Uint8Array.from(x), ascii=s=>bytes(...[...s].map(c=>c.charCodeAt(0))), zero=n=>new Uint8Array(n), u16=n=>bytes(n>>>8,n), u32=n=>bytes(n>>>24,n>>>16,n>>>8,n), cat=(...parts)=>{let r=new Uint8Array(parts.reduce((n,x)=>n+x.length,0)),p=0;for(let x of parts){r.set(x,p);p+=x.length}return r}, box=(type,...data)=>{let body=cat(...data);return cat(u32(body.length+8),ascii(type),body)}, full=(type,version,flags,...data)=>box(type,bytes(version,flags>>>16,flags>>>8,flags),...data);
const matrix=cat(u32(0x10000),u32(0),u32(0),u32(0),u32(0x10000),u32(0),u32(0),u32(0),u32(0x40000000));
function descriptor(tag,data){let n=data.length,a=[n&127];while(n>>=7)a.unshift((n&127)|128);return cat(bytes(tag,...a),data)}
function esds(config){return full('esds',0,0,descriptor(3,cat(u16(2),bytes(0),descriptor(4,cat(bytes(0x40,0x15,0,0,0),u32(192000),u32(192000),descriptor(5,config))),descriptor(6,bytes(2)))))}
function muxMP4({video,audio,w,h,fps,rate,channels,avcc,asc}){
 if(!video.length||!audio.length||!avcc||!asc)throw Error('Encodeur MP4 incomplet');
 const ftyp=box('ftyp',ascii('isom'),u32(512),ascii('isomiso2avc1mp41'));let vd=video.map(x=>x.data),ad=audio.map(x=>x.data),vlen=vd.reduce((n,x)=>n+x.length,0),alen=ad.reduce((n,x)=>n+x.length,0);if(vlen+alen>0xfffffff0)throw Error('Vidéo trop grande');
 let videoScale=90000, vdelta=Math.round(videoScale/fps), audioScale=rate, adelta=1024, vdur=video.length*vdelta,adur=audio.length*adelta, dur=Math.max(Math.round(vdur/videoScale*1000),Math.round(adur/audioScale*1000));
 const mvhd=full('mvhd',0,0,u32(0),u32(0),u32(1000),u32(dur),u32(0x10000),u16(0x100),zero(10),matrix,zero(24),u32(3));
 const avc1=box('avc1',zero(6),u16(1),zero(16),u16(w),u16(h),u32(0x480000),u32(0x480000),u32(0),u16(1),zero(32),u16(24),u16(65535),box('avcC',avcc));
 const mp4a=box('mp4a',zero(6),u16(1),zero(8),u16(channels),u16(16),u16(0),u16(0),u32(rate*65536),esds(asc));
 function track(isVideo,samples,offset,scale,delta,duration,id){
 const tkhd=full('tkhd',0,7,u32(0),u32(0),u32(id),u32(0),u32(Math.round(duration/scale*1000)),zero(8),u16(0),u16(0),u16(isVideo?0:256),u16(0),matrix,u32(isVideo?w*65536:0),u32(isVideo?h*65536:0));
 const mdhd=full('mdhd',0,0,u32(0),u32(0),u32(scale),u32(duration),u16(0x55c4),u16(0));
 const hdlr=full('hdlr',0,0,u32(0),ascii(isVideo?'vide':'soun'),zero(12),ascii(isVideo?'VideoHandler\0':'SoundHandler\0'));
 const stsd=full('stsd',0,0,u32(1),isVideo?avc1:mp4a),stts=full('stts',0,0,u32(1),u32(samples.length),u32(delta)),stsc=full('stsc',0,0,u32(1),u32(1),u32(samples.length),u32(1)),stsz=full('stsz',0,0,u32(0),u32(samples.length),...samples.map(x=>u32(x.data.length))),stco=full('stco',0,0,u32(1),u32(offset));
 let sync=samples.flatMap((s,i)=>s.key?[u32(i+1)]:[]),stss=isVideo?full('stss',0,0,u32(sync.length),...sync):zero(0);
 let stbl=box('stbl',stsd,stts,stsc,stsz,stco,stss),dinf=box('dinf',full('dref',0,0,u32(1),full('url ',0,1))),minf=box('minf',isVideo?full('vmhd',0,1,zero(8)):full('smhd',0,0,zero(4)),dinf,stbl);
 return box('trak',tkhd,box('mdia',mdhd,hdlr,minf));
 }
 const start=ftyp.length+8, moov=box('moov',mvhd,track(true,video,start,videoScale,vdelta,vdur,1),track(false,audio,start+vlen,audioScale,adelta,adur,2));
 return new Blob([ftyp,u32(vlen+alen+8),ascii('mdat'),...vd,...ad,moov],{type:'video/mp4'});
}
root.muxMP4=muxMP4;if(typeof module!=='undefined')module.exports={muxMP4};
})(typeof window==='undefined'?globalThis:window);
