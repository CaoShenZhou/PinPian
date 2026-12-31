let studio=null,stickerKey=0;
const motionDefaults={Visible:.6,Hidden:.4,FadeIn:0,FadeOut:0,Rise:.1,Fall:.2,Gap:.06,Rest:.34,Double:true,Cycles:0};
const motionKeys=['Visible','Hidden','FadeIn','FadeOut','Rise','Fall','Gap','Rest','Cycles'];
function drawMotion(s){
  const p=s.Motion,period=animationPeriod(s),elapsed=studio.time-s.Delay,blink=s.Ease==='blink';
  const ctx=el('pulseCurve').getContext('2d'),{width:w,height:h}=ctx.canvas;
  ctx.clearRect(0,0,w,h);
  const y=t=>h-10-(h-20)*animationLevel(s,t);
  ctx.beginPath();ctx.moveTo(0,h-10);
  for(let x=0;x<=w;x+=2)ctx.lineTo(x,y(Math.min(period-1e-8,x/w*period)));
  ctx.lineWidth=4;ctx.strokeStyle=blink?'#77e6c2':'#ff98b0';ctx.stroke();
  ctx.lineTo(w,h);ctx.lineTo(0,h);ctx.fillStyle=blink?'#77e6c21a':'#ff98b01a';ctx.fill();
  const phase=animationPhase(s,elapsed);
  if(phase>=0){
    const x=phase/period*w;
    ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);
    ctx.strokeStyle='#f5c9d6';ctx.lineWidth=2;ctx.stroke();
    ctx.beginPath();ctx.arc(x,y(phase),7,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill()
  }
  el('pulseReadout').style.color=blink?'var(--mint)':'#ffacc1';
  el('pulseReadout').textContent=blink?'不透明度 '+Math.round(animationLevel(s,elapsed)*100)+'%':
    '当前尺寸 '+Math.round(stickerPercent(s,studio.time,studio.length))+'%';
  el('pulseSummary').textContent='每轮 '+fixed(period)+' 秒 · '+(p.Cycles?p.Cycles+' 轮':'循环至片尾')
}
function editBounds(s){
  const actual=stickerBox(s,studio.time,studio.length,layer.width,layer.height);
  // Keep a draggable guide even at the invisible minimum of a pulse.
  if(actual.w>=1||s.Ease!=='heartbeat')return actual;
  return stickerBox(s,studio.time,studio.length,layer.width,layer.height,s.Size)
}
const stickerDialog=el('stickerDialog'),layer=el('stickerLayer');
const selectedSticker=()=>studio?.draft[studio.index];
function releaseUnusedStickers(){
  const keep=new Set((template||[]).map(s=>s.Image));
  if(pipeline)for(const c of sourceTimeline.Clips)for(const p of c.Segments)for(const s of p.Stickers||[])keep.add(s.Image);
  for(const c of state.Clips)for(const p of c.Segments)for(const s of p.Stickers||[])keep.add(s.Image);
  for(const [id,asset] of stickerAssets){
    if(!keep.has(id)){asset.bitmap.close?.();stickerAssets.delete(id)}
  }
}
function showClipStickers(){
  const canvas=el('clipStickers'),p=activePart();
  canvas.hidden=!p?.Stickers?.length||!!p.Error;
  if(canvas.hidden)return;
  const ctx=canvas.getContext('2d');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  paintStickers(ctx,p.Stickers,Math.max(0,(video.currentTime-p.In)/p.Speed),p.Length)
}
function drawDraft(){
  const ctx=layer.getContext('2d'),s=selectedSticker();
  ctx.clearRect(0,0,layer.width,layer.height);
  paintStickers(ctx,studio.draft,studio.time,studio.length);
  if(s&&s.Ease!=='static')drawMotion(s);
  if(!s||studio.player.playing)return;
  const {x,y,w,h}=editBounds(s);
  if(w<1||h<1)return;
  ctx.save();ctx.strokeStyle='#77e6c2';ctx.lineWidth=4;ctx.setLineDash([12,7]);
  ctx.strokeRect(x,y,w,h);ctx.restore()
}
function stickerProgress(frame,playing,message){
  studio.time=frame/FPS;
  el('stickerTime').textContent=clock(studio.time)+' / '+clock(studio.length);
  el('stickerPlay').textContent=playing?'暂停':frame>=studio.player.end?'重播':'播放';
  el('stickerSeek').value=Math.min(frame,studio.player.end-1);
  el('stickerStatus').textContent=message;
  drawDraft()
}
function seekSticker(frame,play=false){
  clearTimeout(studio.timer);
  studio.player.seek(frame,play)
}
function pauseSticker(){
  if(studio.player.playing)studio.player.pause()
}
function closeStudio(save){
  cancelStickerUrl();
  const draft=studio.draft;
  clearTimeout(studio.timer);
  studio.player.close();studio=null;
  stickerDialog.close();
  el('stickerFrame').getContext('2d').clearRect(0,0,el('stickerFrame').width,el('stickerFrame').height);
  if(save){dispatch('stickers',state.Selected,{Stickers:draft});buildParts()}
  releaseUnusedStickers()
}
el('editStickers').onclick=()=>{
  if(!activePart()||el('editStickers').disabled||controller||studio)return;
  pausePreview();
  const c=current(),p=activePart(),draft=(p.Stickers||[]).map(s=>({...s,Motion:{...motionDefaults,...s.Motion}}));
  // Preview the source without baked-in layers so edits are visible immediately.
  const cuts=previewCuts({Clips:[{...c,Segments:[{...p,Offset:0,Stickers:[]}]}]});
  try{
    const fit=el('fit').value==='cover'?'cover':'contain';
    const player=new CutPreview(cuts,records,fit,new AudioContext(),el('stickerFrame').getContext('2d'),stickerProgress);
    studio={player,draft,index:draft.length-1,length:p.Length,time:0};
    el('stickerSeek').max=player.end-1;
    el('stickerPart').textContent=c.Name+' · 第 '+(c.Active+1)+' 段 · '+p.Speed+'×';
    el('stickerError').hidden=true;
    setStickerImporting(null);
    stickerDialog.showModal();refreshStickers();seekSticker(0)
  }catch(e){
    if(studio)closeStudio(false);
    notify('无法打开贴纸编辑器',e.message)
  }
};
el('layerOpacity').oninput=e=>{
  const s=selectedSticker();if(!s||!pipeline)return;
  s.Opacity=Number(e.target.value);
  el('opacityValue').textContent=s.Opacity;
  drawDraft()
};
el('pinTopRight').onclick=()=>{
  const s=selectedSticker();if(!s)return;
  pauseSticker();constrainSticker(s,1,0);drawDraft()
};
el('stickerCancel').onclick=()=>closeStudio(false);
el('stickerSave').onclick=()=>closeStudio(true);
stickerDialog.oncancel=e=>{
  e.preventDefault();
  if(urlPanel.hidden)closeStudio(false);else cancelStickerUrl()
};
el('stickerPlay').onclick=()=>{
  const p=studio.player;
  if(p.playing)pauseSticker();else seekSticker(p.frame===p.end?0:p.frame,true)
};
el('stickerRewind').onclick=()=>seekSticker(0);
el('stickerTest').onclick=()=>{
  const start=Math.min(selectedSticker().Delay,Math.max(0,studio.length-2/FPS));
  seekSticker(Math.max(0,Math.floor((start-.3)*FPS)),true)
};
el('stickerSeek').oninput=e=>{
  const frame=Number(e.target.value);
  clearTimeout(studio.timer);studio.player.stop();studio.player.frame=frame;
  stickerProgress(frame,false,'定位中…');
  studio.timer=setTimeout(()=>seekSticker(frame),65)
};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&studio)pauseSticker()});

function constrainSticker(s,x,y){
  const {w,h}=stickerBox(s,0,studio.length,layer.width,layer.height,s.Size);
  const left=w/(layer.width*2),top=h/(layer.height*2);
  s.X=Math.max(left,Math.min(1-left,x));s.Y=Math.max(top,Math.min(1-top,y))
}
function refreshStickers(){
  const pick=el('stickerPick'),s=selectedSticker();
  pick.replaceChildren();
  studio.draft.forEach((item,i)=>{
    const opt=tag('option','',(i+1)+' · '+stickerAssets.get(item.Image).name);
    opt.value=i;pick.append(opt);opt.selected=i===studio.index
  });
  el('stickerControls').hidden=el('saveToLibrary').hidden=!s;
  el('opacityField').hidden=!pipeline;
  if(s){
    el('layerOpacity').value=el('opacityValue').textContent=s.Opacity??100;
    for(const key of motionKeys)el('pulse'+key).value=s.Motion[key];
    el('stickerRaise').disabled=studio.index===studio.draft.length-1;
    for(const key of ['Size','To','Delay'])el('sticker'+key).value=s[key];
    el('stickerDelay').max=600;
    refreshSizing()
  }else drawDraft()
}
function refreshSizing(editing=null){
  const s=selectedSticker(),pulse=s.Ease==='heartbeat',still=s.Ease==='static';
  for(const button of document.querySelectorAll('[data-mode]'))button.setAttribute('aria-pressed',String(button.dataset.mode===s.Ease));
  for(const button of document.querySelectorAll('[data-double]'))button.setAttribute('aria-pressed',String((button.dataset.double==='yes')===s.Motion.Double));
  el('pulseOptions').hidden=el('smallField').hidden=!pulse;
  el('blinkFields').hidden=s.Ease!=='blink';
  el('timingFields').hidden=el('pulseChart').hidden=el('stickerTest').hidden=still;
  el('gapField').hidden=!s.Motion.Double;
  el('stickerTest').textContent=pulse?'▶ 试播心跳':'▶ 试播显隐';
  el('sizeLabel').textContent=pulse?'最大尺寸':'贴纸尺寸';
  el('stickerHint').textContent=still?'整段持续显示。拖动贴纸调整位置，用滑杆或输入百分比调整大小。':pulse?'0 轮表示循环至片尾。开始前和每轮停顿时保持最小尺寸。':
    '0 轮表示循环至片尾。淡入、淡出均设为 0 秒可直接切换。开始前和结束后隐藏。';
  const warning=el('pulseWarning'),remain=studio.length-s.Delay;
  warning.textContent=still?'':remain<=0?'开始时间已超出片尾，请提前开始。':
    pulse&&remain<s.Motion.Rise?'本段过短，贴纸来不及放大到最大尺寸。':
    remain+1e-8<animationPeriod(s)*(s.Motion.Cycles||1)?'片段结束时会截断当前动画。':'';
  warning.hidden=!warning.textContent;
  if(pulse){
    el('stickerTo').max=el('stickerToValue').max=s.Size-1;
    s.To=Math.min(s.Size-1,s.To)
  }
  for(const key of ['Size','To']){
    el('sticker'+key).value=s[key];
    const numeric=el('sticker'+key+'Value');
    if(numeric!==editing)numeric.value=s[key]
  }
  constrainSticker(s,s.X,s.Y);
  drawDraft()
}
function addSticker(bitmap,name,template){
  const id=++stickerKey;
  stickerAssets.set(id,{bitmap,name});
  const shift=(studio.draft.length%4)*.07;
  const s=template?{...template,Image:id}:{Image:id,X:.5+shift,Y:.5+shift,Size:38,To:24,Delay:0,Ease:'heartbeat',Motion:{...motionDefaults}};
  if(pipeline&&!template){
    s.Ease='static';s.Size=22;
    if(!studio.draft.length){s.X=1;s.Y=0}
  }
  constrainSticker(s,s.X,s.Y);
  studio.draft.push(s);studio.index=studio.draft.length-1;
  el('stickerError').hidden=true;
  refreshStickers();
  if(template&&s.Ease!=='static')showSize('Size');else seekSticker(0)
}
const stickerUrl=el('stickerUrl'),urlPanel=el('stickerUrlPanel');
function showStickerUrl(open){
  urlPanel.hidden=!open;
  el('openStickerUrl').setAttribute('aria-expanded',String(open));
  el('stickerSourceHint').hidden=open;
  el('stickerError').hidden=true;
  if(open){pauseSticker();stickerUrl.focus()}
  else stickerUrl.value=''
}
function cancelStickerUrl(){
  if(studio?.download){
    studio.download.abort();
    studio.download=null;
    setStickerImporting(null)
  }
  showStickerUrl(false)
}
el('openStickerUrl').onclick=()=>showStickerUrl(urlPanel.hidden);
el('cancelStickerUrl').onclick=cancelStickerUrl;
stickerUrl.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Enter'){e.preventDefault();el('loadStickerUrl').click()}
};
el('importSticker').onclick=()=>{pauseSticker();showStickerUrl(false);el('stickerFile').click()};
function setStickerImporting(source){
  const busy=!!source;
  el('stickerSave').disabled=el('importSticker').disabled=el('pasteSticker').disabled=busy;
  el('pasteSticker').textContent=source==='clipboard'?'正在读取…':'从剪贴板导入';
  el('openLibrary').disabled=el('saveToLibrary').disabled=busy;
  el('openStickerUrl').disabled=stickerUrl.disabled=el('loadStickerUrl').disabled=busy;
  el('importSticker').textContent=source==='file'?'读取图片中…':'＋ 导入图片';
  el('loadStickerUrl').textContent=source==='url'?'导入中…':'导入'
}
function stickerImportError(message){
  el('stickerError').textContent=message;
  el('stickerError').hidden=false
}
async function decodeSticker(blob,name,owner,signal){
  const bitmap=await createImageBitmap(blob);
  if(studio!==owner||signal?.aborted){bitmap.close();return}
  // Keep a single static frame and cap texture size for large phone photos.
  const scale=Math.min(1,1440/bitmap.width,2560/bitmap.height);
  if(scale===1){addSticker(bitmap,name);return}
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  try{canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height)}
  finally{bitmap.close()}
  addSticker(canvas,name)
}
el('stickerFile').onchange=e=>{
  const file=e.target.files[0];e.target.value='';
  return importStickerFile(file)
};
const stickerFormats=['image/png','image/jpeg','image/webp'];
function stickerLink(text){
  try{
    const url=new URL(text.trim());
    if(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password)return url
  }catch{}
}
function previewClipboardLink(text){
  // Pasting text alone must never send a network request.
  if(!stickerLink(text))return false;
  showStickerUrl(true);
  stickerUrl.value=text.trim();
  return true
}
function pasteSticker(e){
  if(!studio||!stickerDialog.open||el('stickerLibrary').open||el('pasteSticker').disabled)return;
  const data=e.clipboardData;
  if(!data)return;
  const images=Array.from(data.files||[]).filter(f=>f.type.startsWith('image/'));
  if(!images.length){
    const item=Array.from(data.items||[]).find(i=>i.kind==='file'&&i.type.startsWith('image/'));
    const file=item?.getAsFile();
    if(file)images.push(file)
  }
  if(images.length){
    e.preventDefault();
    return importStickerFile(images.find(f=>stickerFormats.includes(f.type))||images[0])
  }
  // Let inputs handle normal text, including a URL pasted into the address field.
  if(e.target.isContentEditable||['INPUT','TEXTAREA'].includes(e.target.tagName))return;
  if(previewClipboardLink(data.getData('text/plain')))e.preventDefault()
}
document.addEventListener('paste',pasteSticker);

async function readStickerClipboard(){
  const items=await navigator.clipboard.read();
  for(const item of items){
    const type=item.types.find(t=>stickerFormats.includes(t));
    if(type)return item.getType(type)
  }
  const text=items.find(item=>item.types.includes('text/plain'));
  return text?(await text.getType('text/plain')).text():''
}
el('pasteSticker').onclick=async()=>{
  const owner=studio;
  if(!owner||el('pasteSticker').disabled)return;
  pauseSticker();
  el('stickerError').hidden=true;
  setStickerImporting('clipboard');
  let content;
  try{
    content=await readStickerClipboard()
  }catch{
    if(studio===owner)stickerImportError('浏览器无法读取剪贴板，请在编辑贴纸窗口按 ⌘V 或 Ctrl+V 粘贴。');
    return
  }finally{
    if(studio===owner)setStickerImporting(null)
  }
  if(studio!==owner)return;
  if(typeof content!=='string')return importStickerFile(content);
  if(!previewClipboardLink(content))stickerImportError('剪贴板里没有可用的图片。请先复制 PNG、JPG、WebP 图片、截图或图片网址。')
};
async function importStickerFile(file){
  const owner=studio;
  if(!file||!owner||el('importSticker').disabled)return;
  pauseSticker();showStickerUrl(false);
  setStickerImporting('file');
  try{
    if(!stickerFormats.includes(file.type))throw Error('格式不支持');
    await decodeSticker(file,file.name||'粘贴的图片',owner)
  }catch{
    if(studio===owner)stickerImportError('图片无法读取，请选择 PNG、JPG 或 WebP 图片。')
  }finally{
    if(studio===owner)setStickerImporting(null)
  }
}
async function downloadSticker(url,signal){
  const response=await fetch(url,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal});
  if(!response.ok)throw Error('图片下载失败（HTTP '+response.status+'），请检查链接是否有效。');
  const limit=20_000_000,tooLarge='图片超过 20 MB，请换一张更小的图片。';
  if(Number(response.headers.get('content-length'))>limit)throw Error(tooLarge);
  if(!response.body)throw Error('网址没有返回图片。');
  const reader=response.body.getReader(),chunks=[];
  let size=0;
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>limit)throw Error(tooLarge);
    chunks.push(value)
  }
  // Image CDNs often use extensionless URLs or generic content types.
  const blob=new Blob(chunks);
  const head=String.fromCharCode(...new Uint8Array(await blob.slice(0,12).arrayBuffer()));
  const type=head.startsWith('\x89PNG\r\n\x1a\n')?'image/png':
    head.startsWith('\xff\xd8\xff')?'image/jpeg':
    head.startsWith('RIFF')&&head.slice(8)==='WEBP'?'image/webp':null;
  if(!type)throw Error('请粘贴 PNG、JPG 或 WebP 图片直链，网页链接无法直接导入。');
  return blob.slice(0,size,type)
}
el('loadStickerUrl').onclick=async()=>{
  const owner=studio;
  if(!owner||el('loadStickerUrl').disabled)return;
  const url=stickerLink(stickerUrl.value);
  if(!url){
    stickerImportError('请输入以 https:// 或 http:// 开头的图片直链，请勿包含账号或密码。');
    return
  }
  let name=url.pathname.split('/').pop();
  try{name=decodeURIComponent(name)}catch{}
  const request=new AbortController();
  owner.download=request;
  const timeout=setTimeout(()=>request.abort(),20000);
  el('stickerError').hidden=true;
  setStickerImporting('url');
  try{
    const blob=await downloadSticker(url,request.signal);
    clearTimeout(timeout);
    if(owner.download!==request)return;
    try{await decodeSticker(blob,name||'网络贴纸',owner,request.signal)}
    catch{throw Error('图片损坏或无法解码，请更换图片。')}
    if(owner.download===request)showStickerUrl(false)
  }catch(error){
    if(owner.download!==request)return;
    stickerImportError(request.signal.aborted?'下载超时，请稍后重试。':
      error instanceof TypeError?'无法下载，请检查网络。若网站限制跨域读取，请复制图片本身，再点「从剪贴板导入」。':error.message)
  }finally{
    clearTimeout(timeout);
    request.abort();
    if(owner.download===request){owner.download=null;setStickerImporting(null)}
  }
};
for(const button of document.querySelectorAll('[data-shape]'))button.onclick=()=>{
  const canvas=document.createElement('canvas');canvas.width=canvas.height=720;
  const ctx=canvas.getContext('2d'),shape=button.dataset.shape;
  const [name,color,path]={
    star:['星星','#ffbf32','M50 5L63 35L96 38L71 60L78 93L50 76L22 93L29 60L4 38L37 35Z'],
    heart:['爱心','#ff4e72','M50 91C36 81 5 58 5 33C5 7 35 0 50 22C65 0 95 7 95 33C95 58 64 81 50 91Z'],
    arrow:['箭头','#ff623c','M8 77L56 29H27V7H93V73H71V44L23 92Z']
  }[shape];
  ctx.scale(7.2,7.2);ctx.lineJoin='round';ctx.strokeStyle='white';ctx.lineWidth=6;ctx.fillStyle=color;
  const outline=new Path2D(path);ctx.stroke(outline);ctx.fill(outline);
  addSticker(canvas,name)
};
el('stickerPick').onchange=e=>{pauseSticker();studio.index=Number(e.target.value);refreshStickers()};
el('stickerDelete').onclick=()=>{
  pauseSticker();studio.draft.splice(studio.index,1);
  studio.index=Math.min(studio.index,studio.draft.length-1);refreshStickers()
};
el('stickerRaise').onclick=()=>{
  pauseSticker();studio.draft.push(studio.draft.splice(studio.index,1)[0]);
  studio.index=studio.draft.length-1;refreshStickers()
};
el('stickerCenter').onclick=()=>{
  pauseSticker();constrainSticker(selectedSticker(),.5,.5);drawDraft()
};
for(const button of document.querySelectorAll('[data-mode]'))button.onclick=()=>{
  const s=selectedSticker(),mode=button.dataset.mode;
  if(mode===s.Ease)return;
  pauseSticker();
  s.Ease=mode;
  refreshSizing();showSize('Size')
};
for(const button of document.querySelectorAll('[data-double]'))button.onclick=()=>{
  selectedSticker().Motion.Double=button.dataset.double==='yes';
  refreshSizing()
};
function showSize(key){
  const s=selectedSticker();
  if(s.Ease==='static')return;
  const pulse=s.Ease==='heartbeat';
  const at=key==='To'?0:s.Delay+(pulse?s.Motion.Rise:s.Motion.FadeIn);
  seekSticker(Math.min(studio.player.end-1,Math.round(at*FPS)))
}
for(const key of ['Size','To']){
  const slider=el('sticker'+key);
  slider.oninput=()=>{selectedSticker()[key]=Number(slider.value);refreshSizing()};
  slider.onpointerdown=()=>showSize(key);
  slider.onkeydown=()=>showSize(key)
}
function bindNumber(id,key,isMotion=false){
  const input=el(id);
  const updateValue=commit=>{
    const s=selectedSticker(),settings=isMotion?s.Motion:s;
    const min=Number(input.getAttribute('min')),max=Number(input.max||input.getAttribute('max')||600);
    let value=input.value===''?NaN:Number(input.value);
    if(!commit&&(!Number.isFinite(value)||value<min||value>max))return;
    // Typing the first digit of a larger maximum must not change the minimum.
    if(!commit&&key==='Size'&&s.Ease==='heartbeat'&&value<=s.To)return;
    if(!Number.isFinite(value))value=settings[key];
    if(['Size','To','Cycles'].includes(key))value=Math.round(value);
    settings[key]=Math.max(min,Math.min(max,value));
    if(commit)input.value=settings[key];
    refreshSizing(commit?null:input)
  };
  input.oninput=()=>updateValue(false);
  input.onchange=()=>updateValue(true);
  if(key==='Size'||key==='To')input.onfocus=()=>showSize(key)
}
for(const key of ['Size','To'])bindNumber('sticker'+key+'Value',key);
bindNumber('stickerDelay','Delay');
for(const key of motionKeys)bindNumber('pulse'+key,key,true);
function layerPoint(e){
  const r=layer.getBoundingClientRect();
  return {x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height}
}
layer.onpointerdown=e=>{
  if(e.button!==0||studio.drag)return;
  pauseSticker();
  const point=layerPoint(e);
  for(let i=studio.draft.length-1;i>=0;i--){
    const s=studio.draft[i],r=editBounds(s);
    if(!r.w||point.x*layer.width<r.x||point.x*layer.width>r.x+r.w||point.y*layer.height<r.y||point.y*layer.height>r.y+r.h)continue;
    studio.index=i;studio.drag={id:e.pointerId,dx:s.X-point.x,dy:s.Y-point.y};
    layer.focus({preventScroll:true});layer.setPointerCapture(e.pointerId);refreshStickers();break
  }
};
layer.onpointermove=e=>{
  const drag=studio?.drag;
  if(!drag||e.pointerId!==drag.id)return;
  const point=layerPoint(e);
  constrainSticker(selectedSticker(),point.x+drag.dx,point.y+drag.dy);
  drawDraft()
};
layer.onlostpointercapture=()=>{if(studio)studio.drag=null};
layer.onkeydown=e=>{
  const s=selectedSticker(),delta={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
  if(!s||!delta)return;
  e.preventDefault();pauseSticker();
  const step=e.shiftKey?10:1;
  constrainSticker(s,s.X+delta[0]*step/layer.width,s.Y+delta[1]*step/layer.height);drawDraft()
};
