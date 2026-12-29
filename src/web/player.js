'use strict'
const video=$('playback'), landscape=matchMedia('(orientation: landscape)')
let socket, key='', session=null, rtc=null, paired=false, exit=false, locked=false, unmuted=false
let relay=null
let retryTimer, pairTimer, probeTimer, failTimer, hideTimer, ticker, clock=null, lastSource='', wake=null, manual=false
const signal=data=>send(socket,data)
const cached=()=>{try{return sessionStorage.getItem('yc-key')||''}catch{return ''}}
const save=value=>{try{sessionStorage.setItem('yc-key',value)}catch{}}
const shareLink=/^#([\w-]{22})(?:\.([0-9A-F]{64}))?$/
if(shareLink.test(location.hash)) {
  key=location.hash.slice(1,23)
  try { history.replaceState(null,'',location.pathname) } catch {}
} else key=cached()
$('addr').textContent=(location.protocol==='https:'?'已加密 · ':'')+location.host
$('back').hidden=!window.webkit?.messageHandlers?.yc
$('back').onclick=()=>$('leave').click()

const code=$('code'), enter=$('enter')
const hint='输入电脑上显示的 6 位配对码'
const unreachable='连不上电脑，请检查 Wi-Fi，或重新扫电脑上的投屏码'
const messages={
  wrong:'配对码有误或已变更，请核对电脑上的 6 位数字',limit:'尝试次数过多，请稍等一分钟或扫码连接',
  network:'请先连上电脑创建的 Wi-Fi，再扫第二个投屏码',
  reset:'电脑已更新配对码，请重新扫码',busy:'电脑已连接其他设备，请先断开',
  hostLeft:'电脑已退出投屏，请重新打开映窗',nohost:'请先在电脑打开映窗控制台',replaced:'已在其他页面连接'
}
function login(text=hint,{busy='',error=false,invalid=false}={}) {
  $('prompt').textContent=text
  $('prompt').classList.toggle('error',error)
  $('login').hidden=false
  $('watch').hidden=true
  code.setAttribute('aria-invalid',String(invalid))
  code.readOnly=enter.disabled=!!busy
  enter.textContent=busy ? busy+'…' : key && !code.value ? '重新连接' : '连接'
  $('online').textContent=busy || (error?'未连接':'等待配对')
  $('state').classList.remove('up')
}
function closeSocket() {
  clearTimeout(pairTimer);clearTimeout(retryTimer);clearTimeout(probeTimer)
  const old=socket
  socket=null
  old?.close()
}
function lost(ws,text=unreachable) {
  if(ws!==socket || exit)return
  closeSocket()
  if(!paired) {login(text,{error:true});return}
  paired=false;clear()
  login('与电脑的连接中断，正在重连…',{busy:'正在重连'})
  retryTimer=setTimeout(()=>connect(key),1800)
}
// A suspended Safari tab can retain an apparently open socket. Check the
// round trip when coming back, including while waiting for a selected window.
function probe(ws) {
  if(ws!==socket || !paired)return
  clearTimeout(probeTimer)
  if(document.hidden)return
  if(ws.readyState!==1)return lost(ws)
  probeTimer=setTimeout(()=>lost(ws),6000)
  try { ws.send('ping') } catch { lost(ws) }
}
function scheduleProbe(ws) {
  clearTimeout(probeTimer)
  probeTimer=setTimeout(()=>probe(ws),12000)
}
function connect(credential) {
  closeSocket()
  if(!credential) { login();return }
  exit=false
  login('正在连接电脑…',{busy:'连接中'})
  let ws
  try {
    const localTest=location.hostname==='127.0.0.1' && location.protocol==='http:'
    if(!localTest && location.protocol!=='https:')throw Error('Encrypted connection required')
    ws=socket=new WebSocket((localTest?'ws://':'wss://')+location.host+'/join')
  } catch {
    login('无法建立连接，请允许浏览器访问本地网络后重试',{error:true})
    return
  }
  ws.binaryType='arraybuffer'
  // One deadline covers both opening the socket and receiving the pair reply.
  pairTimer=setTimeout(()=>lost(ws,'连接超时，请检查 Wi-Fi 后重试，或重新扫描投屏码'),6000)
  ws.onopen=()=>{
    if(ws!==socket)return
    login('电脑已响应，正在核对配对码…',{busy:'配对中'})
    try { ws.send('pair '+credential) } catch { lost(ws) }
  }
  ws.onmessage=e=>{
    if(ws!==socket) return
    const s=e.data
    if(typeof s!=='string') { if(paired && relay)relay.packet(s);return }
    if(s==='pong' && paired) {shelf.visible(true);scheduleProbe(ws);return}
    if(paired && s.startsWith('library ')) {shelf.receive(JSON.parse(s.slice(8)));return}
    if(paired && s.startsWith('libraryError ')) {shelf.failed(...s.slice(13).split(' '));return}
    if(s.startsWith('s{')) {
      if(paired) receive(JSON.parse(s.slice(1))).catch(()=>{if(rtc) useRelay()})
      return
    }
    if(s.startsWith('paired ')) {
      clearTimeout(pairTimer)
      paired=true
      key=s.slice(7);save(key)
      code.value=''
      $('state').classList.add('up')
      $('login').hidden=true;$('watch').hidden=false
      $('online').textContent='已连接'
      scheduleProbe(ws)
      signal({type:'device',name:/iPhone/.test(navigator.userAgent)?'iPhone':/iPad/.test(navigator.userAgent)?'iPad':/Android/.test(navigator.userAgent)?'Android':'设备'})
      return
    }
    if(messages[s]) {
      closeSocket()
      paired=false;clear();key='';save('')
      login(messages[s],{error:true,invalid:s==='wrong'})
    }
  }
  ws.onerror=ws.onclose=()=>lost(ws)
}
function digits(raw) {
  return raw.replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0)).replace(/[\s-]/g,'')
}
code.oninput=()=>{
  if(enter.disabled || paired)return
  const cleaned=digits(code.value)
  if(cleaned!==code.value)code.value=cleaned
  login()
}
$('codeForm').onsubmit=e=>{
  e.preventDefault()
  if(enter.disabled || paired)return
  const value=digits(code.value)
  if(!value && key) return connect(key)
  if(!/^\d{6}$/.test(value)) {
    const text=!value?'请先填写电脑上的 6 位配对码':/^\d{1,5}$/.test(value)?
      '配对码还差 '+(6-value.length)+' 位，请补齐后再连接':'配对码应为 6 位数字，请检查输入'
    login(text,{error:true,invalid:true})
    code.focus()
    return
  }
  code.value=value
  code.blur()
  key=''
  connect(value)
}
$('leave').onclick=()=>{
  exit=true;paired=false;key='';save('');clear()
  closeSocket()
  login('已断开。重新输入配对码即可连接')
  window.webkit?.messageHandlers?.yc?.postMessage('leave')
}
function clear() {
  shelf.close()
  session=null
  relay?.close();relay=null
  video.hidden=false
  clearTimeout(failTimer);clearInterval(ticker)
  rtc?.close();rtc=null;clock=null;lastSource=''
  detach(video)
  $('wait').hidden=false;$('issue').hidden=true;$('resume').hidden=true
  $('title').textContent='准备就绪';$('detail').textContent='在电脑上选择一个窗口或视频'
  $('audio').disabled=true
  $('screen').classList.remove('cover')
  $('crop').classList.remove('on')
  $('crop').querySelector('span').textContent='填满画面'
  manual=false;locked=false
  if(document.fullscreenElement) document.exitFullscreen().catch(()=>{})
  if(video.webkitDisplayingFullscreen) video.webkitExitFullscreen?.()
  layout(); keepAwake()
}
function keepAwake() {
  window.webkit?.messageHandlers?.yc?.postMessage(session?'live':'idle')
  if(!session || document.hidden) { wake?.release().catch(()=>{});wake=null;return }
  if(navigator.wakeLock && !wake) navigator.wakeLock.request('screen').then(w=>{
    if(!session) w.release().catch(()=>{})
    else wake=w
  }).catch(()=>{})
}
function issue(text) {
  $('issueText').textContent=text
  $('issue').hidden=false
  $('resume').hidden=true
  signal({type:'report',text})
  reveal()
}
function useRelay() {
  if(session?.type!=='cast'||!rtc)return
  const id=session.id
  clearTimeout(failTimer)
  rtc.close();rtc=null
  $('detail').textContent='正在切换兼容传输…'
  signal({type:'compat',id})
  failTimer=setTimeout(()=>issue('没有收到画面，请在电脑确认预览正常，重新连接。'),6000)
}
function seen(cur){
  if(!cur||cur!==rtc||cur.seen||video.paused||!video.videoWidth||video.readyState<2)return
  cur.seen=true
  clearTimeout(failTimer)
  signal({type:'seen',id:cur.id})
  report()
}
$('retry').onclick=()=>signal({type:'retry'})
function openSession(data) {
  const same=!!session
  const resumeFull=manual, resumeLocked=locked
  clear()
  if(same) { manual=resumeFull;locked=resumeLocked }
  session=data
  $('wait').hidden=true
  $('issue').hidden=true
  $('detail').textContent=data.type==='cast'?'正在直连，超时将自动切换…':'正在打开原片…'
  $('audio').disabled=data.audio===false
  video.muted=!unmuted||data.audio===false
  setSound()
  layout();keepAwake()
  ticker=setInterval(report,1400)
}
async function receive(data) {
  if(data.type==='wait') {clear();return}
  if(data.type==='library') {clear();shelf.open(data);return}
  if(data.type==='direct') {
    const src=data.local ? (/^\/media\/[\w-]{22}\.(mp4|mov|m4v|webm|mkv|ogv)$/i.test(data.url)?data.url:null) : readonlyURL(data.url)
    openSession(data)
    $('title').textContent=data.title||'原片直放'
    if(!src) {issue('无效的视频地址');return}
    lastSource=src
    video.autoplay=false;video.preload='auto'
    video.src=src
    video.load()
    failTimer=setTimeout(()=>{ if(session===data&&!video.videoWidth)issue('原片未加载，请检查手机是否能访问该地址或改用固定窗口。') },13000)
    return
  }
  if(data.type==='clock' && session?.type==='direct' && data.id===session.id) {
    clock={...data,received:performance.now()}
    follow()
    return
  }
  if(data.type==='audio' && (session?.type==='cast'||session?.type==='relay')) {
    session.audio=data.audio
    $('audio').disabled=!data.audio
    if(relay)relay.audio(data.audio&&unmuted)
    video.muted=!data.audio||!unmuted;setSound()
    return
  }
  if(data.type==='relay') {
    openSession(data)
    video.hidden=true
    $('title').textContent=data.kind==='browser'?'浏览器标签页':'固定窗口'
    $('detail').textContent='兼容传输 · 正在接收第一帧…'
    const current=relay=new RelayViewer(data.id,$('canvas'))
    if(data.audio && unmuted) current.audio(true)
    failTimer=setTimeout(()=>{
      if(relay===current && !current.count)issue('未收到窗口画面，请还原电脑上的窗口，并查看电脑预览。')
    },5600)
    return
  }
  if(data.type==='cast') {
    openSession(data)
    $('title').textContent=data.kind==='browser'?'浏览器标签页':'固定窗口'
    if(!window.RTCPeerConnection) {signal({type:'compat',id:data.id});return}
    const cur=rtc=connection(signal,data.id), pc=cur.peer
    const media=new MediaStream()
    video.autoplay=true
    pc.ontrack=e=>{
      if(cur!==rtc) return
      const stream=e.streams?.[0] || media
      if(!stream.getTracks().includes(e.track))stream.addTrack(e.track)
      if(video.srcObject!==stream)video.srcObject=stream
      if(e.track.kind==='video') {
        try { if('jitterBufferTarget' in e.receiver) e.receiver.jitterBufferTarget=35 } catch {}
        video.requestVideoFrameCallback?.(()=>seen(cur))
        e.track.onunmute=()=>{ if(cur===rtc) play() }
        play()
      }
    }
    failTimer=setTimeout(()=>{if(rtc===cur && !cur.seen)useRelay()},3000)
    pc.onconnectionstatechange=()=>{
      if(rtc!==cur) return
      if(pc.connectionState==='failed') return useRelay()
      if(pc.connectionState==='disconnected') {
        clearTimeout(failTimer)
        failTimer=setTimeout(()=>{if(cur===rtc&&pc.connectionState!=='connected')useRelay()},2600)
      }
    }
    return
  }
  const cur=rtc
  if(!cur || data.id!==cur.id) return
  if(data.type==='offer' && data.description?.type==='offer') {
    await cur.set(data.description)
    if(rtc!==cur) return
    const answer=await cur.peer.createAnswer()
    await cur.peer.setLocalDescription(answer)
    if(rtc===cur) signal({type:'answer',id:data.id,description:answer})
  } else if(data.type==='ice') {
    // On networks without multicast DNS, try the same sender on the known LAN address.
    const c=data.candidate, addr=location.hostname
    if(c?.candidate && /^\d+\.\d+\.\d+\.\d+$/.test(addr) && / udp /i.test(c.candidate) && / typ host/.test(c.candidate)) {
      const p=c.candidate.split(' ')
      if(p[4]?.endsWith('.local')) {
        p[4]=addr
        await cur.ice({...c,candidate:p.join(' ')})
      }
    }
    await cur.ice(c)
  }
}
function follow() {
  if(!clock || !lastSource || video.readyState<1 || !Number.isFinite(clock.time)) return
  const rate=Math.max(.25,Math.min(4,clock.rate||1))
  let target=clock.time+(clock.paused?0:Math.min(3,(performance.now()-clock.received)/1000)*rate)
  if(Number.isFinite(video.duration)) target=Math.min(target,video.duration)
  const delta=target-video.currentTime
  if(Math.abs(delta)>(clock.paused ? .075 : clock.force ? .22 : .75) && !video.seeking) {
    try {video.currentTime=Math.max(0,target)} catch {}
  }
  const corrected=!clock.paused && Math.abs(delta)>.11 && Math.abs(delta)<.75
  const newRate=rate*(corrected?(delta>0?1.04:.96):1)
  if(Math.abs(video.playbackRate-newRate)>.005) video.playbackRate=newRate
  if(clock.paused) { video.pause();$('resume').hidden=true }
  else if(video.paused && !video.ended && $('resume').hidden) play()
}
async function play() {
  const current=session
  if(!current) return
  try {
    await video.play()
  } catch(e) {
    if(e.name==='AbortError'||session!==current||clock?.paused) return
    if(!video.muted) {
      video.muted=true;setSound()
      try { await video.play();return } catch {}
    }
    if($('issue').hidden) $('resume').hidden=false
  }
}
video.onloadedmetadata=()=>{follow();report()}
video.onplaying=()=>{
  if(!session||relay) return
  if(rtc) {
    if(!video.requestVideoFrameCallback)seen(rtc)
  } else if(video.videoWidth)clearTimeout(failTimer)
  $('resume').hidden=$('issue').hidden=true
  report()
}
video.oncanplay=()=>{if(clock)follow()}
video.onerror=()=>{if(session?.type==='direct' && lastSource)issue('无法播放原片。请检查格式和访问权限，或改用固定窗口。')}
$('resume').onclick=()=>{
  if(!$('audio').disabled) {unmuted=true;video.muted=false;setSound()}
  play()
}
async function report() {
  if(relay)return
  if(!session || !video.videoWidth || !$('issue').hidden) return
  let fps=''
  const cur=rtc
  if(cur) {
    try {
      const stats=await cur.peer.getStats()
      if(cur!==rtc) return
      stats.forEach(s=>{
        if(s.type==='inbound-rtp' && s.kind==='video' && s.framesPerSecond!=null) fps=' · '+Math.round(s.framesPerSecond)+' fps'
      })
    } catch {}
  }
  const size=dims(video)+fps
  $('detail').textContent=(cur?'实时编码':clock?.paused?'原片 · 已暂停':'原片直放')+' · '+size
  signal({type:'report',text:'接收端 '+size})
}
function setSound() {
  const on=!video.muted
  $('audio').classList.toggle('on',on)
  $('audio').querySelector('i').innerHTML=icon(on?'volume':'mute')
  $('audio').querySelector('span').textContent=$('audio').disabled?'无音轨':on?'静音':'开启声音'
  $('tip').textContent=$('audio').disabled?'当前来源未共享声音':'横放手机可自动进入沉浸模式'
}
$('audio').onclick=()=>{
  unmuted=video.muted;video.muted=!unmuted;setSound()
  if(relay)relay.audio(unmuted)
  else if(!clock?.paused) play()
  reveal()
}
$('crop').onclick=()=>{
  const cover=$('screen').classList.toggle('cover')
  $('crop').classList.toggle('on',cover)
  $('crop').querySelector('span').textContent=cover?'完整画面':'填满画面'
  reveal()
}
function reveal() {
  clearTimeout(hideTimer)
  document.body.classList.remove('clean')
  if(document.body.classList.contains('immersed')) hideTimer=setTimeout(()=>document.body.classList.add('clean'),3200)
}
function layout() {
  const full=!!session&&(manual||(landscape.matches&&!locked))
  document.body.classList.toggle('immersed',full)
  $('expand').querySelector('i').innerHTML=icon(full?'fit':'full')
  $('expand').querySelector('span').textContent=full?'退出全屏':'全屏观看'
  reveal()
}
$('expand').onclick=()=>{
  if(document.body.classList.contains('immersed')) {
    manual=false;locked=true
    if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})
  } else {
    manual=true;locked=false
    if(document.documentElement.requestFullscreen)document.documentElement.requestFullscreen().catch(()=>{})
    else if(video.webkitEnterFullscreen && video.videoWidth && !rtc) {
      try {video.webkitEnterFullscreen()} catch {}
    }
  }
  layout()
}
document.addEventListener('fullscreenchange',()=>{
  if(!document.fullscreenElement && manual) {manual=false;locked=true;layout()}
})
video.addEventListener('webkitendfullscreen',()=>{manual=false;locked=true;layout();if(!clock?.paused)play()})
const orientationChanged=()=>{locked=false;layout()}
if(landscape.addEventListener) landscape.addEventListener('change',orientationChanged)
else landscape.addListener?.(orientationChanged)
$('screen').onclick=()=>{
  if(!document.body.classList.contains('immersed')) return
  if(document.body.classList.contains('clean')) reveal()
  else document.body.classList.add('clean')
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)shelf.visible(false)
  keepAwake()
  if(document.hidden || exit || !paired) return
  probe(socket)
  if(!paired)return
  if(relay) { if(performance.now()-relay.last>3000)signal({type:'retry'}) }
  else if(session?.type==='direct') signal({type:'sync'})
  else if(rtc?.peer.connectionState==='connected') play()
  else if(session)signal({type:'retry'})
})
window.addEventListener('pagehide',()=>{exit=true;paired=false;closeSocket();clear()})
window.addEventListener('hashchange',()=>{if(shareLink.test(location.hash)) location.reload()})
window.addEventListener('pageshow',e=>{if(e.persisted){exit=false;connect(key)}})
clear()
$('reload').hidden=true
$('codeForm').hidden=false
connect(key)
