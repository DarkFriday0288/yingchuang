const {chromium,devices}=require('playwright')
const fs=require('node:fs'),path=require('node:path')
const {spawn}=require('node:child_process')
const tmp=path.resolve('tmp')
for(const key of ['TMP','TEMP','TMPDIR','XDG_CACHE_HOME','XDG_CONFIG_HOME']) process.env[key]=tmp
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const exe=path.resolve(process.env.YC_STAGE==='1'?'tmp/更新.exe':'成品/映窗.exe')
const chromePath='C:/Program Files/Google/Chrome/Application/chrome.exe'
const file=path.join(tmp,'test-video.mp4')
async function start(port, opts={}) {
 const url='http://127.0.0.1:'+port
 const binary=opts.apFixture?path.join(tmp,'background-test.exe'):(opts.packagedExecutable||exe)
 const server=spawn(binary,[opts.tls?'--test-tls':'--test',String(port),file,...(opts.library?[opts.library]:[])],{cwd:process.cwd(),windowsHide:true})
 let browser,err=[]
 try {
  for(let i=0; i<70; i++) {
   if(server.exitCode!=null) throw Error('Server stopped '+server.exitCode)
   if(await fetch(url).then(r=>r.ok).catch(()=>false)) break
   await delay(150)
  }
  const unthrottled=['--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling']
  browser=await chromium.launch({executablePath:opts.browserPath||chromePath,headless:true,artifactsDir:tmp,timeout:18000,
   ignoreDefaultArgs:opts.apFixture?unthrottled:undefined,
   args:[...(opts.apFixture?[]:unthrottled),
    '--no-first-run','--no-default-browser-check','--disk-cache-dir='+path.join(tmp,'cache'+port),...(opts.args||[])]})
  async function page(mobile=false) {
    // Both emulations run in desktop Chromium. Real-device testing is separate.
    const receiver=process.env.YC_RECEIVER==='android'?devices['Pixel 7']:devices['iPhone 15']
    if(mobile && !receiver) throw Error('Playwright has no matching mobile profile')
    const context=await browser.newContext(mobile?
      {...receiver,deviceScaleFactor:1}:{viewport:{width:1360,height:840}})
    const p=await context.newPage()
    p.setDefaultTimeout(9000)
    p.on('pageerror',e=>{err.push(e.message);console.error('page error',e.stack)})
    p.on('console',m=>{if(['warning','error'].includes(m.type()))console.log(m.type(),m.text().slice(0,300))})
    return p
  }
  const host=await page()
  await host.goto(url)
  await host.waitForFunction(()=>document.querySelector('#pin').textContent.length===6 && /^\d+$/.test(document.querySelector('#pin').textContent))
  const mobile=await page(true)
  const join=async()=>{
    const link=await host.evaluate(()=>window.link())
    await mobile.goto(link)
    await mobile.waitForSelector('#watch',{state:'visible'})
    if(process.env.YC_RECEIVER==='android')
      await host.waitForFunction(()=>document.getElementById('device').textContent.includes('Android'))
  }
  return {browser,server,url,host,mobile,page,join,err,async close(){await browser.close();server.kill()}}
 } catch(e) {
  if(browser) await browser.close()
  server.kill()
  throw e
 }
}
module.exports={start,delay,file,tmp,exe}
