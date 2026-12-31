const M = Mediabunny;
const SAMPLE_RATE = 48000, FPS = 30, MAX_SIZE = 100_000_000;
const MIN_VIDEO = 516000, MIN_AUDIO = 64000;
// Bitmap pixels stay in memory. Timeline edits only move the image key and
// normalized layout, shared by the interactive overlay, preview and encoder.
const stickerAssets=new Map();
function animationPeriod(s){
  const p=s.Motion;
  if(s.Ease==='blink')return p.FadeIn+p.Visible+p.FadeOut+p.Hidden;
  const beat=p.Rise+p.Fall;
  return (p.Double?2*beat+p.Gap:beat)+p.Rest
}
// Use the output clock, including on seek. Snap tiny rounding errors at
// cycle boundaries so an on/off transition lands on the intended frame.
function animationPhase(s,elapsed){
  const period=animationPeriod(s);
  if(elapsed< -1e-9||period<=0)return -1;
  const cycle=Math.floor((elapsed+1e-9)/period);
  if(s.Motion.Cycles>0&&cycle>=s.Motion.Cycles)return -1;
  return Math.max(0,elapsed-cycle*period)
}
function animationLevel(s,elapsed){
  const p=s.Motion;
  let phase=animationPhase(s,elapsed);
  if(phase<0)return 0;
  if(s.Ease==='blink'){
    if(phase+1e-9<p.FadeIn)return phase/p.FadeIn;
    phase-=p.FadeIn+p.Visible;
    if(phase< -1e-9)return 1;
    return phase+1e-9<p.FadeOut?1-Math.max(0,phase)/p.FadeOut:0
  }
  const beat=p.Rise+p.Fall;
  if(p.Double&&phase>=beat+p.Gap)phase-=beat+p.Gap;
  if(phase>=beat)return 0;
  const t=phase<p.Rise?phase/p.Rise:(beat-phase)/p.Fall;
  return t*t*(3-2*t)
}
function stickerPercent(s,time,length){
  if(s.Ease==='static'||s.Ease==='blink')return s.Size;
  if(s.Ease==='heartbeat'&&s.Motion){
    return s.To+(s.Size-s.To)*animationLevel(s,time-s.Delay)
  }
  // Reach the final size on a visible frame even for a clip shortened by retiming.
  const last=Math.max(0,(Math.round(length*FPS)-1)/FPS);
  const delay=Math.min(s.Delay,Math.max(0,last-1/FPS));
  const duration=Math.min(s.Duration,last-delay);
  let t=Math.max(0,Math.min(1,(time-delay)/Math.max(.001,duration)));
  switch(s.Ease){
    case 'in': t*=t;break;
    case 'out': t=1-(1-t)**2;break;
    case 'smooth': t=t*t*(3-2*t);break
  }
  return s.Size+(s.To-s.Size)*t
}
function stickerBox(s,time,length,width,height,percent=stickerPercent(s,time,length)){
  const image=stickerAssets.get(s.Image).bitmap;
  const size=percent*Math.min(width/image.width,height/image.height)/100;
  const w=image.width*size,h=image.height*size;
  return {x:s.X*width-w/2,y:s.Y*height-h/2,w,h}
}
function paintStickers(ctx,stickers,time,length){
  for(const s of stickers){
    const {x,y,w,h}=stickerBox(s,time,length,ctx.canvas.width,ctx.canvas.height);
    const opacity=s.Ease==='blink'?animationLevel(s,time-s.Delay):1;
    if(!w||!h||!opacity)continue;
    ctx.save();ctx.globalAlpha=opacity*(s.Opacity??100)/100;
    ctx.drawImage(stickerAssets.get(s.Image).bitmap,x,y,w,h);
    ctx.restore()
  }
}
// Fit the video to the canvas first. Copy only the selected pixels at
// their original positions, leaving the rest black underneath stickers.
function paintVideo(ctx,frame,crop){
  const {width,height}=ctx.canvas;
  if(!crop){ctx.drawImage(frame,0,0,width,height);return}
  const x=Math.round(crop.Left*width/(crop.Width||720)),y=Math.round(crop.Top*height/(crop.Height||1280));
  const w=Math.round(crop.Right*width/(crop.Width||720))-x,h=Math.round(crop.Bottom*height/(crop.Height||1280))-y;
  ctx.fillStyle='#000';ctx.fillRect(0,0,width,height);
  if(w&&h)ctx.drawImage(frame,x,y,w,h,x,y,w,h)
}
function mediaInput(file) {
  return new M.Input({source:new M.BlobSource(file),formats:M.ALL_FORMATS});
}
function assertActive(signal) {
  if(signal.aborted) throw new DOMException('操作已取消','AbortError');
}
function checkBrowser() {
  if (!window.VideoEncoder || !window.VideoDecoder || !window.AudioDecoder || !window.AudioEncoder)
    throw Error('当前浏览器缺少视频或音频编解码功能。请用新版 Google Chrome 打开本地 HTML 文件。');
}
async function inspect(file) {
  const input=mediaInput(file);
  try {
    const v=await input.getPrimaryVideoTrack();
    if (!v || !await v.canDecode()) throw Error('无法解码画面');
    const a=await input.getPrimaryAudioTrack();
    if (a && !await a.canDecode()) throw Error('无法解码声音');
    const d=await v.getDurationFromMetadata() ?? await v.computeDuration();
    const w=await v.getDisplayWidth(), h=await v.getDisplayHeight();
    if (!Number.isFinite(d)||d<.001||w<1||h<1) throw Error('视频长度或尺寸无效');
    let thumb='';
    try{
      const frame=await new M.CanvasSink(v,{width:132,height:104,fit:'cover'}).getCanvas(Math.min(d/3,1));
      if(frame){
        const canvas=document.createElement('canvas');canvas.width=132;canvas.height=104;
        canvas.getContext('2d').drawImage(frame.canvas,0,0);
        thumb=canvas.toDataURL('image/jpeg',.8);
      }
    }catch{}
    return {meta:{Name:file.name,Duration:d,Width:w,Height:h},audio:!!a,thumb};
  } finally {input.dispose()}
}

// Decode only the requested range. Convert to 48 kHz stereo in bounded blocks.
// Absolute sample indices keep leading silence, missing tracks and clip cuts aligned.
async function* audioBlocks(track,clip,signal,samples) {
  const it=track?new M.AudioBufferSink(track).buffers(Math.max(0,clip.In-.25),clip.Out):null;
  let packet=it?(await it.next()).value:null;
  try {
    for(let i=0;i<samples;i+=8192) {
      assertActive(signal);
      const length=Math.min(8192,samples-i);
      const out=new AudioBuffer({numberOfChannels:2,length,sampleRate:SAMPLE_RATE});
      const begin=clip.In+i/SAMPLE_RATE;
      const end=begin+length/SAMPLE_RATE;
      while(packet && packet.timestamp<end) {
        const b=packet.buffer, t=packet.timestamp, until=t+b.length/b.sampleRate;
        if(until>begin){
          const lo=Math.max(0,Math.ceil((t-begin)*SAMPLE_RATE-1e-5));
          const hi=Math.min(length,Math.ceil((until-begin)*SAMPLE_RATE-1e-5));
          for(let ch=0;ch<2;ch++){
            const src=b.getChannelData(Math.min(ch,b.numberOfChannels-1)),dst=out.getChannelData(ch);
            for(let j=lo;j<hi;j++) {
              const f=Math.max(0,(begin-t+j/SAMPLE_RATE)*b.sampleRate);
              const k=Math.min(src.length-1,Math.floor(f));
              dst[j]=src[k]+(f-k)*(src[Math.min(src.length-1,k+1)]-src[k]);
            }
          }
        }
        if(until>end+1e-8)break;
        packet=(await it.next()).value;
      }
      yield out;
    }
  } finally {await it?.return()}
}
// Waveform-similarity overlap-add. Match a short slice near the source time
// to the previous tail. Use the same displacement in both stereo channels.
function overlapPosition(input,tail,lo,hi,center,hop){
  let channel=0,energy=0;
  for(let ch=0;ch<2;ch++){
    let power=0;
    for(let j=0;j<hop;j+=4)power+=tail[ch][j]**2;
    if(power>energy){channel=ch;energy=power}
  }
  if(energy<1e-9)return center;
  const ref=tail[channel],samples=input[channel];
  let best=center,score=-Infinity;
  function compare(i){
    let product=0,power=0;
    for(let j=0;j<hop;j+=4){
      const s=samples[i+j];
      product+=s*ref[j];power+=s*s
    }
    const value=product/Math.sqrt(energy*power+1e-20)-.03*Math.abs(i-center)/hop;
    if(value>score){best=i;score=value}
  }
  for(let i=lo;i<=hi;i+=4)compare(i);
  const coarse=best;
  for(let i=Math.max(lo,coarse-3);i<=Math.min(hi,coarse+3);i++)compare(i);
  return best
}
async function stretchAudio(blocks,source,speed,samples,count,signal){
  const hop=Math.min(960,Math.floor(samples/3)),radius=Math.floor(hop/2);
  const stereo=size=>[new Float32Array(size),new Float32Array(size)];
  const tail=stereo(hop),input=stereo(8192+2*hop+2*radius);
  let base=0,available=0,written=0,output,used=0;
  for await(const block of blocks){
    // Retain only the search window across decoder block boundaries.
    const minStart=Math.min(samples-2*hop,Math.round(written*speed))-radius;
    const discard=Math.min(available,Math.max(0,minStart-base));
    for(let ch=0;ch<2;ch++){
      input[ch].copyWithin(0,discard,available);
      input[ch].set(block.getChannelData(ch),available-discard)
    }
    base+=discard;available+=block.length-discard;
    while(written<count){
      assertActive(signal);
      const center=Math.min(samples-2*hop,Math.round(written*speed));
      const lo=Math.max(0,center-radius),hi=Math.min(samples-2*hop,center+radius);
      if(hi+2*hop>base+available)break;
      const index=written?overlapPosition(input,tail,lo-base,hi-base,center-base,hop):0;
      if(!used)output=new AudioBuffer({numberOfChannels:2,length:Math.min(8*hop,count-written),sampleRate:SAMPLE_RATE});
      const length=Math.min(hop,count-written);
      for(let ch=0;ch<2;ch++){
        const dest=output.getChannelData(ch),src=input[ch];
        for(let j=0;j<length;j++){
          const mix=written?j/hop:1;
          dest[used+j]=(1-mix)*tail[ch][j]+mix*src[index+j]
        }
        tail[ch].set(src.subarray(index+hop,index+2*hop))
      }
      written+=length;used+=length;
      if(used===output.length){await source.add(output);used=0}
    }
    if(written===count)return
  }
  throw Error('变速音频读取不完整')
}
async function addAudio(track,source,clip,signal,offset=clip.Offset){
  const count=Math.round((clip.Offset+clip.Length)*SAMPLE_RATE)-Math.round(offset*SAMPLE_RATE);
  if(count<=0)return;
  const start=clip.In+(offset-clip.Offset)*clip.Speed;
  const range={In:start,Out:clip.Out};
  const samples=Math.round((clip.Out-start)*SAMPLE_RATE);
  if(track&&clip.Speed!==1&&samples>=12){
    await stretchAudio(audioBlocks(track,range,signal,samples),source,clip.Speed,samples,count,signal);
  }else{
    for await(const block of audioBlocks(track,range,signal,count))await source.add(block)
  }
}
async function addVideo(track,source,clip,ctx,signal,report,fit,skip=0) {
  const width=ctx.canvas.width,height=ctx.canvas.height;
  const start=Math.max(0,await track.getFirstTimestamp());
  const sink=new M.CanvasSink(track,{width,height,fit,poolSize:3});
  const length=clip.Length;
  const frame0=Math.round(clip.Offset*FPS);
  const n=Math.round((clip.Offset+length)*FPS)-frame0,step=(clip.Out-clip.In)/n;
  function* times(){for(let i=skip;i<n;i++)yield Math.max(start,clip.In+i*step)}
  let i=skip;
  for await(const frame of sink.canvasesAtTimestamps(times())){
    assertActive(signal);
    if(!frame)throw Error('该片段没有可用画面');
    paintVideo(ctx,frame.canvas,clip.Crop);
    if(clip.Stickers?.length)paintStickers(ctx,clip.Stickers,i/FPS,clip.Length);
    await source.add((frame0+i)/FPS,1/FPS,{keyFrame:i%60===0});
    i++;
    if(i%5===0||i===n)report(clip.Offset+i*length/n);
  }
  if(i!==n)throw Error('画面读取不完整');
}
// In a static or silent scene even a high target rate can produce tiny packets.
// Use codec-defined rate matching only for tracks below the minimum. Neither
// bitrate metadata nor the decoded picture/sound is edited to achieve the floor.
function avcFill(bytes,extra,lengthSize) {
  if(extra<=0)return bytes;
  const size=Math.max(2,extra-lengthSize);
  if(lengthSize<1||lengthSize>4||size>=2**(lengthSize*8))throw Error('H.264 数据包长度不受支持。');
  const result=new Uint8Array(bytes.length+lengthSize+size);
  result.set(bytes);
  let k=bytes.length;
  for(let i=lengthSize-1;i>=0;i--)result[k++]=size>>>(i*8);
  result[k++]=12; // filler_data_rbsp
  result.fill(255,k,result.length-1);result[result.length-1]=128;
  return result
}
function aacFill(bytes,extra) {
  if(extra<=0)return bytes;
  // AAC-LC raw_data_block ends with ID_END (111) followed by byte alignment.
  // Insert one FIL with EXT_FILL before ID_END. One full AAC frame is 1024 samples.
  let pos=bytes.length*8;
  const bit=i=>(bytes[i>>3]>>(7-i%8))&1;
  while(pos>0&&!bit(pos-1))pos--;
  pos-=3;
  if(pos<0||!bit(pos)||!bit(pos+1)||bytes.length*8-pos>10)throw Error('无法识别 AAC 末尾标记，建议使用新版 Chrome。');
  const count=Math.min(269,extra);
  const result=new Uint8Array(Math.ceil((pos+7+(count>=15?8:0)+count*8+3)/8));
  result.set(bytes.subarray(0,pos>>3));
  for(let i=pos&~7;i<pos;i++)result[i>>3]|=bit(i)<<(7-i%8);
  function put(n,v){for(let i=n-1;i>=0;i--,pos++)result[pos>>3]|=((v>>>i)&1)<<(7-pos%8)}
  put(3,6);put(4,Math.min(15,count));
  if(count>=15)put(8,count-14);
  pos+=count*8;
  put(3,7);
  return result
}
function trackBudget(packets,seconds,minimum,target){
  const actual=packets.reduce((n,p)=>n+p.byteLength,0);
  const deficit=actual*8/seconds<minimum?Math.ceil(seconds*target/8)-actual:0;
  return {actual,extra:Math.max(0,Math.ceil(deficit/packets.length))}
}
function nextRate(rate,bytes) {
  return Math.max(560000,Math.floor(rate*Math.min(.84,90_000_000/bytes)));
}
async function encodeTracks(plan,records,signal,report,rate,attempt) {
  const {Width:width,Height:height}=plan;
  const output=new M.Output({format:new M.Mp4OutputFormat({fastStart:false}),target:new M.NullTarget()});
  const tracks={v:[],a:[],seconds:Math.round(plan.Duration*FPS)/FPS};
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d',{alpha:false});
  const vs=new M.CanvasSource(canvas,{codec:'avc',bitrate:rate,onEncodedPacket(packet,meta){
    if(meta?.decoderConfig&&!tracks.vConfig)tracks.vConfig=meta.decoderConfig;
    tracks.v.push(packet)
  }});
  const as=new M.AudioBufferSource({codec:'aac',bitrate:128000,onEncodedPacket(packet,meta){
    if(meta?.decoderConfig&&!tracks.aConfig)tracks.aConfig=meta.decoderConfig;
    // Constrain AAC's last partial frame to the video end including at 600 s.
    if(packet.timestamp>=tracks.seconds)return;
    const duration=Math.min(packet.duration||1024/SAMPLE_RATE,tracks.seconds-packet.timestamp);
    tracks.a.push(packet.clone({duration}))
  }});
  output.addVideoTrack(vs,{frameRate:FPS});output.addAudioTrack(as);
  await output.start();
  try{
    for(const clip of plan.Clips){
      assertActive(signal);
      const input=mediaInput(records.get(clip.ID).file);
      try{
        const v=await input.getPrimaryVideoTrack(),a=await input.getPrimaryAudioTrack();
        for(const [index,part] of clip.Segments.entries()){
          assertActive(signal);
          const name=(attempt?'压缩重试 · ':'')+clip.Name+' · 第 '+(index+1)+'/'+clip.Segments.length+' 段';
          report(.94*part.Offset/plan.Duration,name);
          await Promise.all([
            addVideo(v,vs,part,ctx,signal,t=>report(.94*t/plan.Duration,name),plan.Fit==='cover'?'cover':'contain'),
            addAudio(a,as,part,signal)
          ]);
        }
      }catch(e){
        if(signal.aborted)throw e;
        throw Error(clip.Name+'：'+e.message)
      }finally{input.dispose()}
    }
    assertActive(signal);
    await output.finalize();
    if(!tracks.vConfig||!tracks.aConfig||tracks.v.length!==Math.round(plan.Duration*FPS)||!tracks.a.length)
      throw Error('浏览器没有生成完整音视频轨道，请改用新版 Chrome。');
    return tracks
  }catch(e){await output.cancel().catch(()=>{});throw e}
}
async function muxTracks(tracks,video,audio,signal){
  const {v,a,vConfig,aConfig}=tracks;
  const target=new M.BufferTarget();
  const output=new M.Output({format:new M.Mp4OutputFormat({fastStart:false}),target});
  const vs=new M.EncodedVideoPacketSource('avc'),as=new M.EncodedAudioPacketSource('aac');
  const config=vConfig.description;
  const avcC=ArrayBuffer.isView(config)?new Uint8Array(config.buffer,config.byteOffset,config.byteLength):new Uint8Array(config);
  if(avcC.length<5||avcC[0]!==1)throw Error('视频编码器没有提供 MP4 所需的 H.264 配置。');
  const lengthSize=(avcC[4]&3)+1;
  output.addVideoTrack(vs,{frameRate:FPS});output.addAudioTrack(as);
  await output.start();
  try{
    let i=0,j=0;
    while(i<v.length||j<a.length){
      assertActive(signal);
      if(j===a.length||i<v.length&&v[i].timestamp<=a[j].timestamp){
        const p=v[i];
        const bytes=avcFill(p.data,video.extra,lengthSize);
        await vs.add(bytes===p.data?p:p.clone({data:bytes}),i===0?{decoderConfig:vConfig}:undefined);
        v[i++]=null;
      }else{
        const p=a[j],bytes=aacFill(p.data,audio.extra);
        await as.add(bytes===p.data?p:p.clone({data:bytes}),j===0?{decoderConfig:aConfig}:undefined);
        a[j++]=null;
      }
      if((i+j)%1000===0)await new Promise(r=>setTimeout(r,0));
    }
    await output.finalize();
    return new Blob([target.buffer],{type:'video/mp4'})
  }catch(e){await output.cancel().catch(()=>{});throw e}
}
async function verifyMP4(file,signal,plan={Width:720,Height:1280}){
  if(!file.size||file.size>MAX_SIZE)throw Error('成片超过 100 MB。');
  const input=mediaInput(file);
  try{
    const v=await input.getPrimaryVideoTrack(),a=await input.getPrimaryAudioTrack();
    if(!v||!a||await v.getCodec()!=='avc'||await a.getCodec()!=='aac')throw Error('成片缺少 H.264 或 AAC 轨道。');
    const width=await v.getDisplayWidth(),height=await v.getDisplayHeight();
    if(width!==plan.Width||height!==plan.Height)throw Error('成片尺寸不符。');
    const duration=await input.computeDuration(),vd=await v.computeDuration(),ad=await a.computeDuration();
    const min=plan.Pipeline?1/FPS-1e-5:5;
    if(!Number.isFinite(duration)||duration<min||duration>600||vd<min||vd>600||Math.abs(vd-ad)>.08||
       (plan.Pipeline&&Math.abs(vd-plan.Duration)>1/FPS))
      throw Error('成片时长或音视频同步校验失败。');
    assertActive(signal);
    const [vs,as]=await Promise.all([v.computePacketStats(),a.computePacketStats()]);
    const fps=vs.packetCount/vd,video=vs.averageBitrate,audio=as.averageBitrate;
    if(![fps,video,audio].every(Number.isFinite)||fps<20||video<MIN_VIDEO||audio<MIN_AUDIO)
      throw Error('成片未达到最低帧率或码率，已阻止保存。');
    return {duration,width,height,fps,video,audio,size:file.size}
  }finally{input.dispose()}
}
async function combine(plan,records,signal,report) {
  assertActive(signal);
  if(plan.Pipeline&&plan.Clips.length!==1)throw Error('每次编码只能包含一条源视频。');
  if(plan.Invalid||!plan.Clips.length||plan.ExportError)throw Error(plan.ExportError||'请检查各片段的时间。');
  if(plan.Pipeline?(Math.round(plan.Duration*FPS)<1||plan.Duration>600):!(plan.Duration>=5&&plan.Duration<=600))throw Error(plan.Pipeline?'单条视频须在一帧到 600 秒之间。':'合并时长须在 5～600 秒之间。');
  checkBrowser();
  let rate=plan.VideoRate;
  if(!await M.canEncodeVideo('avc',{width:plan.Width,height:plan.Height,bitrate:rate,frameRate:FPS}))
    throw Error('当前浏览器无法编码此尺寸的 H.264 视频，请尝试新版 Chrome。');
  if(!await M.canEncodeAudio('aac',{sampleRate:SAMPLE_RATE,numberOfChannels:2,bitrate:128000}))
    throw Error('当前浏览器无法编码 AAC 音频，请在新版 Chrome 中打开。');
  for(let attempt=0;attempt<3;attempt++){
    const tracks=await encodeTracks(plan,records,signal,report,rate,attempt);
    assertActive(signal);
    const video=trackBudget(tracks.v,tracks.seconds,530000,550000);
    const audio=trackBudget(tracks.a,tracks.seconds,67000,72000);
    let bytes=video.actual+video.extra*tracks.v.length+audio.actual+audio.extra*tracks.a.length;
    if(bytes<=MAX_SIZE){
      report(.95,'正在封装 MP4');
      const file=await muxTracks(tracks,video,audio,signal);
      bytes=file.size;
      if(bytes<=MAX_SIZE){
        report(.98,'正在检查文件大小、时长与音视频参数');
        const stats=await verifyMP4(file,signal,plan);
        assertActive(signal);
        return {file,stats}
      }
    }
    rate=nextRate(rate,bytes);
  }
  throw Error('重新压缩后仍超过 100 MB，请缩短选段后重试。')
}
