// Exercise the actual dialog and decoders with a deterministic audio clock.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const {parseHTML}=require('linkedom')
module.exports=async function testPreview(plan,files,mixed){
 const {document:doc}=parseHTML(fs.readFileSync('Offline/page.html','utf8'))
 const get=id=>doc.getElementById(id)
 const screen=document.createElement('canvas')
 screen.width=360;screen.height=640
 const context=screen.getContext('2d')
 get('reviewCanvas').getContext=()=>context
 get('review').showModal=()=>{get('review').open=true}
 get('review').close=()=>{get('review').open=false}
 const oldDocument=document
 let audio,nextFrame,paused=false
 const sounds=[]
 class Clock {
  constructor(){audio=this;this.currentTime=0}
  async resume(){}
  async close(){this.closed=true}
  createBufferSource(){return {
   connect(){},disconnect(){},stop(){this.stopped=true},
   start(t,offset){sounds.push({t,offset,node:this,heard:this.buffer.getChannelData(0).some(x=>Math.abs(x)>.035)})}
  }}
 }
 const create=doc.createElement.bind(doc)
 doc.createElement=name=>name==='canvas'?oldDocument.createElement(name):create(name)
 const env={el:get,tag:name=>create(name),state:plan,records:files,controller:null,clock:t=>String(t),
   AudioContext:Clock,document:doc,requestAnimationFrame:f=>{nextFrame=f;return 1},cancelAnimationFrame:()=>{nextFrame=null},
   pausePreview:()=>{paused=true},notify:(_,msg)=>assert.fail(msg)}
 Object.assign(globalThis,env)
 const api=vm.runInThisContext(fs.readFileSync('Offline/preview.js','utf8')+'\n;({current:()=>player})')
 const color=(y=320)=>{
   const [r,g,b]=context.getImageData(180,y,1,1).data
   return r>160&&g>150?'yellow':r>160?'red':g>160?'green':b>160?'blue':'black'
 }
 async function until(condition){
   for(let i=0;i<2000;i++){
     if(condition())return
     if(get('reviewStatus').textContent.includes('失败'))assert.fail(get('reviewStatus').textContent)
     await new Promise(r=>setTimeout(r,3))
     if(nextFrame){audio.currentTime+=.016;nextFrame()}
   }
   assert.fail('Playback timed out: '+get('reviewStatus').textContent)
 }
 const initial=JSON.stringify(plan)
 get('preview').click()
 const p=api.current()
 assert.ok(paused&&get('review').open)
 assert.equal(get('reviewMarks').children.length,2)
 assert.equal(p.end,150)
 for(const [frame,expected] of [[12,'blue'],[40,'yellow'],[69,'red'],[125,'green']]){
   await until(()=>p.frame>=frame)
   assert.equal(color(),expected)
   assert.ok(p.pictures.length<=24)
   if(frame===12)assert.equal(color(10),'black')
 }
 await until(()=>p.frame===p.end)
 assert.equal(get('reviewPlay').textContent,'重播')
 assert.ok(sounds.some(x=>x.heard))
 assert.ok(sounds.length>10&&!sounds.at(-1).heard)
 get('reviewPlay').click()
 await until(()=>p.frame>=4)
 get('reviewPlay').click()
 assert.ok(!p.playing&&sounds.at(-1).node.stopped)
 get('reviewNext').click()
 await until(()=>!get('reviewStatus').textContent)
 assert.equal(p.frame,60);assert.equal(color(),'red')
 get('reviewNext').click();get('reviewPrev').click()
 await until(()=>!get('reviewStatus').textContent)
 assert.equal(color(),'red')
 for(const frame of [114,32,130]){
   get('reviewSeek').value=frame
   get('reviewSeek').oninput()
 }
 await until(()=>!get('reviewStatus').textContent)
 assert.equal(p.frame,130);assert.equal(color(),'green')
 get('reviewPlay').click()
 await until(()=>p.frame>132)
 get('reviewBack').click()
 assert.ok(audio.closed&&!get('review').open&&!nextFrame)
 assert.equal(JSON.stringify(plan),initial)
 globalThis.state=mixed
 get('preview').click()
 const sped=api.current()
 assert.deepEqual(sped.cuts.map(c=>c.first),[0,30,90])
 await until(()=>sped.frame>=21)
 assert.equal(color(),'yellow')
 get('reviewNext').click()
 await until(()=>sped.frame>=40)
 assert.equal(color(),'red')
 const magenta=(x)=>{
   const [r,g,b]=context.getImageData(Math.round(x*360),115,1,1).data
   return r>165&&g<95&&b>165
 }
 assert.ok(magenta(.81))
 await until(()=>sped.frame>=53)
 assert.ok(!magenta(.81)&&magenta(.68))
 assert.match(get('reviewSource').textContent,/0.5×/)
 get('reviewPlay').click()
 for(const [frame,peak,shown] of [[36,true,true],[42,false,true],[51,true,false],[66,true,true],[84,false,false]]){
   get('reviewSeek').value=frame;get('reviewSeek').oninput()
   await until(()=>!get('reviewStatus').textContent)
   assert.equal(magenta(.36),peak)
   assert.ok(context.getImageData(282,544,1,1).data[0]>180,'static overlay at '+frame)
   assert.equal(context.getImageData(90,544,1,1).data[0]>180,shown)
 }
 get('reviewPlay').click()
 get('reviewSeek').value=74;get('reviewSeek').oninput()
 await until(()=>sped.frame>=76)
 assert.ok(!magenta(.68))
 assert.equal(color(),'red')
 get('reviewBack').click()
 globalThis.state=plan
 get('fit').querySelector('[value=cover]').selected=true
 get('preview').click()
 await until(()=>api.current().frame>=3)
 assert.equal(color(10),'blue')
 get('review').oncancel({preventDefault(){}})
 assert.ok(audio.closed)
 for(const key of Object.keys(env))delete globalThis[key]
 globalThis.document=oldDocument
 console.log('Preview PASS: cross-file cuts, audio, silence, framing, pause, seek, replay, Escape')
}
