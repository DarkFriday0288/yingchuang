const fs=require('fs'),sharp=require('sharp')
async function icons() {
 const src=fs.readFileSync('src/web/mark.svg','utf8')
 const raster=(n,flat)=>sharp(Buffer.from((flat?src.replace('rx="32"','rx="0"'):src).replace('viewBox=', 'width="'+n+'" height="'+n+'" viewBox='))).png().toBuffer()
 fs.mkdirSync('ios/YingChuang/Assets.xcassets/AppIcon.appiconset',{recursive:true})
 fs.mkdirSync('成品/网页原片扩展',{recursive:true})
 fs.writeFileSync('src/web/touch.png',await raster(180,true))
 fs.writeFileSync('src/web/app.png',await raster(512,true))
 fs.writeFileSync('成品/网页原片扩展/icon.png',await raster(128,false))
 await sharp(await raster(1024,true)).removeAlpha().png().toFile('ios/YingChuang/Assets.xcassets/AppIcon.appiconset/AppIcon.png')
 const sizes=[16,24,32,48,64,128,256],header=Buffer.alloc(6+16*sizes.length)
 header.writeUInt16LE(1,2); header.writeUInt16LE(sizes.length,4)
 const buffers=[header];let cursor=header.length
 for(let i=0;i<sizes.length;i++){
   const size=sizes[i], b=await raster(size,false), pos=6+i*16
   header[pos]=header[pos+1]=size%256
   header.writeUInt16LE(1,pos+4);header.writeUInt16LE(32,pos+6)
   header.writeUInt32LE(b.length,pos+8);header.writeUInt32LE(cursor,pos+12)
   buffers.push(b);cursor+=b.length
 }
 fs.writeFileSync('src/icon.ico',Buffer.concat(buffers))
}
icons().catch(e=>{console.error(e);process.exitCode=1})
