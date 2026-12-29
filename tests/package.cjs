// Check an isolated copy extracted by build verification inside the project's tmp folder.
const {start,tmp,exe}=require('./start.cjs')
const {mock}=require('./window.cjs')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
async function run(){
 const folder=fs.realpathSync(process.argv[2])
 assert.equal(path.dirname(folder),fs.realpathSync(tmp))
 const packagedExecutable=path.join(folder,'映窗.exe')
 assert.deepEqual(fs.readFileSync(packagedExecutable),fs.readFileSync(exe))
 const intro=fs.readFileSync(path.join(folder,'使用说明.txt'),'utf8')
 const version=intro.match(/映窗 (\d+\.\d+\.\d+)/)[1]
 for(const item of ['manifest.json','service.js','icon.png','LICENSE','NOTICE']){
   const source=item.includes('.')?path.join('成品','网页原片扩展',item):item
   const packed=item.includes('.')?path.join(folder,'网页原片扩展',item):path.join(folder,item)
   assert.deepEqual(fs.readFileSync(source),fs.readFileSync(packed))
 }
 const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
 for(const browserPath of [undefined,...(fs.existsSync(edge)?[edge]:[])]){
  const s=await start(browserPath?49267:49266,{tls:true,packagedExecutable,browserPath})
  try {
   const h=s.host
   assert.equal(await h.textContent('#build'),'v'+version)
   for(const width of [1250,960,760]){
     await h.setViewportSize({width,height:780})
     assert.equal(await h.locator('#sources button:visible').count(),5)
     assert.ok(await h.isVisible('#library'))
     assert.ok(await h.isVisible('#secure'))
     assert.equal(await h.getAttribute('#secure','data-ready'),'true')
     assert.ok(await h.evaluate(()=>document.body.scrollWidth<=innerWidth))
   }
   await h.click('#secure')
   await h.waitForSelector('#trust')
   await h.click('#trust [data-dismiss]')
   await h.click('#apMode')
   await h.click('#secure')
   assert.match(await h.textContent('#toast'),/开启电脑热点/)
   await h.click('#wifiMode')
   await h.setViewportSize({width:1250,height:748})
   await mock(h)
   await h.click('#start')
   await h.waitForSelector('#pinned')
   assert.equal(await h.locator('#sources button:visible').count(),5)
   assert.ok(await h.isVisible('#secure'))
   await h.screenshot({path:path.join(tmp,'package-'+(browserPath?'edge':'chrome')+'.png')})
   assert.deepEqual(s.err,[])
   console.log(browserPath?'Edge':'Chrome',version,'packaged EXE, five source controls and certificate setup verified at 3 widths and after pinning')
  }finally{await s.close()}
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
