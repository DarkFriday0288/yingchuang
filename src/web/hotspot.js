'use strict'
// The controller receives only the SSID and whether there is a saved password.
// A blank password while editing a saved one sends "keep", never an empty key.
const prefs={
  loaded:false,invalid:false,name:'',fixed:false,saving:false,useFixed:false,
  summary(){
    $('prefSummary').textContent=this.invalid?'请重新设置':!this.loaded?'读取中…':
      this.name?(this.fixed?'名称和密码已固定':'固定名称 · 随机密码'):
      this.fixed?'随机名称 · 固定密码':'每次随机'
  },
  received(cmd,a,b){
    this.saving=false
    $('savePrefs').disabled=false
    this.name=decodeURIComponent(b||'')
    this.fixed=a==='1'
    this.invalid=false
    this.loaded=true
    this.summary()
    if(cmd==='saved'){
      $('apPrefs').close()
      hot.notify('设置已保存，开启热点时生效。')
    }
  },
  failed(text){
    this.saving=false
    $('savePrefs').disabled=false
    if($('apPrefs').open)this.alert(text)
    else {
      this.loaded=false;this.invalid=true
      this.fixed=false;this.name=''
      this.summary()
      hot.notify(text,true)
    }
  },
  alert(msg){
    $('prefsAlert').textContent=msg
    $('prefsAlert').hidden=!msg
  },
  count(){
    const count=new TextEncoder().encode($('ssid').value).length
    $('bytes').textContent=count+' / 32 字节'
    $('bytes').classList.toggle('warn',count>32)
    return count
  },
  reveal(show){
    $('passcode').type=show?'text':'password'
    $('revealPass').setAttribute('aria-pressed',String(show))
    $('revealPass').textContent=show?'隐藏':'显示'
  },
  select(fixed){
    this.useFixed=fixed
    this.alert('')
    $('autoPass').setAttribute('aria-pressed',String(!fixed))
    $('fixedPass').setAttribute('aria-pressed',String(fixed))
    $('passField').hidden=!fixed
    $('passcode').placeholder=this.fixed?'已保存密码，留空则保持不变':'请输入 8–63 位密码'
    if(!fixed){$('passcode').value='';this.reveal(false)}
    $('passHint').textContent=fixed?
      '可用英文字母、数字和英文符号，共 8–63 位。固定设置由当前 Windows 账户加密保存在本机。':
      '每次开启生成新的 16 位密码。手机扫码即可连接，无需手动输入。'
  },
  open(){
    if(hot.running || hot.busy || !safe || this.saving)return
    $('ssid').value=this.name
    $('passcode').value=''
    this.reveal(false);this.count();this.select(this.fixed)
    if(this.invalid)this.alert('原设置无法读取。请重新填写，或恢复随机后保存。')
    $('apPrefs').showModal()
  },
  save(){
    if(this.saving || !safe || hot.running || hot.busy)return
    const name=$('ssid').value,pass=this.useFixed?$('passcode').value:''
    if(this.count()>32 || name.trim()!==name || /[\u0000-\u001f\u007f-\u009f]/.test(name))
      return this.alert('名称最多 32 字节，首尾不能有空格或包含控制字符。')
    if(this.useFixed && (pass || !this.fixed) && (!/^[ -~]{8,63}$/.test(pass) || pass.trim()!==pass))
      return this.alert('请输入 8–63 位英文、数字或英文符号，首尾不能有空格。')
    let fields
    try {fields=encodeURIComponent(name)+' '+encodeURIComponent(pass)}
    catch {return this.alert('名称中有不完整的字符，请重新输入。')}
    this.saving=true
    $('savePrefs').disabled=true
    send(socket,'savePrefs '+(!this.useFixed?'random':pass?'set':'keep')+' '+fields)
    $('passcode').value=''
    this.reveal(false)
  }
}
$('editPrefs').onclick=()=>prefs.open()
$('ssid').oninput=()=>{prefs.count();prefs.alert('')}
$('passcode').oninput=()=>prefs.alert('')
$('autoPass').onclick=()=>prefs.select(false)
$('fixedPass').onclick=()=>{prefs.select(true);$('passcode').focus()}
$('revealPass').onclick=()=>prefs.reveal($('passcode').type==='password')
$('clearPrefs').onclick=()=>{
  $('ssid').value=''
  prefs.count();prefs.select(false)
  $('passHint').textContent='保存后将清除本机设置，热点名称和密码每次都会随机生成。'
}
$('prefForm').onsubmit=e=>{e.preventDefault();prefs.save()}
$('apPrefs').onclose=()=>{$('passcode').value='';prefs.reveal(false)}

const hot={
  mode:false,running:false,busy:false,ip:'',name:'',pass:'',sharing:'',step:1,
  fallback:false,keep:false,
  load(){
    prefs.loaded=false;prefs.invalid=false
    prefs.summary()
    send(socket,'prefs')
  },
  update(){
    showSecurityState()
    $('apMode').setAttribute('aria-pressed',String(this.mode))
    $('wifiMode').setAttribute('aria-pressed',String(!this.mode))
    $('apPanel').hidden=!this.mode||mobile
    $('pairing').hidden=this.mode||mobile
    $('ip').hidden=this.mode
    $('renew').hidden=this.mode||mobile
    $('apActions').hidden=!this.running
    $('keepAP').setAttribute('aria-pressed',String(this.keep))
    $('apSetup').hidden=this.running
    $('apLive').hidden=!this.running
    const locked=!safe||this.busy||this.running||prefs.saving
    $('editPrefs').disabled=locked||!(prefs.loaded||prefs.invalid)
    $('localAP').disabled=$('shareAP').disabled=locked||!prefs.loaded
    $('osSettings').disabled=$('osScan').disabled=locked
    $('endAP').disabled=$('keepAP').disabled=this.busy
    if(!this.running) return
    const mode=this.sharing?'共享宽带 · '+this.sharing:this.fallback?'仅投屏 · 宽带共享失败，热点不能上网':'仅投屏 · 不共享宽带'
    $('apState').textContent=mode
    $('apState').classList.toggle('offline',!this.sharing)
    $('apState').classList.toggle('fallback',this.fallback)
    const available=this.ip && link()
    const join=this.step===1||!available
    $('step1').classList.toggle('active',join)
    $('step2').classList.toggle('active',!join)
    $('step2').disabled=$('nextStep').disabled=!available
    $('nextStep').textContent=join?(available?'下一步，显示投屏码':this.ip?'加密连接不可用':'正在获取投屏地址…'):'返回热点二维码'
    $('credentials').textContent=join?('热点  '+this.name+'\n密码  '+this.pass):('首次请先在「加密设置」核对证书\n'+$('lan').value+'   ·   配对码 '+$('pin').textContent)
    renderQR($('apQr'),join?wifiText(this.name,this.pass):link())
    status(this.fallback?'当前仅投屏，拨号联网后请重开热点':mode,!this.fallback)
  },
  reset() {
    this.busy=this.running=false
    this.step=1
    this.ip=this.name=this.pass=this.sharing=''
    this.fallback=this.keep=false
    $('apState').textContent=''
    $('credentials').textContent=''
    $('apQr').width=1
    this.update()
  },
  disconnect(){
    $('apPrefs').close()
    prefs.loaded=prefs.invalid=prefs.saving=false
    prefs.name='';prefs.fixed=false;prefs.summary()
    this.reset()
  },
  notify(msg,warn=false) {
    $('apMsg').textContent=msg
    $('apMsg').classList.toggle('warn',warn)
  },
  finish() {
    if(this.busy) return
    if(mobile && !confirm('关闭热点会断开手机，确定关闭吗？'))return
    this.busy=true;this.update()
    send(socket,'apOff')
  },
  start(share) {
    if(this.busy || this.running || !safe || !prefs.loaded || prefs.saving)return
    const confirmText=share?'连接热点的设备可以使用你的宽带上网。\n\n宽带还没连好时，映窗会等最多 15 秒再试。仍无法共享时，将开启不能上网的「仅投屏」热点。继续吗？':'将创建临时 Wi-Fi，仅用于设备互联，不共享宽带。继续吗？'
    if(!confirm('开启期间将防止电脑因空闲自动睡眠，屏幕仍可熄灭。手动睡眠会断开热点。\n\n'+confirmText))return
    this.busy=true;this.update()
    this.notify(share?'正在尝试共享宽带…':'正在创建投屏热点…')
    send(socket,share?'share':'ap')
  },
  message(s) {
    const [cmd,a,b,mode,label]=s.split(' ')
    switch(cmd) {
      case 'tray':
        this.keep=a==='1'
        toast(this.keep?'热点已交给托盘，关闭窗口仍会停止投屏和文件共享':'已关闭后台保留，关闭控制台将停止热点')
        break
      case 'apResume':
        this.mode=true;this.busy=true
        this.load()
        this.notify('正在恢复热点状态…')
        break
      case 'apPowerWarning':
        toast('Windows 未允许保持唤醒，自动睡眠时可能断开热点。')
        break
      case 'waitLine':
        this.notify('正在等待宽带就绪，还会重试 '+a+' 秒')
        break
      case 'retryLocal':
        blocked('共享热点没有可用的投屏地址，正在切换到仅投屏。请稍候再扫码。')
        break
      case 'localFallback':this.notify('宽带共享失败，正在开启仅投屏热点，手机无法通过它上网。',true);break
      case 'prefs':case 'saved':prefs.received(cmd,a,b);break
      case 'prefsError':prefs.failed(s.slice(11));break
      case 'wifi':
        this.busy=false;this.running=true;this.step=1
        blocked('')
        this.name=decodeURIComponent(a);this.pass=decodeURIComponent(b)
        this.sharing=mode==='shared'?decodeURIComponent(label||'电脑宽带'):''
        this.fallback=mode==='fallback'
        break
      case 'access':
        this.ip=a
        if(link())blocked('')
        break
      case 'waiting':
        blocked('正在等待 Windows 分配可用地址，映窗会自动重试。可以先用手机连接热点。')
        break
      case 'attached':
        this.mode=false
        this.reset()
        toast('已检测到系统热点，扫码连接画面')
        break
      case 'off': case 'apError':
        this.reset()
        this.notify(cmd==='off'?'已关闭映窗创建的热点':s.slice(8),cmd==='apError')
        if(cmd==='apError' && !this.mode)toast(s.slice(8))
        if($('lan').value) { status('局域网已就绪',true);blocked('') }
        else {status('未连入局域网');blocked('')}
        break
    }
    this.update()
  }
}
$('apMode').onclick=()=>{
  if(hot.mode||!safe) return
  if(mobile) return toast('请先断开已连接的设备')
  hot.mode=true
  if(!$('lan').value)blocked('')
  hot.notify('退出映窗后自动关闭热点。')
  hot.load()
  hot.update()
}
$('wifiMode').onclick=()=>{
  if(!hot.mode||hot.busy)return
  if(hot.running) { toast('请先关闭当前电脑热点');return }
  hot.mode=false;hot.update()
  if(!$('lan').value)blocked('未检测到局域网地址。可以直接点「电脑热点」，或接入局域网后重启映窗。')
}
$('step1').onclick=()=>{hot.step=1;hot.update()}
$('step2').onclick=()=>{hot.step=2;hot.update()}
$('nextStep').onclick=()=>{hot.step=hot.step===1?2:1;hot.update()}
$('endAP').onclick=()=>hot.finish()
$('keepAP').onclick=()=>{
  if(!safe || !hot.running || hot.busy)return
  if(!hot.keep && !confirm('后台保留热点后，最小化或关闭窗口，已连接的设备仍可使用这个热点。关闭窗口会立即停止文件和画面共享。\n\n右键托盘中的映窗图标可关闭热点。退出映窗或让电脑睡眠仍会断开。确定开启吗？'))return
  send(socket,hot.keep?'tray 0':'tray 1')
}
$('shareAP').onclick=()=>hot.start(true)
$('localAP').onclick=()=>hot.start(false)
$('osSettings').onclick=()=>send(socket,'windows')
$('osScan').onclick=()=>send(socket,'scan')
connect()
