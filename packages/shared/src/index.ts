import { z } from 'zod'

export const loras = {
  uwu: {file:'uwustyle_4.safetensors',label:'uwustyle_4',model:.75,clip:.8,
    bytes:456501076,sha256:'a67604f9bc3a4c41fd1780b51eae70b0dc46884e4cc944ca455e6c8e8bd772d8',
    architecture:'SDXL',base:'Illustrious',compatible:true,category:'Furry / Kemono 画风',
    author:'DarkFawkes',source:'https://civitai.com/models/1919784?modelVersionId=2679630',
    license:'Civitai 作者条目允许使用生成图、托管、销售和衍生，不要求署名。'},
  kemono: {file:'kemono_mix_v6-il_anima_3268034_epoch_10.safetensors',label:'Kemono-Mix v6 Anima',model:.75,clip:.8,
    bytes:277207608,sha256:'2f96376dd43bfa5317a1a433c6e4e66c0f4e1ac215c82bdcb0a8a1c1ac3e1187',
    architecture:'Anima',base:'Anima',compatible:false,category:'画风',
    author:'vadigr123_',source:'https://civitai.com/models/1424681?modelVersionId=3328388',triggers:['@mikus-style','kemono','furry'],
    license:'Civitai 作者条目允许使用生成图、托管、销售和衍生，不要求署名。'},
  fluffy: {file:'FluffyStyleXL.safetensors',label:'FluffyStyleXL',model:.8,clip:.8,
    author:'mnemic',source:'https://huggingface.co/mnemic/FluffyStyleXL-SDXL-LoRA',
    bytes:228461540,sha256:'2d19b3077df745a99531e8f5f69ebf0f381563df0d6e64832d146c21c5507469',
    architecture:'SDXL',base:'SDXL 1.0 · Epsilon',triggers:['FluffyStyle'],
    compatible:true,category:'毛发纹理',license:'GPL-3.0（作者仓库声明）'},
  niji: {file:'soft_nijiV3.safetensors',label:'Niji Soft Style V3',model:.8,clip:.8,
    author:'socksosock',source:'https://civitai.com/models/1970714?modelVersionId=2529760',
    bytes:684546244,sha256:'c94d09cd613ead1743393a67d64c2b7eaf1b89e67038da8cf087f495669ae987',
    architecture:'SDXL',base:'Illustrious',triggers:['soft_niji'],recommended:'0.8（作者单值）',
    compatible:true,category:'画风',license:'Civitai 作者条目列出使用权限。Tensor.Art 发布页标注 Exclusive，转载前需核对条款。'}
} as const
export type AssetMetadata = {label:string;file:string;bytes:number;sha256:string;architecture:string;base:string;
  author?:string;source?:string;license?:string;triggers?:readonly string[];recommended?:string;
  category:string;model?:number;clip?:number}
export type LoraAsset = Omit<AssetMetadata,'bytes'|'sha256'> & {bytes?:number;sha256?:string;
  compatibility:'verified'|'incompatible'|'pending'|'unreadable';registered:boolean}
export type ModelCandidate = AssetMetadata & {id:string;approved:boolean;received:number;
  state:'approval'|'ready'|'downloading'|'installed'|'failed';error?:string}
export const strength = z.object({model:z.number().min(-100).max(100),clip:z.number().min(-100).max(100)})
const loraId = z.enum(Object.keys(loras) as [keyof typeof loras, ...(keyof typeof loras)[]])
export type LoraId = z.infer<typeof loraId>
export const loraSlotCount = 3
const loraSlot = z.object({lora:loraId,enabled:z.boolean(),weights:strength}).strict()
export type LoraSlot = z.infer<typeof loraSlot>
const prompt = z.string().max(20_000)
const dimension = z.number().int().min(16).max(16384).multipleOf(8)
const generationFields = z.object({
  positive:prompt, negative:prompt, width:dimension, height:dimension,
  steps:z.number().int().min(1).max(10000), cfg:z.number().min(0).max(100),
  sampler:z.string().min(1).max(80), scheduler:z.string().min(1).max(80),
  seed:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), random:z.boolean(),
  count:z.number().int().min(1).max(20), lora:z.union([loraId,z.literal('none')]),
  weights:strength, loraSlots:z.array(loraSlot.nullable()).length(loraSlotCount).optional()
}).strict()
const validLoraMode = (p:Pick<z.infer<typeof generationFields>,'lora'|'loraSlots'>)=>
  p.loraSlots===undefined || p.lora==='none'
const loraModeError = {path:['lora'],message:'Advanced mode requires lora=none'}
export const generation = generationFields.refine(validLoraMode,loraModeError)
export type Generation = z.infer<typeof generation>
export function enabledLoras(params: Pick<Generation,'lora'|'weights'|'loraSlots'>) {
  const slots=params.loraSlots?params.loraSlots.filter((slot):slot is LoraSlot=>slot?.enabled===true):
    params.lora==='none'?[]:[{lora:params.lora,weights:params.weights}]
  return slots.filter(({weights})=>weights.model!==0||weights.clip!==0)
}
export const defaults: Generation = {
  positive:'',negative:'',width:832,height:1216,steps:32,cfg:5,sampler:'euler_ancestral',
  scheduler:'simple',seed:719632554269387,random:true,count:1,lora:'none',weights:{model:.8,clip:.8}
}
export const preferences = z.object({
  defaults:generationFields.omit({positive:true,negative:true}).refine(validLoraMode,loraModeError),
  weights:z.object({uwu:strength,kemono:strength,fluffy:strength.optional(),niji:strength.optional()}),
  images:z.enum(['cover','contain']), density:z.enum(['compact','comfortable'])
}).strict()
export type Preferences = z.infer<typeof preferences>
const {positive:_positive,negative:_negative,...defaultParameters}=defaults
export const defaultPreferences:Preferences={
  defaults:defaultParameters,weights:{uwu:{model:.75,clip:.8},kemono:{model:.75,clip:.8},fluffy:{model:.8,clip:.8}},
  images:'cover',density:'comfortable'
}
export function loraStrength(id:LoraId,weights:Preferences['weights']) {
  const {model,clip}=weights[id]??loras[id]
  return {model,clip}
}
export const promptItem = z.object({
  name:z.string().trim().min(1).max(100), positive:prompt,negative:prompt,
  kind:z.enum(['favorite','template'])
}).strict()
export const profileItem = z.object({name:z.string().trim().min(1).max(100),params:generation}).strict()
export const settingsExport = z.object({
  version:z.literal(1),settings:preferences,
  prompts:z.array(promptItem).max(1000),profiles:z.array(profileItem).max(1000)
}).strict()
export type PromptItem = z.infer<typeof promptItem> & {id:string}
export type ProfileItem = z.infer<typeof profileItem> & {id:string}
export type JobState = 'waiting'|'running'|'completed'|'failed'|'canceled'
export type Job = {
  id:string; group_id:string; status:JobState; params:Generation; checkpoint:string; lora_file:string|null;
  created:number; updated:number; node:string|null; progress:number|null; progress_max:number|null;
  error:string|null; cancel_requested:number
}
export type Picture = {
  id:string; job_id:string; filename:string; created:number; favorite:number; tags:string[];
  params:Generation; checkpoint:string; lora_file:string|null
}
export type Limits = {min:number; max:number; step:number}
export type Capabilities = {width:Limits; height:Limits; steps:Limits; cfg:Limits; sampler:string[]; scheduler:string[]}
export type Dashboard = {
  imagine:string; comfy:{online:boolean;checkpoint:string;version?:string; gpu?:string;vramTotal?:number;vramFree?:number;
    models?:{checkpoints:string[];loras:string[];upscalers:string[]}; capabilities?:Capabilities; verifiedLoras?:LoraId[]; issue?:string;
    engineRunning?:number; engineWaiting?:number}
  host:{ramTotal:number;ramFree:number;cpu:string;loadPercent:number|null;diskTotal:number;diskFree:number};
  queue:{current:Job|null; waiting:number}; errors:{error:string;updated:number}[];
  logs:{time:string;level:string;event:string;detail?:string}[]
}
