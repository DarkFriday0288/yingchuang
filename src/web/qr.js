// QR byte mode, error correction M. Version 10 fits even fully escaped Wi-Fi fields.
// [version, parity length, data lengths for each block, alignment pattern centers]
const qrSizes=[
  [4,18,[32,32],[6,26]],
  [5,24,[43,43],[6,30]],
  [6,16,[27,27,27,27],[6,34]],
  [7,18,[31,31,31,31],[6,22,38]],
  [8,22,[38,38,39,39],[6,24,42]],
  [9,22,[36,36,36,37,37],[6,26,46]],
  [10,26,[43,43,43,43,44],[6,28,50]]
]
function wifiText(name,password){
  const escape=x=>x.replace(/[\\;,:"]/g,c=>'\\'+c)
  return 'WIFI:T:WPA;S:'+escape(name)+';P:'+escape(password)+';;'
}
function makeQR(value, forcedMask) {
  const input = new TextEncoder().encode(value)
  const total=lengths=>lengths.reduce((sum,n)=>sum+n,0)
  const config=qrSizes.find(([v,_,counts])=>input.length+(v<10?2:3)<=total(counts))
  if(!config) throw Error('二维码内容过长')
  const [version,parity,lengths,centers]=config
  const capacity=total(lengths)
  const data = [], bits = []
  function put(n,len) { for (let i=len-1;i>=0;--i) bits.push(n>>i&1) }
  put(4,4); put(input.length,version<10?8:16)
  for (const byte of input) put(byte,8)
  put(0,4)
  for (let i=0;i<bits.length;i+=8) data.push(parseInt(bits.slice(i,i+8).join(''),2))
  for (let pad=0;data.length<capacity;++pad) data.push(pad%2?17:236)
  function times(a,b) {
    let n = 0
    while (b) {
      if (b&1) n ^= a
      a = (a<<1) ^ (a&128?285:0)
      b >>= 1
    }
    return n
  }
  const divisor = [1]
  for (let i=0,r=1;i<parity;++i,r=times(r,2)) {
    divisor.push(0)
    for (let j=divisor.length-1;j>0;--j) divisor[j] ^= times(divisor[j-1],r)
  }
  function block(part) {
    const rem = new Array(parity).fill(0)
    for (const v of part) {
      const lead = v ^ rem.shift()
      rem.push(0)
      for (let i=0;i<parity;++i) rem[i] ^= times(lead,divisor[i+1])
    }
    return part.concat(rem)
  }
  const blocks=lengths.map(size=>block(data.splice(0,size)))
  bits.length = 0
  for (let i=0;i<Math.max(...lengths);++i)
    blocks.forEach((part,j)=>{ if(i<lengths[j]) put(part[i],8) })
  for (let i=0;i<parity;++i)
    blocks.forEach((part,j)=>put(part[i+lengths[j]],8))
  const n = version*4+17, base = Array.from({length:n},()=>Array(n).fill(null))
  function square(x,y,r) {
    for (let i=-r;i<=r;++i) for (let j=-r;j<=r;++j) {
      const d = Math.max(Math.abs(i),Math.abs(j))
      if (x+i>=0 && x+i<n && y+j>=0 && y+j<n) base[y+j][x+i] = +(r==4?d!=2&&d!=4:d!=1)
    }
  }
  for (let i=0;i<n;i++) base[6][i] = base[i][6] = 1-(i&1)
  square(3,3,4); square(n-4,3,4); square(3,n-4,4)
  for(const x of centers) for(const y of centers) {
    if(x===6&&(y===6||y===n-7) || y===6&&x===n-7)continue
    square(x,y,2)
  }
  if(version>=7) {
    let rem=version<<12
    for(let i=17;i>=12;--i)if(rem>>i&1)rem^=0x1f25<<(i-12)
    const ver=(version<<12)|rem
    for(let i=0;i<18;++i) {
      const a=n-11+i%3,b=Math.floor(i/3)
      base[a][b]=base[b][a]=(ver>>i)&1
    }
  }
  function build(mask) {
    const m = base.map(row=>row.slice())
    let rest = mask<<10
    for (let i=12;i>=10;--i) if (rest>>i&1) rest ^= 0x537<<(i-10)
    const format = ((mask<<10)|rest)^0x5412
    for (let i=0;i<15;++i) {
      const v = format>>i&1
      if (i<8) { m[i<6?i:i+1][8]=v; m[8][n-i-1]=v }
      else { m[8][i==8?7:i<9?6:14-i]=v; m[n-15+i][8]=v }
    }
    m[n-8][8]=1
    let k=0, up=true
    for (let c=n-1;c>0;c-=2) {
      if (c==6) --c
      for (let l=0;l<n;l++) for(let d=0;d<2;d++) {
        const y=up?n-1-l:l, x=c-d
        if (m[y][x]!==null) continue
        const p=x*y
        const rule = [(x+y)%2,y%2,x%3,(x+y)%3,((y>>1)+Math.floor(x/3))%2,
          p%2+p%3,(p%2+p%3)%2,((x+y)%2+p%3)%2][mask]
        m[y][x]=(bits[k++]||0) ^ +(rule==0)
      }
      up=!up
    }
    return m
  }
  function penalty(m) {
    let score=0, dark=0
    for (let i=0;i<n;++i) {
      for (let j=0;j<n;++j) {
        const v=m[i][j]
        dark+=v
        if (i && j && v==m[i-1][j] && v==m[i][j-1] && v==m[i-1][j-1]) score+=3
      }
      for (const row of [m[i],m.map(line=>line[i])]) {
        const s=row.join('')
        for (const run of s.match(/0{5,}|1{5,}/g)||[]) score+=run.length-2
        score+=40*(s.match(/00001011101|10111010000/g)||[]).length
      }
    }
    return score+10*Math.floor(Math.abs(dark*20/(n*n)-10))
  }
  if (forcedMask!=null) return build(forcedMask)
  return Array.from({length:8},(_,i)=>build(i)).sort((a,b)=>penalty(a)-penalty(b))[0]
}
function renderQR(canvas,value) {
  const m = makeQR(value), scale=12
  canvas.width=canvas.height=(m.length+8)*scale
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='#fff'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.fillStyle='#11142d'
  m.forEach((line,y)=>line.forEach((v,x)=>{ if (v) ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale) }))
}
