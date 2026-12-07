import {useEffect,useState} from 'react'
import {generation} from '@imagine/shared'
import type {Generation,ProfileItem,PromptItem} from '@imagine/shared'
import {api} from './api.ts'
import {Badge,Card,Empty} from './components.tsx'
import type {Action} from './components.tsx'
export function Library({kind,draft,act,reuse}:{kind:'prompt'|'profile';draft:Generation;act:Action;reuse:(g:Generation)=>void}){
  const [items,setItems]=useState<(PromptItem|ProfileItem)[]>([])
  const [editing,setEditing]=useState<string>()
  const [name,setName]=useState('')
  const [type,setType]=useState<'favorite'|'template'>('template')
  const [filter,setFilter]=useState('')
  const [error,setError]=useState('')
  const url='/'+kind
  const prompt=kind==='prompt'
  const read=async()=>setItems(await api<(PromptItem|ProfileItem)[]>(url))
  useEffect(()=>{let active=true;api<(PromptItem|ProfileItem)[]>(url).then(r=>{if(active)setItems(r)}).catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}},[url])
  return <Card title={prompt?'收藏与模板':'参数预设'}>
    <form className="row wrap" onSubmit={e=>{e.preventDefault();void act(async()=>{
      const body=prompt?{name,kind:type,positive:draft.positive,negative:draft.negative}:{name,params:generation.parse(draft)}
      await api(editing?url+'/'+editing:url,editing?'PUT':'POST',body)
      setEditing(undefined);setName('');await read()
    })}}>
      <input required maxLength={100} aria-label="条目名称" placeholder={prompt?'提示词条目名称':'预设名称'} value={name} onChange={e=>setName(e.target.value)}/>
      {prompt&&<select aria-label="提示词类型" value={type} onChange={e=>setType(e.target.value as typeof type)}><option value="template">模板</option><option value="favorite">收藏</option></select>}
      <button className="primary">{editing?'更新为当前创作内容':'保存当前创作内容'}</button>
      {editing&&<button type="button" onClick={()=>{setEditing(undefined);setName('')}}>取消编辑</button>}
    </form>
    {prompt&&<label className="row filter-label">筛选<select value={filter} onChange={e=>setFilter(e.target.value)}>
      <option value="">全部</option><option value="favorite">收藏</option><option value="template">模板</option></select></label>}
    {error&&<p role="alert" className="callout">{error}</p>}
    {!items.length&&!error&&<Empty>还没有保存的条目。</Empty>}
    {items.filter(row=>!filter||('kind' in row&&row.kind===filter)).map(row=><article key={row.id} className="list-item">
      <div className="row wrap"><strong>{row.name}</strong>{'kind' in row&&<Badge>{row.kind==='favorite'?'收藏':'模板'}</Badge>}</div>
      <p className="truncate">{'params' in row?row.params.width+' × '+row.params.height+' · '+row.params.steps+' steps':row.positive||row.negative}</p>
      <div className="row wrap"><button onClick={()=>reuse('params' in row?row.params:{...draft,positive:row.positive,negative:row.negative})}>载入</button>
        <button onClick={()=>{setEditing(row.id);setName(row.name);if('kind' in row)setType(row.kind)}}>编辑</button>
        <button onClick={()=>{if(confirm('删除所选条目？'))void act(async()=>{await api(url+'/'+row.id,'DELETE');await read()})}}>删除</button></div>
    </article>)}
  </Card>
}
