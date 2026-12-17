'use strict'
class RelayViewer {
  constructor(id,canvas) {
    this.id=id
    this.canvas=canvas
    this.ctx=canvas.getContext('2d',{alpha:false})
    this.ready=true
    this.count=0
    this.t0=performance.now()
    this.last=0
    this.from=0
    this.queue=0
    this.drawn=0
  }
  packet(bytes){
    if(!this.ready || bytes.byteLength<=12)return
    const [kind,id,seq]=new Uint32Array(bytes,0,3)
    if(id!==this.id)return
    if(kind===2) { this.pcm(bytes,seq);return }
    if(kind!==1 || seq<=this.drawn)return
    const frame=new Blob([new Uint8Array(bytes,12)],{type:'image/jpeg'})
    const url=URL.createObjectURL(frame)
    const img=new Image()
    img.onload=()=>{
      URL.revokeObjectURL(url)
      if(!this.ready||seq<=this.drawn)return
      this.drawn=seq
      const {naturalWidth:w,naturalHeight:h}=img
      if(this.canvas.width!==w||this.canvas.height!==h) {
        this.canvas.width=w;this.canvas.height=h
      }
      this.ctx.drawImage(img,0,0)
      this.canvas.hidden=false
      $('issue').hidden=true
      this.last=performance.now()
      this.count++
      signal({type:'ack',id:this.id,seq})
      if(this.count===1||this.last-this.t0>1150) {
        const fps=this.count===1?'':' · '+Math.round((this.count-this.from)*1000/(this.last-this.t0))+' fps'
        this.from=this.count;this.t0=this.last
        const label='兼容传输 · '+w+' × '+h+fps
        $('detail').textContent=label
        signal({type:'report',text:label})
      }
    }
    img.onerror=()=>{URL.revokeObjectURL(url)}
    img.src=url
  }
  audio(on) {
    if(!on) {
      this.audioCtx?.close().catch(()=>{})
      this.audioCtx=null
      this.queue=0
      return
    }
    try {
      if(!this.audioCtx) this.audioCtx=new (window.AudioContext||window.webkitAudioContext)()
      this.audioCtx.resume().catch(()=>toast('请再点一次开启声音'))
    } catch {toast('浏览器无法播放声音，请用 Chrome 或 Safari 打开')}
  }
  pcm(bytes,rate) {
    const a=this.audioCtx
    if(!a||a.state!=='running'||rate<8000||rate>96000||bytes.byteLength%4!==0)return
    if(this.queue>a.currentTime+.25)return
    const samples=new Int16Array(bytes,12)
    const chunk=a.createBuffer(2,samples.length/2,rate)
    for(let ch=0;ch<2;ch++){
      const out=chunk.getChannelData(ch)
      for(let i=0;i<out.length;i++)out[i]=samples[2*i+ch]/32768
    }
    const src=a.createBufferSource()
    src.buffer=chunk;src.connect(a.destination)
    if(this.queue<a.currentTime+.003)this.queue=a.currentTime+.07
    src.start(this.queue)
    this.queue+=chunk.duration
  }
  close(){
    this.ready=false
    this.audio(false)
    this.canvas.hidden=true
    this.canvas.width=this.canvas.height=1
  }
}
