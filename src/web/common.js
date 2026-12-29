'use strict'
const $ = id => document.getElementById(id)
const icons = {
  shield:'M12 2 3.5 5.5v6c0 4.6 3.4 8.5 8.5 10.5 5.1-2 8.5-5.9 8.5-10.5v-6L12 2ZM8 12l2.6 2.6L16 9',
  folder:'M3 7a2 2 0 0 1 2-2h5l2.5 2.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18',
  back:'M19 12H5m6-6-6 6 6 6',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  next:'M5 5l10 7-10 7zM19 5v14',
  prev:'M19 5 9 12l10 7zM5 5v14',
  crop:'M3 6h13q2 0 2 2v13M6 3v13q0 2 2 2h13',
  help:'M12 22a10 10 0 1 0 0-20 10 10 0 1 0 0 20 M9 9a3 3 0 1 1 5 2.24c-1.4 1-2 1.4-2 2.76M12 17h.01',
  quit:'M12 2v10 M6 5a9 9 0 1 0 12 0',
  window:'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM2 9h20M6 6.5h.05m2.95 0h.05',
  tab:'M2 5h8l2 3h10v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM15 4h5q2 0 2 2M2 12h20',
  globe:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20Z',
  film:'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM10 9l5 3-5 3z',
  link:'M10 13a5 5 0 0 0 7 .1l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.1l-3 3a5 5 0 0 0 7 7l2-2',
  phone:'M7.5 2h9A2.5 2.5 0 0 1 19 4.5v15a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 19.5v-15A2.5 2.5 0 0 1 7.5 2ZM10.5 18.5h3',
  copy:'M9 8h10q2 0 2 2v10q0 2-2 2H9q-2 0-2-2V10q0-2 2-2Zm7-4a2 2 0 0 0-2-2H5Q3 2 3 4v11',
  refresh:'M20 4v6h-6M4 20v-6h6M20 10a8.4 8.4 0 0 0-15-3m-1 7a8.4 8.4 0 0 0 15 3',
  signal:'M4 20v-2m5 2v-6m5 6V9m5 11V4',
  volume:'M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8M19 4a11 11 0 0 1 0 16',
  mute:'M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5',
  full:'M3 9V3h6M3 15v6h6M15 3h6v6m-6 12h6v-6',
  fit:'M9 3v6H3m6 12v-6H3M21 9h-6V3m6 12h-6v6',
  wand:'M3 17 15 5l4 4L7 21ZM12 8l4 4M6 2v5M3.5 4.5h5M20 14v5m-2.5-2.5h5',
  close:'M6 6l12 12M18 6 6 18',
  check:'M4 12l5 5L20 6',
  stop:'M5 6q0-1 1-1h12q1 0 1 1v12q0 1-1 1H6q-1 0-1-1Z',
  play:'M6 4 20 12 6 20Z',
  cast:'M3 8V6q0-2 2-2h14q2 0 2 2v12q0 2-2 2h-5M3 12a8 8 0 0 1 8 8m-8-4a4 4 0 0 1 4 4m-4 0h.1',
  arrow:'M9 6l6 6-6 6',
  wifi:'M2 9a15.5 15.5 0 0 1 20 0M5.5 12.5a10.5 10.5 0 0 1 13 0M9 16a5 5 0 0 1 6 0M12 19h.01'
}
function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[name]+'"/></svg>'
}
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon))
let toastTimer
function toast(text) {
  $('toast').textContent = text
  $('toast').hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(()=>$('toast').hidden=true,4200)
}
function send(socket,data) {
  if (socket?.readyState===1) socket.send(typeof data==='string'?data:'s'+JSON.stringify(data))
}
function readonlyURL(raw) {
  try {
    const url = new URL(raw)
    const fixture=location.hostname==='127.0.0.1' && url.hostname==='127.0.0.1' && url.protocol==='http:'
    if ((url.protocol==='https:' || fixture) && !url.username && !url.password && url.href.length<8000) return url.href
  } catch {}
  return null
}
function dims(video) { return video.videoWidth ? video.videoWidth+' × '+video.videoHeight : '读取中' }
function detach(video) {
  video.pause()
  video.srcObject=null
  video.removeAttribute('src')
  video.load()
}
function connection(sendSignal, id) {
  const peer = new RTCPeerConnection({iceServers:[],bundlePolicy:'max-bundle'})
  const queued = []
  const key = id
  peer.onicecandidate = e=>{ if(e.candidate) sendSignal({type:'ice',id:key,candidate:e.candidate.toJSON()}) }
  const add = async candidate=>{
    try { await peer.addIceCandidate(candidate) } catch {}
  }
  return {
    id,peer,
    async ice(candidate) {
      if (peer.remoteDescription) await add(candidate)
      else if(queued.length<64) queued.push(candidate)
    },
    async set(description) {
      await peer.setRemoteDescription(description)
      for(const candidate of queued.splice(0)) await add(candidate)
    },
    close() {
      peer.onconnectionstatechange=peer.onicecandidate=peer.ontrack=null
      peer.close()
    }
  }
}
