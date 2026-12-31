const $=s=>document.querySelector(s), el=id=>document.getElementById(id);
const records=new Map(), video=el('video'), box=el('box');
let state,uid=0,controller,videoUrl,saveUrl,playingId=0;
const fixed=n=>String(Math.round(n*1000)/1000);
const current=()=>state.Clips.find(c=>c.ID===state.Selected);
const activePart=()=>{const c=current();return c?.Segments[c.Active]};
function clock(n){
  const cs=Math.max(0,Math.round(n*100)),pad=v=>String(v).padStart(2,'0');
  return (cs>=360000?Math.floor(cs/360000)+':':'')+pad(Math.floor(cs/6000)%60)+':'+pad(Math.floor(cs/100)%60)+'.'+pad(cs%100);
}
function notify(title,msg='',busy=false) {
  el('title').textContent=title;el('msg').textContent=msg;
  el('progress').hidden=!busy;el('progress').removeAttribute('value');
  el('close').textContent=busy?'取消':'关闭';el('close').disabled=false;
  el('save').hidden=true;
  if(!box.open)box.showModal();
}
function stop(){
  if(controller){controller.abort();el('close').disabled=true;el('msg').textContent='正在取消…'}
  else box.close()
}
box.oncancel=e=>{e.preventDefault();stop()};
el('close').onclick=stop;
box.onclose=()=>{
  if(box.open)return;
  if(saveUrl){URL.revokeObjectURL(saveUrl);saveUrl=null}
  for(const link of el('outputs').querySelectorAll('a'))URL.revokeObjectURL(link.href);
  el('outputs').replaceChildren()
};
function showOutputs({file,outputs,errors}){
  const count=outputs.length,multiple=count>1;
  notify('已导出 '+count+' / '+state.Clips.length+' 个独立 MP4',[
    aspect+'　'+state.Width+' × '+state.Height,
    ...(multiple?[]:[outputs[0].name]),
    ...errors.map(msg=>'未导出　'+msg)
  ].join('\n'));
  if(multiple)for(const item of outputs){
    const link=tag('a','outputFile'),info=tag('span','info');
    link.download=item.name;
    link.href=URL.createObjectURL(item.file);
    link.title=item.name;
    info.append(tag('b','name',item.name),tag('small','',clock(item.duration)+' · '+(item.file.size/1e6).toFixed(2)+' MB'));
    link.append(info,tag('span','','保存 MP4'));
    el('outputs').append(link)
  }
  saveUrl=URL.createObjectURL(file);
  Object.assign(el('save'),{href:saveUrl,download:multiple?'拼片-批量导出.zip':outputs[0].name,
    textContent:multiple?'全部保存为 ZIP':'保存 MP4',hidden:false})
}
el('helpBtn').onclick=()=>{pausePreview();el('help').showModal()};
el('ok').onclick=()=>el('help').close();
async function* entries(entry){
  if(!entry || entry.name.startsWith('.'))return;
  if(entry.isFile){yield {file:await new Promise((ok,no)=>entry.file(ok,no)),path:entry.fullPath};return}
  const reader=entry.createReader();
  while(true){
    const rows=await new Promise((ok,no)=>reader.readEntries(ok,no));
    if(!rows.length)return;
    for(const row of rows)yield* entries(row)
  }
}
async function loadFiles(files,roots=[]){
  if(!state||controller)return;
  pausePreview();controller=new AbortController();
  const signal=controller.signal;
  notify('正在查找视频','包括子文件夹',true);
  try{
    checkBrowser();
    const all=files.map(file=>({file,path:file.webkitRelativePath||file.name}));
    for(const root of roots)for await(const entry of entries(root)){assertActive(signal);all.push(entry)}
    const known=new Set([...records.values()].map(r=>r.key));
    const list=all.filter(({file:f,path})=>!/(^|\/)\./.test(path)&&
      (f.type.startsWith('video/')||/\.(mp4|m4v|mov|mkv|avi|3gp|webm|mts|m2ts|wmv|mpg|mpeg|flv)$/i.test(f.name)));
    if(!list.length)throw Error('没有找到视频。请拖入文件夹或使用「选择视频」。');
    const cmp=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
    list.sort((a,b)=>cmp.compare(a.file.name,b.file.name)||cmp.compare(a.path,b.path));
    const pending=[],errors=[];
    let duplicates=0;
    for(let i=0;i<list.length;i++){
      assertActive(signal);
      const {file,path}=list[i];
      el('title').textContent='正在读取视频 '+(i+1)+' / '+list.length;
      el('progress').value=i/list.length;el('msg').textContent=file.name;
      const key=[path.replace(/^\//,''),file.size,file.lastModified].join('|');
      if(known.has(key)){duplicates++;continue}
      try {
        const data=await inspect(file);data.meta.ID=++uid;
        pending.push({...data,file,key,path});known.add(key)
      } catch(e){errors.push(file.name+'（'+e.message+'）')}
    }
    assertActive(signal);
    for(const data of pending)records.set(data.meta.ID,data);
    dispatch('add',0,{Clips:pending.map(i=>i.meta)});render();
    if(errors.length||duplicates)notify('已添加 '+pending.length+' 个视频','跳过 '+duplicates+' 个重复文件，'+errors.length+' 个文件无法读取。\n'+errors.slice(0,4).join('\n'));
    else box.close()
  }catch(e){if(signal.aborted)box.close();else notify('无法导入',e.message)}
  finally{controller=null}
}
for(const [attr,id] of [['data-dir','dir'],['data-file','files']]){
  document.querySelectorAll('['+attr+']').forEach(b=>b.onclick=()=>el(id).click());
  el(id).onchange=e=>{loadFiles(Array.from(e.target.files));e.target.value=''}
}
window.ondragover=e=>{e.preventDefault();if(!controller&&!box.open&&!el('review').open&&!el('cropDialog').open&&!el('stickerDialog').open)el('drop').hidden=false};
window.ondragleave=e=>{if(!e.relatedTarget)el('drop').hidden=true};
window.ondrop=e=>{
  e.preventDefault();el('drop').hidden=true;
  if(controller||box.open||el('review').open||el('cropDialog').open||el('stickerDialog').open)return;
  const dt=e.dataTransfer,roots=Array.from(dt.items||[],i=>i.webkitGetAsEntry?.()).filter(Boolean);
  loadFiles(roots.length?[]:Array.from(dt.files),roots)
};
function tag(type,style,text=''){
  const node=document.createElement(type);node.className=style;node.textContent=text;return node
}
function buildList(){
  const list=el('list');list.replaceChildren();
  state.Clips.forEach((c,i)=>{
    const r=records.get(c.ID),item=tag('div','item'+(state.Selected===c.ID?' current':''));
    item.tabIndex=0;item.title=r.path;item.id='clip'+c.ID;
    const thumb=tag(r.thumb?'img':'span','thumb',r.thumb?'':'▶');if(r.thumb)thumb.src=r.thumb;
    const meta=tag('div','info');meta.append(tag('b','name',c.Name),tag('small','name'));meta.firstChild.style.display='block';
    const moves=tag('div','moves'),arrows=tag('div','');
    moves.append(arrows);
    for(const [op,label,symbol,disabled] of [['up','上移','↑',!i],['down','下移','↓',i===state.Clips.length-1],['remove','移除','×',false]]){
      const b=tag('button','link',symbol);b.title=label;b.disabled=disabled;
      b.onclick=e=>{e.stopPropagation();if(op==='remove')records.delete(c.ID);dispatch(op,c.ID);render()};
      (op==='remove'?moves:arrows).append(b)
    }
    item.append(tag('span','seq',i+1),thumb,meta,moves);
    item.onclick=()=>{dispatch('select',c.ID);render()};
    item.onkeydown=e=>{if(e.key==='Enter'&&e.target===item)item.click()};
    list.append(item);
  })
}
function render(){
  setupFormat();
  const c=current(),exists=!!c;
  el('empty').hidden=el('bottom').hidden=exists;el('workspace').hidden=$('footer').hidden=!exists;
  document.querySelectorAll('#top button[data-dir],#top button[data-file]').forEach(b=>b.hidden=!exists);
  releaseUnusedStickers();
  buildList();
  if(playingId!==state.Selected){
    pausePreview();video.removeAttribute('src');video.load();
    if(videoUrl)URL.revokeObjectURL(videoUrl);
    videoUrl=null;playingId=state.Selected;
    if(c){
      videoUrl=URL.createObjectURL(records.get(c.ID).file);video.src=videoUrl;
      video.onloadedmetadata=seekToPart;
    }
  }
  if(!c)return;
  el('name').textContent=c.Name;el('size').textContent=c.Width+' × '+c.Height;
  el('duration').textContent='/  '+clock(c.Duration);el('limit').textContent=fixed(c.Duration)+' 秒';
  el('count').textContent=state.Clips.length;

  buildParts();position()
}
function seekToPart(){
  const part=activePart();
  if(part&&!part.Error)video.currentTime=part.In;
}
function fieldAt(index,key){
  return el('segments').children[index].querySelector('.'+key)
}
function selectPart(index){
  pausePreview();
  if(current().Active===index)return;
  dispatch('part',state.Selected,{Index:index});
  refreshSelection();seekToPart()
}
function timeField(i,key,value){
  const input=tag('input',key);
  input.type='text';input.value=value;input.placeholder=key==='start'?'开始时间':'结束时间';
  input.autocomplete='off';input.spellcheck=false;
  input.setAttribute('aria-label','第 '+(i+1)+' 段'+input.placeholder);
  input.setAttribute('aria-describedby','timeHint');
  input.onfocus=()=>{selectPart(i);input.select()};
  input.oninput=()=>{selectPart(i);trim()};
  input.onchange=seekToPart;
  input.onkeydown=e=>{
    if(e.key!=='Enter'||e.isComposing)return;
    e.preventDefault();
    if(key==='start')fieldAt(i,'end').focus();
    else if(!activePart().Error){
      if(i+1<current().Segments.length)fieldAt(i+1,'start').focus();
      else input.blur()
    }
  };
  return input
}
function speedField(i,rate){
  const input=tag('input','speed');
  input.type='text';input.value=rate;input.inputMode='decimal';
  input.autocomplete='off';input.placeholder='倍速';
  input.setAttribute('list','rates');
  input.setAttribute('aria-label','第 '+(i+1)+' 段倍速，0.25 到 4');
  input.onfocus=()=>{selectPart(i);input.select()};
  input.oninput=()=>{
    selectPart(i);
    dispatch('speed',state.Selected,{Rate:input.value});update()
  };
  input.onchange=seekToPart;
  input.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing&&!activePart().Error)input.blur()
  };
  return input
}
function buildParts(){
  const c=current(),many=c.Segments.length>1,rows=el('segments');
  rows.replaceChildren();
  c.Segments.forEach((part,i)=>{
    const row=tag('div','timeRow part'),button=tag('button','',i+1);
    button.classList.toggle('decorated',!!part.Stickers?.length);
    button.setAttribute('aria-label','选择第 '+(i+1)+' 段');
    button.tabIndex=-1;
    row.onclick=e=>{if(e.target.tagName!=='INPUT'){selectPart(i);seekToPart()}};
    row.append(button,timeField(i,'start',part.Start),timeField(i,'end',part.End),speedField(i,part.Rate),tag('span',''));
    rows.append(row)
  });
  el('partTools').hidden=el('playParts').hidden=!many;
  el('summary').textContent=pipeline?state.Clips.length+' 条视频 → '+state.Clips.length+' 个 MP4':state.Clips.length+' 个视频 · '+state.Count+' 个片段';
  refreshSelection()
}
// Maintain the same input nodes while tabbing, typing or selecting text.
function refreshSelection(){
  const c=current(),rows=el('segments'),marks=el('otherRanges');
  marks.replaceChildren();
  c.Segments.forEach((part,i)=>{
    const row=rows.children[i];
    row.classList.toggle('current',i===c.Active);
    row.firstChild.setAttribute('aria-pressed',String(i===c.Active));
    if(i!==c.Active&&!part.Error){
      const mark=tag('span','');
      mark.style.left=part.In/c.Duration*100+'%';mark.style.width=(part.Out-part.In)/c.Duration*100+'%';
      marks.append(mark)
    }
  });
  el('earlier').disabled=c.Active===0;el('later').disabled=c.Active===c.Segments.length-1;
  update();
  const outer=rows.getBoundingClientRect(),inner=rows.children[c.Active].getBoundingClientRect();
  if(inner.top<outer.top)rows.scrollTop-=outer.top-inner.top;
  else if(inner.bottom>outer.bottom)rows.scrollTop+=inner.bottom-outer.bottom
}
function editPart(op,index){
  pausePreview();
  dispatch(op,state.Selected,{Index:index});
  buildParts();seekToPart();
  if(op==='deletePart')releaseUnusedStickers();
  if(op==='append')fieldAt(current().Active,'start').focus()
}
for(const op of ['append','deletePart','earlier','later','reset'])el(op).onclick=()=>editPart(op);
function update(){
  const c=current(),p=activePart(),n=state.Clips.length;
  el('total').textContent=state.Invalid?state.Invalid+' 个片段有误':clock(pipeline?c.Length:state.Duration);
  el('total').classList.toggle('error',!!state.ExportError);
  el('rule').textContent=state.ExportError||(pipeline?'每条最长 600 秒 · 每个文件不超过 100 MB':'5～600 秒　·　不超过 100 MB　·　导出后自动检查');
  el('rule').classList.toggle('error',!!state.ExportError);
  el('warn').hidden=!c.Invalid;
  el('warn').textContent=p.Error?'第 '+(c.Active+1)+' 段 · '+p.Error:'请检查标红片段的时间和倍速';
  el('partNote').hidden=!c.Overlap||!!c.Invalid;
  el('partNote').textContent='时间段有重叠，重叠部分会重复播放。';
  if(!p.Error&&video.playbackRate!==p.Speed)video.playbackRate=p.Speed;
  el('kept').textContent=p.Error?'':p.Speed+'× · '+fixed(p.Length)+' 秒';
  el('editStickers').disabled=!!p.Error||Math.round(p.Length*state.FPS)<1;
  el('editStickers').textContent=p.Stickers?.length?'贴纸 · '+p.Stickers.length:'＋ 贴纸';
  el('editCrop').disabled=!!p.Error;
  el('editCrop').textContent=p.Crop?'已裁剪':'裁剪画面';
  el('editCrop').classList.toggle('applied',!!p.Crop);
  showClipCrop(p);
  showClipStickers();
  el('play').disabled=!!p.Error;el('batch').disabled=n<2||!!c.Invalid;el('merge').disabled=!!state.ExportError;
  el('preview').disabled=(pipeline?[c]:state.Clips).some(x=>x.Invalid||x.Segments.some(s=>
    Math.round((s.Offset+s.Length)*state.FPS)<=Math.round(s.Offset*state.FPS)));
  el('append').disabled=el('playParts').disabled=!!c.Invalid;
  const a=p.Error?0:100*p.In/c.Duration,b=p.Error?100:100*p.Out/c.Duration;
  el('left').style.left=el('range').style.left=a+'%';
  el('range').style.width=(b-a)+'%';el('right').style.left=b+'%';
  for(let i=0;i<c.Segments.length;i++){
    const part=c.Segments[i],b=el('segments').children[i];
    const text=part.Error?'请检查':fixed(part.Length)+' 秒';
    b.classList.toggle('error',!!part.Error);
    b.lastChild.textContent=text;
    b.title='第 '+(i+1)+' 段 · '+(part.Error||text)
  }
  for(const x of state.Clips){
    const label=el('clip'+x.ID).querySelector('small'),first=x.Segments[0];
    label.classList.toggle('error',!!x.Invalid);
    label.textContent=x.Invalid?'请检查片段':x.Segments.length>1?x.Segments.length+' 段 · '+fixed(x.Length)+' 秒':
      first.Speed!==1?first.Speed+'× · '+fixed(x.Length)+' 秒':
      (first.In===0&&first.Out===x.Duration?fixed(x.Duration):fixed(first.In)+' – '+fixed(first.Out))+' 秒'
  }
}
function trim(){
  const i=current().Active;
  dispatch('trim',state.Selected,{Start:fieldAt(i,'start').value,End:fieldAt(i,'end').value});update()
}
el('batch').onclick=()=>{
  pausePreview();
  const c=current();
  if(!confirm('将当前视频的 '+c.Segments.length+' 个片段的时间、倍速、裁剪和贴纸按顺序应用到其他视频？将替换原设置。超过片尾的部分会截短，起点已越界的片段会跳过。若全部越界，则保留原设置。'))return;
  dispatch('batch');render();
  if(state.Short||state.Omitted)notify('已应用到 '+(state.Clips.length-state.Skipped)+' 个视频',state.Short+' 段截到片尾，'+state.Omitted+' 段已跳过。'+state.Skipped+' 个视频保留原设置。')
};
el('clear').onclick=()=>{pausePreview();if(confirm('清空列表和剪辑设置？原视频不会删除。')){records.clear();dispatch('clear');render()}};
let drag='';
function move(e){
  if(!drag)return;
  const c=current(),p=activePart(),r=el('bar').getBoundingClientRect(),time=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*c.Duration;
  if(drag==='left'){fieldAt(c.Active,'start').value=fixed(Math.max(0,Math.min(p.Out-.04,time)));trim();video.currentTime=activePart().In}
  else if(drag==='right'){fieldAt(c.Active,'end').value=fixed(Math.min(c.Duration,Math.max(p.In+.04,time)));trim();video.currentTime=Math.max(0,activePart().Out-.001)}
  else video.currentTime=time
}
el('bar').onpointerdown=e=>{pausePreview();drag=activePart().Error?'seek':e.target.id;el('bar').setPointerCapture(e.pointerId);move(e)};
el('bar').onpointermove=move;
el('bar').onlostpointercapture=()=>drag='';
let anim=0,continuous=false;
function setContinuous(enable){
  continuous=enable;
  el('playParts').textContent=enable?'停止连播':'连播本视频'
}
function pausePreview(){
  setContinuous(false);video.pause();cancelAnimationFrame(anim);
  el('play').textContent='▶'
}
async function resumePreview(){
  try{video.playbackRate=activePart().Speed;video.preservesPitch=true;await video.play()}catch(e){
    if(e.name==='AbortError')return;
    pausePreview();notify('无法预览','此浏览器不支持直接播放该格式。可尝试导出，或使用新版 Chrome。')
  }
}
function advance(){
  const c=current();
  if(!c)return;
  if(continuous&&c.Active+1<c.Segments.length){
    dispatch('part',c.ID,{Index:c.Active+1});
    refreshSelection();seekToPart();
    if(video.paused)resumePreview();
  }else{
    pausePreview();video.currentTime=activePart().Out
  }
}
function position(){
  const c=current();if(!c)return;
  const p=activePart();
  if(!video.paused&&!video.seeking&&video.currentTime>=p.Out)advance();
  showClipStickers();
  const t=video.currentTime||0;
  el('now').textContent=clock(t);el('cursor').style.left=Math.min(100,t/c.Duration*100)+'%'
}
video.onplay=()=>{
  el('play').textContent='Ⅱ';cancelAnimationFrame(anim);
  const tick=()=>{position();if(!video.paused)anim=requestAnimationFrame(tick)};tick()
};
video.onpause=()=>{cancelAnimationFrame(anim);el('play').textContent='▶'};
video.onended=()=>{if(video.ended&&continuous)advance()};
video.ontimeupdate=position;video.onseeked=position;
function play(){
  const p=activePart();if(!p||p.Error)return;
  if(!video.paused||continuous){pausePreview();return}
  if(video.currentTime<p.In||video.currentTime>=p.Out-.015)video.currentTime=p.In;
  resumePreview()
}
el('playParts').onclick=()=>{
  if(continuous){pausePreview();return}
  editPart('part',0);setContinuous(true);resumePreview()
};
el('videoFrame').onclick=el('play').onclick=play;
window.onkeydown=e=>{if(!el('review').open&&!el('cropDialog').open&&!el('stickerDialog').open&&e.code==='Space'&&state?.Selected&&!box.open&&!el('help').open&&!['INPUT','SELECT','BUTTON'].includes(e.target.tagName)){e.preventDefault();play()}};
el('modeBatch').onclick=()=>changeMode(true);
el('modeMerge').onclick=()=>changeMode(false);
for(const b of document.querySelectorAll('[data-aspect]'))b.onclick=()=>changeMode(true,b.dataset.aspect);
el('fit').onchange=()=>showClipCrop(activePart());
el('merge').onclick=async()=>{
  if(controller||!state||state.ExportError)return;
  pausePreview();
  controller=new AbortController();
  const signal=controller.signal;
  try{
    if(pipeline){
      notify('正在批量导出','请保持页面打开',true);
      const result=await renderBatch({...state,Fit:el('fit').value},records,signal,(p,msg)=>{
        el('title').textContent='正在批量导出  '+Math.floor(p*100)+'%';el('progress').value=p;el('msg').textContent=msg
      });
      showOutputs(result);
      return
    }
    el('save').textContent='保存 MP4';el('save').download='拼片-竖版视频.mp4';
    notify('正在合并视频','请保持页面打开',true);
    const {file,stats:s}=await combine({...state,Fit:el('fit').value},records,signal,(p,name)=>{
      el('title').textContent='正在合并视频  '+Math.floor(100*p)+'%';el('progress').value=p;el('msg').textContent=name
    });
    saveUrl=URL.createObjectURL(file);
    notify('成片检查通过',[
      'MP4　·　H.264 + AAC　·　9:16',
      s.width+' × '+s.height+'　·　'+fixed(s.fps)+' fps',
      fixed(s.duration)+' 秒　·　'+(s.size/1e6).toFixed(2)+' MB',
      '视频 '+(s.video/1000).toFixed(1)+' kbps　·　音频 '+(s.audio/1000).toFixed(1)+' kbps'
    ].join('\n'));
    el('save').href=saveUrl;el('save').hidden=false
  }catch(e){
    if(signal.aborted||e.name==='AbortError')box.close();
    else notify('导出失败',e.message)
  }finally{controller=null}
};
async function initialize(){
  try{
    const go=new Go();
    const bytes=Uint8Array.from(atob('__WASM__'),ch=>ch.charCodeAt(0));
    const {instance}=await WebAssembly.instantiate(bytes,go.importObject);
    go.run(instance);
    dispatch('clear',0);setupFormat();
    checkBrowser();
    document.querySelectorAll('[data-file],[data-dir]').forEach(b=>b.disabled=false);
    el('boot').textContent='支持 MP4、MOV、M4V 等浏览器可解码格式';
    return true
  }catch(e){el('boot').className='error';el('boot').textContent='请使用新版 Chrome 打开此 HTML 文件。'+e.message;return false}
}
const ready=initialize();
