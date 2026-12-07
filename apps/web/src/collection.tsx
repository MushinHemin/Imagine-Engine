import {useEffect,useState} from 'react'
import {ArrowDownToLine,ArrowLeft,ArrowRight,CalendarDays,ImageIcon,Maximize,Minimize,RefreshCw,Search,Star} from 'lucide-react'
import type {Generation,Job,Picture,Preferences} from '@imagine/shared'
import {api} from './api.ts'
import {Badge,Card,Empty,Field,generationLoraLabel,photo,statusLabels,time} from './components.tsx'
import type {Action} from './components.tsx'
import {Modal,SafeImage} from './glass.tsx'

const jobPageSize=12
const galleryPageSize=24
const states:Job['status'][]=['waiting','running','completed','failed','canceled']
function elapsed(ms:number){
  const s=Math.floor(Math.max(ms,0)/1000)
  if(s<60)return s+' 秒'
  if(s<3600)return Math.floor(s/60)+' 分 '+s%60+' 秒'
  return Math.floor(s/3600)+' 小时 '+Math.floor(s%3600/60)+' 分'
}
function useQueueImages(ids: string, completed:string){
  const [images,setImages]=useState<Record<string,Picture>>({})
  useEffect(()=>{
    if(!ids){setImages({});return}
    let active=true
    const target=ids.split('|')
    async function read(){
      const recent=await api<Picture[]>('/gallery?limit=100')
      const matched=Object.fromEntries(recent.filter(pic=>target.includes(pic.job_id)).map(pic=>[pic.job_id,pic]))
      if(active)setImages(matched)
      const missing=target.filter(id=>!(id in matched))
      const extra=await Promise.allSettled(missing.map(async id=>{
        const results=await api<Picture[]>('/gallery?limit=10&q='+encodeURIComponent(id))
        const picture=results.find(pic=>pic.job_id===id)
        return picture?[id,picture] as const:undefined
      }))
      if(active)setImages({...matched,...Object.fromEntries(extra.flatMap(r=>r.status==='fulfilled'&&r.value?[r.value]:[]))})
    }
    void read().catch(()=>{if(active)setImages({})})
    return ()=>{active=false}
  },[ids,completed])
  return images
}

export function QueuePage({jobs,live,act,refresh,reuse}:{
  jobs:Job[];live:boolean;act:Action;refresh:()=>Promise<void>;reuse:(g:Generation)=>void
}){
  const [filter,setFilter]=useState<Job['status']|'all'>('all')
  const [page,setPage]=useState(0)
  const [details,setDetails]=useState<string>()
  const [now,setNow]=useState(Date.now)
  const visibleJobs=filter==='all'?jobs:jobs.filter(j=>j.status===filter)
  const start=Math.min(page,Math.max(0,Math.ceil(visibleJobs.length/jobPageSize)-1))*jobPageSize
  const visible=visibleJobs.slice(start,start+jobPageSize)
  const selected=jobs.find(job=>job.id===details)
  const ids=[...new Set([...visible,...(selected?[selected]:[])].filter(j=>j.status==='completed').map(j=>j.id))].join('|')
  const images=useQueueImages(ids,jobs.filter(j=>j.status==='completed').map(j=>j.id).join('|'))
  const timing=visible.some(job=>job.status==='running'||job.status==='waiting')||
    selected?.status==='running'||selected?.status==='waiting'
  useEffect(()=>{
    if(!timing)return
    const tick=setInterval(()=>setNow(Date.now()),1000)
    return ()=>clearInterval(tick)
  },[timing])

  function controls(job:Job){
    return <div className="row wrap task-actions"><button onClick={()=>reuse(job.params)}>复用参数</button>
      {['waiting','running'].includes(job.status)&&<button disabled={!!job.cancel_requested} onClick={()=>void act(async()=>{
        await api('/jobs/'+job.id+'/cancel','POST');await refresh()
      })}>取消任务</button>}
      {['failed','canceled'].includes(job.status)&&<button onClick={()=>void act(async()=>{
        await api('/jobs/'+job.id+'/retry','POST');await refresh()
      })}>重试</button>}</div>
  }

  return <div className="stack queue-page">
    <div className="bar glass queue-toolbar">
      <div className="segmented" role="group" aria-label="任务状态筛选">
        {(['all',...states] as const).map(state=><button key={state} aria-pressed={state===filter}
          onClick={()=>{setFilter(state);setPage(0)}}>{state==='all'?'全部':statusLabels[state]}</button>)}
      </div>
      <div className="row"><Badge state={live?'good':'offline'}><i/>{live?'实时连接':'轮询刷新'}</Badge>
        <button className="icon" aria-label="刷新队列" onClick={()=>void act(refresh)}><RefreshCw size={17}/></button></div>
    </div>
    {!visible.length&&<Card><Empty>{jobs.length?'此筛选条件下没有任务。':<>队列为空。 <a href="#generate">开始创作</a></>}</Empty></Card>}
    {visible.map(job=><article className="card task hover-card" key={job.id}>
      {images[job.id]?<button className="task-image" aria-label="查看任务详情" onClick={()=>setDetails(job.id)}>
        <SafeImage key={images[job.id].id} src={photo(images[job.id].id)} alt={images[job.id].filename}/></button>:
        <div className="task-icon" aria-hidden="true"><ImageIcon size={24}/></div>}
      <div className="task-body">
        <div className="row wrap task-top"><Badge state={job.status}>{statusLabels[job.status]}</Badge>
          <span className="small muted">{time(job.created)}</span></div>
        <h2 className="truncate">{job.params.positive||'空白正向提示词'}</h2>
        <p className="task-meta">{job.params.width} × {job.params.height} · {job.params.steps} 步 · {generationLoraLabel(job.params)}</p>
        <p className="small muted">总耗时（含排队） {elapsed((job.status==='waiting'||job.status==='running'?now:job.updated)-job.created)}</p>
        {job.status==='running'&&(job.progress!==null&&job.progress_max
          ?<div className="row task-progress"><progress aria-label="采样进度" max={job.progress_max} value={job.progress}/><span>{job.progress} / {job.progress_max}</span></div>
          :<p className="small muted">{job.node?'节点 '+job.node:'等待引擎进度'}</p>)}
        {job.cancel_requested===1&&job.status==='running'&&<p className="callout">已请求取消，等待引擎确认。</p>}
        {job.error&&<p className="callout" role="status">{job.error}</p>}
      </div>
      <div className="task-buttons">
        <button onClick={()=>setDetails(job.id)}>任务详情</button>{controls(job)}
      </div>
    </article>)}
    {visibleJobs.length>jobPageSize&&<Pager offset={start} size={jobPageSize} more={start+jobPageSize<visibleJobs.length}
      select={n=>setPage(n/jobPageSize)}/>}
    {selected&&<Modal title="任务详情" onDismiss={()=>setDetails(undefined)}>
      <div className="stack">
        <div className="row wrap"><Badge state={selected.status}>{statusLabels[selected.status]}</Badge><span className="small muted">{time(selected.created)}</span></div>
        {selected.error&&<p className="callout">{selected.error}</p>}
        <dl className="detail-list"><div><dt>Checkpoint</dt><dd>{selected.checkpoint}</dd></div><div><dt>LoRA</dt><dd>{generationLoraLabel(selected.params)}</dd></div>
          <div><dt>Seed</dt><dd>{selected.params.seed}</dd></div><div><dt>总耗时（含排队）</dt>
          <dd>{elapsed((selected.status==='waiting'||selected.status==='running'?now:selected.updated)-selected.created)}</dd></div></dl>
        <ParameterDetails params={selected.params} open/>
        {images[selected.id]&&<a className="button" href={photo(images[selected.id].id)+'?download=1'}><ArrowDownToLine size={17}/>下载任务原图</a>}
        {controls(selected)}
      </div>
    </Modal>}
  </div>
}

function Pager({offset,size,more,select}:{offset:number;size:number;more:boolean;select:(offset:number)=>void}){
  return <div className="row pager" aria-label="分页"><button disabled={offset===0} onClick={()=>select(offset-size)}><ArrowLeft size={17}/>上一页</button>
    <span className="small muted">第 {offset/size+1} 页</span>
    <button disabled={!more} onClick={()=>select(offset+size)}>下一页<ArrowRight size={17}/></button></div>
}
function ParameterDetails({params,open=false}:{params:Generation;open?:boolean}){
  return <details className="parameter-details" open={open||undefined}><summary>提示词和生成参数</summary>
    <dl className="detail-list">
      <div><dt>尺寸</dt><dd>{params.width} × {params.height}</dd></div>
      <div><dt>步数 / CFG</dt><dd>{params.steps} / {params.cfg}</dd></div>
      <div><dt>采样器</dt><dd>{params.sampler}</dd></div>
      <div><dt>调度器</dt><dd>{params.scheduler}</dd></div>
      <div><dt>Model / CLIP</dt><dd>{params.weights.model} / {params.weights.clip}</dd></div>
      <div><dt>批次</dt><dd>{params.count}</dd></div>
      <div className="full-line"><dt>Positive Prompt</dt><dd>{params.positive||'—'}</dd></div>
      <div className="full-line"><dt>Negative Prompt</dt><dd>{params.negative||'—'}</dd></div>
    </dl>
  </details>
}

export function Gallery({prefs,act,reuse,revision}:{prefs:Preferences;act:Action;reuse:(g:Generation)=>void;revision:string}){
  const [pictures,setPictures]=useState<Picture[]>([])
  const [q,setQ]=useState('')
  const [date,setDate]=useState('')
  const [favorite,setFavorite]=useState(false)
  const [offset,setOffset]=useState(0)
  const [refresh,setRefresh]=useState(0)
  const [selected,setSelected]=useState<Picture>()
  const [tags,setTags]=useState('')
  const [full,setFull]=useState(false)
  const [error,setError]=useState('')
  const [loading,setLoading]=useState(true)
  useEffect(()=>{
    let live=true
    setLoading(true)
    const timer=setTimeout(()=>{
      const zone=date?new Date(date+'T00:00:00').getTimezoneOffset():0
      const params=new URLSearchParams({q,favorite:favorite?'1':'0',offset:String(offset),limit:String(galleryPageSize+1),offsetMinutes:String(zone)})
      if(date)params.set('date',date)
      api<Picture[]>('/gallery?'+params).then(r=>{if(live){setPictures(r);setError('')}}).catch(e=>{if(live)setError(e.message)})
        .finally(()=>{if(live)setLoading(false)})
    },150)
    return ()=>{live=false;clearTimeout(timer)}
  },[q,date,favorite,offset,revision,refresh])
  const visible=pictures.slice(0,galleryPageSize)
  const position=visible.findIndex(p=>p.id===selected?.id)
  function open(picture:Picture){setSelected(picture);setTags(picture.tags.join(', '))}
  function navigate(by:number){const next=visible[position+by];if(next)open(next)}
  async function patch(value:{tags?:string[];favorite?:boolean},picture=selected){
    if(!picture)return
    await api('/gallery/'+picture.id,'PATCH',value)
    const updated={...picture,tags:value.tags??picture.tags,favorite:value.favorite===undefined?picture.favorite:Number(value.favorite)}
    setSelected(current=>current?.id===picture.id?updated:current)
    setPictures(previous=>previous.map(item=>item.id===picture.id?updated:item))
    setRefresh(i=>i+1)
  }

  return <div className="stack gallery-page">
    <div className="bar glass gallery-toolbar" role="search">
      <label className="filter-field"><Search size={19}/><input aria-label="搜索图片" placeholder="搜索标签、模型或提示词" maxLength={120}
        value={q} onChange={e=>{setQ(e.target.value);setOffset(0)}}/></label>
      <label className="filter-field date-field"><CalendarDays size={18}/><input aria-label="日期筛选" type="date"
        value={date} onChange={e=>{setDate(e.target.value);setOffset(0)}}/></label>
      <label className="check"><input type="checkbox" checked={favorite} onChange={e=>{setFavorite(e.target.checked);setOffset(0)}}/>仅收藏</label>
    </div>
    {error?<p role="alert" className="callout">{error}</p>:!visible.length&&<Card className="gallery-empty">
      <ImageIcon size={34}/><Empty>{loading?'正在读取图库…':'当前筛选没有图片。'}</Empty></Card>}
    <div className={'gallery '+prefs.images}>{visible.map(p=><article className="gallery-tile hover-card" key={p.id}>
      <button className="gallery-open" aria-label={p.filename} onClick={()=>open(p)}>
        <SafeImage src={photo(p.id)} alt={p.filename}/><span>{p.filename}</span></button>
      <div className="tile-tools glass">
        <button className="icon" aria-label={p.favorite?'取消收藏 '+p.filename:'收藏 '+p.filename}
          aria-pressed={!!p.favorite} onClick={()=>void act(()=>patch({favorite:!p.favorite},p))}><Star className={p.favorite?'starred':''} size={17}/></button>
        <a className="icon button" aria-label={'下载 '+p.filename} href={photo(p.id)+'?download=1'}><ArrowDownToLine size={17}/></a>
      </div>
    </article>)}</div>
    {(visible.length>0||offset>0)&&<Pager offset={offset} size={galleryPageSize} more={pictures.length>galleryPageSize} select={setOffset}/>}
    {selected&&<Modal title="图片详情" wide={full} onDismiss={()=>{setSelected(undefined);setFull(false)}} onEscape={()=>{
      if(full){setFull(false);return true}return false
    }} onKeys={event=>{
      const target=event.target
      if(target instanceof HTMLElement&&target.matches('input,textarea,select,[contenteditable=true]'))return
      if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
        event.preventDefault();navigate(event.key==='ArrowRight'?1:-1)
      }
    }}>
      <div className={'preview-layout '+(full?'preview-full':'')}>
        <div className="preview-pane">
          <SafeImage key={selected.id} src={photo(selected.id)} alt={selected.filename} loading="eager" className="preview"/>
          <div className="row preview-tools glass">
            <button className="icon" aria-label="上一张图片" disabled={position<=0} onClick={()=>navigate(-1)}><ArrowLeft size={18}/></button>
            <span className="small muted">{position>=0?position+1+' / '+visible.length:null}</span>
            <button className="icon" aria-label="下一张图片" disabled={position<0||position>=visible.length-1} onClick={()=>navigate(1)}><ArrowRight size={18}/></button>
            <button className="icon" aria-label={full?'退出全屏':'全屏'} onClick={()=>setFull(value=>!value)}>{full?<Minimize size={18}/>:<Maximize size={18}/>}</button>
          </div>
        </div>
        {!full&&<div className="stack preview-details">
          <strong className="model">{selected.filename}</strong><div className="row wrap">
            <a className="button" href={photo(selected.id)} target="_blank" rel="noopener">查看原图</a>
            <a className="button primary" href={photo(selected.id)+'?download=1'}><ArrowDownToLine size={17}/>下载原图</a>
            <button onClick={()=>void act(()=>patch({favorite:!selected.favorite}))}><Star size={16}/>{selected.favorite?'取消收藏':'收藏'}</button></div>
          <dl className="detail-list"><div className="full-line"><dt>Checkpoint</dt><dd>{selected.checkpoint}</dd></div>
            <div><dt>LoRA</dt><dd>{generationLoraLabel(selected.params)}</dd></div>
            <div><dt>Seed</dt><dd>{selected.params.seed}</dd></div>
            <div className="full-line"><dt>生成时间</dt><dd>{time(selected.created)}</dd></div></dl>
          <ParameterDetails params={selected.params}/>
          <Field label="标签（逗号分隔）"><input value={tags} onChange={e=>setTags(e.target.value)}/></Field>
          <div className="row wrap"><button onClick={()=>void act(()=>patch({tags:tags.split(/[,，]/).map(s=>s.trim()).filter(Boolean)}))}>保存标签</button>
            <button onClick={()=>{reuse(selected.params);setSelected(undefined)}}>复用参数</button>
            <button onClick={()=>{if(confirm('从图库隐藏这条记录？原图会保留。'))void act(async()=>{
              await api('/gallery/'+selected.id,'DELETE');setSelected(undefined);setRefresh(i=>i+1)
            })}}>隐藏记录</button></div>
        </div>}
      </div>
    </Modal>}
  </div>
}
