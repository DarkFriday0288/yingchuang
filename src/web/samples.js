class SamplePacker extends AudioWorkletProcessor {
  constructor() {
    super()
    this.pos=0
    this.pcm=new Int16Array(2048)
  }
  process(inputs) {
    const input=inputs[0]
    if(!input?.[0])return true
    for(let i=0;i<input[0].length;i++) {
      for(let c=0;c<2;c++) {
        const sample=(input[c]||input[0])[i]
        this.pcm[this.pos++]=Math.max(-32768,Math.min(32767,sample*32767))
      }
      if(this.pos===this.pcm.length) {
        this.port.postMessage(this.pcm.buffer,[this.pcm.buffer])
        this.pcm=new Int16Array(2048)
        this.pos=0
      }
    }
    return true
  }
}
registerProcessor('yc-samples',SamplePacker)
