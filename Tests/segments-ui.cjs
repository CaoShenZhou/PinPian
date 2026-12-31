// Offline DOM unit test. Run after ./offline.sh with linkedom available.
const {indexedDB}=require('fake-indexeddb')
globalThis.indexedDB=indexedDB
const {parseHTML}=require('linkedom')
const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path')
const {execFileSync}=require('node:child_process')
require(path.join(execFileSync('go',['env','GOROOT'],{encoding:'utf8'}).trim(),'lib/wasm/wasm_exec.js'))
const {document:dom}=parseHTML(fs.readFileSync('Offline/page.html','utf8'))
const get=id=>dom.getElementById(id)
const media=get('video')
Object.assign(globalThis,{window:globalThis,document:dom,cancelAnimationFrame(){},confirm:()=>true,
  assertActive(signal){signal.throwIfAborted()},checkBrowser(){},inspect:async file=>({meta:{Name:file.name,Duration:30,Width:720,Height:1280},audio:true})})
let focused
const prototype=Object.getPrototypeOf(dom.createElement('input'))
prototype.select=function(){focused=this}
prototype.focus=function(){this.onfocus?.()}
prototype.blur=function(){focused=null}
get('box').showModal=()=>{get('box').open=true}
get('box').close=()=>{get('box').open=false}
Object.assign(media,{currentTime:0,paused:true,seeking:false,load(){},pause(){this.paused=true},play(){this.paused=false;return Promise.resolve()}})
const src=fs.readFileSync('Offline/editor.js','utf8').replace('__WASM__',fs.readFileSync('.build/editor.wasm').toString('base64'))
const {createCanvas,Path2D}=require('@napi-rs/canvas')
Object.assign(globalThis,{Mediabunny:{},AudioContext:class{},Path2D})
for(const node of dom.querySelectorAll('canvas')){
 const bitmap=createCanvas(+node.getAttribute('width'),+node.getAttribute('height'))
 node.width=bitmap.width;node.height=bitmap.height
 node.getContext=()=>bitmap.getContext('2d')
}
const originalCreate=dom.createElement.bind(dom)
dom.createElement=type=>type==='canvas'?createCanvas(1,1):originalCreate(type)
for(const id of ['stickerDialog','stickerLibrary','cropDialog']){
 get(id).showModal=()=>{get(id).open=true}
 get(id).close=()=>{get(id).open=false}
}
const support=fs.readFileSync('Offline/export.js','utf8').split('function mediaInput')[0]+
 '\nfunction previewCuts({Clips}){return Clips[0].Segments}'+
 '\nclass CutPreview{constructor(c,f,fit,a,d,report){this.end=Math.round(c[0].Length*30);this.report=report}seek(frame,playing){this.report(frame,playing,"")}close(){}}\n'
const code=vm.runInThisContext(support+src+'\n'+fs.readFileSync('Offline/crop.js','utf8')+'\n'+fs.readFileSync('Offline/stickers.js','utf8')+'\n'+fs.readFileSync('Offline/library.js','utf8')+'\n;({ready,loadFiles,getState:()=>state,position,pasteSticker})')
async function test(){
 assert.ok(await code.ready)
 await code.loadFiles(['a','b'].map(x=>new File(['sample'],x+'.mp4',{type:'video/mp4'})))
 if (get('box').open) console.log(get('title').textContent,get('msg').textContent)
 assert.equal(get('list').children.length,2)
 const picture=createCanvas(720,1280)
 globalThis.mediaInput=()=>({dispose(){},getPrimaryVideoTrack:async()=>({getFirstTimestamp:async()=>0})})
 Mediabunny.CanvasSink=class{async getCanvas(){return {canvas:picture}}}
 await get('editCrop').onclick()
 assert.equal(get('cropSave').disabled,false)
 assert.equal(dom.querySelectorAll('#cropBox [data-edge]').length,8)
 const box=get('cropBox')
 box.setPointerCapture=()=>{}
 get('cropSource').getBoundingClientRect=()=>({width:360,height:640})
 function dragCrop(edge,dx,dy){
   box.onpointerdown({target:edge?box.querySelector('[data-edge="'+edge+'"]'):box,
     pointerId:1,clientX:0,clientY:0,button:0,preventDefault(){}})
   box.onpointermove({pointerId:1,clientX:dx,clientY:dy})
   box.onlostpointercapture()
 }
 dragCrop('s',0,-320)
 assert.equal(box.style.height,'50%')
 assert.equal(box.style.width,'100%')
 dragCrop('nw',35,50)
 dragCrop('e',-70,0)
 dragCrop('',-10,25)
 box.onkeydown({key:'ArrowRight',shiftKey:true,preventDefault(){}})
 get('cropSave').click()
 const savedCrop=code.getState().Clips[0].Segments[0].Crop
 assert.deepEqual(savedCrop,{Left:60,Top:150,Right:570,Bottom:690})
 assert.match(media.style.clipPath,/inset/)
 await get('editCrop').onclick()
 get('cropReset').click()
 assert.equal(box.style.width,'100%')
 get('cropCancel').click()
 assert.deepEqual(code.getState().Clips[0].Segments[0].Crop,savedCrop)
 await get('editCrop').onclick()
 get('cropRemove').click()
 assert.equal(code.getState().Clips[0].Segments[0].Crop,undefined)
 assert.ok(!media.style.clipPath)
 console.log('PASS: free crop handles, movement, keyboard, reset, cancel and remove')
 const field=(key,i=code.getState().Clips.find(c=>c.ID===code.getState().Selected).Active)=>get('segments').children[i].querySelector('.'+key)
 const enter=input=>input.onkeydown({key:'Enter',preventDefault(){}})
 function edit(a,b){
   field('start').value=String(a);field('start').oninput()
   field('end').value=String(b);field('end').oninput()
 }
 function speed(value){
   const input=field('speed')
   input.focus();input.value=String(value);input.oninput()
 }
 speed(0)
 assert.ok(get('preview').disabled&&get('merge').disabled)
 assert.match(get('warn').textContent,/倍速/)
 speed(1.2)
 edit('00:02','0:05')
 assert.equal(get('segments').children[0].lastChild.textContent,'2.5 秒')
 assert.equal(media.playbackRate,1.2)
 speed(1)
 assert.equal(code.getState().Duration,33)
 assert.equal(get('segments').children[0].lastChild.textContent,'3 秒')
 get('append').click()
 assert.equal(field('start').value,'5')
 assert.equal(focused,field('start'))
 enter(focused)
 assert.equal(focused,field('end'))
 edit(10,15)
 get('append').click()
 edit(20,24)
 assert.equal(get('segments').children.length,3)
 assert.equal(get('otherRanges').children.length,2)
 assert.equal(get('summary').textContent,'2 个视频 · 4 个片段')
 const first=field('start',0)
 first.focus()
 assert.equal(first,field('start'))
 enter(first)
 assert.equal(focused,field('end',0))
 enter(focused)
 assert.equal(focused,field('start',1))
 edit('00:10.5','00:31')
 assert.ok(get('merge').disabled)
 assert.ok(get('preview').disabled)
 assert.match(get('warn').textContent,/第 2 段.*超出/)
 edit('00:10.5','00:60')
 assert.match(get('warn').textContent,/请填写/)
 edit('00:10.5','00:15')
 assert.equal(code.getState().Duration,41.5)
 assert.equal(field('end',0).value,'0:05')
 assert.equal(field('start',2).value,'20')
 get('clip2').click()
 assert.equal(field('start').value,'0')
 get('clip1').click()
 assert.equal(field('start').value,'00:10.5')
 edit(10,15)
 field('end',2).focus()
 speed(2)
 get('earlier').click()
 assert.equal(field('speed').value,'2')
 assert.equal(field('start').value,'20')
 get('playParts').click()
 assert.equal(media.currentTime,2)
 media.currentTime=5.01;code.position();assert.equal(media.currentTime,20);assert.equal(media.playbackRate,2)
 media.currentTime=24.01;code.position();assert.equal(media.currentTime,10);assert.equal(media.playbackRate,1)
 media.currentTime=15.01;code.position();assert.ok(media.paused)
 get('batch').click()
 assert.equal(code.getState().Duration,20)
 assert.equal(code.getState().Clips[1].Segments[1].Speed,2)
 get('segments').children[1].click()
 edit(12,8)
 assert.ok(get('merge').disabled)
 assert.ok(get('preview').disabled)
 get('deletePart').click()
 assert.equal(code.getState().Duration,18)
 assert.ok(!get('merge').disabled)
 assert.ok(!get('preview').disabled)
 get('clip2').click()
 assert.equal(get('segments').children.length,3)
 edit(12,14)
 assert.ok(!get('partNote').hidden)
 get('clip1').click()
 assert.equal(get('segments').children.length,2)
 assert.equal(field('start').value,'10')
 get('deletePart').click()
 assert.ok(get('partTools').hidden)
 const art=()=>code.getState().Clips[0].Segments[0].Stickers
 const dialog=get('stickerDialog')
 get('editStickers').click()
 assert.ok(dialog.open)
 dom.querySelector('[data-shape=star]').click()
 const layer=get('stickerLayer')
 layer.getBoundingClientRect=()=>({left:0,top:0,width:360,height:640})
 layer.setPointerCapture=()=>{}
 layer.onpointerdown({pointerId:1,button:0,clientX:180,clientY:320})
 layer.onpointermove({pointerId:1,clientX:216,clientY:320})
 layer.onlostpointercapture()
 assert.equal(dom.querySelectorAll('[data-mode]').length,3)
 assert.equal(dom.querySelector('[data-mode=heartbeat]').getAttribute('aria-pressed'),'true')
 assert.equal(get('pulseSummary').textContent,'每轮 1 秒 · 循环至片尾')
 function fill(id,value){
   const input=get(id)
   input.value=String(value);input.oninput();input.onchange()
 }
 get('stickerSizeValue').value='4';get('stickerSizeValue').oninput()
 fill('stickerSizeValue',40)
 assert.equal(Number(get('stickerToValue').value),24)
 fill('pulseRise',.15);fill('pulseFall',.25);fill('pulseRest',.2);fill('pulseGap',.1)
 fill('pulseCycles',2)
 assert.equal(get('pulseSummary').textContent,'每轮 1.1 秒 · 2 轮')
 dom.querySelector('[data-double=no]').click()
 assert.ok(get('gapField').hidden)
 assert.equal(get('pulseSummary').textContent,'每轮 0.6 秒 · 2 轮')
 dom.querySelector('[data-double=yes]').click()
 get('stickerSize').value=40;get('stickerSize').oninput()
 get('stickerTo').value=0;get('stickerTo').oninput()
 get('stickerDelay').value=1.3;get('stickerDelay').onchange()
 get('stickerTest').click()
 assert.match(get('stickerTime').textContent,/00:01.00/)
 get('stickerSave').click()
 assert.equal(art().length,1)
 assert.equal(art()[0].X,.6);assert.equal(art()[0].Y,.5)
 assert.equal(art()[0].Ease,'heartbeat')
 assert.equal(art()[0].Motion.Double,true)
 assert.equal(art()[0].Motion.Rise,.15)
 assert.equal(art()[0].Motion.Cycles,2)
 assert.equal(art()[0].Size,40);assert.equal(art()[0].To,0)
 get('editStickers').click()
 get('stickerDelete').click()
 const external=createCanvas(50,25)
 let closed=false
 external.close=()=>{closed=true}
 globalThis.createImageBitmap=async()=>external
 const importLogo=()=>get('stickerFile').onchange({target:{files:[new File(['test'],'logo.png',{type:'image/png'})]}})
 const checkImportState=busy=>{
   assert.equal(get('stickerSave').disabled,busy,'save button disabled state')
   assert.equal(get('importSticker').disabled,busy,'import button disabled state')
   assert.equal(get('pasteSticker').disabled,busy,'clipboard button disabled state')
 }
 const pending=importLogo()
 checkImportState(true)
 await pending
 checkImportState(false)
 assert.equal(get('stickerPick').children.length,1)
 assert.match(get('stickerPick').textContent,/logo.png/)
 get('stickerCancel').click()
 assert.ok(closed)
 assert.equal(art().length,1)
 // URL imports share the local file decoder and never retain a signed query.
 get('editStickers').click()
 const addr=get('stickerUrl'),panel=get('stickerUrlPanel'),loadUrl=get('loadStickerUrl')
 const originalFetch=globalThis.fetch
 const source=createCanvas(52,40)
 source.getContext('2d').fillRect(0,0,10,20)
 globalThis.createImageBitmap=async blob=>require('@napi-rs/canvas').loadImage(Buffer.from(await blob.arrayBuffer()))
 get('openStickerUrl').click()
 assert.ok(!panel.hidden)
 let called=false
 globalThis.fetch=()=>{called=true;throw TypeError('network')}
 for(const invalid of ['','file:///a.png','data:text/html,foo','https://name:pwd@example.org/pic']){
   addr.value=invalid
   await loadUrl.onclick()
   assert.equal(called,false)
   assert.ok(!get('stickerError').hidden)
 }
 addr.value='https://example.org/%E6%98%9F%E6%98%9F?token=secret'
 for(const [reply,reason] of [
   [()=>{throw TypeError('cors')},/跨域/],
   [()=>new Response('missing',{status:404}),/404/],
   [()=>new Response('<html>'),/直链/],
   [()=>new Response('x',{headers:{'Content-Length':'20000001'}}),/20 MB/],
   [()=>new Response(new Uint8Array(20000001)),/20 MB/]
 ]){
   globalThis.fetch=reply
   await loadUrl.onclick()
   assert.match(get('stickerError').textContent,reason)
   checkImportState(false)
   assert.ok(!panel.hidden)
 }
 let aborted=false
 globalThis.fetch=(_,options)=>new Promise((resolve,reject)=>{
   options.signal.onabort=()=>{aborted=true;reject(options.signal.reason)}
 })
 const download=loadUrl.onclick()
 checkImportState(true)
 dialog.oncancel({preventDefault(){}})
 await download
 assert.ok(aborted&&dialog.open&&panel.hidden)
 checkImportState(false)
 for(const format of ['png','jpeg','webp']){
   get('openStickerUrl').click()
   addr.value='https://example.org/%E6%98%9F%E6%98%9F?token=secret'
   globalThis.fetch=async(url,options)=>{
     assert.equal(url.search,'?token=secret')
     assert.equal(options.credentials,'omit')
     assert.equal(options.referrerPolicy,'no-referrer')
     return new Response(source.toBuffer('image/'+format))
   }
   await loadUrl.onclick()
   assert.ok(panel.hidden,get('stickerError').textContent)
   assert.equal(addr.value,'')
   assert.match(get('stickerPick').lastChild.textContent,/星星$/)
   checkImportState(false)
 }
 get('openStickerUrl').click()
 const clipFile=new File([source.toBuffer('image/png')],'clip.png',{type:'image/png'})
 const pasteButton=get('pasteSticker')
 const paste=async(target,files=[],text='')=>{
   let handled=false
   await code.pasteSticker({target,clipboardData:{files,getData:()=>text},preventDefault(){handled=true}})
   return handled
 }
 assert.ok(await paste(addr,[clipFile]))
 assert.match(get('stickerPick').lastChild.textContent,/clip.png$/)
 assert.ok(panel.hidden)
 const imageItem={types:['image/png'],getType:async()=>new Blob([clipFile],{type:'image/png'})}
 const urlItem={types:['text/plain'],getType:async()=>new Blob(['https://example.org/sticker.png'])}
 const before=get('stickerPick').children.length
 navigator.clipboard={read:async()=>[urlItem,imageItem]}
 const reading=pasteButton.onclick()
 checkImportState(true)
 await reading
 checkImportState(false)
 assert.equal(get('stickerPick').children.length,before+1)
 assert.match(get('stickerPick').lastChild.textContent,/粘贴的图片$/)
 assert.ok(panel.hidden)
 let requests=0
 globalThis.fetch=()=>{requests++;throw TypeError('unexpected download')}
 navigator.clipboard.read=async()=>[urlItem]
 await pasteButton.onclick()
 assert.ok(!panel.hidden)
 assert.equal(addr.value,'https://example.org/sticker.png')
 assert.ok(!await paste(addr,[],'https://example.org/other.png'))
 assert.ok(!await paste(get('stickerSizeValue'),[],'35'))
 get('cancelStickerUrl').click()
 assert.ok(await paste(layer,[],'https://example.org/a.jpg'))
 assert.equal(addr.value,'https://example.org/a.jpg')
 assert.equal(requests,0)
 get('cancelStickerUrl').click()
 navigator.clipboard.read=async()=>[]
 await pasteButton.onclick()
 assert.match(get('stickerError').textContent,/没有可用/)
 checkImportState(false)
 navigator.clipboard.read=async()=>{throw new DOMException('denied','NotAllowedError')}
 await pasteButton.onclick()
 assert.match(get('stickerError').textContent,/Ctrl\+V/)
 checkImportState(false)
 assert.ok(await paste(layer,[clipFile]))
 assert.equal(get('stickerPick').children.length,before+2)
 assert.ok(get('stickerError').hidden)
 const item={kind:'file',type:'image/png',getAsFile:()=>clipFile}
 await code.pasteSticker({target:layer,clipboardData:{items:[item]},preventDefault(){}})
 assert.equal(get('stickerPick').children.length,before+3)
 await get('openLibrary').onclick()
 assert.ok(!await paste(get('libraryName'),[clipFile]))
 get('closeLibrary').click()
 let releaseRead
 navigator.clipboard.read=()=>new Promise(resolve=>{releaseRead=resolve})
 const late=pasteButton.onclick()
 checkImportState(true)
 get('stickerCancel').click()
 assert.ok(!await paste(layer,[clipFile]))
 get('editStickers').click()
 releaseRead([imageItem])
 await late
 checkImportState(false)
 assert.equal(get('stickerPick').children.length,1)
 delete navigator.clipboard
 console.log('PASS: clipboard button, image priority, URL confirmation, permission fallback, paste scope and late completion')
 globalThis.fetch=originalFetch
 get('stickerCancel').click()
 assert.equal(art().length,1)
 console.log('PASS: URL import, invalid responses, transfer limit, cancellation, retry and image paste')
 get('editStickers').click()
 dom.querySelector('[data-shape=heart]').click()
 dom.querySelector('[data-mode=blink]').click()
 assert.ok(get('pulseOptions').hidden&&!get('blinkFields').hidden)
 fill('pulseVisible',.3);fill('pulseHidden',.5)
 fill('pulseFadeIn',.1);fill('pulseFadeOut',.2)
 assert.match(get('pulseSummary').textContent,/1.1 秒/)
 get('stickerSave').click()
 assert.equal(art()[1].Ease,'blink')
 assert.equal(art()[1].Motion.FadeOut,.2)
 assert.equal(art().length,2)
 get('batch').click()
 assert.deepEqual(art(),code.getState().Clips[1].Segments[0].Stickers)
 get('editStickers').click()
 assert.equal(Number(get('pulseFadeOut').value),.2)
 get('stickerDelete').click();get('stickerSave').click()
 assert.equal(art().length,1)
 assert.equal(code.getState().Clips[1].Segments[0].Stickers.length,2)
 get('editStickers').click()
 const still=dom.querySelector('[data-mode=static]')
 still.click()
 for(const id of ['timingFields','stickerTest','smallField','pulseChart','pulseOptions','blinkFields'])assert.ok(get(id).hidden,id)
 fill('stickerSizeValue',18)
 get('stickerSave').click()
 assert.equal(art()[0].Size,18)
 assert.equal(art()[0].Ease,'static')
 assert.equal(art()[0].X,.6)
 assert.equal(code.getState().Clips[1].Segments[0].Stickers[0].Ease,'heartbeat')
 get('editStickers').click()
 assert.equal(still.getAttribute('aria-pressed'),'true')
 dom.querySelector('[data-mode=heartbeat]').click()
 assert.equal(Number(get('pulseRise').value),.15)
 assert.ok(!get('timingFields').hidden&&!get('pulseChart').hidden)
 get('stickerCancel').click()
 assert.equal(art()[0].Ease,'static')
 get('editStickers').click()
 globalThis.createImageBitmap=async()=>{throw Error('invalid image')}
 await importLogo()
 checkImportState(false)
 assert.ok(!get('stickerError').hidden)
 // A late completion from a cancelled dialog must not re-enable a new import.
 let finishOld,finishNew
 globalThis.createImageBitmap=()=>new Promise(resolve=>{finishOld=resolve})
 const oldLoad=importLogo()
 get('stickerCancel').click()
 get('editStickers').click()
 globalThis.createImageBitmap=()=>new Promise(resolve=>{finishNew=resolve})
 const newLoad=importLogo()
 closed=false
 finishOld(external)
 await oldLoad
 assert.ok(closed)
 checkImportState(true)
 finishNew(createCanvas(48,24))
 await newLoad
 checkImportState(false)
 globalThis.createImageBitmap=async()=>Object.assign(createCanvas(1500,500),{close(){}})
 await importLogo()
 checkImportState(false)
 assert.equal(get('stickerPick').children.length,3)
 still.click()
 get('stickerSave').click()
 assert.ok(!dialog.open)
 assert.equal(art().length,3)
 get('editStickers').click()
 assert.match(get('stickerPick').lastChild.textContent,/logo.png/)
 assert.equal(still.getAttribute('aria-pressed'),'true')
 get('stickerCancel').click()
 console.log('PASS: import success, failure, cancellation, repeat import, save and reopen')
 console.log('PASS: static sticker controls, saved position and switching effects')
 console.log('PASS: drag sticker, resize, cancel, multiple layers, save and batch')
 // Save a complete sticker and a separate effect, then discard the source clip.
 const library=get('stickerLibrary'),rows=()=>get('libraryItems').querySelectorAll('.libraryItem')
 const store=async(name,button)=>{
   await get('saveToLibrary').onclick()
   assert.ok(library.open&&!get('librarySave').hidden)
   get('libraryName').value=name
   await get(button).onclick()
   assert.match(get('libraryStatus').textContent,/已存入贴纸库/)
   get('closeLibrary').click()
 }
 get('editStickers').click()
 await store('透明标识','storeSticker')
 get('stickerDelete').click();get('stickerDelete').click()
 dom.querySelector('[data-mode=heartbeat]').click()
 fill('stickerSizeValue',41);fill('stickerToValue',15)
 await store('星星','storeSticker')
 dom.querySelector('[data-mode=blink]').click()
 fill('pulseVisible',.42);fill('pulseHidden',.32);fill('pulseFadeIn',.15)
 await store('闪一下 <b>','storeEffect')
 get('stickerCancel').click()
 get('clear').click()
 await code.loadFiles([new File(['new'],'next.mp4',{type:'video/mp4'})])
 get('editStickers').click()
 assert.ok(get('saveToLibrary').hidden)
 await get('openLibrary').onclick()
 assert.equal(rows().length,3)
 assert.equal(rows()[0].querySelector('b').textContent,'闪一下 <b>')
 assert.equal(rows()[0].querySelector('img'),null)
 assert.ok(rows()[0].querySelector('button').disabled)
 globalThis.createImageBitmap=async blob=>{
   assert.equal(blob.type,'image/png')
   return require('@napi-rs/canvas').loadImage(Buffer.from(await blob.arrayBuffer()))
 }
 await rows()[1].querySelector('.primary').onclick()
 assert.ok(!library.open)
 assert.equal(get('stickerPick').children.length,1)
 assert.equal(+get('stickerSizeValue').value,41)
 assert.equal(+get('stickerToValue').value,15)
 assert.equal(+get('pulseRise').value,.15)
 get('stickerSave').click()
 const saved=art()[0]
 assert.equal(saved.X,.6)
 assert.equal(saved.Ease,'heartbeat')
 get('editStickers').click()
 get('stickerCenter').click()
 await get('openLibrary').onclick()
 rows()[0].querySelector('button').click()
 assert.equal(+get('pulseVisible').value,.42)
 fill('pulseVisible',.7)
 get('stickerSave').click()
 assert.equal(art()[0].Image,saved.Image)
 assert.equal(art()[0].X,.5)
 assert.equal(art()[0].Ease,'blink')
 assert.equal(art()[0].Motion.Visible,.7)
 get('editStickers').click()
 await get('openLibrary').onclick()
 rows()[0].querySelector('button').click()
 assert.equal(+get('pulseVisible').value,.42)
 await get('openLibrary').onclick()
 await rows()[2].querySelector('.primary').onclick()
 assert.ok(!library.open)
 assert.equal(still.getAttribute('aria-pressed'),'true')
 await get('openLibrary').onclick()
 await rows()[1].querySelector('.remove').onclick()
 assert.equal(rows().length,2)
 get('closeLibrary').click()
 get('stickerSave').click()
 assert.equal(art().length,2)
 assert.equal(art()[0].Image,saved.Image)
 assert.equal(art()[1].Ease,'static')
 // Simulate blocked local storage. Temporary presets must be clearly labelled.
 get('editStickers').click()
 globalThis.indexedDB=undefined
 await get('saveToLibrary').onclick()
 assert.match(get('libraryStorage').textContent,/仅在本页有效/)
 await get('storeEffect').onclick()
 assert.match(get('libraryStatus').textContent,/暂存/)
 get('closeLibrary').click()
 await get('openLibrary').onclick()
 assert.equal(rows().length,1)
 get('closeLibrary').click()
 get('stickerCancel').click()
 console.log('PASS: persistent sticker and effect presets across videos, independent edits, removal and temporary storage')
 get('clear').click()
 assert.ok(!get('empty').hidden)
 console.log('PASS: segment controls, preview sequence, batch, validation and deletion')
}
test().then(()=>process.exit(0),e=>{console.error(e);process.exit(1)})
