const {start,delay}=require('./start.cjs')
const assert=require('node:assert/strict')
async function test() {
 const s=await start(49221,{args:['--auto-select-tab-capture-source-by-title=YingChuangAutomationOnly-84197']})
 const {host:h,mobile:m}=s
 try{
  const t=await h.context().newPage()
  await t.setViewportSize({width:1920,height:1080})
  await t.setContent('<title>YingChuangAutomationOnly-84197</title><body style="background:#059366;color:white;font-size:80px"><h1>Capture tab</h1><p></p><script>setInterval(()=>document.querySelector("p").textContent=performance.now(),25)</script>')
  await s.join()
  await h.bringToFront()
  await h.click('#tab')
  await delay(1800)
  console.log('Status',await h.evaluate(()=>[document.querySelector('#toast').textContent,document.querySelector('#detail').textContent,document.querySelector('#title').textContent]))
  await h.waitForFunction(()=>document.querySelector('#preview').srcObject?.getVideoTracks()[0].getSettings().displaySurface==='browser')
  await m.waitForFunction(()=>document.querySelector('video').videoWidth>0)
  await delay(1500)
  const v=await m.locator('#playback').evaluate(v=>[v.videoWidth,v.videoHeight,v.currentTime])
  console.log('Real tab media',v,await h.locator('#detail').textContent(),await m.locator('#detail').textContent())
  assert.ok(v[2]>0)
  await t.close()
  await h.waitForSelector('#hero')
  await m.waitForSelector('#wait')
  assert.deepEqual(s.err,[])
  console.log('Real Chrome tab capture & auto stop on close passed')
 }finally{await s.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
