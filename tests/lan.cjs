// Exercise the real phone listener on a dedicated second loopback address.
const assert=require('node:assert/strict')
const {start,tmp}=require('./start.cjs')
const fs=require('node:fs'),path=require('node:path')
const tls=require('node:tls'),https=require('node:https')
const {X509Certificate,randomBytes}=require('node:crypto')
const port=49257,ip='127.0.0.2',authority=ip+':'+port,base='https://'+authority
function exchange(ca,url,origin,cookie,host=authority){
 return new Promise((ok,fail)=>{
  const sock=tls.connect({host:ip,port,ca},()=>{
    const value=cookie?'Cookie: '+cookie+'\r\n':''
    sock.write('GET '+url+' HTTP/1.1\r\nHost: '+host+'\r\nOrigin: '+origin+'\r\n'+value+
      'Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: '+randomBytes(16).toString('base64')+'\r\n\r\n')
  })
  sock.once('data',b=>{ok(b.toString().split('\r\n')[0]);sock.destroy()})
  sock.once('error',fail)
  sock.setTimeout(4000,()=>{sock.destroy();fail(Error('Timeout'))})
 })
}
function get(ca,url){
 return new Promise((ok,fail)=>{
   const req=https.get(base+url,{ca,agent:false},res=>{
     let body=''
     res.on('data',chunk=>body+=chunk)
     res.on('end',()=>ok({body,status:res.statusCode,headers:res.headers}))
     res.on('error',fail)
   })
   req.on('error',fail)
   req.setTimeout(5000,()=>req.destroy(Error('Timeout')))
 })
}
async function run(){
 const s=await start(port,{tls:true}),h=s.host
 try {
   await h.click('#secure')
   await h.click('#exportCert')
   await h.waitForFunction(()=>document.querySelector('#exportStatus').textContent.includes('已导出'))
   const name=await h.textContent('#publicName')
   const root=new X509Certificate(fs.readFileSync(path.join(tmp,'yc-tls-'+port,'手机证书',name)))
   assert.equal(root.fingerprint256.replaceAll(':',''),(await h.textContent('#rootHash')).replace(/\s/g,''))
   const ca=root.toString()
   for(const url of ['/join','/play','/player.html']){
     assert.equal((await fetch(s.url+url)).status,404)
   }
   const watch=await get(ca,'/play')
   assert.equal(watch.status,200)
   assert.ok(watch.body.includes('id="playback"'))
   const cookie=watch.headers['set-cookie'][0].split(';')[0]
   for(const p of ['/host.js','/host.html','/hotspot.js','/media/notreal.mp4','/src/Program.cs','/'+name]){
     assert.equal((await get(ca,p)).status,404)
   }
   assert.match(await exchange(ca,'/control',base,cookie),/403/)
   assert.match(await exchange(ca,'/join','https://invalid.invalid',cookie),/403/)
   assert.match(await exchange(ca,'/join','http://'+authority,cookie),/403/)
   assert.match(await exchange(ca,'/join',base,cookie,'invalid.invalid'),/403/)
   assert.match(await exchange(ca,'/join',base,null),/403/)
   assert.match(await exchange(ca,'/join',base,cookie),/101/)
   console.log('HTTPS receiver isolation, WSS controller restrictions, origin, host and session checks passed')
 }finally{await s.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
