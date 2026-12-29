const {start,delay}=require('./start.cjs')
const assert=require('node:assert/strict')
// A synthetic picker returns changing 1080p frames. Media and signaling use real browser APIs.
async function mock(h) {
 await h.evaluate(()=>{
  window.historyOfCaptures=[]
  window.nextKind='window'
  navigator.mediaDevices.getDisplayMedia=async options=>{
   window.lastOptions=options
   if(window.nextKind==='cancel')throw new DOMException('Canceled','NotAllowedError')
   const c=document.createElement('canvas')
   c.width=1920;c.height=1080
   const ctx=c.getContext('2d',{alpha:false})
   const index=window.historyOfCaptures.length
   const stream=c.captureStream(60)
   const t=stream.getVideoTracks()[0], settings=t.getSettings.bind(t),kind=window.nextKind
   t.getSettings=()=>({...settings(),displaySurface:kind})
   const data={hue:'#4554de',t}
   historyOfCaptures.push(data)
   let i=0
   function draw(){
    if(t.readyState==='ended')return
    ctx.fillStyle=data.hue;ctx.fillRect(0,0,1920,1080)
    ctx.fillStyle='white';ctx.font='bold 90px Arial';ctx.fillText('Window '+(index+1)+'    |    '+Math.round(performance.now()),150,220)
    ctx.fillRect((++i*9)%1750,680,130,30)
    requestAnimationFrame(draw)
   }
   draw()
   return stream
  }
 })
}
async function test(){
 const s=await start(49222)
 const {host:h,mobile:m,url,err}=s
 try {
   await mock(h)
   await h.screenshot({path:'tmp/home.png'})
   await h.click('#start')
   await h.waitForSelector('#pinned')
   assert.ok(await h.isVisible('#library'))
   assert.ok(await h.isVisible('#secure'))
   assert.equal(await h.evaluate(()=>lastOptions.monitorTypeSurfaces),'exclude')
   assert.equal(await h.evaluate(()=>lastOptions.video.displaySurface),'window')
   assert.equal(await h.evaluate(()=>lastOptions.windowAudio),'window')
   assert.equal(await h.evaluate(()=>lastOptions.systemAudio),'exclude')
   await m.goto(url+'/play')
   await m.fill('#code',await h.locator('#pin').textContent())
   await m.click('#enter')
   await m.waitForFunction(()=>document.querySelector('video').videoWidth===1920)
   const waitColor=async(p,target)=>p.waitForFunction(([a,b,c])=>{
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=1
    const ctx=canvas.getContext('2d')
    ctx.drawImage(document.querySelector('video'),0,0,1,1,0,0,1,1)
    const [r,g,l]=ctx.getImageData(0,0,1,1).data
    return Math.abs(r-a)+Math.abs(g-b)+Math.abs(c-l)<35
   },target)
   await waitColor(m,[69,84,222])
   await h.evaluate(()=>historyOfCaptures[0].hue='#0e9b77')
   await waitColor(m,[14,155,119])
   await delay(2200)
   await h.screenshot({path:'tmp/pinned.png'})
   console.log('Real RTC, synthetic window',await h.locator('#detail').textContent(),await m.locator('#detail').textContent())
   for(const kind of ['monitor','browser','cancel']){
     await h.evaluate(k=>window.nextKind=k,kind)
     await h.click('#change')
     await delay(180)
     assert.equal(await h.evaluate(()=>historyOfCaptures[0].t.readyState),'live')
     assert.ok(await h.evaluate(()=>historyOfCaptures.slice(1).every(i=>i.t.readyState==='ended')))
     await waitColor(m,[14,155,119])
   }
   await h.evaluate(()=>window.nextKind='window')
   await h.click('#change')
   await waitColor(m,[69,84,222])
   assert.equal(await h.evaluate(()=>historyOfCaptures[0].t.readyState),'ended')
   console.log('Only expected surface permitted; cancel preserves selection; old track ends on change')
   await m.reload()
   await waitColor(m,[69,84,222])
   await h.selectOption('#profile','30')
   await h.evaluate(()=>historyOfCaptures.at(-1).hue='#df3366')
   await waitColor(m,[223,51,102])
   console.log('Rejoin without losing selection passed')
   await h.click('#stop')
   await h.click('#kick')
   await m.waitForSelector('#login')
   await h.click('#apMode')
   await h.waitForSelector('#apPanel')
   await h.click('#wifiMode')
   await s.join()
   await h.click('#start')
   await waitColor(m,[69,84,222])
   await h.evaluate(()=>historyOfCaptures.at(-1).t.dispatchEvent(new Event('ended')))
   await m.waitForSelector('#wait')
   await h.waitForSelector('#hero')
   console.log('Switch connection panels, rejoin with new QR and source closed passed')
   assert.deepEqual(err,[])
 } finally{await s.close()}
}
module.exports={mock}
if(require.main===module)test().catch(e=>{console.error(e);process.exitCode=1})
