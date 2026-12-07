import type {ReactNode} from 'react'
import {Sparkles} from 'lucide-react'
import {defaults,enabledLoras,loras,loraSlotCount,loraStrength} from '@imagine/shared'
import type {Capabilities,Generation,Job,LoraId,LoraSlot,Preferences} from '@imagine/shared'
import {Fold} from './glass.tsx'

export type Action=(fn:()=>Promise<void>)=>Promise<void>
export const statusLabels:Record<Job['status'],string>={waiting:'等待中',running:'执行中',completed:'已完成',failed:'失败',canceled:'已取消'}
export const time=(n:number)=>new Date(n).toLocaleString('zh-CN',{hour12:false})
export const gib=(n?:number)=>n===undefined?'—':(n/2**30).toFixed(1)+' GiB'
export const photo=(id:string)=>'/api/gallery/'+id+'/image'
export const loraLabel=(value:Generation['lora'])=>value==='none'?'None':loras[value].label
export const generationLoraLabel=(params:Generation)=>enabledLoras(params).map(slot=>loraLabel(slot.lora)).join(' + ')||'None'

export function Brand(){return <div className="brand"><div className="mark"><Sparkles size={19} strokeWidth={1.8}/></div>
  <div><strong>Imagine</strong><span>WORLD ENGINE</span></div></div>}
export function Card({title,children,className=''}:{title?:string;children:ReactNode;className?:string}){
  return <section className={'card '+className}>{title&&<h2>{title}</h2>}{children}</section>
}
export function Field({label,children}:{label:string;children:ReactNode}){return <label className="field"><span>{label}</span>{children}</label>}
export function Empty({children}:{children:ReactNode}){return <div className="empty">{children}</div>}
export function Badge({children,state=''}:{children:ReactNode;state?:string}){return <span className={'badge '+state}>{children}</span>}
export function Parameters({value,set,cap,fold=false}:{value:Generation;set:(p:Generation)=>void;cap?:Capabilities;fold?:boolean}){
  const number=(key:'width'|'height'|'steps'|'cfg'|'seed'|'count',label:string,min:number,max:number,step:number|string=1)=>
    <Field label={label}><input type="number" required min={min} max={max} step={step}
      value={Number.isNaN(value[key])?'':value[key]} onChange={e=>set({...value,[key]:e.target.valueAsNumber})}/></Field>
  const select=(key:'sampler'|'scheduler',label:string,available:string[])=>
    <Field label={label}><select value={value[key]} onChange={e=>set({...value,[key]:e.target.value})}>
      {[...new Set([value[key],...available])].map(v=><option key={v}>{v}</option>)}</select></Field>
  const advanced=<>
    <div className="fields">
      {select('sampler','采样器',cap?.sampler??[defaults.sampler])}
      {select('scheduler','调度器',cap?.scheduler??[defaults.scheduler])}
      {number('seed','Seed',0,Number.MAX_SAFE_INTEGER)}

    </div>
    <div className="row between param-note"><label className="check"><input type="checkbox" checked={value.random}
      onChange={e=>set({...value,random:e.target.checked})}/>随机 Seed</label><span className="muted small">Denoise 1 · Batch 1</span></div>
  </>
  const supported=(size:number,limits?:{min:number;max:number;step:number})=>
    !limits||(size>=limits.min&&size<=limits.max&&(size-limits.min)%limits.step===0)
  const sizes=[[512,768],[768,512],[832,1216],[1216,832],[1024,1024]]
    .filter(([width,height])=>supported(width,cap?.width)&&supported(height,cap?.height))
  const resolution=sizes.findIndex(([width,height])=>width===value.width&&height===value.height)
  return <div className="parameter-stack">
    <Field label="常用分辨率"><select value={resolution} onChange={e=>{
      const size=sizes[Number(e.target.value)]
      if(size)set({...value,width:size[0],height:size[1]})
    }}><option value={-1}>自定义</option>{sizes.map(([width,height],index)=>
      <option key={index} value={index}>{width} × {height}</option>)}
    </select></Field>
    <div className="fields">
      {number('width','宽度',cap?.width.min??16,cap?.width.max??16384,cap?.width.step??8)}
      {number('height','高度',cap?.height.min??16,cap?.height.max??16384,cap?.height.step??8)}
      {number('count','图片数量',1,20)}
      {number('steps','步数',cap?.steps.min??1,cap?.steps.max??10000)}
      {number('cfg','CFG',cap?.cfg.min??0,cap?.cfg.max??100,'any')}
    </div>
    {fold?<Fold title="高级参数" note={value.count+' 张'}>{advanced}</Fold>:advanced}
  </div>
}
function LoraSelect({label='LoRA',value,set,verified}:{label?:string;value:Generation['lora'];
  set:(s:Generation['lora'])=>void;verified?:LoraId[]}){
  return <Field label={label}><select value={value} onChange={e=>set(e.target.value as Generation['lora'])}>
    <option value="none">None</option>
    {(Object.keys(loras) as LoraId[]).map(id=><option key={id} value={id} disabled={!verified?.includes(id)}>
      {loras[id].label}{!loras[id].compatible?' · 不兼容':verified?.includes(id)?'':' · 未就绪'}
    </option>)}
  </select></Field>
}

function StrengthFields({value,set,disabled=false}:{value:Generation['weights'];set:(w:Generation['weights'])=>void;disabled?:boolean}){
  return <div className="fields">{(['model','clip'] as const).map(key=><Field key={key}
    label={key==='model'?'Model Strength':'CLIP Strength'}>
    <input type="number" required min="-100" max="100" step="any" disabled={disabled}
      value={Number.isNaN(value[key])?'':value[key]}
      onChange={e=>set({...value,[key]:e.target.valueAsNumber})}/>
  </Field>)}</div>
}

function LoraInfo({id,verified,reset}:{id:LoraId;verified?:LoraId[];reset:()=>void}){
  const item=loras[id]
  return <div className="lora-info small">
    <span className="muted">{item.base} · {!item.compatible?'不兼容':verified?.includes(id)?'已验证':'等待本机核验'}</span>
    {'triggers' in item&&<span>触发词 <code>{item.triggers.join('、')}</code></span>}
    <span className="muted">{'recommended' in item?'作者建议 '+item.recommended:'作者推荐权重未提供'}</span>
    {item.compatible&&<button type="button" className="quiet" onClick={reset}>恢复 Studio 权重 {item.model} / {item.clip}</button>}
  </div>
}

export function LoraControls({value,set,weights,remember,verified}:{value:Generation;set:(value:Generation)=>void;
  weights:Preferences['weights'];verified?:LoraId[];remember?:(id:LoraId,weights:Generation['weights'])=>void}){
  const mode=value.loraSlots?'advanced':value.lora==='none'?'none':'basic'
  const select=(lora:Generation['lora'])=>set({...value,lora,loraSlots:undefined,
    weights:lora==='none'?value.weights:loraStrength(lora,weights)})
  const slots=value.loraSlots
  const updateSlot=(index:number,slot:LoraSlot|null)=>{
    if(!slots)return
    set({...value,loraSlots:slots.map((previous,position)=>position===index?slot:previous)})
  }
  return <>
    <Field label="LoRA 模式"><select value={mode} onChange={e=>{
      if(e.target.value==='advanced'){
        const first=value.lora==='none'?null:{lora:value.lora,weights:value.weights,enabled:true}
        set({...value,lora:'none',loraSlots:Array.from({length:loraSlotCount},(_,index)=>index===0?first:null)})
      }else select(e.target.value==='basic'?(verified?.[0]??'none'):'none')
    }}>
      <option value="none">None</option>
      <option value="basic" disabled={!verified?.length&&mode!=='basic'}>Basic Single LoRA</option>
      <option value="advanced">Advanced Multi-LoRA</option>
    </select></Field>
    {mode==='basic'&&value.lora!=='none'&&<>
      <LoraSelect value={value.lora} set={select} verified={verified}/>
      <StrengthFields value={value.weights} set={next=>{
        if(value.lora!=='none')remember?.(value.lora,next)
        set({...value,weights:next})
      }}/>
      <LoraInfo id={value.lora} verified={verified} reset={()=>{
        if(value.lora==='none')return
        const {model,clip}=loras[value.lora]
        remember?.(value.lora,{model,clip});set({...value,weights:{model,clip}})
      }}/>
    </>}
    {slots?.map((slot,index)=><fieldset className="stack" key={index}>
      <legend>LoRA {index+1}</legend>
      <LoraSelect verified={verified} label={'模型 '+(index+1)} value={slot?.lora??'none'} set={lora=>updateSlot(index,
        lora==='none'?null:{lora,enabled:slot?.enabled??true,weights:loraStrength(lora,weights)})}/>
      {slot&&<>
        <label className="check"><input type="checkbox" checked={slot.enabled}
          onChange={e=>updateSlot(index,{...slot,enabled:e.target.checked})}/>启用 LoRA {index+1}</label>
        <StrengthFields value={slot.weights} disabled={!slot.enabled} set={next=>updateSlot(index,{...slot,weights:next})}/>
        <LoraInfo id={slot.lora} verified={verified} reset={()=>{
          const {model,clip}=loras[slot.lora]
          updateSlot(index,{...slot,weights:{model,clip}})
        }}/>
      </>}
    </fieldset>)}
  </>
}
