'use strict'
// This view has its own native video controls. It never follows the PC playback clock.
const shelf=(()=>{
  const movie=$('movie'), list=$('entries'), filter=$('filter')
  const order=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'})
  let share='',request=0,timer,entries=[],matches=[],playlist=[],shown=0,index=-1,scroll=0
  const size=bytes=>{
    const unit=bytes>=1073741824?3:bytes>=1048576?2:bytes>=1024?1:0
    return (bytes/Math.pow(1024,unit)).toFixed(unit===3?2:unit===2?1:0)+' '+['B','KB','MB','GB'][unit]
  }
  function stopMovie() {
    index=-1
    if(movie.hasAttribute('src'))detach(movie)
    $('movieTitle').textContent=$('movieStatus').textContent=''
    $('cinema').hidden=true
    $('directory').hidden=false
  }
  function clearRows() {
    clearTimeout(timer)
    list.replaceChildren()
    entries=[];matches=[];playlist=[];shown=0;scroll=0
    $('moreFiles').hidden=$('rootFolder').hidden=true
    filter.value=''
  }
  function close() {
    if(!share)return
    share=''
    stopMovie();clearRows()
    $('tally').textContent=$('dirName').textContent=$('dirPath').textContent=''
    $('shelf').hidden=true
    $('streamView').hidden=false
    document.body.classList.remove('browsing')
    window.scrollTo(0,0)
  }
  function open(data) {
    share=data.share
    $('streamView').hidden=true
    visible(true)
    document.body.classList.add('browsing')
    $('dirName').textContent=data.title
    browse('root')
  }
  function browse(key) {
    if(!share)return
    clearRows()
    $('folderUp').hidden=true
    $('tally').textContent='正在读取文件夹…'
    filter.disabled=true
    const id=share, seq=String(++request)
    timer=setTimeout(()=>failed(id,seq),10000)
    send(socket,'browse '+id+' '+seq+' '+key)
    window.scrollTo(0,0)
  }
  function failed(id,seq) {
    if(!share || id!==share || seq!==String(request))return
    ++request
    clearRows()
    $('tally').textContent='文件夹可能已移动，或暂时无法读取。'
    $('rootFolder').hidden=false
  }
  function receive(data) {
    if(data.id!==share || data.request!==String(request) || data.offset!==entries.length)return
    entries.push(...data.entries)
    if(entries.length<data.total) {
      $('tally').textContent='正在读取 '+entries.length+' / '+data.total
      return
    }
    clearTimeout(timer)
    const parts=data.trail.split(' / ')
    $('dirName').textContent=parts.pop()
    $('dirPath').textContent=parts.join(' / ')||'电脑共享的文件夹'
    $('folderUp').hidden=!data.up
    entries.sort((a,b)=>Number(!!b.folder)-Number(!!a.folder)||order.compare(a.name,b.name))
    filter.disabled=false
    search()
    signal({type:'report',text:'手机正在浏览文件夹'})
  }
  function search() {
    const q=filter.value.trim().toLowerCase()
    matches=q?entries.filter(e=>e.name.toLowerCase().includes(q)):entries
    playlist=matches.filter(e=>e.url)
    shown=0
    list.replaceChildren()
    const dirs=matches.length-playlist.length
    $('tally').textContent=matches.length?
      (dirs?dirs+' 个文件夹  ·  ':'')+playlist.length+' 个视频':
      q?'没有找到匹配项':'这个文件夹里没有可显示的视频或子文件夹'
    more()
  }
  function more() {
    const fragment=document.createDocumentFragment()
    const end=Math.min(shown+60,matches.length)
    for(;shown<end;shown++) {
      const item=matches[shown],folder=!!item.folder
      const row=document.createElement('button')
      row.className=folder?'entry directory':'entry film'
      row.innerHTML='<i>'+icon(folder?'folder':'play')+'</i><span><b></b><small></small></span><i>'+icon('arrow')+'</i>'
      row.querySelector('b').textContent=item.name
      row.querySelector('small').textContent=folder?'文件夹':item.name.split('.').pop().toUpperCase()+'  ·  '+size(item.size)
      row.onclick=()=>{
        if(folder) {browse(item.folder);return}
        scroll=window.scrollY
        watch(playlist.indexOf(item))
      }
      fragment.appendChild(row)
    }
    list.appendChild(fragment)
    $('moreFiles').hidden=shown>=matches.length
  }
  function watch(i) {
    const item=playlist[i]
    if(!share || !item || !/^\/media\/[\w-]{22}\.(mp4|m4v|mov|webm|mkv|ogv)$/.test(item.url))return
    index=i
    $('directory').hidden=true
    $('cinema').hidden=false
    $('movieTitle').textContent=item.name
    $('movieStatus').textContent='正在打开原片…'
    $('prevFile').disabled=i===0
    $('nextFile').disabled=i===playlist.length-1
    window.scrollTo(0,0)
    // Use the same tap for assigning the source and starting playback on iOS.
    movie.src=item.url
    movie.play().catch(e=>{
      if(playlist[index]!==item || e.name==='AbortError')return
      if(e.name==='NotAllowedError')$('movieStatus').textContent='轻点画面中的播放按钮'
      else playbackError()
    })
  }
  function playbackError() {
    if(index>=0)$('movieStatus').textContent='文件可能已移动，或手机不支持这个格式。请返回列表刷新，也可在电脑上打开视频并固定窗口。'
  }
  movie.onerror=playbackError
  movie.onloadedmetadata=()=>{
    if(index>=0)$('movieStatus').textContent='原片直放 · '+size(playlist[index].size)+' · '+(index+1)+' / '+playlist.length
  }
  movie.onplaying=()=>{if(index>=0)signal({type:'report',text:'手机正在播放原片'})}
  $('returnList').onclick=()=>{
    stopMovie()
    window.scrollTo(0,scroll)
    signal({type:'report',text:'手机正在浏览文件夹'})
  }
  $('prevFile').onclick=()=>watch(index-1)
  $('nextFile').onclick=()=>watch(index+1)
  $('folderUp').onclick=()=>browse('up')
  $('folderRefresh').onclick=()=>browse('refresh')
  $('rootFolder').onclick=()=>browse('root')
  $('moreFiles').onclick=more
  filter.oninput=search
  $('shelfEnd').onclick=()=>{
    if(!share)return
    send(socket,'endFolder '+share)
    clear()
  }
  $('shelfLeave').onclick=()=>$('leave').click()
  // Hide private names in a background tab. Resume only after the PC responds.
  function visible(confirmed) {
    if(share)$('shelf').hidden=document.hidden || !confirmed
  }
  return {open,close,receive,failed,visible}
})()
