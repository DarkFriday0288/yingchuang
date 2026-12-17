const {start,delay}=require('./start.cjs')
const assert=require('node:assert/strict')
async function run() {
 const s=await start(49228)
 const {host:h,mobile:m,err}=s
 try {
  await h.evaluate(()=>{
   // Keep the capture real, but suppress all signaling offers to simulate ICE failure.
   window.rtcOffer=RTCPeerConnection.prototype.createOffer
   RTCPeerConnection.prototype.createOffer=()=>new Promise(()=>{})
   navigator.mediaDevices.getDisplayMedia=async()=>{
    const ac=new AudioContext()
    const dest=ac.createMediaStreamDestination(),tone=ac.createOscillator()
    const gain=ac.createGain();gain.gain.value=.01
    tone.connect(gain).connect(dest);tone.start()
    await ac.resume()
    const c=document.createElement('canvas');c.width=1920;c.height=1080
    const g=c.getContext('2d'),pic=await createImageBitmap(await (await fetch('/app.png')).blob())
    const stream=c.captureStream(60),t=stream.getVideoTracks()[0]
    const st=t.getSettings.bind(t)
    t.getSettings=()=>({...st(),displaySurface:'window'})
    stream.addTrack(dest.stream.getAudioTracks()[0])
    window.color='#ff3402'
    const pattern=g.createPattern(pic,'repeat')
    function paint() {
     if(t.readyState==='ended'){ac.close();return}
     g.fillStyle=pattern;g.fillRect(0,0,c.width,c.height)
     g.fillStyle=window.color;g.fillRect(0,0,270,200)
     g.fillStyle='white';g.fillRect((performance.now()/3)%1700,400,180,40)
     requestAnimationFrame(paint)
    }
    paint();return stream
   }
  })
  await s.join()
  const t0=Date.now()
  await h.click('#start')
  await m.waitForSelector('#canvas:visible')
  const px=(r,b)=>m.waitForFunction(([r,b])=>{
   const c=document.getElementById('canvas')
   const rgb=c.getContext('2d').getImageData(8,8,1,1).data
   return c.width===1920&&c.height===1080&&Math.abs(rgb[0]-r)<16&&Math.abs(rgb[2]-b)<16
  },[r,b])
  await px(255,2)
  console.log('Recovered without RTC offer, first frame in ms:',Date.now()-t0)
  await h.evaluate(()=>window.color='#0516da')
  await px(5,218)
  await m.click('#audio')
  await m.waitForFunction(()=>relay.queue>0)
  await delay(1500)
  console.log('Fallback after audio:',await m.locator('#detail').textContent(), await m.evaluate(()=>({seq:relay.drawn,audio:relay.queue,audioCtx:relay.audioCtx.state})))
  await h.click('#audio')
  await m.waitForFunction(()=>relay.audioCtx===null)
  await h.click('#change')
  await px(255,2)
  await h.evaluate(()=>{RTCPeerConnection.prototype.createOffer=window.rtcOffer})
  await h.click('#transport')
  await m.waitForFunction(()=>document.getElementById('playback').videoWidth===1920)
  await h.click('#transport')
  await m.waitForSelector('#canvas:visible')
  await h.click('#stop')
  await m.waitForSelector('#wait')
  assert.ok(await m.locator('#canvas').isHidden())
  assert.deepEqual(err,[])
  console.log('Window switch, audio mute, restore RTC, manual compatibility, stop passed')
 }finally{await s.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
