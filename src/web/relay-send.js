'use strict'
// Local binary transport for networks on which the ICE media path cannot open.
// One complete JPEG or one chunk of stereo PCM per message. Never queue old video.
class RelaySender {
  constructor(source,ws,id,preview) {
    this.id=id
    this.source=source
    this.video=preview
    this.ws=ws
    this.track=source.stream.getVideoTracks()[0]
    this.canvas=new OffscreenCanvas(1,1)
    this.ctx=this.canvas.getContext('2d',{alpha:false})
    this.sent=0
    this.consumed=0
    this.last=0
    this.receipt=performance.now()
    this.ready=true
    this.quality=.88
  }
  start() {
    this.attachAudio().catch(()=>{ if(this.ready) signal({type:'audio',audio:false}) })
    if(window.MediaStreamTrackProcessor) this.consume().catch(()=>{})
    // Static windows may deliver no new frame at the instant of switching.
    this.pulse=setInterval(()=>{
      if(this.video.readyState>=2 && (!this.reader || performance.now()-this.last>500))
        this.paint(this.video)
    },40)
    if(this.video.readyState>=2)this.paint(this.video)
  }
  async consume(){
    let reader
    try {
      reader=this.reader=new MediaStreamTrackProcessor({track:this.track,maxBufferSize:1}).readable.getReader()
      while(this.ready) {
        const {done,value}=await reader.read()
        if(done)break
        try { if(this.ready) this.paint(value) } finally { value.close() }
      }
    } finally { this.reader=null }
  }
  async paint(frame) {
    if(!this.ready||this.busy||this.ws.readyState!==1||this.ws.bufferedAmount>400000||this.track.readyState!=='live')return
    const now=performance.now()
    if(now-this.last<27 || (this.sent-this.consumed>=3 && now-this.receipt<1050)) return
    if(this.sent-this.consumed>=3) this.receipt=now
    const width=frame.displayWidth||frame.videoWidth, height=frame.displayHeight||frame.videoHeight
    if(!width||!height)return
    this.busy=true
    try {
      if(this.canvas.width!==width || this.canvas.height!==height) {
        this.canvas.width=width;this.canvas.height=height
      }
      this.ctx.drawImage(frame,0,0,width,height)
      this.last=now
      const jpeg=await this.canvas.convertToBlob({type:'image/jpeg',quality:this.quality})
      if(!this.ready||this.ws.readyState!==1)return
      if(jpeg.size>6200000){this.quality=Math.max(.42,this.quality-.15);return}
      const packet=new Blob([new Uint32Array([1,this.id,++this.sent]),jpeg])
      this.ws.send(packet)
      if(this.sent-this.consumed>=3)this.quality=Math.max(.70,this.quality-.03)
      else this.quality=Math.min(.91,this.quality+.004)
    } catch {
      if(this.ready && !this.error) {
        this.error=true
        toast('兼容画面不可用，请检查原窗口是否可见')
      }
    } finally { this.busy=false }
  }
  ack(n) {
    if(Number.isInteger(n)&&n>this.consumed&&n<=this.sent) {
      this.consumed=n
      this.receipt=performance.now()
    }
  }
  async attachAudio(){
    const track=this.source.stream.getAudioTracks()[0]
    if(!track) return
    const ctx=this.audio=new AudioContext({sampleRate:48000,latencyHint:'interactive'})
    await ctx.audioWorklet.addModule('/samples.js')
    if(!this.ready)return
    const node=this.packer=new AudioWorkletNode(ctx,'yc-samples')
    node.port.onmessage=e=>{
      if(!this.ready||!track.enabled||this.ws.readyState!==1||this.ws.bufferedAmount>700000) return
      this.ws.send(new Blob([new Uint32Array([2,this.id,ctx.sampleRate]),e.data]))
    }
    this.input=ctx.createMediaStreamSource(new MediaStream([track]))
    this.input.connect(node).connect(ctx.destination)
    await ctx.resume()
  }
  close(){
    this.ready=false
    clearInterval(this.pulse)
    this.reader?.cancel().catch(()=>{})
    this.input?.disconnect()
    this.packer?.disconnect()
    this.audio?.close().catch(()=>{})
  }
}
