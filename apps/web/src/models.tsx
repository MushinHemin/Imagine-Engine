import {useEffect,useState} from 'react'
import {Download,RefreshCw,Search} from 'lucide-react'
import {enabledLoras,loras} from '@imagine/shared'
import type {AssetMetadata,Dashboard,Generation,LoraAsset,ModelCandidate} from '@imagine/shared'
import {api} from './api.ts'
import {Badge,Card,Empty} from './components.tsx'

type Inventory={configured:boolean;assets:LoraAsset[];candidates:ModelCandidate[]}
const compatibility={verified:'兼容性已验证',incompatible:'不兼容',pending:'待验证',unreadable:'文件未能读取'}
const status={approval:'待批准',ready:'可下载',downloading:'下载中',installed:'已安装',failed:'下载失败'}
const bytes=(size?:number)=>size===undefined?'未知':size.toLocaleString('zh-CN')+' B'

function AssetDetails({asset}:{asset:Partial<AssetMetadata>&Pick<AssetMetadata,'file'|'architecture'|'base'|'category'>}){
  return <dl className="detail-list">
    <div><dt>文件</dt><dd className="model">{asset.file}</dd></div>
    <div><dt>分类</dt><dd>{asset.category}</dd></div>
    <div><dt>架构</dt><dd>{asset.architecture}</dd></div>
    <div><dt>基础模型</dt><dd>{asset.base}</dd></div>
    <div><dt>作者</dt><dd>{asset.author??'未知'}</dd></div>
    <div><dt>来源</dt><dd>{asset.source?<a className="text-link" href={asset.source} target="_blank" rel="noreferrer">发布页</a>:'未知'}</dd></div>
    <div><dt>许可证</dt><dd>{asset.license??'未查明'}</dd></div>
    <div><dt>文件大小</dt><dd>{bytes(asset.bytes)}</dd></div>
    <div><dt>SHA256</dt><dd className="model">{asset.sha256??'未知'}</dd></div>
    <div><dt>触发词</dt><dd>{asset.triggers?.join('、')||'未提供'}</dd></div>
    <div><dt>作者推荐权重</dt><dd>{asset.recommended??'未提供'}</dd></div>
    <div><dt>Model / CLIP Strength</dt><dd>{asset.model===undefined?'待实测':asset.model+' / '+asset.clip+'（Studio 默认）'}</dd></div>
  </dl>
}
export function Models({system,draft}:{system?:Dashboard;draft:Generation}){
  const [inventory,setInventory]=useState<Inventory>()
  const [query,setQuery]=useState('')
  const [search,setSearch]=useState('')
  const [error,setError]=useState('')
  const [pending,setPending]=useState(false)
  const polling=inventory?.candidates.some(item=>item.state==='downloading')??false
  const running=polling||pending
  const active=new Set(enabledLoras(draft).map(slot=>loras[slot.lora].file as string))
  const load=()=>api<Inventory>('/models/lora')
  const refresh=()=>{setError('');return load().then(setInventory).catch(e=>setError(e.message))}
  useEffect(()=>{
    let current=true
    load().then(data=>{if(current)setInventory(data)}).catch(e=>{if(current)setError(e.message)})
    return ()=>{current=false}
  },[])
  useEffect(()=>{
    if(!polling)return
    let current=true
    let loading=false
    const timer=setInterval(()=>{
      if(loading)return
      loading=true
      void load().then(data=>{if(current)setInventory(data)})
        .catch(e=>{if(current)setError(e.message)}).finally(()=>{loading=false})
    },1600)
    return ()=>{current=false;clearInterval(timer)}
  },[polling])
  const matches=(values:string[],text:string)=>values.some(value=>value.toLowerCase().includes(text.trim().toLowerCase()))
  const installed=(inventory?.assets??[]).filter(asset=>matches([asset.label,asset.file,asset.category,asset.architecture],query))
  const online=system?.comfy.models
  const checkpoint=system?.comfy.checkpoint
  const other=[...(checkpoint?[{file:checkpoint,label:'Checkpoint',registered:online?.checkpoints.includes(checkpoint)}]:[]),
    ...(online?.upscalers??[]).map(file=>({file,label:'Upscaler',registered:true}))]
  const start=async(id:string)=>{
    setPending(true);setError('')
    try{await api('/models/download/'+encodeURIComponent(id),'POST');await refresh()}
    catch(e){setError(e instanceof Error?e.message:'无法开始下载')}
    finally{setPending(false)}
  }
  return <>
    <Card title="LoRA Library">
      <div className="row wrap model-tools">
        <label className="filter-field model-search"><Search size={18}/><input aria-label="搜索本机模型" placeholder="搜索本机模型"
          value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <button type="button" onClick={()=>void refresh()}><RefreshCw size={16}/>刷新清单</button>
      </div>
      {error&&<p role="alert">{error}</p>}
      {inventory&&!inventory.configured&&<p className="callout">请配置 ComfyUI 的 LoRA 扫描目录，以读取实际文件与 SHA256。</p>}
      {installed.map(asset=><details className="asset-detail" key={asset.file}>
        <summary><strong>{asset.label}</strong> <Badge state={asset.compatibility==='verified'?'good':''}>{compatibility[asset.compatibility]}</Badge>
          {active.has(asset.file)&&asset.compatibility==='verified'&&asset.registered&&<Badge>草稿已启用</Badge>}
          <span className="small muted">{asset.registered?'已注册':'未注册'}</span></summary>
        <AssetDetails asset={asset}/>
      </details>)}
      {!installed.length&&<Empty>{inventory?'没有匹配的本机 LoRA。':'正在读取本机 LoRA…'}</Empty>}
    </Card>
    <Card title="模型发现与下载">
      <label className="filter-field model-search"><Search size={18}/><input aria-label="搜索下载候选" placeholder="按名称、分类或基础模型查找"
        value={search} onChange={e=>setSearch(e.target.value)}/></label>
      {inventory?.candidates.filter(item=>matches([item.label,item.category,item.base,item.author??''],search)).map(item=>
        <details className="asset-detail" key={item.id}><summary><strong>{item.label}</strong> <Badge>{status[item.state]}</Badge></summary>
          <AssetDetails asset={item}/>
          {item.state==='downloading'&&<div role="status" className="row wrap">
            <progress aria-label="下载进度" value={item.received} max={item.bytes}/>
            <span>{item.received>=item.bytes?'正在校验并注册':bytes(item.received)+' / '+bytes(item.bytes)}</span>
          </div>}
          {item.error&&<p role="alert">{item.error}</p>}
          {item.state==='approval'&&<p className="muted small">批准后可下载。安装后需验证正式 Checkpoint 兼容性。</p>}
          {item.approved&&['ready','failed'].includes(item.state)&&<button type="button" disabled={running||!inventory.configured}
            onClick={()=>void start(item.id)}><Download size={16}/>{item.state==='failed'?'重试下载':'下载并安装'}</button>}
        </details>)}
    </Card>
    <Card title="Checkpoint 与放大模型">
      {other.filter(asset=>matches([asset.file,asset.label],query)).map(asset=>
        <div className="setting-row asset-row" key={asset.file}><div><span className="small muted">{asset.label}</span>
          <strong className="model">{asset.file}</strong></div>
          <Badge state={asset.registered?'good':''}>{asset.registered?'已注册':'等待注册'}</Badge></div>)}
    </Card>
  </>
}
