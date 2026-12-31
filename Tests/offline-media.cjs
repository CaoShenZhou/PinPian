// Codec tests run under Node.js with local test-only WebCodecs and canvas implementations.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
require(path.join(execFileSync('go',['env','GOROOT'],{encoding:'utf8'}).trim(),'lib/wasm/wasm_exec.js'))
const {createCanvas,ImageData}=require('@napi-rs/canvas')
const {VideoEncoder,VideoDecoder,VideoFrame,AudioEncoder,AudioDecoder,AudioData,EncodedAudioChunk,EncodedVideoChunk}=require('@napi-rs/webcodecs')
Object.assign(globalThis,{window:globalThis,VideoEncoder,VideoDecoder,VideoFrame,AudioEncoder,AudioDecoder,AudioData,EncodedAudioChunk,EncodedVideoChunk})
const canvas=createCanvas(16,16)
globalThis.HTMLCanvasElement=canvas.constructor
globalThis.CanvasRenderingContext2D=canvas.getContext('2d').constructor
globalThis.document={createElement(name){assert.equal(name,'canvas');return createCanvas(4,4)}}
const orig=CanvasRenderingContext2D.prototype.drawImage
CanvasRenderingContext2D.prototype.drawImage=function(frame,...args){
 if(frame instanceof VideoFrame){
  const w=frame.codedWidth,h=frame.codedHeight
  const pixels=new Uint8ClampedArray(w*h*4)
  frame.copyTo(pixels,{format:'RGBA'})
  const picture=createCanvas(w,h)
  picture.getContext('2d').putImageData(new ImageData(pixels,w,h),0,0)
  frame=picture
 }
 return orig.call(this,frame,...args)
}
globalThis.AudioBuffer=class AudioBuffer{
 constructor(opts){
  Object.assign(this,opts)
  this.duration=this.length/this.sampleRate
  this.data=Array.from({length:this.numberOfChannels},()=>new Float32Array(this.length))
 }
 getChannelData(i){return this.data[i]}
 copyToChannel(src,ch){this.data[ch].set(src)}
 copyFromChannel(dst,ch,offset=0){dst.set(this.data[ch].subarray(offset,offset+dst.length))}
}
globalThis.Mediabunny=require('../.build/test-media.cjs')
vm.runInThisContext(fs.readFileSync('Offline/export.js','utf-8'))
async function testPipeline(send,records){
 vm.runInThisContext(fs.readFileSync('Offline/pipeline.js','utf8'))
 const mark=createCanvas(80,80)
 mark.getContext('2d').fillStyle='#ff00ff'
 mark.getContext('2d').fillRect(0,0,80,80)
 stickerAssets.set(900,{bitmap:mark})
 send({Op:'clear'})
 send({Op:'add',Clips:[records.get(1).meta,records.get(2).meta]})
 send({Op:'trim',ID:1,Start:'0',End:'0.4'})
 const model=send({Op:'trim',ID:2,Start:'0.25',End:'0.85'})
 pipeline=true
 template=[{Image:900,X:.88,Y:.12,Size:16,Ease:'static'}]
 for(const ratio of Object.keys(formats)){
   aspect=ratio
   const snapshot=projectTimeline(model)
   const result=await renderBatch(snapshot,records,new AbortController().signal,()=>{})
   assert.equal(result.outputs.length,2,JSON.stringify(result.errors))
   assert.equal(snapshot.Clips[1].Segments[0].Offset,0)
   await assert.rejects(combine(snapshot,records,new AbortController().signal,()=>{}),/一条源视频/)
   if(ratio==='1:1'){
     const one=await renderBatch({...snapshot,Clips:[snapshot.Clips[1]]},records,new AbortController().signal,()=>{})
     assert.equal(one.outputs.length,1)
     assert.equal(one.file.type,'video/mp4')
     assert.equal(one.file,one.outputs[0].file)
   }
   const zip=Buffer.from(await result.file.arrayBuffer())
   fs.writeFileSync('.build/batch-'+ratio.replace(':','x')+'.zip',zip)
   let offset=0
   for(const [i,seconds] of [.4,.6].entries()){
     assert.equal(zip.readUInt32LE(offset),0x04034b50)
     const size=zip.readUInt32LE(offset+18),start=offset+30+zip.readUInt16LE(offset+26)
     assert.deepEqual(Buffer.from(await result.outputs[i].file.arrayBuffer()),zip.subarray(start,start+size))
     const mp4=mediaInput(result.outputs[i].file)
     const v=await mp4.getPrimaryVideoTrack()
     assert.deepEqual([await v.getDisplayWidth(),await v.getDisplayHeight()],formats[ratio])
     assert.ok(Math.abs(await v.computeDuration()-seconds)<.01)
     const {canvas}=await new M.CanvasSink(v).getCanvas(.2)
     const [r,g,b]=canvas.getContext('2d').getImageData(Math.round(canvas.width*.88),Math.round(canvas.height*.12),1,1).data
     assert.ok(r>170 && b>170 && g<85)
     mp4.dispose()
     offset=start+size
   }
   console.log('PASS: separate files, duration, top-right stickers and ZIP',ratio)
 }
 pipeline=false
}
async function testCrop(send){
 // Red strip, blue background, yellow patch. Check the same output
 // coordinates on different cuts to catch any zoom, drift or stale pixels.
 const src=createCanvas(360,640),ctx=src.getContext('2d')
 ctx.fillStyle='#00f';ctx.fillRect(0,0,360,640)
 ctx.fillStyle='#ff0';ctx.fillRect(240,400,60,120)
 ctx.fillStyle='#f00';ctx.fillRect(0,0,90,640)
 const target=new M.BufferTarget(),output=new M.Output({format:new M.Mp4OutputFormat(),target})
 const vs=new M.CanvasSource(src,{codec:'avc',bitrate:600000})
 output.addVideoTrack(vs,{frameRate:30});await output.start()
 for(let i=0;i<60;i++)await vs.add(i/30,1/30)
 await output.finalize()
 const file=new File([target.buffer],'colors.mp4',{type:'video/mp4'})
 const records=new Map([[1,{file}]]),signal=new AbortController().signal
 send({Op:'clear'})
 send({Op:'add',Clips:[{...(await inspect(file)).meta,ID:1}]})
 send({Op:'crop',ID:1,Crop:{Left:0,Top:0,Right:720,Bottom:640}})
 send({Op:'append',ID:1})
 send({Op:'crop',ID:1,Crop:{Left:360,Top:600,Right:650,Bottom:1180}})
 const plan=send({Op:'append',ID:1})
 const result=await combine(plan,records,signal,()=>{})
 assert.deepEqual([result.stats.width,result.stats.height,result.stats.duration,result.stats.fps],[720,1280,6,30])
 fs.writeFileSync('.build/crop-go-output.mp4',new Uint8Array(await result.file.arrayBuffer()))
 const input=mediaInput(result.file),sink=new M.CanvasSink(await input.getPrimaryVideoTrack())
 const check=(canvas,expected)=>{
   const ctx=canvas.getContext('2d')
   for(const [i,x,y] of [[0,.1,.2],[1,.35,.3],[2,.75,.7],[3,.58,.72],[4,.95,.8],[5,.15,.8]]){
     const pixel=ctx.getImageData(Math.floor(canvas.width*x),Math.floor(canvas.height*y),1,1).data
     const color=Array.from(pixel.slice(0,3),v=>Number(v>160)).join('')
     assert.equal(color,expected[i],String(pixel))
   }
 }
 for(const [index,colors] of [['100','001','000','000','000','000'],['000','000','110','001','000','000'],['100','001','110','001','001','100']].entries()){
   check((await sink.getCanvas(index*2+.25)).canvas,colors)
   const part=plan.Clips[0].Segments[index],source=mediaInput(file)
   const preview=createCanvas(360,640)
   await addVideo(await source.getPrimaryVideoTrack(),{add:()=>check(preview,colors)},part,
     preview.getContext('2d'),signal,()=>{},'contain',59)
   source.dispose()
 }
 input.dispose()
 console.log('PASS: free crop stays in place, black outside, unchanged third cut, preview and 720x1280 export')
}
async function run(){
 const go=new Go()
 const {instance}=await WebAssembly.instantiate(fs.readFileSync('.build/editor.wasm'),go.importObject)
 go.run(instance)
 const folder=fs.readFileSync('.build/smoke2.log','utf8').split('\n')[0]
 const samples=['视频 1.mov','子目录/视频 2.mov','视频 10.mov']
 const records=new Map()
 for(const [index,name] of samples.entries()){
  const file=new File([fs.readFileSync(path.join(folder,name))],name,{type:'video/quicktime'})
  const record=await inspect(file);record.file=file;record.meta.ID=index+1;records.set(index+1,record)
  console.log('Read',record.meta,record.audio)
 }
 // Check fractional seeks, short tail blocks and both ends of the speed range.
 const audioInput=mediaInput(records.get(1).file)
 const audioTrack=await audioInput.getPrimaryAudioTrack()
 for(const speed of [.25,.75,1.1,1.37,2.5,4]){
   const part={Offset:.3167,In:.125,Out:3.59,Speed:speed,Length:(3.59-.125)/speed}
   const start=part.Offset+.231
   let count=0
   await addAudio(audioTrack,{add:block=>{
     count+=block.length
     assert.ok(block.getChannelData(0).every(Number.isFinite))
   }},part,new AbortController().signal,start)
   assert.equal(count,Math.round((part.Offset+part.Length)*48000)-Math.round(start*48000))
 }
 audioInput.dispose()
 console.log('Speed range and sample counts PASS')
 const send=a=>JSON.parse(timeline(JSON.stringify(a)))
 send({Op:'add',Clips:[...records.values()].map(r=>r.meta)})
 send({Op:'trim',ID:1,Start:'1.25',End:'2'})
 send({Op:'trim',ID:2,Start:'2',End:'3.25'})
 const short=send({Op:'trim',ID:3,Start:'0.25',End:'1'})
 await assert.rejects(combine(short,records,new AbortController().signal,()=>{}),/5 秒/)
 const state=send({Op:'trim',ID:3,Start:'0.25',End:'3.25'})
 assert.equal(state.Duration,5)
 assert.equal(state.Width,720);assert.equal(state.Height,1280)
 await assert.rejects(combine({...state,Duration:600.1},records,new AbortController().signal,()=>{}),/600/)
 assert.ok(nextRate(1200000,101000000)<1200000)
 await assert.rejects(verifyMP4({size:100000001},new AbortController().signal),/100 MB/)
 const stop=new AbortController();stop.abort()
 await assert.rejects(combine(state,records,stop.signal,()=>{}),e=>e.name==='AbortError')
 const {file:result,stats}=await combine(state,records,new AbortController().signal,()=>{})
 fs.writeFileSync('.build/go-output.mp4',new Uint8Array(await result.arrayBuffer()))
 console.log('Output',stats);assert.ok(stats.video>=516000&&stats.audio>=64000&&stats.fps===30&&stats.size<=100000000)
 const input=mediaInput(result)
 const video=await input.getPrimaryVideoTrack(),audio=await input.getPrimaryAudioTrack()
 const duration=await video.computeDuration()
 console.log('Duration',duration);assert.ok(Math.abs(duration-5)<.06)
 const sink=new Mediabunny.CanvasSink(video,{width:480,height:270,fit:'contain'})
 for (const [time,ch] of [[.25,1],[1.25,2],[1.9,0],[2.25,0]]){
  const frame=await sink.getCanvas(time)
  const ctx=frame.canvas.getContext('2d')
  const pixel=ctx.getImageData(240,135,1,1).data
  console.log(time,pixel)
  assert.ok(pixel[ch]>170)
  if(time===.25)assert.ok(ctx.getImageData(240,20,1,1).data[1]<65)
 }
 const heard=[false,false,false]
 for await(const {buffer,timestamp:t} of new Mediabunny.AudioBufferSink(audio).buffers()){
  if(buffer.getChannelData(0).some(x=>Math.abs(x)>.035)){
   if(t<.6)heard[0]=true
   if(t>1&&t<1.75)heard[1]=true
   if(t>2.2)heard[2]=true
  }
 }
 console.log('Audio',heard);assert.deepEqual(heard,[true,false,true]);input.dispose()
 const fractional=send({Op:'trim',ID:3,Start:'0.25',End:'3.63'})
 const cropped=await combine({...fractional,Fit:'cover'},records,new AbortController().signal,()=>{})
 assert.ok(Math.abs(cropped.stats.duration-5.38)<.02)
 const cropInput=mediaInput(cropped.file)
 const cropFrame=await new Mediabunny.CanvasSink(await cropInput.getPrimaryVideoTrack()).getCanvas(.25)
 assert.ok(cropFrame.canvas.getContext('2d').getImageData(360,12,1,1).data[1]>160)
 console.log('Cover crop',cropped.stats.duration)
 cropInput.dispose()
 // Keep two nonadjacent source ranges, swap them, and append another video.
 send({Op:'clear'})
 send({Op:'add',Clips:[records.get(1).meta,records.get(2).meta]})
 send({Op:'trim',ID:1,Start:'0',End:'1'})
 send({Op:'append',ID:1})
 send({Op:'trim',ID:1,Start:'00:02',End:'0:00:04'})
 send({Op:'earlier',ID:1})
 const multi=send({Op:'trim',ID:2,Start:'0',End:'2'})
 assert.equal(multi.Count,3);assert.equal(multi.Duration,5)
 send({Op:'speed',ID:1,Rate:'2'})
 send({Op:'part',ID:1,Index:1})
 const mixed=send({Op:'speed',ID:1,Rate:'0.5'})
 assert.equal(mixed.Duration,5)
 const sticker=createCanvas(100,100)
 const ink=sticker.getContext('2d')
 ink.fillStyle='#ff00ff';ink.fillRect(0,0,100,100);ink.clearRect(0,0,30,30)
 stickerAssets.set(1,{bitmap:sticker,name:'test'})
 const layer={Image:1,X:.68,Y:.18,Size:40,To:0,Delay:.25,Duration:1,Ease:'linear'}
 const Motion={Rise:.2,Fall:.2,Rest:.1,Gap:.1,Double:true,Cycles:0,Visible:.3,Hidden:.3,FadeIn:.2,FadeOut:.2}
 const heart={...layer,X:.25,Y:.18,Size:32,To:8,Delay:0,Ease:'heartbeat',Motion}
 const blink={...layer,X:.25,Y:.85,Size:18,To:8,Delay:0,Ease:'blink',Motion}
 for(const [t,size] of [[0,8],[.1,20],[.2,32],[.4,8],[.45,8],[.7,32],[1,8],[1.2,32]]){
   assert.ok(Math.abs(stickerPercent(heart,t,2)-size)<1e-7)
 }
 const single={...heart,Delay:.1,Motion:{...Motion,Double:false,Cycles:1}}
 assert.equal(stickerPercent(single,.05,3),8)
 assert.equal(stickerPercent(single,.8,3),8)
 for(const [t,alpha] of [[0,0],[.1,.5],[.4,1],[.6,.5],[.75,0],[1.2,1]]){
   assert.ok(Math.abs(animationLevel(blink,t)-alpha)<1e-7)
 }
 const direct={...blink,Motion:{...Motion,FadeIn:0,FadeOut:0,Cycles:2}}
 for(const [t,alpha] of [[0,1],[.3,0],[.6,1],[.9,0],[1.2,0]])assert.equal(animationLevel(direct,t),alpha)
 const still={...blink,X:.72,Y:.85,Size:20,Delay:1.5,Ease:'static'}
 const decorated=send({Op:'stickers',ID:1,Stickers:[layer,heart,blink,still]})
 assert.equal(decorated.Clips[0].Segments[0].Stickers,null)
 assert.deepEqual(decorated.Clips[0].Segments[1].Stickers,[layer,heart,blink,still])
 for(const [Ease,width] of [['static',40],['linear',30],['in',37.5],['out',22.5],['smooth',33.75]]){
   const box=stickerBox({...layer,Ease},.5,2,100,200)
   assert.equal(box.w,width)
   assert.equal(box.x+box.w/2,68)
 }
 await require('./preview.cjs')(multi,records,decorated)
 const sped=await combine(decorated,records,new AbortController().signal,()=>{})
 fs.writeFileSync('.build/speed-go-output.mp4',new Uint8Array(await sped.file.arrayBuffer()))
 const speedInput=mediaInput(sped.file)
 const speedFrames=new Mediabunny.CanvasSink(await speedInput.getPrimaryVideoTrack())
 assert.equal(sped.stats.duration,5)
 for(const [time,expected] of [[.2,'blue'],[.7,'yellow'],[1.4,'red'],[2.7,'red'],[4.4,'green']]){
   const frame=await speedFrames.getCanvas(time)
   const [r,g,b]=frame.canvas.getContext('2d').getImageData(360,640,1,1).data
   assert.equal(r>160&&g>150?'yellow':r>160?'red':g>160?'green':b>160?'blue':'unknown',expected)
 }
 // Absolute output times on the slowed second cut, including a cleared corner.
 for(const [time,x,y,visible] of [[.7,.68,.18,false],[1.1,.81,.18,true],[1.1,.53,.1,false],
   [1.75,.81,.18,false],[1.75,.68,.18,true],[2.6,.68,.18,false],[3.25,.68,.18,false]]){
   const frame=await speedFrames.getCanvas(time)
   const [r,g,b]=frame.canvas.getContext('2d').getImageData(Math.round(x*720),Math.round(y*1280),1,1).data
   assert.equal(r>165&&g<95&&b>165,visible,'sticker pixel at '+time+' / '+x+' / '+y)
 }
 console.log('Sticker export PASS: transparency, position, shrink, disappearance and cut boundary')
 for(const [t,large,alpha] of [[1.03,false,0],[1.2,true,1],[1.4,false,1],[1.7,true,0],[2.2,true,1],[2.6,false,.5],[2.8,false,0]]){
   const frame=await speedFrames.getCanvas(t)
   const ctx=frame.canvas.getContext('2d')
   const red=(x,y)=>ctx.getImageData(Math.round(x*720),Math.round(y*1280),1,1).data[0]
   assert.equal(red(.36,.18)>155,large,'heartbeat at '+t)
   assert.ok(Math.abs(red(.25,.85)/255-alpha)<.19,'blink at '+t+' '+red(.25,.85))
 }
 for(const index of [29,30,31,42,60,81,89,90]){
   const frame=await speedFrames.getCanvas((index+.1)/30)
   const ctx=frame.canvas.getContext('2d')
   const present=x=>{
     const [r,g,b]=ctx.getImageData(Math.round(x*720),1088,1,1).data
     return r>165&&g<95&&b>165
   }
   assert.equal(present(.64),index>=30&&index<90,'static left edge at '+index)
   assert.equal(present(.8),index>=30&&index<90,'static right edge at '+index)
   assert.ok(!present(.84))
 }
 console.log('Static, pulse and blink export PASS')
 const speedSamples=new Float32Array(5*48000)
 for await(const {buffer,timestamp:t} of new Mediabunny.AudioBufferSink(await speedInput.getPrimaryAudioTrack()).buffers()){
   const begin=Math.round(t*48000)
   if(begin>=0&&begin<speedSamples.length)speedSamples.set(buffer.getChannelData(0).subarray(0,speedSamples.length-begin),begin)
 }
 for(const [start,end] of [[.2,.8],[1.2,2.8]]){
   let cycles=0
   for(let i=start*48000;i<Math.round(end*48000);i++)if(speedSamples[i]<0&&speedSamples[i+1]>=0)cycles++
   const hz=cycles/(end-start)
   assert.ok(Math.abs(hz-440)<6,'pitch '+hz)
   console.log('Speed audio pitch',hz)
 }
 assert.ok(!speedSamples.subarray(3.2*48000).some(x=>Math.abs(x)>.01))
 speedInput.dispose()
 console.log('Mixed speed export PASS')
 const joined=await combine(multi,records,new AbortController().signal,()=>{})
 fs.writeFileSync('.build/multi-go-output.mp4',new Uint8Array(await joined.file.arrayBuffer()))
 const multiInput=mediaInput(joined.file)
 const checkFrames=new Mediabunny.CanvasSink(await multiInput.getPrimaryVideoTrack())
 for(const [t,expected] of [[.45,'blue'],[1.35,'yellow'],[2.4,'red'],[4.4,'green']]){
   const frame=await checkFrames.getCanvas(t)
   const [r,g,b]=frame.canvas.getContext('2d').getImageData(360,640,1,1).data
   const color=r>160&&g>150?'yellow':r>160?'red':g>160?'green':b>160?'blue':'unknown'
   assert.equal(color,expected)
 }
 const audioSegments=[false,false,false]
 for await(const {buffer,timestamp:t} of new Mediabunny.AudioBufferSink(await multiInput.getPrimaryAudioTrack()).buffers()){
   if(buffer.getChannelData(0).some(v=>Math.abs(v)>.035)){
    if(t>.15&&t<1.9)audioSegments[0]=true
    if(t>2.1&&t<2.9)audioSegments[1]=true
    if(t>3.2)audioSegments[2]=true
   }
 }
 assert.deepEqual(audioSegments,[true,true,false])
 multiInput.dispose()
 console.log('Reordered cuts + second source PASS',joined.stats, audioSegments)
 send({Op:'remove',ID:1})
 send({Op:'trim',ID:2,Start:'0',End:'3'})
 send({Op:'append',ID:2})
 const silent=send({Op:'trim',ID:2,Start:'1',End:'4'})
 assert.equal(silent.Clips.length,1);assert.equal(silent.Count,2);assert.equal(silent.Duration,6)
 // Inject a synthetic oversized first pass and verify that the next pass
 // uses a lower target. All data subsequently written is encoded from the fixtures.
 const original=encodeTracks,rates=[]
 let source
 encodeTracks=async(...args)=>{
  rates.push(args[4])
  if(rates.length===1)return {v:[{byteLength:101000000}],a:[{byteLength:100000}],seconds:6}
  const data=await original(...args)
  source={...data,v:data.v.slice(),a:data.a.slice()}
  return data
 }
 const out=await combine(silent,records,new AbortController().signal,()=>{})
 encodeTracks=original
 assert.equal(rates.length,2);assert.ok(rates[1]<rates[0])
 console.log('Oversize retry',rates)
 console.log('Silent output',out.stats)
 assert.equal(out.stats.duration,6)
 fs.writeFileSync('.build/silent-go-output.mp4',new Uint8Array(await out.file.arrayBuffer()))
 const check=mediaInput(out.file)
 const track=await check.getPrimaryVideoTrack()
 assert.equal(await track.getDisplayWidth(),720)
 assert.equal(await track.getDisplayHeight(),1280)
 const silentTrack=await check.getPrimaryAudioTrack()
 for await(const {buffer} of new Mediabunny.AudioBufferSink(silentTrack).buffers())assert.ok(!buffer.getChannelData(0).some(x=>Math.abs(x)>.001))
 check.dispose()
 // Boundary test for the actual muxer using a repeated six-second encoded fixture.
 const v=Array.from({length:18000},(_,i)=>source.v[i%180].clone({timestamp:i/30,duration:1/30}))
 const a=Array.from({length:28125},(_,i)=>source.a[3+i%260].clone({timestamp:i*1024/48000,duration:1024/48000}))
 const signal=new AbortController().signal
 const long=await muxTracks({...source,v,a,seconds:600},trackBudget(v,600,530000,550000),trackBudget(a,600,67000,72000),signal)
 const measured=await verifyMP4(long,signal)
 assert.equal(measured.duration,600);assert.equal(measured.fps,30)
 console.log('Ten minute remux',measured)
 fs.writeFileSync('.build/long-go-output.mp4',new Uint8Array(await long.arrayBuffer()))
 await testCrop(send)
 await testPipeline(send,records)
 console.log('PASS')
}
run().then(()=>process.exit(0),e=>{console.error(e);process.exit(1)})
