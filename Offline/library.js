// The library owns PNG snapshots, never timeline image IDs or video files.
;(()=>{
  const dialog=el('stickerLibrary'),items=el('libraryItems'),nameInput=el('libraryName');
  const modes={static:'静态',heartbeat:'心跳',blink:'显隐'};
  const temporary=new Map();
  let temporaryID=0,session=null;

  function openDatabase(){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('local.pinpian.stickers',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('presets',{keyPath:'id',autoIncrement:true});
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>resolve(req.result)
    })
  }
  function transact(db,action){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('presets',action?'readwrite':'readonly');
      const store=tx.objectStore('presets');
      if(action)action(store);
      const list=store.getAll();
      tx.oncomplete=()=>resolve(list.result);
      tx.onabort=()=>reject(tx.error)
    })
  }
  function snapshot(bitmap){
    const canvas=document.createElement('canvas');
    canvas.width=bitmap.width;canvas.height=bitmap.height;
    canvas.getContext('2d').drawImage(bitmap,0,0);
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error()),'image/png'))
  }
  function effect({Ease,Size,To,Delay,Motion}){
    return {Ease,Size,To,Delay,Motion:{...Motion}}
  }
  function status(message,error=false){
    el('libraryStatus').textContent=message;
    el('libraryStatus').classList.toggle('warning',error)
  }
  function clearItems(){
    for(const image of items.querySelectorAll('img'))URL.revokeObjectURL(image.src);
    items.replaceChildren()
  }
  function closeLibrary(){
    session.db?.close();session=null;
    clearItems();dialog.close()
  }
  el('closeLibrary').onclick=closeLibrary;
  dialog.oncancel=e=>{e.preventDefault();closeLibrary()};

  // Ignore late completions if the user has returned to a different cut.
  async function run(task,message){
    const owner=session;
    if(!owner||owner.busy)return;
    owner.busy=true;
    function busy(value){
      el('librarySave').inert=items.inert=value;
      el('storeSticker').disabled=el('storeEffect').disabled=value
    }
    busy(true);status(message);
    try{await task(owner)}
    catch(e){
      if(owner===session)status(e?.name==='QuotaExceededError'?'本机存储空间不足，请释放空间后重试。':'操作失败，请检查图片和浏览器的本地存储权限后重试。',true)
    }finally{
      if(owner===session){owner.busy=false;busy(false)}
    }
  }
  function apply(entry){
    const target=selectedSticker();
    if(!target)return;
    Object.assign(target,effect(entry.settings));
    closeLibrary();refreshStickers();showSize('Size')
  }
  function insert(entry){
    return run(async owner=>{
      const bitmap=await createImageBitmap(entry.png);
      if(session!==owner){bitmap.close();return}
      closeLibrary();
      addSticker(bitmap,entry.name,structuredClone(entry.settings))
    },'正在读取贴纸…')
  }
  function remove(entry){
    if(!confirm('从贴纸库删除「'+entry.name+'」？已添加到视频的贴纸会保留。'))return;
    return run(async owner=>{
      if(owner.db)owner.entries=await transact(owner.db,store=>store.delete(entry.id));
      else{temporary.delete(entry.id);owner.entries=[...temporary.values()]}
      if(owner!==session)return;
      renderLibrary();status('已从贴纸库删除')
    },'正在删除…')
  }
  function renderLibrary(){
    clearItems();
    const target=selectedSticker();
    for(const entry of [...session.entries].reverse()){
      const s=entry.settings,row=tag('div','libraryItem');
      if(entry.png){
        const img=tag('img','libraryThumb');
        img.alt='';img.loading='lazy';img.src=URL.createObjectURL(entry.png);row.append(img)
      }else row.append(tag('span','libraryThumb',{static:'◇',heartbeat:'♥',blink:'◐'}[s.Ease]));
      const info=tag('div','libraryInfo');
      const size=(s.Ease==='heartbeat'?s.To+'–':'')+s.Size+'%';
      const time=s.Ease==='static'?'':' · 每轮 '+fixed(animationPeriod(s))+' 秒';
      info.append(tag('b','',entry.name),tag('small','',(entry.png?'贴纸':'特效')+' · '+modes[s.Ease]+' · '+size+time));
      const actions=tag('div','buttons');
      if(entry.png){
        const add=tag('button','primary','添加到本段');
        add.onclick=()=>insert(entry);actions.append(add)
      }
      const use=tag('button',entry.png?'':'primary','套用特效');
      use.disabled=!target;
      use.title=target?'保留当前图片，套用尺寸和动画设置':'请先在编辑器里选中一张贴纸';
      use.onclick=()=>apply(entry);
      const del=tag('button','link remove','删除');
      del.onclick=()=>remove(entry);
      actions.append(use,del);row.append(info,actions);items.append(row)
    }
    if(!session.entries.length)items.append(tag('p','','贴纸库还是空的。选中一张贴纸，点「存入贴纸库」即可收藏。'));
    items.scrollTop=0
  }
  function save(withImage){
    const s=selectedSticker(),name=nameInput.value.trim();
    if(!name){status('请先输入名称。',true);return}
    return run(async owner=>{
      const entry={name,settings:effect(s)};
      if(withImage){
        entry.settings.X=s.X;entry.settings.Y=s.Y;
        entry.png=await snapshot(stickerAssets.get(s.Image).bitmap);
        if(session!==owner)return
      }
      if(owner.db)owner.entries=await transact(owner.db,store=>store.add(entry));
      else{entry.id=++temporaryID;temporary.set(entry.id,entry);owner.entries=[...temporary.values()]}
      if(session!==owner)return;
      renderLibrary();
      el('librarySave').hidden=true;
      status('「'+name+'」已'+(owner.db?'存入贴纸库':'暂存到当前页面')+'。返回编辑后点「保存贴纸」可应用到本段。')
    },'正在保存…')
  }
  function openLibrary(saving){
    pauseSticker();
    session={};
    const s=selectedSticker(),storage=el('libraryStorage');
    storage.textContent='';storage.className='';
    el('librarySave').hidden=!saving;
    if(saving)nameInput.value=stickerAssets.get(s.Image).name.replace(/\.(png|jpe?g|webp)$/i,'').slice(0,48);
    dialog.showModal();
    return run(async owner=>{
      let db;
      try{db=await openDatabase()}catch{db=null}
      if(owner!==session){db?.close();return}
      owner.db=db;
      if(db){
        db.onversionchange=()=>db.close();
        owner.entries=await transact(db)
      }else owner.entries=[...temporary.values()];
      if(owner!==session)return;
      storage.textContent=db?'保存在本机当前浏览器中，清除浏览器数据会删除贴纸库。':'本地存储不可用。贴纸库仅在本页有效，关闭或刷新后会丢失。';
      storage.classList.toggle('warning',!db);
      renderLibrary();
      status(!s&&owner.entries.length?'先选中一张贴纸，就可以为它套用特效。':'')
    },'正在读取贴纸库…')
  }
  el('openLibrary').onclick=()=>openLibrary(false);
  el('saveToLibrary').onclick=()=>openLibrary(true);
  el('storeSticker').onclick=()=>save(true);
  el('storeEffect').onclick=()=>save(false)
})();
