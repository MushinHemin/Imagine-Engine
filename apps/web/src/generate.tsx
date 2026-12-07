import {useEffect,useRef,useState} from 'react'
import {ArrowRight,BookOpen,Check,ChevronDown,Copy,History,Layers3,LoaderCircle,Sparkles,Star,X} from 'lucide-react'
import {enabledLoras,generation} from '@imagine/shared'
import type {Dashboard,Generation,Job,Preferences,ProfileItem,PromptItem} from '@imagine/shared'
import {api} from './api.ts'
import {Card,Empty,LoraControls,Parameters} from './components.tsx'
import type {Action} from './components.tsx'

type CreativeProps={
  draft:Generation;setDraft:(g:Generation)=>void;prefs:Preferences;system?:Dashboard;jobs:Job[];
  act:Action;busy:boolean;flash:(s:string)=>void;reuse:(g:Generation)=>void;refresh:()=>Promise<void>
}
export function Generate({draft,setDraft,prefs,system,jobs,act,busy,flash,reuse,refresh}:CreativeProps){
  const [name,setName]=useState('')
  const [kind,setKind]=useState<'favorite'|'template'>('favorite')
  const [weights,setWeights]=useState(prefs.weights)
  const [submitting,setSubmitting]=useState(false)
  useEffect(()=>setWeights(prefs.weights),[prefs.weights])
  const models=system?.comfy.models
  const verified=system?.comfy.verifiedLoras
  const checkpoint=system?.comfy.checkpoint
  const ready=Boolean(checkpoint&&models?.checkpoints.includes(checkpoint))&&enabledLoras(draft).every(slot=>verified?.includes(slot.lora))
  const current=jobs.find(job=>job.status==='running')
  const waiting=jobs.filter(job=>job.status==='waiting').length
  const recent=[...jobs].sort((a,b)=>b.created-a.created).filter(j=>j.params.positive||j.params.negative).slice(0,4)

  function fieldsFor(k:'positive'|'negative'){
    const label=k==='positive'?'Positive Prompt':'Negative Prompt'
    return <div className="prompt" key={k}>
      <div className="row between prompt-label"><label htmlFor={k}>{label}</label>
        <div className="row prompt-actions">
          <span className="muted small">{Array.from(draft[k]).length} 字符</span>
          <button type="button" className="icon quiet" aria-label={'复制 '+k}
            onClick={()=>void act(async()=>{await navigator.clipboard.writeText(draft[k]);flash('已复制')})}><Copy size={16}/></button>
          <button type="button" className="icon quiet" aria-label={'清空 '+k} onClick={()=>setDraft({...draft,[k]:''})}><X size={17}/></button>
        </div>
      </div>
      <textarea id={k} rows={k==='positive'?6:3} maxLength={20000} value={draft[k]}
        placeholder={k==='positive'?'描述画面、光线和氛围…':'例如：模糊、文字、水印…'}
        onChange={e=>setDraft({...draft,[k]:e.target.value})}/>
    </div>
  }

  return <form className="studio" noValidate onSubmit={e=>{e.preventDefault();if(!ready||busy||submitting)return
    setSubmitting(true)
    void act(async()=>{
      const data=generation.safeParse(draft)
      if(!data.success)throw new Error('请检查生成参数：'+data.error.issues.map(issue=>issue.path.join('.')).join('、'))
      const r=await api<{ids:string[]}>('/jobs','POST',data.data)
      flash(r.ids.length+' 个任务已加入队列');await refresh()
    }).finally(()=>setSubmitting(false))
  }}>
    <div className="stack prompt-column">
      <Card className="editor-card">
        <div className="row between wrap card-heading"><h2>提示词编辑器</h2>
          <div className="row wrap creative-tools">
            <CreativePicker kind="prompt" choose={item=>{
              const prompt=item as PromptItem
              setDraft({...draft,positive:prompt.positive,negative:prompt.negative});flash('已载入提示词')
            }}/>
            <CreativePicker kind="profile" choose={item=>{
              const profile=item as ProfileItem
              const chosen=profile.params
              if(chosen.lora!=='none')setWeights(prev=>({...prev,[chosen.lora]:chosen.weights}))
              reuse(chosen)
            }}/>
          </div>
        </div>
        <div className="stack editor-body">{fieldsFor('positive')}{fieldsFor('negative')}</div>
        <div className="row wrap library-save"><input value={name} maxLength={100} aria-label="提示词条目名称" placeholder="提示词条目名称" onChange={e=>setName(e.target.value)}/>
          <select aria-label="保存类别" value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option value="favorite">收藏</option><option value="template">模板</option></select>
          <button type="button" disabled={!name.trim()||busy} onClick={()=>void act(async()=>{
            await api('/prompt','POST',{name,kind,positive:draft.positive,negative:draft.negative});setName('');flash('已保存到提示词库')
          })}><Star size={16}/>保存</button></div>
      </Card>
      <Card className="recent-card">
        <div className="row between card-heading"><h2 className="row"><History size={19}/>最近使用</h2>
          <a className="text-link" href="#library">提示词库<ArrowRight size={15}/></a></div>
        {recent.length?recent.map(j=><button type="button" className="recent" key={j.id} onClick={()=>reuse(j.params)}>
          <span>{j.params.positive||j.params.negative}</span><ArrowRight size={16}/></button>):<Empty>生成记录会显示在这里。</Empty>}
      </Card>
    </div>
    <div className="stack control">
      <Card><div className="row between card-heading"><h2>模型</h2></div>
        <div className="stack model-stack">
          <div className="checkpoint"><div className="model-icon"><Layers3 size={19}/></div>
            <div><span className="small muted">Checkpoint</span><div className="model">{checkpoint??"—"}</div></div></div>
          <LoraControls value={draft} set={setDraft} weights={weights} verified={verified}
            remember={(id,next)=>setWeights(previous=>({...previous,[id]:next}))}/>
        </div>
      </Card>
      <Card title="生成参数"><Parameters value={draft} set={setDraft} cap={system?.comfy.capabilities} fold/>
        <p className="small muted render-note">{draft.width*draft.height>1_200_000?'此分辨率对 8 GB 显存压力较高。':'多张图片会依次生成。'}</p></Card>
      <button className="primary launch" disabled={!ready||busy||submitting} aria-busy={submitting}>
        {submitting?<LoaderCircle className="spinner" size={20}/>:<Sparkles size={20}/>}
        {submitting?'正在提交…':'加入生成队列'}<ArrowRight size={17}/></button>
      {!ready&&<p className="muted small">等待 ComfyUI、Checkpoint 和已验证的 LoRA 就绪。</p>}
      {(current||waiting>0)&&<div className="studio-progress glass">
        <div className="row between wrap"><strong>{current?'正在生成':'等待生成'}</strong>
          <a href="#queue" className="text-link">查看队列 <ArrowRight size={14}/></a></div>
        {current&&<progress aria-label="当前任务进度" value={current.progress??undefined} max={current.progress_max??1}/>}
        {waiting>0&&<span className="small muted">{waiting} 项等待中</span>}
      </div>}
    </div>
  </form>
}

function CreativePicker({kind,choose}:{kind:'prompt'|'profile';choose:(value:PromptItem|ProfileItem)=>void}){
  const ref=useRef<HTMLDetailsElement>(null)
  const [items,setItems]=useState<(PromptItem|ProfileItem)[]>()
  const [error,setError]=useState('')
  const prompt=kind==='prompt'
  useEffect(()=>{
    const click=(event:PointerEvent)=>{
      if(event.target instanceof Node&&!ref.current?.contains(event.target))ref.current?.removeAttribute('open')
    }
    addEventListener('pointerdown',click)
    return ()=>removeEventListener('pointerdown',click)
  },[])
  return <details className="picker" ref={ref} onToggle={()=>{
    if(!ref.current?.open)return
    setError('');setItems(undefined)
    api<(PromptItem|ProfileItem)[]>('/'+kind).then(setItems).catch(e=>setError(e.message))
  }} onKeyDown={event=>{
    if(event.key==='Escape'&&ref.current?.open){ref.current.open=false;ref.current.querySelector('summary')?.focus()}
  }}>
    <summary className="button">{prompt?<BookOpen size={17}/>:<Layers3 size={17}/>}
      {prompt?'提示词模板':'生成预设'}<ChevronDown size={13}/></summary>
    <div className="picker-panel glass">
      {error?<p role="alert" className="small">{error}</p>:!items?<p className="small muted">正在读取…</p>
        :!items.length?<p className="small muted">{prompt?'还没有保存的提示词。':'还没有保存的预设。'}</p>
        :items.map(item=><button key={item.id} type="button" onClick={()=>{
          if(ref.current){ref.current.open=false;ref.current.querySelector('summary')?.focus()}
          choose(item)
        }}><span>{item.name}</span>{'kind' in item?<small>{item.kind==='template'?'模板':'收藏'}</small>:<Check size={15}/>}</button>)}
      <a href={prompt?'#library':'#profiles'} className="text-link">打开{prompt?'提示词库':'预设管理'}<ArrowRight size={14}/></a>
    </div>
  </details>
}
