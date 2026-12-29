// Desktop WebKit with phone touch events. Does not require an iPhone or a live hotspot.
const {start,tmp}=require('./start.cjs')
const {mock}=require('./window.cjs')
const {webkit,devices}=require('playwright')
const assert=require('node:assert/strict')
async function test(){
 const s=await start(49242)
 const h=s.host
 let b
 try {
  b=await webkit.launch({headless:true,artifactsDir:tmp})
  const m=await b.newPage({...devices['iPhone 15'],deviceScaleFactor:1})
  m.setDefaultTimeout(10500)
  m.on('pageerror',e=>s.err.push(e.message))
  const prompt=text=>m.waitForFunction(t=>document.getElementById('prompt').textContent.includes(t),text)
  const frame=blue=>m.waitForFunction(target=>{
   const v=document.getElementById('playback'),c=document.getElementById('canvas')
   if(v.videoWidth!==1920 && (c.hidden||c.width!==1920))return false
   const sample=document.createElement('canvas').getContext('2d')
   sample.drawImage(c.hidden?v:c,0,0,1,1,0,0,1,1)
   return Math.abs(sample.getImageData(0,0,1,1).data[2]-target)<18
  },blue)
  await m.addInitScript(()=>{
   const send=WebSocket.prototype.send
   window.requests=window.replies=0
   WebSocket.prototype.send=function(data){
    if(String(data).startsWith('pair ')){
     window.requests++
     if(window.dropPair)return
     this.addEventListener('message',e=>{if(e.data==='pong')window.replies++})
    }
    if(data==='ping' && window.dropPing)return
    return send.call(this,data)
   }
  })
  const play=s.url+'/play'
  await m.route('**/player.js',route=>route.abort())
  await m.goto(play)
  assert.ok(await m.isVisible('#reload'))
  assert.ok(await m.isHidden('#enter'))
  await m.unroute('**/player.js')
  await m.tap('#reload')
  await m.waitForSelector('#enter')
  const pin=await h.textContent('#pin')
  await m.screenshot({path:'tmp/wk-login.png'})
  for(const [value,message] of [['','请先填写'],['012','还差 3 位'],['01234a','6 位数字'],['0123456','6 位数字']]){
   await m.fill('#code',value)
   await m.tap('#enter')
   await prompt(message)
   assert.equal(await m.getAttribute('#code','aria-invalid'),'true')
   assert.ok(await m.isEnabled('#enter'))
  }
  assert.equal(await m.evaluate(()=>window.requests),0)
  await m.fill('#code','０１２-３４５')
  assert.equal(await m.inputValue('#code'),'012345')
  await m.fill('#code',String((Number(pin)+1)%1000000).padStart(6,'0'))
  await m.tap('#enter')
  await prompt('有误')
  assert.ok(await m.isEnabled('#enter'))
  console.log('WebKit: reload fallback, empty/partial/invalid PIN, leading zero, wrong PIN passed')

  await m.evaluate(()=>{
   window.nativeSocket=window.WebSocket
   window.WebSocket=function(){throw new DOMException('Blocked','SecurityError')}
  })
  await m.fill('#code',pin)
  await m.tap('#enter')
  await prompt('无法建立连接')
  await m.evaluate(()=>{
   window.WebSocket=function(){window.pending=this;this.close=()=>{}}
  })
  await m.tap('#enter')
  await prompt('正在连接')
  await prompt('超时')
  assert.ok(await m.isEnabled('#enter'))
  await m.evaluate(()=>{window.WebSocket=window.nativeSocket;window.dropPair=true})
  await m.tap('#enter')
  await prompt('正在核对')
  assert.ok(await m.isDisabled('#enter'))
  await m.evaluate(()=>{window.pending.onclose();document.querySelector('form').requestSubmit()})
  assert.equal(await m.evaluate(()=>window.requests),2)
  await prompt('超时')
  assert.ok(await m.isEnabled('#enter'))
  assert.equal(await m.inputValue('#code'),pin)
  await m.evaluate(()=>{window.dropPair=false})
  console.log('WebKit: blocked, silent handshake, missing reply, stale socket and duplicate submit passed')

  await mock(h)
  await h.click('#start')
  await h.waitForSelector('#pinned')
  assert.match(await h.textContent('#pinHint'),/等待手机配对/)
  await m.tap('#enter')
  await m.waitForSelector('#watch')
  await h.waitForFunction(()=>document.getElementById('device').textContent==='iPhone 已连接')
  await frame(222)
  await h.evaluate(()=>historyOfCaptures[0].hue='#0e9b77')
  await frame(119)
  await m.tap('#crop')
  assert.ok(await m.locator('#screen').evaluate(e=>e.classList.contains('cover')))
  await m.tap('#expand')
  await m.waitForSelector('body.immersed')
  await m.tap('#expand')
  console.log('WebKit: retry tap paired with existing window, 1080p frame changes and touch controls passed')
  await h.click('#stop')
  await m.waitForSelector('#wait')
  await m.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  await m.waitForFunction(()=>window.replies>0)
  await m.evaluate(()=>{window.dropPing=true;document.dispatchEvent(new Event('visibilitychange'))})
  await m.waitForSelector('#login')
  await m.waitForSelector('#watch')
  assert.equal(await m.evaluate(()=>window.requests),4)
  await m.tap('#leave')
  await h.waitForSelector('#pairing')
  assert.equal(await m.inputValue('#code'),'')
  await m.goto(await h.evaluate(()=>link()))
  await m.waitForSelector('#watch')
  assert.equal(m.url(),play)
  assert.deepEqual(s.err,[])
  console.log('WebKit: wake probe, recovery, leave and QR auto-pair passed')
 } finally {await b?.close();await s.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
