const {chromium}=require('playwright')
const {start,delay,tmp}=require('./start.cjs')
const crypto=require('node:crypto')
const assert=require('node:assert/strict')
async function test(){
 const tag='YC-TEST-'+crypto.randomBytes(8).toString('hex')
 const s=await start(49224,{args:['--auto-select-window-capture-source-by-title='+tag]})
 let source
 try {
   source=await chromium.launch({headless:false,artifactsDir:tmp,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',
     args:['--no-first-run','--no-default-browser-check','--window-position=60,60','--window-size=820,620','--disable-backgrounding-occluded-windows']})
   const ctx=await source.newContext({viewport:null})
   const a=await ctx.newPage()
   await a.setContent('<title>'+tag+'</title><body style="background:#7734df;color:white;font:24px sans-serif"><h2>映窗 · 测试窗口 A</h2><p>此测试窗口会自动关闭</p>')
   const b=await ctx.newPage()
   await b.setContent('<title>YC-Test-B</title><body style="background:#08a660;color:white;font:24px sans-serif"><h2>映窗 · 测试窗口 B</h2><p>此测试窗口会自动关闭</p>')
   await a.bringToFront()
   await s.join()
   await s.host.click('#audio')
   await s.host.click('#start')
   const mobile=s.mobile
   const color=async()=>mobile.evaluate(()=>{
     const out=document.querySelector('#canvas')
     const v=out.hidden?document.querySelector('video'):out
     const w=v.videoWidth||v.width, height=v.videoHeight||v.height
     if(!w)return null
     const c=document.createElement('canvas');c.width=c.height=1
     const ctx=c.getContext('2d')
     ctx.drawImage(v,w/2,height*.7,2,2,0,0,1,1)
     return Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3))
   })
   const waitFor=async check=>{
     let v
     for(let i=0;i<42;i++){
       v=await color()
       if(v&&check(v))return v
       await delay(180)
     }
     throw Error('Expected test color unavailable. Last sample '+v)
   }
   const x=await waitFor(([r,g,b])=>b>165 && g<100)
   const surface=await s.host.evaluate(()=>document.querySelector('#preview').srcObject?.getVideoTracks()[0].getSettings().displaySurface)
   console.log('Captured surface',surface,'First color',x)
   assert.equal(surface,'window')
   await b.bringToFront()
   console.log('After tab switch',await waitFor(([r,g,b])=>g>125&&r<65))
   await a.bringToFront()
   console.log('After return',await waitFor(([r,g,b])=>b>165 && g<100))
   await s.host.click('#transport')
   await mobile.waitForSelector('#canvas:visible')
   console.log('Same window in compatibility mode',await waitFor(([r,g,b])=>b>165 && g<100))
   await b.bringToFront()
   console.log('Compatibility mode tab switch',await waitFor(([r,g,b])=>g>125 && r<65))
   await source.close()
   await s.host.waitForSelector('#hero',{timeout:4000})
   await s.mobile.waitForSelector('#wait')
   console.log('True window capture, tab changes in same window, auto-stop passed')
 }finally{if(source)await source.close();await s.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
