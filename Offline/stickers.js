let studio=null,stickerKey=0;
const stickerDialog=el('stickerDialog'),layer=el('stickerLayer');
const selectedSticker=()=>studio?.draft[studio.index];
function releaseUnusedStickers(){
  const keep=new Set();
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
  if(!s||studio.player.playing)return;
  const {x,y,w,h}=stickerBox(s,studio.time,studio.length,layer.width,layer.height);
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
  const draft=studio.draft;
  clearTimeout(studio.timer);
  studio.player.close();studio=null;
  stickerDialog.close();
  el('stickerFrame').getContext('2d').clearRect(0,0,360,640);
  if(save){dispatch('stickers',state.Selected,{Stickers:draft});buildParts()}
  releaseUnusedStickers()
}
el('editStickers').onclick=()=>{
  if(!activePart()||el('editStickers').disabled||controller||studio)return;
  pausePreview();
  const c=current(),p=activePart(),draft=(p.Stickers||[]).map(s=>({...s}));
  // Preview the source without baked-in layers so edits are visible immediately.
  const cuts=previewCuts({Clips:[{...c,Segments:[{...p,Offset:0,Stickers:[]}]}]});
  try{
    const fit=el('fit').value==='cover'?'cover':'contain';
    const player=new CutPreview(cuts,records,fit,new AudioContext(),el('stickerFrame').getContext('2d'),stickerProgress);
    studio={player,draft,index:draft.length-1,length:p.Length,time:0};
    el('stickerSeek').max=player.end-1;
    el('stickerPart').textContent=c.Name+' · 第 '+(c.Active+1)+' 段 · '+p.Speed+'×';
    el('stickerError').hidden=true;
    el('stickerSave').disabled=el('importSticker').disabled=false;
    stickerDialog.showModal();refreshStickers();seekSticker(0)
  }catch(e){
    if(studio)closeStudio(false);
    notify('无法打开贴纸编辑器',e.message)
  }
};
el('stickerCancel').onclick=()=>closeStudio(false);
el('stickerSave').onclick=()=>closeStudio(true);
stickerDialog.oncancel=e=>{e.preventDefault();closeStudio(false)};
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
  const {w,h}=stickerBox(s,0,studio.length,720,1280);
  const left=w/1440,top=h/2560;
  s.X=Math.max(left,Math.min(1-left,x));s.Y=Math.max(top,Math.min(1-top,y))
}
function refreshStickers(){
  const pick=el('stickerPick'),s=selectedSticker();
  pick.replaceChildren();
  studio.draft.forEach((item,i)=>{
    const opt=tag('option','',(i+1)+' · '+stickerAssets.get(item.Image).name);
    opt.value=i;pick.append(opt);opt.selected=i===studio.index
  });
  el('stickerControls').hidden=!s;
  if(s){
    for(const option of el('stickerEase').options)option.selected=option.value===s.Ease;
    el('stickerRaise').disabled=studio.index===studio.draft.length-1;
    for(const key of ['Size','To','Delay','Duration'])el('sticker'+key).value=s[key];
    el('stickerDelay').max=Math.max(0,Math.floor((Math.round(studio.length*FPS)-2)*100/FPS)/100);
    refreshSizing()
  }else drawDraft()
}
function refreshSizing(){
  const s=selectedSticker();
  el('stickerTest').hidden=el('shrinkOptions').hidden=s.Ease==='static';
  el('stickerTo').max=s.Size;
  el('stickerTo').value=s.To;
  el('stickerSizeValue').textContent=s.Size+'%';
  el('stickerToValue').textContent=s.To+'%';
  constrainSticker(s,s.X,s.Y);
  drawDraft()
}
function addSticker(bitmap,name){
  const id=++stickerKey;
  stickerAssets.set(id,{bitmap,name});
  const shift=(studio.draft.length%4)*.07;
  const s={Image:id,X:.5+shift,Y:.5+shift,Size:38,To:16,Delay:0,Duration:Math.min(1,Math.floor(studio.length*100)/100),Ease:'out'};
  constrainSticker(s,s.X,s.Y);
  studio.draft.push(s);studio.index=studio.draft.length-1;
  el('stickerError').hidden=true;
  refreshStickers();seekSticker(0)
}
el('importSticker').onclick=()=>{pauseSticker();el('stickerFile').click()};
el('stickerFile').onchange=async e=>{
  const file=e.target.files[0],owner=studio;e.target.value='';
  if(!file||!owner)return;
  el('stickerSave').disabled=el('importSticker').disabled=true;
  try{
    if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('格式不支持');
    const bitmap=await createImageBitmap(file);
    if(studio!==owner){bitmap.close();return}
    // Keep a single static frame and cap texture size for large phone photos.
    const scale=Math.min(1,1440/bitmap.width,2560/bitmap.height);
    if(scale===1)addSticker(bitmap,file.name);
    else{
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      bitmap.close();addSticker(canvas,file.name)
    }
  }catch{
    if(studio===owner){
      el('stickerError').textContent='图片无法读取，请选择 PNG、JPG 或 WebP 图片。';
      el('stickerError').hidden=false
    }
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
for(const key of ['Size','To','Ease','Delay','Duration']){
  const input=el('sticker'+key);
  const change=()=>{
    const s=selectedSticker();
    pauseSticker();
    if(key==='Ease')s.Ease=input.value;
    else if(key==='Delay'||key==='Duration'){
      const max=key==='Delay'?Number(input.max):studio.length;
      const value=input.value===''?s[key]:Number(input.value);
      input.value=s[key]=Math.min(max,Math.max(Number(input.getAttribute('min')),value))
    }else s[key]=Number(input.value);
    s.To=Math.min(s.Size,s.To);
    refreshSizing()
  };
  if(key==='Size'||key==='To'){
    input.oninput=change;
    input.onpointerdown=()=>{
      const s=selectedSticker();
      const endFrame=Math.min(studio.player.end-1,Math.ceil((s.Delay+s.Duration)*FPS));
      seekSticker(key==='Size'?0:endFrame)
    }
  }
  else input.onchange=change
}
function layerPoint(e){
  const r=layer.getBoundingClientRect();
  return {x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height}
}
layer.onpointerdown=e=>{
  if(e.button!==0||studio.drag)return;
  pauseSticker();
  const point=layerPoint(e);
  for(let i=studio.draft.length-1;i>=0;i--){
    const s=studio.draft[i],r=stickerBox(s,studio.time,studio.length,720,1280);
    if(!r.w||point.x*720<r.x||point.x*720>r.x+r.w||point.y*1280<r.y||point.y*1280>r.y+r.h)continue;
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
  constrainSticker(s,s.X+delta[0]*step/720,s.Y+delta[1]*step/1280);drawDraft()
};
