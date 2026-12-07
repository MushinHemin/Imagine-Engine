import {useEffect,useState} from 'react'
import {Activity, ChevronRight, Database, Download, Fingerprint, Layers3, LibraryBig, LogOut,
  Monitor, SlidersHorizontal} from 'lucide-react'
import {defaults,loras} from '@imagine/shared'
import type {Capabilities,Dashboard,Generation,Job,Preferences} from '@imagine/shared'
import {api} from './api.ts'
import {Badge,Card,Empty,Field,LoraControls,Parameters,loraLabel,time} from './components.tsx'
import type {Action} from './components.tsx'
import type {Section} from './routes.ts'
import type {Motion} from './main.tsx'
import {Library} from './library.tsx'
import {System} from './system.tsx'
import {Models} from './models.tsx'

const sections=[
  ['appearance','外观',Monitor],
  ['generation','生成',SlidersHorizontal],
  ['prompts','提示词库',LibraryBig],
  ['models','模型管理',Layers3],
  ['system','系统状态',Activity],
  ['data','数据管理',Database],
  ['account','账户与安全',Fingerprint]
] as const
export function Settings({section,panel,prefs,draft,act,flash,capability,onChange,motion,setMotion,jobs,system,reuse,logout}:{
  section:Section;panel?:'presets';prefs:Preferences;draft:Generation;act:Action;capability?:Capabilities;
  flash:(s:string)=>void;onChange:(p:Preferences)=>void;motion:Motion;setMotion:(m:Motion)=>void;
  jobs:Job[];system?:Dashboard;reuse:(p:Generation)=>void;logout:()=>Promise<void>
}){
  const [form,setForm]=useState(prefs)
  useEffect(()=>setForm(prefs),[prefs])
  const parameters=(g:Generation)=>{
    const {positive:_p,negative:_n,...rest}=g
    const weights=g.lora==='none'?form.weights:{...form.weights,[g.lora]:g.weights}
    setForm({...form,defaults:rest,weights})
  }
  const save=(value:Preferences)=>act(async()=>{
    await api('/settings','PUT',value);onChange(value);flash('设置已保存')
  })
  return <div className="settings-layout">
    <nav className="card settings-menu" aria-label="设置分类">
      {sections.map(([key,label,Icon])=><a key={key} href={'#settings/'+key} aria-current={section===key?'page':undefined}>
        <span className={'setting-glyph '+key}><Icon size={17}/></span><span>{label}</span><ChevronRight size={16}/></a>)}
    </nav>
    <div className="settings-content stack page-enter" key={section}>
      {section==='appearance'&&<Card title="外观">
        <div className="setting-row"><div><strong>浅色外观</strong><p className="muted small">Liquid Glass</p></div><Badge state="good">已启用</Badge></div>
        <div className="setting-row"><Field label="界面动画"><select value={motion} onChange={e=>setMotion(e.target.value as Motion)}>
          <option value="auto">跟随系统</option><option value="reduce">减少动画</option></select></Field></div>
        <form className="stack" onSubmit={e=>{e.preventDefault();void save({...prefs,images:form.images,density:form.density})}}>
          <div className="setting-row"><Field label="界面密度"><select value={form.density} onChange={e=>setForm({...form,density:e.target.value as Preferences['density']})}>
            <option value="comfortable">舒适</option><option value="compact">紧凑</option></select></Field></div>
          <div className="setting-row"><Field label="图片显示"><select value={form.images} onChange={e=>setForm({...form,images:e.target.value as Preferences['images']})}>
            <option value="cover">填满网格</option><option value="contain">显示完整图片</option></select></Field></div>
          <button className="primary align-start">保存设置</button>
        </form>
      </Card>}
      {section==='generation'&&<>
        <div className="segmented section-tabs" aria-label="生成设置">
          <a href="#settings/generation" aria-current={!panel?'page':undefined}>默认设置</a>
          <a href="#settings/generation/presets" aria-current={panel?'page':undefined}>生成预设</a>
        </div>
        {panel==='presets'?<Library kind="profile" {...{draft,act,reuse}}/>:
          <form className="stack" onSubmit={e=>{e.preventDefault();void save({...prefs,defaults:form.defaults,weights:form.weights})}}>
            <Card title="默认生成参数"><div className="stack">
              <Parameters value={{...defaults,...form.defaults}} set={parameters} cap={capability}/>
              <button type="button" className="align-start" onClick={()=>parameters(draft)}>使用当前创作参数</button>
            </div></Card>
            <Card title="默认模型设置"><div className="stack">
              <LoraControls value={{...defaults,...form.defaults}} weights={form.weights} verified={system?.comfy.verifiedLoras} set={parameters}/>
              {(['uwu'] as const).map(k=><fieldset key={k}><legend>{loras[k].label}</legend>
                <div className="fields">{(['model','clip'] as const).map(w=><Field key={w} label={w==='model'?'Model Strength':'CLIP Strength'}>
                  <input type="number" required step="any" min="-100" max="100" value={Number.isNaN(form.weights[k][w])?'':form.weights[k][w]}
                    onChange={e=>{
                      const next={...form.weights[k],[w]:e.target.valueAsNumber}
                      setForm({...form,weights:{...form.weights,[k]:next},
                        defaults:form.defaults.lora===k?{...form.defaults,weights:next}:form.defaults})
                    }}/></Field>)}</div></fieldset>)}
              <button className="primary align-start">保存设置</button>
            </div></Card>
          </form>}
      </>}
      {section==='prompts'&&<>
        <Library kind="prompt" {...{draft,act,reuse}}/>
        <Card title="提示词历史">{jobs.some(job=>job.params.positive||job.params.negative)?
          [...jobs].sort((a,b)=>b.created-a.created).filter(j=>j.params.positive||j.params.negative).slice(0,12).map(j=>
            <button type="button" key={j.id} className="recent" onClick={()=>reuse(j.params)}>
              <span>{j.params.positive||j.params.negative}</span><span className="muted small">{time(j.created)}</span></button>):
          <Empty>还没有提示词历史。</Empty>}</Card>
      </>}
      {section==='models'&&<Models system={system} draft={draft}/>}
      {section==='system'&&<System value={system}/>}
      {section==='data'&&<Card title="备份与恢复"><div className="row wrap data-actions">
        <a className="button" href="/api/settings/backup"><Download size={16}/>备份 SQLite</a>
        <a className="button" href="/api/settings/export"><Download size={16}/>导出配置</a>
        <label className="button file-control">恢复配置<input className="sr-only" type="file" accept=".json,application/json" onChange={e=>{
          const file=e.target.files?.[0];e.target.value=''
          if(!file||!confirm('替换当前设置、提示词库与预设？'))return
          void act(async()=>{if(file.size>2_000_000)throw new Error('文件过大')
            await api('/settings/import','PUT',JSON.parse(await file.text()));onChange(await api<Preferences>('/settings'));flash('配置已恢复')})
        }}/></label>
      </div></Card>}
      {section==='account'&&<Card title="账户与安全">
        <div className="setting-row"><div><strong>密码</strong><p className="small muted">首次设置时创建</p></div><Badge state="good">已设置</Badge></div>
        <div className="setting-row"><strong>当前会话</strong><button onClick={()=>void logout()}><LogOut size={17}/>注销当前会话</button></div>
        <div className="setting-row"><div><strong>当前访问地址</strong><p className="model">{location.origin}</p></div>
          <Badge>{location.protocol==='https:'?'HTTPS':'本机 HTTP'}</Badge></div>
      </Card>}
    </div>
  </div>
}
