const {spawn}=require('node:child_process')
const assert=require('node:assert/strict')
const {exe,delay}=require('./start.cjs')
const server=spawn(exe,['--serve'],{windowsHide:true})
const tcp=require('node:net')
function exchange(ip,path,origin){
 return new Promise((ok,fail)=>{
  const sock=tcp.connect(5788,ip,()=>sock.write('GET '+path+' HTTP/1.1\r\nHost: '+ip+':5788\r\nOrigin: '+origin+'\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: '+require('node:crypto').randomBytes(16).toString('base64')+'\r\n\r\n'))
  sock.once('data',b=>{ok(b.toString().split('\r\n')[0]);sock.destroy()})
  sock.once('error',fail)
  sock.setTimeout(4000,()=>{sock.destroy();fail(Error('Timeout'))})
 })
}
async function run(){
 let ws
 try {
   for(let i=0;i<50;i++){
     if(server.exitCode!==null)throw Error('No free port')
     if(await fetch('http://127.0.0.1:5788/').then(r=>r.status===200).catch(()=>false))break
     await delay(100)
   }
   assert.equal(server.exitCode,null)
   await new Promise((resolve,reject)=>{
     const t=setTimeout(()=>reject(Error('No controller reply')),8000)
     ws=new WebSocket('ws://127.0.0.1:5788/control',{headers:{Origin:'http://127.0.0.1:5788'}})
     ws.onmessage=async({data})=>{
       try{
         if(data.startsWith('ready ')){
           const ip=data.split(' ')[3].split(',')[0].split(':')[0]
           assert.ok(ip)
           console.log('LAN IP:',ip)
           const base='http://'+ip+':5788'
           const watch=await fetch(base+'/play')
           assert.equal(watch.status,200)
           assert.ok((await watch.text()).includes('id="playback"'))
           for(const p of ['/host.js','/host.html','/hotspot.js','/media/notreal.mp4','/src/Program.cs']){
             assert.equal((await fetch(base+p)).status,404)
           }
           assert.match(await exchange(ip,'/control',base),/403/)
           assert.match(await exchange(ip,'/join','http://invalid.invalid'),/403/)
           assert.match(await exchange(ip,'/join',base),/101/)
           console.log('LAN receiver accessible, controller/assets blocked on LAN, origin checks passed')
           ws.send('prefs')
         } else if(data.startsWith('prefs ')){
           assert.match(data,/^prefs [01] [^ ]*$/)
           console.log('Controller received settings summary')
           clearTimeout(t)
           resolve()
         }
       }catch(e){reject(e)}
     }
     ws.onerror=()=>reject(Error('Cannot open control socket'))
   })
 }finally{ws?.close();server.kill()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
