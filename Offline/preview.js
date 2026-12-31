// Use the export frame grid, including cuts that fall between frames.
function previewCuts(plan){
  return plan.Clips.flatMap(c=>c.Segments.map((part,i)=>({
    id:c.ID,name:c.Name,number:i+1,part,first:Math.round(part.Offset*FPS),
    end:Math.round((part.Offset+part.Length)*FPS)
  })))
}
function previewCanvas(){
  const canvas=document.createElement('canvas');
  const scale=state.Pipeline?3:2;
  canvas.width=state.Width/scale;canvas.height=state.Height/scale;
  return canvas
}
async function readPreview(cuts,files,fit,start,signal,picture,sound){
  const ctx=previewCanvas().getContext('2d',{alpha:false});
  for(const cut of cuts){
    if(cut.end<=start)continue;
    assertActive(signal);
    const input=mediaInput(files.get(cut.id).file);
    try{
      const v=await input.getPrimaryVideoTrack(),a=sound&&await input.getPrimaryAudioTrack();
      assertActive(signal);
      let frame=Math.max(start,cut.first);
      const part=cut.part;
      const images=addVideo(v,{add:()=>picture(ctx.canvas,frame++)},part,ctx,signal,()=>{},fit,frame-cut.first);
      // Start the audio at the requested point, retaining the absolute sample grid.
      const offset=Math.max(part.Offset,start/FPS);
      let sample=Math.round(offset*SAMPLE_RATE);
      const audio=sound&&offset<part.Offset+part.Length&&addAudio(a,{add:buffer=>{
        const time=sample/SAMPLE_RATE;
        sample+=buffer.length;
        return sound(buffer,time)
      }},part,signal,offset);
      await Promise.all([images,audio])
    }catch(e){
      assertActive(signal);
      throw Error(cut.name+' · 第 '+cut.number+' 段 · '+e.message)
    }finally{input.dispose()}
  }
}

// One short, bounded queue per stream. The Web Audio clock drives the picture.
// A slow decoder pauses both streams instead of letting the sound run ahead.
class CutPreview {
  constructor(cuts,files,fit,audio,display,report){
    this.cuts=cuts;this.files=files;this.fit=fit;this.audio=audio;
    this.display=display;this.report=report;this.end=cuts.at(-1).end;
    this.frame=0;this.pool=[];this.playing=false
  }
  stopSound(){
    for(const item of this.sounds||[]){
      if(item.node){item.node.stop();item.node.disconnect();item.node=null}
    }
    this.origin=null
  }
  stop(){
    this.playing=false;
    cancelAnimationFrame(this.animation);
    this.request?.abort();
    this.stopSound();
    this.release?.();
    for(const item of this.pictures||[])this.pool.push(item.image);
    this.pictures=[];this.sounds=[]
  }
  pause(){
    this.stop();this.report(this.frame,false,'')
  }
  close(){
    this.stop();this.pool.length=0;this.audio.close().catch(()=>{})
  }
  seek(target,play){
    this.stop();
    const request=this.request=new AbortController(),signal=request.signal;
    const frame=this.frame=Math.max(0,Math.min(target,this.end-1));
    this.playing=play;
    this.position=frame/FPS;
    this.done=false;this.lastFrame=-1;
    this.videoEnd=this.audioEnd=this.position;
    this.report(frame,play,'正在缓冲…');
    // Wake both producers when playback consumes data or this request is cancelled.
    let wait;
    this.release=()=>{wait?.();wait=null};
    let capacity;
    const room=async(queue,limit)=>{
      while(queue.length>=limit){
        assertActive(signal);
        if(!wait)capacity=new Promise(resolve=>{wait=resolve});
        await capacity
      }
      assertActive(signal)
    };
    const picture=async(canvas,index)=>{
      await room(this.pictures,24);
      assertActive(signal);
      if(!play){
        this.display.drawImage(canvas,0,0);
        this.report(frame,false,'');
        request.abort();return
      }
      const image=this.pool.pop()||previewCanvas();
      image.getContext('2d',{alpha:false}).drawImage(canvas,0,0);
      this.pictures.push({image,index});
      this.videoEnd=(index+1)/FPS
    };
    const sound=async(buffer,time)=>{
      await room(this.sounds,32);
      assertActive(signal);
      this.audioEnd=time+buffer.length/SAMPLE_RATE;
      this.sounds.push({buffer,time,end:this.audioEnd})
    };
    const fail=e=>{
      if(signal.aborted)return;
      this.stop();this.report(this.frame,false,'预览失败 · '+e.message)
    };
    if(play){
      this.audio.resume().catch(fail);
      const animate=()=>{
        if(signal.aborted)return;
        try{
          this.tick();
          if(this.playing)this.animation=requestAnimationFrame(animate)
        }catch(e){fail(e)}
      };
      this.animation=requestAnimationFrame(animate)
    }
    readPreview(this.cuts,this.files,this.fit,frame,signal,picture,play?sound:null)
      .then(()=>{if(!signal.aborted)this.done=true}).catch(fail)
  }
  tick(){
    const now=this.audio.currentTime;
    const until=this.done?this.end/FPS:Math.min(this.videoEnd,this.audioEnd);
    if(this.origin===null && (this.done||until-this.position>=.24)){
      this.origin=now+.035-this.position
    }
    if(this.origin!==null){
      this.position=Math.min(until,Math.max(this.position,now-this.origin));
      if(!this.done&&until-this.position<.025)this.stopSound()
    }
    const at=this.position;
    this.frame=Math.min(this.end-1,Math.floor(at*FPS+1e-6));
    while(this.pictures.length&&this.pictures[0].index<=this.frame){
      const {image}=this.pictures.shift();
      if(!this.pictures.length||this.pictures[0].index>this.frame)this.display.drawImage(image,0,0);
      this.pool.push(image)
    }
    while(this.sounds.length&&this.sounds[0].end<=at)this.sounds.shift();
    this.release();
    if(this.done&&at>=this.end/FPS){
      this.stop();this.frame=this.end;this.report(this.end,false,'播放完毕');return
    }
    if(this.origin!==null){
      for(const item of this.sounds){
        if(item.node||item.time>=at+.4)continue;
        const node=item.node=this.audio.createBufferSource();
        node.buffer=item.buffer;node.connect(this.audio.destination);
        const from=Math.max(item.time,at);
        node.start(this.origin+from,from-item.time)
      }
    }
    const message=this.origin===null?'正在缓冲…':'';
    if(this.lastFrame!==this.frame||this.lastMessage!==message){
      this.report(this.frame,true,message);
      this.lastFrame=this.frame;this.lastMessage=message
    }
  }
}

const review=el('review'),reviewSeek=el('reviewSeek');
const reviewDisplay=el('reviewCanvas').getContext('2d',{alpha:false});
let player,reviewIndex=0,seekTimer;
function reviewProgress(frame,playing,message){
  const {cuts,end}=player;
  if(reviewIndex>=cuts.length||cuts[reviewIndex].first>frame)reviewIndex=0;
  while(reviewIndex+1<cuts.length&&cuts[reviewIndex+1].first<=frame)reviewIndex++;
  const cut=cuts[reviewIndex];
  el('reviewFit').textContent=(state.Pipeline?aspect:'9:16')+' · '+(cut.part.Crop?'已裁剪':player.fit==='cover'?'居中裁切铺满':'保留全画面');
  const label=(reviewIndex+1)+' / '+cuts.length+'　'+cut.name+' · 第 '+cut.number+' 段 · '+cut.part.Speed+'×';
  const source=el('reviewSource');
  if(source.textContent!==label)source.title=source.textContent=label;
  el('reviewPrev').disabled=reviewIndex===0;
  el('reviewNext').disabled=reviewIndex===cuts.length-1;
  el('reviewTime').textContent=clock(frame/FPS)+' / '+clock(end/FPS);
  el('reviewPlay').textContent=playing?'暂停':frame===end?'重播':'播放';
  el('reviewStatus').textContent=message;
  reviewSeek.value=Math.min(frame,end-1);
  reviewSeek.setAttribute('aria-valuetext',clock(frame/FPS))
}
function jumpReview(frame,play){
  clearTimeout(seekTimer);
  player.seek(frame,play)
}
function toggleReview(){
  if(player.playing){clearTimeout(seekTimer);player.pause()}
  else jumpReview(player.frame===player.end?0:player.frame,true)
}
function closeReview(){
  clearTimeout(seekTimer);
  player?.close();player=null;
  reviewDisplay.clearRect(0,0,reviewDisplay.canvas.width,reviewDisplay.canvas.height);
  if(review.open)review.close()
}
el('preview').onclick=()=>{
  if(!state?.Count||controller||el('preview').disabled||review.open)return;
  pausePreview();
  const plan=state.Pipeline?filePlan(state,current()):state;
  const cuts=previewCuts(plan),fit=el('fit').value==='cover'?'cover':'contain';
  try{
    player=new CutPreview(cuts,records,fit,new AudioContext(),reviewDisplay,reviewProgress);
    reviewSeek.max=player.end-1;
    const marks=el('reviewMarks');marks.replaceChildren();
    for(const cut of cuts.slice(1)){
      const mark=tag('span','');mark.style.left=100*cut.first/player.end+'%';marks.append(mark)
    }
    review.showModal();
    jumpReview(0,true)
  }catch(e){closeReview();notify('无法预览',e.message)}
};
el('reviewPlay').onclick=el('reviewScreen').onclick=toggleReview;
el('reviewBack').onclick=closeReview;
el('reviewPrev').onclick=()=>jumpReview(player.cuts[reviewIndex-1].first,player.playing);
el('reviewNext').onclick=()=>jumpReview(player.cuts[reviewIndex+1].first,player.playing);
reviewSeek.oninput=()=>{
  const frame=Number(reviewSeek.value),play=player.playing;
  clearTimeout(seekTimer);player.stop();
  player.frame=frame;player.playing=play;
  reviewProgress(frame,play,'定位中…');
  seekTimer=setTimeout(()=>jumpReview(frame,play),75)
};
review.oncancel=e=>{e.preventDefault();closeReview()};
review.onkeydown=e=>{
  if(e.code==='Space'){e.preventDefault();if(!e.repeat)toggleReview()}
};
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&player?.playing){clearTimeout(seekTimer);player.pause()}
});
