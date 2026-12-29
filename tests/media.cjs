const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const {start,delay,file}=require('./start.cjs')
const hash=b=>crypto.createHash('sha256').update(b).digest('hex')
async function create(page) {
 const arr=await page.evaluate(async()=>{
   const canvas=document.createElement('canvas')
   canvas.width=1920;canvas.height=1080
   const ctx=canvas.getContext('2d')
   const stream=canvas.captureStream(30)
   const ac=new AudioContext(),dest=ac.createMediaStreamDestination()
   const osc=ac.createOscillator(),gain=ac.createGain()
   gain.gain.value=.006
   osc.connect(gain).connect(dest)
   osc.start();await ac.resume()
   stream.addTrack(dest.stream.getAudioTracks()[0])
   const data=[]
   const types=['video/mp4;codecs=avc1.42E028,mp4a.40.2','video/mp4;codecs=avc1.42E028,opus','video/mp4']
   const mimeType=types.find(t=>MediaRecorder.isTypeSupported(t))
   console.log('record',mimeType)
   const rec=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:6000000})
   const end=new Promise(resolve=>rec.onstop=resolve)
   rec.ondataavailable=e=>data.push(e.data)
   rec.start(500)
   const cover=new Image()
   cover.src='/dusk.svg'
   await cover.decode()
   let i=0
   const draw=setInterval(()=>{
     ctx.fillStyle='#192456';ctx.fillRect(0,0,1920,1080)
     ctx.drawImage(cover,0,0,1920,1080)
     ctx.fillStyle='white';ctx.font='bold 110px Arial';ctx.fillText('1920 × 1080',120,515)
     ctx.fillRect(120,590,(++i*9)%1670,20)
   },33)
   await new Promise(resolve=>setTimeout(resolve,7200))
   clearInterval(draw);rec.stop();await end
   stream.getTracks().forEach(t=>t.stop())
   await ac.close()
   return await new Promise(resolve=>{
     const fr=new FileReader()
     fr.onload=()=>resolve(fr.result.split(',')[1])
     fr.readAsDataURL(new Blob(data,{type:'video/mp4'}))
   })
 })
 fs.writeFileSync(file,Buffer.from(arr,'base64'))
}
async function test() {
 const s=await start(49220)
 const {host:h,mobile:m,url,join,err}=s
 try {
   if(!fs.existsSync(file)) {await h.click('#help');await h.click('#guide [data-dismiss]');await create(h)}
   const buf=fs.readFileSync(file)
   assert.equal(buf.slice(4,8).toString(),'ftyp')
   console.log('Input:',buf.length,hash(buf))
   await h.click('#local')
   await h.waitForFunction(()=>document.querySelector('video').src.includes('/media/'))
   const src=await h.locator('video').evaluate(v=>v.src)
   const reply=await fetch(src)
   assert.equal(reply.status,200)
   assert.equal(hash(Buffer.from(await reply.arrayBuffer())),hash(buf))
   for(const [range,bytes] of [['0-1',buf.subarray(0,2)],['1101-4096',buf.subarray(1101,4097)],['-127',buf.subarray(-127)],[(buf.length-56)+'-',buf.subarray(-56)]]) {
     const r=await fetch(src,{headers:{Range:'bytes='+range}})
     assert.equal(r.status,206)
     assert.equal(hash(Buffer.from(await r.arrayBuffer())),hash(bytes))
   }
   assert.equal((await fetch(src,{method:'HEAD'})).headers.get('content-length'),String(buf.length))
   assert.equal((await fetch(src,{headers:{range:'bytes=9999999999999-'}})).status,416)
   console.log('SHA-256 matches, full file + ranges + HEAD + invalid range passed')
   await join()
   const details=p=>p.locator(p===h?'#preview':'#playback').evaluate(v=>[v.duration,v.currentTime,v.paused,v.videoWidth,v.videoHeight,v.error?.message])
   await delay(700)
   console.log('Players',await details(h),await details(m))
   await m.waitForFunction(()=>document.querySelector('video').videoWidth===1920)
   await h.locator('video').evaluate(v=>{v.pause();v.currentTime=2.1})
   await m.waitForFunction(()=>{let v=document.querySelector('video'); return v.paused&&Math.abs(v.currentTime-2.1)<.1})
   await m.click('#audio')
   await h.locator('video').evaluate(v=>v.play())
   await m.waitForFunction(()=>{let v=document.querySelector('video'); return !v.paused && v.currentTime>2.5})
   console.log('Control pause, seek, resume',await details(h),await details(m))
   assert.ok(Math.abs((await details(h))[1]-(await details(m))[1])<.4)
   await m.screenshot({path:'tmp/file.png'})
   await m.setViewportSize({width:852,height:393})
   await m.waitForSelector('body.immersed')
   await m.click('#crop')
   await m.screenshot({path:'tmp/landscape.png'})
   await h.click('#stop')
   await m.waitForSelector('#wait')
   assert.equal((await fetch(src)).status,404)
   await h.click('#kick')
   await m.waitForSelector('#login')
   assert.deepEqual(err,[])
   console.log('Rotation, fill, stop, URL revocation, unpair passed')
 }finally{await s.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
