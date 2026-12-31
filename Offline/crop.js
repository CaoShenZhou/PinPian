const cropDialog=el('cropDialog'),cropSource=el('cropSource'),cropBox=el('cropBox');
const cropImage=el('cropImage'),cropResult=el('cropResult'),cropSeek=el('cropSeek');
const fullCrop=()=>({Left:0,Top:0,Right:state.Width,Bottom:state.Height});
let cropping=null;

function showClipCrop(part){
  video.classList.toggle('crop',el('fit').value==='cover');
  const r=part.Crop;
  video.style.clipPath=r?'inset('+[r.Top/state.Height,1-r.Right/state.Width,1-r.Bottom/state.Height,r.Left/state.Width].map(v=>100*v+'%').join(' ')+')':''
}
function setCrop(rect){
  const {Left,Top,Right,Bottom}=rect;
  cropping.draft=rect;
  cropBox.style.left=100*Left/state.Width+'%';
  cropBox.style.top=100*Top/state.Height+'%';
  cropBox.style.width=100*(Right-Left)/state.Width+'%';
  cropBox.style.height=100*(Bottom-Top)/state.Height+'%';
  el('cropSize').textContent='保留区域 '+(Right-Left)+' × '+(Bottom-Top);
  drawCropResult()
}
function drawCropResult(){
  const {frame,part,time,draft}=cropping;
  if(!frame)return;
  const ctx=cropResult.getContext('2d');
  paintVideo(ctx,frame,{...draft,Width:state.Width,Height:state.Height});
  if(part.Stickers?.length)paintStickers(ctx,part.Stickers,time,part.Length)
}

// Decode one source still at a time. During scrubbing only the latest pending
// request matters, and a closed dialog must never paint into a new edit.
async function readCropFrame(edit){
  if(edit.reading||!edit.sink)return;
  edit.reading=true;
  try{
    while(cropping===edit){
      const index=Number(cropSeek.value),part=edit.part;
      const at=part.In+(part.Out-part.In)*index/edit.count;
      const wrapped=await edit.sink.getCanvas(Math.max(edit.first,at));
      if(cropping!==edit)return;
      if(index!==Number(cropSeek.value))continue;
      if(!wrapped)throw Error('此处没有可用画面，请移动进度条。');
      edit.at=at;
      edit.frame=wrapped.canvas;
      edit.time=index/FPS;
      cropImage.getContext('2d').drawImage(edit.frame,0,0);
      drawCropResult();
      el('cropStatus').textContent='';
      el('cropSave').disabled=false;
      return
    }
  }catch(e){
    if(cropping===edit)el('cropStatus').textContent='无法读取画面 · '+e.message
  }finally{edit.reading=false}
}
function cropTime(){
  const {part,count}=cropping;
  el('cropTime').textContent=clock(part.In+(part.Out-part.In)*Number(cropSeek.value)/count)
}
cropSeek.oninput=()=>{
  cropTime();
  el('cropStatus').textContent='正在定位…';
  clearTimeout(cropping.timer);
  cropping.timer=setTimeout(readCropFrame,60,cropping)
};
el('editCrop').onclick=async()=>{
  if(controller||cropping||!activePart()||activePart().Error)return;
  pausePreview();
  const c=current(),part=activePart();
  const count=Math.max(1,Math.round((part.Offset+part.Length)*FPS)-Math.round(part.Offset*FPS));
  const edit=cropping={part,count};
  cropImage.getContext('2d').clearRect(0,0,cropImage.width,cropImage.height);
  cropResult.getContext('2d').clearRect(0,0,cropResult.width,cropResult.height);
  el('cropPart').textContent=c.Name+' · 第 '+(c.Active+1)+' 段';
  el('cropRemove').hidden=!part.Crop;
  el('cropSave').disabled=true;
  el('cropStatus').textContent='正在读取画面…';
  cropSeek.max=count-1;
  const at=video.currentTime;
  cropSeek.value=at>=part.In&&at<part.Out?Math.floor((at-part.In)/(part.Out-part.In)*count):0;
  cropTime();
  setCrop(part.Crop||fullCrop());
  cropDialog.showModal();
  try{
    edit.input=mediaInput(records.get(c.ID).file);
    const track=await edit.input.getPrimaryVideoTrack();
    if(cropping!==edit)return;
    edit.first=Math.max(0,await track.getFirstTimestamp());
    if(cropping!==edit)return;
    edit.sink=new M.CanvasSink(track,{width:cropImage.width,height:cropImage.height,fit:el('fit').value==='cover'?'cover':'contain'});
    await readCropFrame(edit)
  }catch(e){
    if(cropping===edit)el('cropStatus').textContent='无法读取视频 · '+e.message
  }
};

function closeCrop(save,Crop){
  const edit=cropping;
  cropping=null;
  clearTimeout(edit.timer);
  edit.input?.dispose();
  cropDialog.close();
  if(save){
    dispatch('crop',state.Selected,{Crop});
    update();
    if(edit.frame&&video.readyState>=1)video.currentTime=edit.at
  }
}

el('cropSave').onclick=()=>{
  const r=cropping.draft;
  closeCrop(true,r.Left===0&&r.Top===0&&r.Right===state.Width&&r.Bottom===state.Height?null:r)
};
el('cropRemove').onclick=()=>closeCrop(true,null);
el('cropCancel').onclick=()=>closeCrop(false);
cropDialog.oncancel=e=>{e.preventDefault();closeCrop(false)};
el('cropReset').onclick=()=>setCrop(fullCrop());

function adjustCrop(rect,handle,dx,dy){
  const {Left,Top,Right,Bottom}=rect;
  const limit=(n,low,high)=>Math.min(high,Math.max(low,Math.round(n)));
  if(!handle){
    dx=limit(dx,-Left,state.Width-Right);dy=limit(dy,-Top,state.Height-Bottom);
    return {Left:Left+dx,Right:Right+dx,Top:Top+dy,Bottom:Bottom+dy}
  }
  // Each edge moves independently. The opposite edge stays in place.
  return {
    Left:handle.includes('w')?limit(Left+dx,0,Right-1):Left,
    Right:handle.includes('e')?limit(Right+dx,Left+1,state.Width):Right,
    Top:handle.includes('n')?limit(Top+dy,0,Bottom-1):Top,
    Bottom:handle.includes('s')?limit(Bottom+dy,Top+1,state.Height):Bottom
  }
}
cropBox.onpointerdown=e=>{
  if(e.button!==0||cropping.drag)return;
  e.preventDefault();cropBox.focus({preventScroll:true});
  cropBox.setPointerCapture(e.pointerId);
  cropping.drag={id:e.pointerId,x:e.clientX,y:e.clientY,bounds:cropSource.getBoundingClientRect(),
    handle:e.target.dataset.edge,rect:cropping.draft}
};
cropBox.onpointermove=e=>{
  const drag=cropping?.drag;
  if(!drag||drag.id!==e.pointerId)return;
  setCrop(adjustCrop(drag.rect,drag.handle,(e.clientX-drag.x)*state.Width/drag.bounds.width,
    (e.clientY-drag.y)*state.Height/drag.bounds.height))
};
cropBox.onlostpointercapture=()=>{if(cropping)cropping.drag=null};
cropBox.onkeydown=e=>{
  const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
  if(!delta)return;
  e.preventDefault();
  const step=e.shiftKey?10:1;
  setCrop(adjustCrop(cropping.draft,null,delta[0]*step,delta[1]*step))
};
