// The Go timeline owns all per-cut edits. Project a separate shared sticker
// layer over its JSON snapshot so switching back never overwrites local art.
const formats={
  '16:9':[1920,1080], '1:1':[1080,1080], '9:16':[1080,1920]
};
let pipeline=false,aspect='16:9',template=null,sourceTimeline;
function mapCrop(r,sx,sy){
  if(!r)return r;
  const Right=Math.max(1,Math.round(r.Right*sx)),Bottom=Math.max(1,Math.round(r.Bottom*sy));
  return {Left:Math.min(Right-1,Math.round(r.Left*sx)),Top:Math.min(Bottom-1,Math.round(r.Top*sy)),Right,Bottom}
}
// Preserve a sticker's relative position within the space it can travel.
// In particular, one against the right edge stays there after a ratio change.
function reframe(stickers,from,to){
  if(!stickers)return [];
  return stickers.map(s=>{
    const a=stickerBox(s,0,1,...from,s.Size),b=stickerBox(s,0,1,...to,s.Size);
    const place=(v,a,b)=>b/2+Math.max(0,Math.min(1,a>=1 ? .5 : (v-a/2)/(1-a)))*(1-b);
    return {...s,X:place(s.X,a.w/from[0],b.w/to[0]),Y:place(s.Y,a.h/from[1],b.h/to[1])}
  })
}
function projectTimeline(raw){
  if(!pipeline)return raw;
  const [Width,Height]=formats[aspect];
  let error=raw.Invalid?'请检查标红的片段':'';
  const Clips=raw.Clips.map(c=>{
    // Each video has its own clock for editing, preview and export.
    let t=0;
    const Segments=c.Segments.map(p=>{
      const Offset=t;
      t+=p.Length;
      if(!error&&Math.round(t*FPS)<=Math.round(Offset*FPS))error='「'+c.Name+'」有片段短于一帧';
      return {...p,Offset,Stickers:template||[],Crop:p.Crop?{...mapCrop(p.Crop,Width/720,Height/1280),Width,Height}:null}
    });
    if(!error&&c.Length>600+1e-9)error='「'+c.Name+'」超过单条 600 秒，请缩短选段';
    return {...c,Segments}
  });
  return {...raw,Width,Height,Clips,Pipeline:true,ExportError:error}
}
function filePlan(project,c){
  const Duration=Math.round(c.Length*1e9)/1e9;
  const VideoRate=Math.min(6000000,Math.floor(MAX_SIZE*8*.91/(Math.round(Duration*FPS)/FPS))-project.AudioRate);
  return {...project,Clips:[c],Duration,VideoRate,Count:c.Segments.length}
}
function dispatch(Op,ID=state?.Selected,extra={}){
  if(pipeline&&Op==='stickers'){
    template=extra.Stickers;
  }else{
    if(pipeline&&Op==='crop')extra={Crop:mapCrop(extra.Crop,720/state.Width,1280/state.Height)};
    sourceTimeline=JSON.parse(window.timeline(JSON.stringify({Op,ID,...extra})));
    if(!sourceTimeline.Clips.length)template=null
  }
  return state=projectTimeline(sourceTimeline)
}
function changeMode(next,ratio=aspect){
  if(!state||controller||!formats[ratio])return;
  pausePreview();
  if(next){
    if(template===null)template=reframe(activePart()?.Stickers,[720,1280],formats[ratio]);
    else if(ratio!==aspect)template=reframe(template,formats[aspect],formats[ratio]);
    aspect=ratio
  }
  pipeline=next;
  state=projectTimeline(sourceTimeline);
  render()
}
function setupFormat(){
  const {Width:w,Height:h}=state,r=w/h;
  const root=document.documentElement.style;
  root.setProperty('--aspect',r);
  el('modeMerge').setAttribute('aria-pressed',String(!pipeline));
  el('modeBatch').setAttribute('aria-pressed',String(pipeline));
  el('formats').hidden=!pipeline;
  for(const b of document.querySelectorAll('[data-aspect]'))b.setAttribute('aria-pressed',String(b.dataset.aspect===aspect));
  el('modeHint').textContent=pipeline?'贴纸同步到全部视频，每条单独导出':'按列表顺序合并为一个竖版视频';
  el('listHint').textContent=pipeline?'选择视频可单独预览，每条输出一个 MP4':'按列表顺序合并，可用上下箭头调整';
  el('batch').hidden=pipeline;
  el('merge').textContent=pipeline?'批量导出':'合并导出';
  el('totalLabel').textContent=pipeline?'当前视频时长':'合并时长';
  el('preview').textContent=pipeline?'▶ 预览当前视频':'▶ 预览成片';
  el('preview').title=pipeline?'只播放当前视频的选段':'按合并顺序预览全部视频';
  el('reviewTitle').textContent=pipeline?'当前视频预览':'成片预览';
  el('stickerSave').textContent=pipeline?'保存到全部视频':'保存贴纸';
  el('stickerTitle').textContent=pipeline?'批量贴纸':'编辑贴纸';
  el('cropLabel').textContent='成片 · '+w+' × '+h;
  el('settings').textContent=(pipeline?aspect:'9:16')+'　'+w+' × '+h+'　30 fps';
  el('spec').textContent=pipeline?'每条 MP4 · 最长 600 秒 · 不超过 100 MB':'成片要求　9:16 竖版 · 720 × 1280 · 5～600 秒 · 不超过 100 MB';
  for(const id of ['clipStickers','reviewCanvas','stickerFrame','stickerLayer','cropImage','cropResult']){
    const node=el(id),scale=['clipStickers','reviewCanvas','stickerFrame'].includes(id)?(pipeline?3:2):1;
    if(node.width!==w/scale)node.width=w/scale;
    if(node.height!==h/scale)node.height=h/scale
  }
}

// MP4 is already compressed. Keep each file as a Blob, with only headers
// and the current checksum chunk in JS memory. ZIP64 handles large batches.
const crcTable=Uint32Array.from({length:256},(_,i)=>{
  for(let k=0;k<8;k++)i=(i>>>1)^((i&1)?0xedb88320:0);
  return i>>>0
});
async function fileCRC(file,signal){
  let crc=0xffffffff;
  for(let start=0;start<file.size;start+=1048576){
    assertActive(signal);
    const bytes=new Uint8Array(await file.slice(start,start+1048576).arrayBuffer());
    for(const b of bytes)crc=(crc>>>8)^crcTable[(crc^b)&255]
  }
  return (crc^0xffffffff)>>>0
}
function archive(){
  const body=[],directory=[];
  let offset=0,count=0,dirSize=0;
  const header=(...fields)=>{
    const bytes=new Uint8Array(fields.reduce((n,[width])=>n+width,0)),view=new DataView(bytes.buffer);
    let i=0;
    for(const [width,v] of fields){
      if(width===8)view.setBigUint64(i,BigInt(v),true);
      else if(width===4)view.setUint32(i,v,true);
      else view.setUint16(i,v,true);
      i+=width
    }
    return bytes
  };
  return {
    async add(name,file,signal){
      const bytes=new TextEncoder().encode(name),crc=await fileCRC(file,signal);
      const large=offset>=0xffffffff,extra=large?header([2,1],[2,8],[8,offset]):new Uint8Array();
      const now=new Date(),date=((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
      const time=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1);
      const meta=[[2,large?45:20],[2,0x800],[2,0],[2,time],[2,date],[4,crc],[4,file.size],[4,file.size],[2,bytes.length]];
      const local=header([4,0x04034b50],...meta,[2,0]);
      const record=header([4,0x02014b50],[2,45],...meta,[2,extra.length],[2,0],[2,0],[2,0],[4,0],[4,large?0xffffffff:offset]);
      body.push(local,bytes,file);directory.push(record,bytes,extra);
      offset+=local.length+bytes.length+file.size;
      dirSize+=record.length+bytes.length+extra.length;
      count++
    },
    finish(){
      if(count>=65535||offset>=0xffffffff||dirSize>=0xffffffff){
        directory.push(header([4,0x06064b50],[8,44],[2,45],[2,45],[4,0],[4,0],[8,count],[8,count],[8,dirSize],[8,offset]),
          header([4,0x07064b50],[4,0],[8,offset+dirSize],[4,1]))
      }
      const n=Math.min(count,65535);
      directory.push(header([4,0x06054b50],[2,0],[2,0],[2,n],[2,n],[4,Math.min(dirSize,0xffffffff)],[4,Math.min(offset,0xffffffff)],[2,0]));
      return new Blob(body.concat(directory),{type:'application/zip'})
    }
  }
}
async function renderBatch(project,files,signal,report){
  const zip=project.Clips.length>1?archive():null,errors=[],outputs=[];
  for(const [i,c] of project.Clips.entries()){
    assertActive(signal);
    const progress=(p,msg)=>report((i+p)/project.Clips.length,(i+1)+' / '+project.Clips.length+'　'+msg);
    try{
      const {file,stats}=await combine(filePlan(project,c),files,signal,progress);
      const base=Array.from(c.Name.replace(/\.[^.]*$/,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_')).slice(0,55).join('');
      const name=String(i+1).padStart(3,'0')+'_'+base+'.mp4';
      if(zip)await zip.add(name,file,signal);
      outputs.push({name,file,duration:stats.duration})
    }catch(e){
      assertActive(signal);
      errors.push(c.Name+' · '+e.message)
    }
  }
  assertActive(signal);
  if(!outputs.length)throw Error(errors.join('\n'));
  return {outputs,errors,file:outputs.length>1?zip.finish():outputs[0].file}
}
