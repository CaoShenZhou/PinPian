const M = Mediabunny;
const SAMPLE_RATE = 48000, FPS = 30, MAX_SIZE = 100_000_000;
const MIN_VIDEO = 516000, MIN_AUDIO = 64000;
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
async function addAudio(track,source,clip,signal) {
  const first=Math.round(clip.Offset*SAMPLE_RATE), last=Math.round((clip.Offset+clip.Out-clip.In)*SAMPLE_RATE);
  const it=track?new M.AudioBufferSink(track).buffers(Math.max(0,clip.In-.25),clip.Out):null;
  let packet=it?(await it.next()).value:null;
  try {
    for(let i=first;i<last;i+=8192) {
      assertActive(signal);
      const length=Math.min(8192,last-i);
      const out=new AudioBuffer({numberOfChannels:2,length,sampleRate:SAMPLE_RATE});
      const begin=clip.In+(i-first)/SAMPLE_RATE;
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
      await source.add(out);
    }
  } finally {await it?.return()}
}
async function addVideo(track,source,clip,ctx,signal,report,fit,skip=0) {
  const width=ctx.canvas.width,height=ctx.canvas.height;
  const start=Math.max(0,await track.getFirstTimestamp());
  const sink=new M.CanvasSink(track,{width,height,fit,poolSize:3});
  const length=clip.Out-clip.In;
  const frame0=Math.round(clip.Offset*FPS);
  const n=Math.round((clip.Offset+length)*FPS)-frame0,step=length/n;
  function* times(){for(let i=skip;i<n;i++)yield Math.max(start,clip.In+i*step)}
  let i=skip;
  for await(const frame of sink.canvasesAtTimestamps(times())){
    assertActive(signal);
    if(!frame)throw Error('该片段没有可用画面');
    ctx.drawImage(frame.canvas,0,0,width,height);
    await source.add((frame0+i)/FPS,1/FPS,{keyFrame:i%60===0});
    i++;
    if(i%5===0||i===n)report(clip.Offset+i*step);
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
  const width=720,height=1280;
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
async function verifyMP4(file,signal){
  if(!file.size||file.size>MAX_SIZE)throw Error('成片超过 100 MB。');
  const input=mediaInput(file);
  try{
    const v=await input.getPrimaryVideoTrack(),a=await input.getPrimaryAudioTrack();
    if(!v||!a||await v.getCodec()!=='avc'||await a.getCodec()!=='aac')throw Error('成片缺少 H.264 或 AAC 轨道。');
    const width=await v.getDisplayWidth(),height=await v.getDisplayHeight();
    if(width!==720||height!==1280)throw Error('成片尺寸不符。');
    const duration=await input.computeDuration(),vd=await v.computeDuration(),ad=await a.computeDuration();
    if(!Number.isFinite(duration)||duration<5||duration>600||vd<5||vd>600||Math.abs(vd-ad)>.08)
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
  if(plan.Invalid||!plan.Clips.length||plan.ExportError)throw Error(plan.ExportError||'请检查各片段的时间。');
  if(!(plan.Duration>=5&&plan.Duration<=600))throw Error('合并时长须在 5～600 秒之间。');
  checkBrowser();
  let rate=plan.VideoRate;
  if(!await M.canEncodeVideo('avc',{width:720,height:1280,bitrate:rate,frameRate:FPS}))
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
      report(.95,'正在封装竖版 MP4');
      const file=await muxTracks(tracks,video,audio,signal);
      bytes=file.size;
      if(bytes<=MAX_SIZE){
        report(.98,'正在检查文件大小、时长与音视频参数');
        const stats=await verifyMP4(file,signal);
        assertActive(signal);
        return {file,stats}
      }
    }
    rate=nextRate(rate,bytes);
  }
  throw Error('重新压缩后仍超过 100 MB，请缩短选段后重试。')
}
