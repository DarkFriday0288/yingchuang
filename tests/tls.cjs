// Only loopback. Use a generated clip, a dedicated Windows identity, and no changes to OS trust.
const {start,tmp,file}=require('./start.cjs')
const {mock}=require('./window.cjs')
const {chromium,webkit,devices}=require('playwright')
const wk=process.env.YC_WEBKIT==='1'
const fs=require('node:fs'),path=require('node:path'),https=require('node:https'),http=require('node:http')
const {X509Certificate,createHash}=require('node:crypto')
const assert=require('node:assert/strict')
const port=49255, ip='127.0.0.2', site='https://'+ip+':'+port
const base=path.join(tmp,'yc-tls-'+port)
function request(url,ca,headers={},protocol='TLSv1.3',method='GET'){
 return new Promise((resolve,reject)=>{
  const r=https.request(url,{method,headers,ca,agent:false,minVersion:protocol,maxVersion:protocol},res=>{
   const cert=res.socket.getPeerCertificate().raw
   const version=res.socket.getProtocol()
   const chunks=[]
   res.on('data',b=>chunks.push(b))
   res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks),cert,version}))
   res.on('error',reject)
  })
  r.setTimeout(6000,()=>r.destroy(new Error('request timed out')))
  r.on('error',reject)
  r.end()
 })
}
function rejectsPlaintext(){
 return new Promise((resolve,reject)=>{
   const req=http.get('http://'+ip+':'+port+'/play',{agent:false},res=>reject(Error('Plain HTTP accepted: '+res.statusCode)))
   req.setTimeout(7000,()=>req.destroy(Error('Plain HTTP timed out')))
   req.on('error',e=>/ECONNRESET|EPIPE|HPE_/.test(e.code)?resolve():reject(e))
 })
}
async function test(){
 const folder=path.join(tmp,'tls-test-videos')
 fs.mkdirSync(folder,{recursive:true})
 const sample=fs.readFileSync(file)
 fs.writeFileSync(path.join(folder,'本机加密测试.mp4'),sample)
 const s=await start(port,{library:folder,tls:true}),h=s.host
 let mobileBrowser
 try {
   const url=await h.evaluate(()=>link())
   assert.ok(url.startsWith(site+'/play#'),await h.textContent('#notice'))
   await h.setViewportSize({width:1250,height:748})
   await h.screenshot({path:path.join(tmp,'secure-home.png')})
   await h.click('#secure')
   const fingerprint=(await h.textContent('#rootHash')).replace(/\s/g,'')
   assert.equal(fingerprint.length,64)
   await h.click('#exportCert')
   await h.waitForFunction(()=>document.querySelector('#exportStatus').textContent.includes('已导出'))
   await h.screenshot({path:path.join(tmp,'secure-dialog.png')})
   const name=await h.textContent('#publicName')
   await h.click('#trust [data-dismiss]')
   const root=new X509Certificate(fs.readFileSync(path.join(base,'手机证书',name)))
   assert.ok(root.ca && root.verify(root.publicKey))
   assert.equal(root.fingerprint256.replaceAll(':',''),fingerprint)
   const ca=root.toString()
   await assert.rejects(request(site+'/play',undefined),e=>/CERT|ISSUER|SELF_SIGNED|UNABLE_TO_VERIFY_LEAF_SIGNATURE/.test(e.code))
   const page=await request(site+'/play',ca)
   assert.equal(page.status,200)
   const leaf=new X509Certificate(page.cert)
   assert.ok(!leaf.ca && leaf.verify(root.publicKey))
   assert.equal(leaf.checkIP(ip),ip)
   assert.ok(url.endsWith('.'+leaf.fingerprint256.replaceAll(':','')))
   assert.equal(page.version,'TLSv1.3')
   assert.match(page.headers['content-security-policy'],/wss:\/\/127\.0\.0\.2/)
   assert.ok(!page.headers['content-security-policy'].includes(' http:'))
   assert.match(page.headers['set-cookie'][0],/; Path=\/; Secure; HttpOnly; SameSite=Strict/)
   assert.equal((await request(site+'/play',ca,{},'TLSv1.2')).version,'TLSv1.2')
   await rejectsPlaintext()
   assert.equal((await request(site+'/host.js',ca)).status,404)
   assert.equal((await request(site+'/control',ca)).status,403)
   console.log('Root fingerprint, IP SAN, issuer, leaf pin, TLS 1.2/1.3, untrusted peer and cleartext rejection passed')
   const pin=createHash('sha256').update(leaf.publicKey.export({format:'der',type:'spki'})).digest('base64')
   // Node verified the certificate above. Windows Playwright WebKit has no
   // per-context CA store, so isolate its UI-only check to the loopback fixture.
   if(wk){
     mobileBrowser=await webkit.launch({headless:true,artifactsDir:tmp})
   }else{
     mobileBrowser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',
       headless:true,artifactsDir:tmp,args:['--ignore-certificate-errors-spki-list='+pin,'--no-proxy-server']})
   }
   const m=await mobileBrowser.newPage({...devices[wk?'iPhone 15':'Pixel 7'],deviceScaleFactor:1,ignoreHTTPSErrors:wk})
   if(wk)await m.route('**/*',r=>new URL(r.request().url()).origin===site?r.continue():r.abort())
   m.on('pageerror',e=>s.err.push(e.message))
   m.setDefaultTimeout(10000)
   await m.goto(url)
   await m.waitForSelector('#watch')
   assert.equal(await m.evaluate(()=>socket.url),'wss://'+ip+':'+port+'/join')
   assert.equal(m.url(),site+'/play')
   assert.ok(await m.evaluate(()=>window.isSecureContext))
   const cookies=await m.context().cookies(site)
   const session=cookies.find(c=>c.name==='__Host-yc')
   assert.ok(session?.secure && session.httpOnly)
   const cookie=session.name+'='+session.value
   await h.click('#library')
   await m.waitForSelector('.entry.film')
   await m.screenshot({path:path.join(tmp,'secure-shelf.png')})
   await m.tap('.entry.film')
   const src=await m.locator('#movie').evaluate(v=>v.src)
   assert.ok(src.startsWith(site+'/media/') && !src.includes('测试'))
   if(!wk){
     await m.waitForFunction(()=>{const v=document.getElementById('movie');return v.videoWidth===1920 && v.currentTime>0})
     await m.locator('#movie').evaluate(v=>{v.pause();v.currentTime=3.2})
     await m.waitForFunction(()=>Math.abs(document.getElementById('movie').currentTime-3.2)<.1)
   }else{
     // WinCairo delegates <video> to Windows' media stack with separate OS trust.
     // Exercise the paired WebKit HTTP client, including seeking, without installing a CA.
     const result=await m.evaluate(async src=>{
       const r=await fetch(src), data=await r.arrayBuffer()
       const digest=await crypto.subtle.digest('SHA-256',data)
       const seek=await fetch(src,{headers:{Range:'bytes=1200-1215'}})
       return [r.status,Array.from(new Uint8Array(digest)),seek.status,Array.from(new Uint8Array(await seek.arrayBuffer()))]
     },src)
     assert.deepEqual(result,[200,[...createHash('sha256').update(sample).digest()],206,[...sample.subarray(1200,1216)]])
   }
   const other=page.headers['set-cookie'][0].split(';')[0]
   assert.equal((await request(src,ca)).status,404)
   assert.equal((await request(src,ca,{Cookie:other})).status,404)
   const range=await request(src,ca,{Cookie:cookie,Range:'bytes=0-1'})
   assert.equal(range.status,206);assert.deepEqual(range.body,sample.subarray(0,2))
   assert.deepEqual((await request(src,ca,{Cookie:cookie})).body,sample)
   console.log('WSS pairing, encrypted library, '+(wk?'WebKit fetch and range':'1080p playback and seek')+', exact bytes and cross-session denial passed')
   await h.click('#stop')
   await m.waitForSelector('#wait')
   assert.equal((await request(src,ca,{Cookie:cookie})).status,404)
   await h.click('#local')
   await m.waitForFunction(()=>document.querySelector('#playback').src.startsWith(location.origin+'/media/'))
   if(!wk)await m.waitForFunction(()=>document.querySelector('#playback').videoWidth===1920)
   const single=await m.locator('#playback').evaluate(v=>v.src)
   assert.ok(single.startsWith(site+'/media/'))
   assert.equal((await request(single,ca,{Cookie:other})).status,404)
   assert.equal(await m.evaluate(async src=>(await fetch(src,{method:'HEAD'})).status,single),200)
   await h.click('#stop')
   await mock(h)
   await h.click('#start')
   if(!wk){
     await m.waitForFunction(()=>document.querySelector('#playback').videoWidth===1920)
     await h.click('#transport')
   }
   await m.waitForFunction(()=>!document.getElementById('canvas').hidden && document.getElementById('canvas').width===1920)
   await h.click('#stop')
   await m.waitForSelector('#wait')
   await h.click('#library')
   await m.tap('.entry.film')
   const last=await m.locator('#movie').evaluate(v=>v.src)
   await h.close()
   await m.waitForSelector('#login')
   assert.equal((await request(last,ca,{Cookie:cookie})).status,404)
   assert.deepEqual(s.err,[])
   console.log((wk?'WebKit':'Chromium RTC')+': single file, WSS video fallback, stop and controller exit passed')
 }finally{await mobileBrowser?.close();await s.close()}
}
test().catch(e=>{console.error(e.message.slice(0,360).replace(/play#[^\s"]+/g,'play#[hidden]'),e.stack?.split('\n').find(l=>l.includes('tls.cjs')));process.exitCode=1})
