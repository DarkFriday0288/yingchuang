'use strict'
// Runs only in the extension's isolated world on the local console.
function bridge() {
  if(location.hostname!=='127.0.0.1'||location.pathname!=='/'||Number(location.port)<5788||
     Number(location.port)>5807||document.title!=='映窗 · 网页与窗口投屏'||
     !document.getElementById('apPanel')||!document.querySelector('[data-controller="ready"]')) return false
  if(globalThis.ycBridge) return true
  globalThis.ycBridge=true
  let current=''
  window.addEventListener('yc-release',event=>{ if(event.detail===current) current='' })
  chrome.runtime.onMessage.addListener((message,sender,answer)=>{
    if(sender.id!==chrome.runtime.id||!message.data||!document.querySelector('[data-controller="ready"]'))return
    const d=message.data
    if(d.action==='open') current=d.id
    else if(d.action!=='error' && d.id!==current) {answer(false);return}
    window.dispatchEvent(new CustomEvent('yc-web',{detail:JSON.stringify(d)}))
    answer(true)
  })
  return true
}
// Executed once after the user clicks the extension on the desired tab.
function startSource(controller,id) {
  if(globalThis.ycStop) { globalThis.ycStop(true);return 'stopped' }
  const tell=data=>chrome.runtime.sendMessage({controller,data:{id,...data}}).catch(()=>false)
  const candidates=[...document.querySelectorAll('video')].filter(v=>v.videoWidth&&v.videoHeight)
  const score=v=>(v.paused?0:1e9)+v.clientWidth*v.clientHeight
  const video=candidates.sort((a,b)=>score(b)-score(a))[0]
  const url=video?.currentSrc||video?.src||''
  if(/^http:\/\//i.test(url) && !/^http:\/\/127\.0\.0\.1(?::\d+)?\//.test(url)){
    tell({action:'error',message:'该原片没有 HTTPS 加密。请改用固定窗口。'})
    return 'unavailable'
  }
  if(!video || !/^https?:\/\//i.test(url) || url.length>7900 || video.mediaKeys ||
    !Number.isFinite(video.duration) || /\.m3u8(\?|$)|\.mpd(\?|$)/i.test(url)) {
    tell({action:'error',message:'未找到可直接播放的原片。请先播放视频，或改用固定窗口。'})
    return 'unavailable'
  }
  const state=()=>({time:video.currentTime,rate:video.playbackRate,paused:video.paused||video.readyState<3||video.ended,size:video.videoWidth+' × '+video.videoHeight})
  let interval,done=false
  const events=['play','playing','waiting','pause','seeking','seeked','ratechange','ended','emptied']
  const close=(notify=true)=>{
    if(done)return
    done=true
    clearInterval(interval)
    events.forEach(n=>video.removeEventListener(n,tick))
    window.removeEventListener('pagehide',unload)
    if(notify)tell({action:'end'})
    else tell({action:'clear'})
    delete globalThis.ycStop
  }
  const unload=()=>close()
  const tick=async evt=>{
    if(done)return
    if(!video.isConnected||video.currentSrc!==url||video.mediaKeys) { close();return }
    const ok=await tell({action:'tick',force:!!evt,state:state()})
    if(!ok)close(false)
  }
  globalThis.ycStop=close
  window.addEventListener('pagehide',unload)
  tell({action:'open',url,title:document.title.slice(0,100),state:state()}).then(ok=>{
    if(!ok||done){close(false);return}
    events.forEach(n=>video.addEventListener(n,tick))
    interval=setInterval(tick,900)
  })
  return 'live'
}
function badge(tabId,text,title) {
  chrome.action.setTitle({tabId,title}).catch(()=>{})
  chrome.action.setBadgeText({tabId,text}).catch(()=>{})
  chrome.action.setBadgeBackgroundColor({tabId,color:text==='ON'?'#137c62':'#c64e29'}).catch(()=>{})
}
chrome.runtime.onMessage.addListener((msg,sender,answer)=>{
  if(sender.id!==chrome.runtime.id || !sender.tab || !msg.data) return
  if(['end','clear'].includes(msg.data.action))badge(sender.tab.id,'','用映窗同步当前视频')
  if(msg.data.action==='clear'){answer(true);return}
  chrome.tabs.sendMessage(msg.controller,{data:msg.data}).then(answer).catch(()=>answer(false))
  return true
})
chrome.action.onClicked.addListener(async tab=>{
  try {
    const list=await chrome.tabs.query({url:'http://127.0.0.1/*'})
    let controller
    for(const item of list) {
      if(item.id===tab.id || item.title!=='映窗 · 网页与窗口投屏') continue
      const result=await chrome.scripting.executeScript({target:{tabId:item.id},func:bridge}).catch(()=>[])
      if(result[0]?.result){controller=item.id;break}
    }
    if(!controller) {badge(tab.id,'!','先在同一个浏览器打开映窗控制台');return}
    const response=await chrome.scripting.executeScript({target:{tabId:tab.id},func:startSource,args:[controller,crypto.randomUUID()]})
    const result=response[0]?.result
    if(result==='live')badge(tab.id,'ON','再次点击停止同步')
    else if(result==='unavailable')badge(tab.id,'!','暂不支持原片，请用固定窗口')
    else badge(tab.id,'','用映窗同步当前视频')
  } catch {badge(tab.id,'!','不能在此页面使用，请用固定窗口')}
})
