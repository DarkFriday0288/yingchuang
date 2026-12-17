'use strict'
const v = $('preview')
let socket, key='', mobile=false, active=null, rtc=null, seq=0, selection=0, stopped=false
let sound=true, lastStats=null, reconnectTimer=0, safe=false
let relay=null, guard=0, preferRelay=false
const signal = data => { if(mobile) send(socket,data) }
function blocked(message) {
  $('notice').textContent=message
  $('notice').hidden=!message
}
function status(text,up=false) {
  $('online').textContent=text
  $('state').classList.toggle('up',up)
}
function link() { return 'http://'+$('lan').value+'/play#'+key }
function qr() {
  if ($('lan').value && key) renderQR($('qr'),link())
}
function paired(ip) {
  mobile=!!ip
  $('pairing').hidden=mobile||hot.mode
  $('connected').hidden=!mobile
  $('deviceIP').textContent=ip||''
  $('device').textContent='手机已连接'
  $('recv').textContent=active?'正在连接画面':'等待选择来源'
  $('renew').hidden=mobile||hot.mode
  if(!mobile) {closeRTC();preferRelay=false}
  hot.update()
}
function connect() {
  const ws = socket = new WebSocket('ws://'+location.host+'/control')
  ws.onmessage = e=>{
    if(ws!==socket) return
    const s = e.data, [cmd,a,b,c] = s.split(' ')
    if (s.startsWith('s{')) { receive(JSON.parse(s.slice(1))).catch(()=>{}); return }
    switch (cmd) {
      case 'ready': {
        key=a; $('pin').textContent=b
        const prev=$('lan').value
        const ips=(c||'').split(',').filter(Boolean).map(ip=>ip.includes(':')?ip:ip+':'+location.port)
        $('lan').replaceChildren(...ips.map(ip=>new Option(ip,ip)))
        if (ips.includes(prev)) $('lan').value=prev
        $('lan').disabled=ips.length<2
        $('copy').disabled=!ips.length
        $('qr').hidden=!ips.length
        $('duplicate').close()
        paired(null)
        const resumed=!safe
        safe=true
        document.body.dataset.controller='ready'
        if(resumed && hot.mode)hot.load()

        if (ips.length) {
          blocked(''); qr(); status('局域网已就绪',true)
        } else {
          blocked(hot.mode?'':'未检测到局域网地址。可以直接点「电脑热点」，或接入局域网后重启映窗。')
          status('未连入局域网')
        }
        if(hot.running)hot.update()
        break
      }
      case 'retryLocal': case 'localFallback': case 'prefs': case 'saved': case 'prefsError':
      case 'wifi': case 'access': case 'waiting': case 'off': case 'apError': case 'attached':
        if(cmd==='attached') { $('lan').selectedIndex=0; qr() }
        hot.message(s);break
      case 'online': paired(a); announce(); break
      case 'offline': paired(null); break
      case 'file':
        begin({type:'file',url:a,title:s.slice(6+a.length)})
        break
      case 'fileError': toast('无法读取文件，请选择电脑上可播放的 MP4 或 MOV 视频'); break
      case 'missing': $('source').close(); toast('请将「网页原片扩展」文件夹放到映窗程序旁边'); break
      case 'duplicate': $('duplicate').showModal(); break
      case 'replaced':
        delete document.body.dataset.controller
        stop(); safe=false; stopped=true
        status('已在其他页面接管'); blocked('投屏已在其他页面接管，可以关闭此页。')
        ws.close(); break
    }
  }
  ws.onclose = ()=>{
    if(ws!==socket) return
    delete document.body.dataset.controller
    safe=false; hot.disconnect(); stop(); paired(null)
    if(!stopped) {
      status('连接已断开')
      blocked('连接已中断，投屏已停止。请确认映窗正在运行，正在尝试重新连接…')
      reconnectTimer=setTimeout(connect,2300)
    }
  }
}

async function receive(data) {
  if(!mobile) return
  if(data.type==='device') {
    $('device').textContent=['iPhone','iPad','Android'].includes(data.name)?data.name+' 已连接':'设备已连接'
  } else if(data.type==='retry') announce()
  else if(data.type==='ack' && relay?.id===data.id) relay?.ack(data.seq)
  else if(data.type==='seen' && rtc && rtc.id===data.id) clearTimeout(guard)
  else if(data.type==='compat' && rtc && rtc.id===data.id) compat()
  else if(data.type==='sync') sync(true)
  else if(data.type==='report' && typeof data.text==='string') $('recv').textContent=data.text.slice(0,55)
  else if(rtc && data.id===rtc.id) {
    if(data.type==='answer' && data.description?.type==='answer') await rtc.set(data.description)
    else if(data.type==='ice') await rtc.ice(data.candidate)
  }
}
function closeRTC() {
  clearTimeout(guard)
  relay?.close();relay=null
  $('transport').hidden=true
  rtc?.close()
  rtc=null
  lastStats=null
}
function compat() {
  if(!mobile || !active?.stream || relay)return
  closeRTC()
  preferRelay=true
  const id=++seq
  $('transport').hidden=false
  $('transport').textContent='重试低延迟直连'
  $('recv').textContent='正在切换兼容传输…'
  signal({type:'relay',kind:active.type,id,audio:active.stream.getAudioTracks().some(t=>t.enabled)})
  relay=new RelaySender(active,socket,id,v)
  relay.start()
  info()
}
$('transport').onclick=()=>{
  if(relay){preferRelay=false;announce()}
  else compat()
}
function stop(next=null) {
  const old=active
  active=null
  ++selection
  closeRTC()
  if(old?.stream) old.stream.getTracks().forEach(t=>t.stop())
  if(old?.type==='external') {
    window.dispatchEvent(new CustomEvent('yc-release',{detail:old.extId}))
  }
  if(next?.type!=='file' && (safe || old)) send(socket,'unload')
  detach(v)
  if(!next && old) signal({type:'wait'})
  if(!next) {

    view()
    $('recv').textContent='等待选择来源'
  }
}
function view() {
  const stream=active?.stream, external=active?.type==='external'
  $('pinned').hidden=active?.type!=='window'
  $('sources').hidden=active?.type==='window'
  $('hero').hidden=!!active
  v.hidden=!active || external
  v.controls=!!active && !stream && !external
  $('zoom').hidden=!stream
  $('external').hidden=!external
  $('stop').hidden=!active
  $('profileBox').hidden=!!active&&!stream
  $('indicator').classList.toggle('live',!!active)
  $('audio').hidden=!!active&&!stream
  $('audio').setAttribute('aria-checked',String(sound))
  $('audio').querySelector('i').innerHTML=icon(sound?'volume':'mute')
  $('title').textContent=active?.title||'等待选择来源'
  $('title').title=$('title').textContent
  for(const [id,kind] of Object.entries({window:'window',tab:'browser',local:'file',web:'link'}))
    $(id).classList.toggle('active',kind===active?.type||(id==='web'&&external))
  info()
}
function info() {
  if(!active) { $('detail').textContent='可以先扫码，也可以先选窗口'; return }
  if(active.stream) {
    const hasAudio=active.stream.getAudioTracks().some(t=>t.enabled&&t.readyState==='live')
    const track=active.stream.getVideoTracks()[0]
    const st=track.getSettings()
    const size=st.width ? st.width+' × '+st.height : dims(v)
    const meta=lastStats?.label
    $('detail').textContent=[track.muted?'来源已暂停':relay?'兼容传输':'实时编码',size,meta,hasAudio?'含声音':'无声音'].filter(Boolean).join(' · ')
  } else {
    const size=active.type==='external' ? active.state.size : dims(v)
    $('detail').textContent='原片直放 · 不转码'+(size?' · '+size:'')+(active.error?' · '+active.error:'')
  }
}
async function pollStats() {
  info()
  const cur=rtc
  if(!cur || cur.peer.connectionState!=='connected') return
  try {
    const report=await cur.peer.getStats()
    if(rtc!==cur) return
    report.forEach(s=>{
      if(s.type!=='outbound-rtp'||s.kind!=='video') return
      const before=lastStats
      const mb=before && s.timestamp>before.at ? (s.bytesSent-before.bytes)*.008/(s.timestamp-before.at) : null
      const label=[s.framesPerSecond!=null?Math.round(s.framesPerSecond)+' fps':'',mb>0?mb.toFixed(1)+' Mbps':''].filter(Boolean).join(' · ')
      lastStats={at:s.timestamp,bytes:s.bytesSent,label}
    })
    info()
  } catch {}
}

function begin(source) {
  stop(source)
  active=source
  source.id=++seq
  view()
  if(source.stream) {
    v.muted=true
    v.srcObject=source.stream
    const track=source.stream.getVideoTracks()[0]
    track.onended=()=>{if(active===source) stop()}
    track.onmute=track.onunmute=info
    v.play().catch(()=>{})
  } else if(source.type!=='external') {
    v.muted=true
    v.src=source.url
    v.play().catch(()=>{})
  }
  announce()

}
function sync(force=false) {

  if(!active || !mobile || active.stream) return
  const state=active.type==='external' ? active.state : {
    time:v.currentTime,rate:v.playbackRate,paused:v.paused||v.ended||v.readyState<3,ended:v.ended
  }
  signal({type:'clock',id:active.id,...state,force})
}
function announce() {
  if(!mobile) return
  if(!active) return signal({type:'wait'})
  $('recv').textContent='正在连接画面'
  if(active.stream) {
    if(preferRelay) {closeRTC();compat();return}
    const target=active
    cast().catch(err=>{ if(active===target && !relay && err.name!=='InvalidStateError') compat() })
  }
  else {
    signal({type:'direct',id:active.id,url:active.url,local:active.type==='file',title:active.title})
    sync(true)
  }
}
async function tune(transceiver) {
  const sender=transceiver.sender
  if(!sender.track) return
  const p=sender.getParameters()
  if(!p.encodings?.length) return
  p.encodings[0].maxFramerate=Number($('profile').value)
  p.encodings[0].maxBitrate=65000000
  p.degradationPreference='maintain-resolution'
  try { await sender.setParameters(p) } catch {}
}
async function cast() {
  closeRTC()
  const source=active
  const id=++seq
  const cur=rtc=connection(signal,id), pc=cur.peer
  $('transport').hidden=false
  $('transport').textContent='切换到兼容传输'
  guard=setTimeout(()=>{if(cur===rtc)compat()},4800)
  signal({type:'cast',id,kind:source.type,audio:source.stream.getAudioTracks().some(t=>t.enabled)})
  const track=source.stream.getVideoTracks()[0]
  const tx=pc.addTransceiver(track,{direction:'sendonly',streams:[source.stream]})
  try {
    const codecs=RTCRtpSender.getCapabilities('video').codecs
    const pref=c=>c.mimeType.toLowerCase()==='video/h264'?0:1
    tx.setCodecPreferences(codecs.slice().sort((a,b)=>pref(a)-pref(b)))
  } catch {}
  for (const audio of source.stream.getAudioTracks()) pc.addTrack(audio,source.stream)
  cur.video=tx
  pc.onconnectionstatechange=()=>{
    if(cur!==rtc) return
    if(pc.connectionState==='connected') tune(tx)
    if(pc.connectionState==='failed') compat()
  }
  const offer=await pc.createOffer()
  if(rtc!==cur) return
  await pc.setLocalDescription(offer)
  if(rtc!==cur) return
  signal({type:'offer',id,description:offer})
}
async function capture(kind) {
  if(!safe) return toast('请先启动映窗并连接控制台')
  if(!navigator.mediaDevices?.getDisplayMedia) return toast('请在电脑 Chrome 或 Edge 中使用')
  const id=++selection
  let stream
  try {
    const fps=Number($('profile').value)
    stream=await navigator.mediaDevices.getDisplayMedia({
      video:{displaySurface:kind,frameRate:{ideal:fps,max:fps}},
      audio:sound?{echoCancellation:false,noiseSuppression:false,autoGainControl:false}:false,
      monitorTypeSurfaces:'exclude',selfBrowserSurface:'exclude',surfaceSwitching:'exclude',
      systemAudio:'exclude',windowAudio:'window'
    })
    const track=stream.getVideoTracks()[0]
    const surface=track?.getSettings().displaySurface
    if(id!==selection || !safe || surface!==kind || track.readyState!=='live') {
      stream.getTracks().forEach(t=>t.stop())
      if(id===selection) toast(kind==='window'?'只接受单个应用窗口，请在「窗口」中选择':'只接受单个网页，请在「标签页」中选择')
      return
    }
    track.contentHint='motion'
    const name=kind==='window'?'应用窗口':'浏览器标签页'
    const label=track.label
    const title=label && !/^(window|screen|web-contents)(:|-media-stream:)|^[\w+/=-]{30,}$/i.test(label)?label:name
    begin({type:kind,title,stream})
    if(sound&&!stream.getAudioTracks().length) toast('当前来源没有音轨，仅同步画面')
  } catch(e) {
    stream?.getTracks().forEach(t=>t.stop())
    if(e.name!=='NotAllowedError' && e.name!=='AbortError') toast('无法读取画面，请检查窗口是否可见，再重新选择')
  }
}
$('profile').onchange=async()=>{
  if(!active?.stream) return
  const fps=Number($('profile').value)
  try {
    await active.stream.getVideoTracks()[0].applyConstraints({frameRate:{ideal:fps,max:fps}})
    if(rtc?.video) await tune(rtc.video)
  } catch { toast('帧率调整未生效，请重新选择窗口') }
}
$('audio').onclick=()=>{
  sound=!sound
  if(active?.stream) {
    const audio=active.stream.getAudioTracks()
    audio.forEach(track=>track.enabled=sound)
    signal({type:'audio',audio:!!audio.length&&sound})
    if(sound&&!audio.length) toast('请重新选择来源，并在浏览器中勾选共享音频')
  }
  view()
}
$('change').onclick=$('window').onclick=$('start').onclick=()=>capture('window')
$('tab').onclick=()=>capture('browser')
$('local').onclick=()=>safe?send(socket,'pick'):toast('请先连接映窗')
$('web').onclick=()=>$('source').showModal()
$('folder').onclick=()=>send(socket,'extension')
$('help').onclick=()=>$('guide').showModal()
document.querySelectorAll('[data-dismiss]').forEach(el=>el.onclick=()=>el.closest('dialog').close())
$('stop').onclick=()=>stop()
$('zoom').onclick=()=>v.requestFullscreen().catch(()=>toast('浏览器不支持全屏'))
$('urlForm').onsubmit=e=>{
  e.preventDefault()
  const url=readonlyURL($('url').value.trim())
  if(!url||!safe) return
  $('source').close()
  begin({type:'link',title:new URL(url).hostname+' · 网页原片',url})
  $('url').value=''
}
$('take').onclick=()=>send(socket,'take')
$('duplicate').oncancel=e=>e.preventDefault()
$('lan').onchange=qr
$('copy').onclick=async()=>{
  try { await navigator.clipboard.writeText(link()); toast('已复制观看链接，请只发给自己的设备') }
  catch { prompt('复制观看链接',link()) }
}
$('kick').onclick=$('renew').onclick=()=>{closeRTC();send(socket,'reset')}
$('quit').onclick=()=>{
  if((active||hot.running) && !confirm('退出会停止投屏，并关闭映窗创建的热点。确定退出吗？')) return
  stop(); stopped=true; clearTimeout(reconnectTimer)
  send(socket,'quit'); safe=false; hot.mode=false;hot.reset()
  $('qr').hidden=true; $('pin').textContent='------'; key=''
  status('映窗已退出'); blocked('映窗已退出。可以关闭此页，再次使用请双击映窗.exe。')
}
for(const name of ['play','playing','pause','seeking','seeked','waiting','ratechange','ended','loadedmetadata']) {
  v.addEventListener(name,()=>{ if(active && !active.stream && active.type!=='external') sync(true) })
}
v.onerror=()=>{
  if(active && !active.stream && active.type!=='external' && v.getAttribute('src')) {
    active.error='电脑解码失败'
    info()
    toast('请检查视频格式或直链权限，建议使用 H.264 / AAC 的 MP4')
  }
}
window.addEventListener('yc-web',e=>{
  if(!safe || typeof e.detail!=='string' || e.detail.length>12000) return
  const msg=JSON.parse(e.detail)
  if(msg.action==='error') { $('source').close();toast(msg.message);return }
  if(msg.action==='end' && active?.extId===msg.id) {stop();return}
  if(msg.action==='open' && readonlyURL(msg.url)) {
    $('source').close()
    begin({type:'external',title:msg.title||'网页原片',url:msg.url,extId:msg.id,state:msg.state})
  } else if(active?.type==='external' && active.extId===msg.id && msg.action==='tick') {
    active.state=msg.state
    sync(msg.force)
  }
})
window.addEventListener('pagehide',()=>{stopped=true;stop();socket.close()})
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
setInterval(pollStats,1200)
setInterval(()=>{ if(active?.type!=='external')sync() },1000)
