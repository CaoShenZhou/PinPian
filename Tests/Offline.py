import json,base64
from pathlib import Path
build=Path('.build')
folder=max(build.glob('Smoke-*'),key=lambda f:f.stat().st_mtime)
samples=[[file.name,base64.b64encode(file.read_bytes()).decode()] for file in folder.rglob('*.mov')]
assert len(samples)==3
page=Path('拼片-Go离线版.html').read_text()
tests=r"""
<script>
const result=document.createElement('pre');result.style="white-space:pre-wrap;padding:16px;background:#21302d;color:white;font-size:17px;position:relative;z-index:6";document.body.prepend(result);
const log=x=>result.textContent+=x+'\n';
window.onerror=(msg,url,line,col)=>log('ERROR '+msg+' '+line+':'+col);
async function test(){
 if(!await ready)throw Error(el('boot').textContent);
 log('Go ready');
 const samples=__SAMPLES__.map(([name,data])=>new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name,{type:'video/quicktime'}));
 await loadFiles(samples);
 if(state.Clips.length!==3)throw Error(el('msg').textContent);
 log('读取 '+state.Clips.map(c=>c.Name).join(', '));
 const ranges=[[1.25,2],[2,3.25],[.25,3.25]];
 state.Clips.forEach((c,i)=>dispatch('trim',c.ID,{Start:String(ranges[i][0]),End:String(ranges[i][1])}));
 render();log('剪辑时长 '+state.Duration);
 const {file:blob}=await combine(state,records,new AbortController().signal,()=>{});
 log('MP4 '+blob.size);
 const input=mediaInput(blob);
 const v=await input.getPrimaryVideoTrack(),a=await input.getPrimaryAudioTrack();
 const duration=await v.computeDuration();
 log('实际时长 '+duration);
 if(Math.abs(duration-5)>.06)throw Error('时长不符');
 const sink=new M.CanvasSink(v,{width:480,height:270,fit:'contain'}),rgb=[];
 for(const [time,ch] of [[.25,1],[1.25,2],[1.9,0],[2.25,0]]){
  const f=await sink.getCanvas(time);
  const cv=document.createElement('canvas');cv.width=480;cv.height=270;
  const cx=cv.getContext('2d');cx.drawImage(f.canvas,0,0);
  let color=cx.getImageData(240,135,1,1).data;
  rgb.push(color.slice(0,3).join(','));
  if(color[ch]<170)throw Error('顺序错误 '+time+' '+color);
  if(time===.25 && cx.getImageData(240,20,1,1).data[1]>65)throw Error('比例错误')
 }
 log('帧颜色 '+rgb.join(' | '));
 const heard=[false,false,false];
 for await(const {buffer,timestamp:t} of new M.AudioBufferSink(a).buffers()){
   if(buffer.getChannelData(0).some(x=>Math.abs(x)>.035)){
      if(t<.60)heard[0]=true;
      if(t>1&&t<1.75)heard[1]=true;
      if(t>2.2)heard[2]=true;
   }
 }
 log('音轨 '+heard);
 if(String(heard)!=='true,false,true')throw Error('音轨错误');
 input.dispose();
 const stop=new AbortController();stop.abort();
 try{await combine(state,records,stop.signal,()=>{});throw Error('取消无效')}catch(e){if(e.name!=='AbortError')throw e}
 log('PASS');
}
test().catch(e=>log(e.message+' '+e.stack))
</script>"""
Path('.build/test-offline.html').write_text(page.replace('</body>',tests.replace('__SAMPLES__',json.dumps(samples))+'</body>'))
print(Path('.build/test-offline.html').resolve().as_uri())
