import { randomInt, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { enabledLoras, loras } from '@imagine/shared'
import type { Capabilities, Generation, Limits } from '@imagine/shared'

export type Graph = Record<string,{class_type:string;inputs:Record<string,unknown>}>
type Specs = Record<string,[string|string[],{min?:number;max?:number;step?:number;options?:unknown[]}?]>
export type Registry = Record<string,{input:{required?:Specs; optional?:Specs};output?:string[];output_node?:boolean}>
export type EngineQueue = {queue_running:[number,string][];queue_pending:[number,string][]}
export type Artifact = {filename:string;subfolder:string;type:string}
export type History = {status?:{status_str?:string;completed?:boolean;messages?:[string,Record<string,unknown>][]};
  outputs?:Record<string,{images?:Artifact[]}>}
export type EngineEvent = {type:string; data?:{prompt_id?:string;node?:string|null;value?:number;max?:number}}
type Stats = {system?:{comfyui_version?:string};devices?:{name:string;vram_total:number;vram_free:number}[]}

export class EngineError extends Error {
  readonly status:number
  constructor(status:number,message:string) {super(message);this.status=status}
}
export class Engine {
  readonly base:URL
  readonly clientId:string
  constructor(base:string,clientId:string=randomUUID()) {
    this.clientId=clientId
    this.base=new URL(base)
    if(this.base.hostname==='localhost')this.base.hostname='127.0.0.1'
    if (this.base.protocol!=='http:' || this.base.hostname!=='127.0.0.1' ||
        this.base.username || this.base.password || this.base.pathname!=='/' || this.base.search || this.base.hash) {
      throw new Error('ComfyUI must be a local loopback HTTP endpoint')
    }
  }
  async request(path:string,data?:unknown) {
    const response=await fetch(new URL(path,this.base),{
      method:data===undefined?'GET':'POST',redirect:'error',
      headers:data===undefined?undefined:{'content-type':'application/json'},
      body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(12000)
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new EngineError(response.status,'ComfyUI HTTP '+response.status+' ('+path.split('?')[0]+')')
    }
    return response
  }
  async json<T>(path:string,data?:unknown):Promise<T> {return (await this.request(path,data)).json() as Promise<T>}
  queue(){return this.json<EngineQueue>('/queue')}
  history(id:string){return this.json<Record<string,History>>('/history/'+encodeURIComponent(id))}
  cancel(id:string){return this.json<{cancelled:boolean}>('/api/jobs/'+encodeURIComponent(id)+'/cancel',{})}
  submit(id:string,graph:Graph){return this.json<{prompt_id:string}>('/prompt',{prompt_id:id,prompt:graph,client_id:this.clientId})}
  async inspect() {
    const [stats,queue,checkpoints,loraNames,upscalers,registry]=await Promise.all([
      this.json<Stats>('/system_stats'),this.queue(),this.json<string[]>('/models/checkpoints'),
      this.json<string[]>('/models/loras'),this.json<string[]>('/models/upscale_models'),this.json<Registry>('/object_info')
    ])
    return {stats,queue,models:{checkpoints,loras:loraNames,upscalers},registry,capabilities:capabilities(registry)}
  }
  view(image:Artifact) {
    if (!validArtifact(image)) throw new Error('Invalid stored image reference')
    const query=new URLSearchParams({filename:image.filename,subfolder:image.subfolder,type:'output'})
    return this.request('/view?'+query)
  }
  subscribe(receive:(event:EngineEvent)=>void) {
    const url=new URL('/ws',this.base)
    url.protocol='ws:'
    url.searchParams.set('clientId',this.clientId)
    let stopped=false
    let retry:ReturnType<typeof setTimeout>|undefined
    let socket:WebSocket|undefined
    const connect=()=>{
      if(stopped)return
      socket=new WebSocket(url)
      socket.addEventListener('error',()=>{})
      socket.addEventListener('close',()=>{if(!stopped)retry=setTimeout(connect,2500)})
      socket.addEventListener('message',event=>{
        if(typeof event.data!=='string')return
        try{receive(JSON.parse(event.data) as EngineEvent)}catch{/* unrelated or malformed event */}
      })
    }
    connect()
    return ()=>{stopped=true;clearTimeout(retry);if(socket?.readyState===WebSocket.OPEN)socket.close()
      else socket?.addEventListener('open',()=>socket?.close(),{once:true})}
  }
}
export function validArtifact(a:Artifact) {
  const valid=(part:string)=>part.length>0 && !/^[.\s]+$|[<>:"|?*\x00-\x1f]/.test(part) && !/[\\/]/.test(part) &&
    !/[. ]$/.test(part)
  return a?.type==='output' && typeof a.filename==='string' && typeof a.subfolder==='string' &&
    valid(a.filename) && /\.png$/i.test(a.filename) && (!a.subfolder || a.subfolder.split(/[\\/]/).every(valid))
}
export function workflowCheckpoint(graph:Graph):string {
  const name=graph['1']?.inputs?.ckpt_name
  if(typeof name!=='string'||!name.trim()||/[\x00-\x1f\x7f]/.test(name))
    throw new Error('Set IMAGINE_CHECKPOINT to a ComfyUI checkpoint filename or configure node 1 in the workflow')
  return name
}
export function readGraph(path:string,checkpointOverride?:string):Graph {
  const graph=JSON.parse(readFileSync(path,'utf8')) as Graph
  const required={'1':'CheckpointLoaderSimple','5':'CLIPTextEncode','6':'CLIPTextEncode','7':'KSampler',
    '8':'EmptyLatentImage','33':'VAEDecode'}
  for(const [id,type] of Object.entries(required)) {
    if(graph[id]?.class_type!==type || !graph[id].inputs)throw new Error('Unexpected workflow node '+id+' ('+type+')')
  }
  const output=graph['32']
  if(!output?.inputs||!['SaveImage','SaveImageAdvanced'].includes(output.class_type))
    throw new Error('Workflow node 32 must be SaveImage or SaveImageAdvanced')
  if(checkpointOverride!==undefined) graph['1'].inputs.ckpt_name=checkpointOverride
  workflowCheckpoint(graph)
  if(graph['5'].inputs.text!=='' || graph['6'].inputs.text!=='' ||
     JSON.stringify(graph['32'].inputs.images)!=='["33",0]') throw new Error('Unexpected workflow baseline')
  return graph
}
export function buildPrompt(template:Graph,p:Generation,id:string,checkpoint=workflowCheckpoint(template)):Graph {
  const graph=structuredClone(template)
  // Retain the disconnected branch in the exported asset, omit it from the submitted graph.
  delete graph['11']
  delete graph['31']
  graph['1'].inputs.ckpt_name=checkpoint
  graph['5'].inputs.text=p.positive
  graph['6'].inputs.text=p.negative
  Object.assign(graph['7'].inputs,{seed:p.seed,steps:p.steps,cfg:p.cfg,sampler_name:p.sampler,scheduler:p.scheduler})
  Object.assign(graph['8'].inputs,{width:p.width,height:p.height,batch_size:1})
  graph['32'].inputs.filename_prefix='Imagine/'+id
  delete graph['22']
  let previous='1'
  for(const [index,slot] of enabledLoras(p).entries()){
    if(!loras[slot.lora].compatible)throw new Error('LoRA 与正式 Checkpoint 不兼容：'+loras[slot.lora].label)
    const nodeId=index===0?'22':'lora_'+(index+1)
    graph[nodeId]={class_type:'LoraLoader',inputs:{
      model:[previous,0],clip:[previous,1],lora_name:loras[slot.lora].file,
      strength_model:slot.weights.model,strength_clip:slot.weights.clip
    }}
    previous=nodeId
  }
  graph['5'].inputs.clip=[previous,1]
  graph['6'].inputs.clip=[previous,1]
  graph['7'].inputs.model=[previous,0]
  return graph
}
export function newSeed() {return randomInt(2**47)}
function getOptions(spec:Specs[string]|undefined):string[] {
  if(!spec) return []
  const raw=Array.isArray(spec[0])?spec[0]:spec[1]?.options
  return (raw??[]).filter((v):v is string=>typeof v==='string')
}
export function capabilities(registry:Registry):Capabilities {
  const latent=registry.EmptyLatentImage?.input.required
  const sampler=registry.KSampler?.input.required
  if(!latent || !sampler)throw new Error('ComfyUI lacks required generation nodes')
  const lim=(spec:Specs[string]):Limits=>{
    const meta=spec?.[1]
    if(meta?.min===undefined || meta.max===undefined)throw new Error('ComfyUI numeric schema unavailable')
    return {min:meta.min,max:meta.max,step:meta.step??1}
  }
  return {width:lim(latent.width),height:lim(latent.height),steps:lim(sampler.steps),cfg:lim(sampler.cfg),
    sampler:getOptions(sampler.sampler_name),scheduler:getOptions(sampler.scheduler)}
}
export function validateParameters(p:Generation,c:Capabilities) {
  for(const name of ['width','height','steps','cfg'] as const){
    const {min,max,step}=c[name]
    if(p[name]<min || p[name]>max || (['width','height'].includes(name) && (p[name]-min)%step!==0))
      throw new Error(name+' outside the ComfyUI limits')
  }
  if(!c.sampler.includes(p.sampler) || !c.scheduler.includes(p.scheduler))throw new Error('Sampler or scheduler unavailable')
}
export function validateGraph(graph:Graph,registry:Registry){
  for(const [id,node] of Object.entries(graph)){
    const schema=registry[node.class_type]
    if(!schema)throw new Error('Missing ComfyUI node '+node.class_type)
    for(const [field,spec] of Object.entries(schema.input.required??{})){
      if(!(field in node.inputs))throw new Error('Missing workflow input '+id+'.'+field)
      const options=getOptions(spec)
      if(options.length && !options.includes(String(node.inputs[field])))throw new Error('Unsupported workflow input '+id+'.'+field)
    }
    for(const [field,value] of Object.entries(node.inputs)){
      if(!Array.isArray(value))continue
      const parent=graph[String(value[0])]
      const output=parent && registry[parent.class_type]?.output?.[Number(value[1])]
      const input=(schema.input.required?.[field]??schema.input.optional?.[field])?.[0]
      if(!parent || (typeof input==='string' && output!==input))throw new Error('Invalid workflow connection '+id+'.'+field)
    }
  }
  const output=graph['32']
  if(!output||!['SaveImage','SaveImageAdvanced'].includes(output.class_type)||!registry[output.class_type]?.output_node)
    throw new Error('Workflow image output is unavailable')
  if(output.class_type!=='SaveImageAdvanced')return
  if(output.inputs.format!=='png')throw new Error('SaveImageAdvanced must produce PNG output')
  const save=registry[output.class_type]
  const png=(save.input.required?.format?.[1]?.options??[]).find(option=>(option as {key?:string})?.key==='png') as
    {inputs?:{required?:Specs}}|undefined
  for(const [field,spec] of Object.entries(png?.inputs?.required??{})){
    if(!getOptions(spec).includes(String(graph['32'].inputs['format.'+field])))
      throw new Error('Unsupported PNG setting '+field)
  }
}
