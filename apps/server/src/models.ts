import {createHash} from 'node:crypto'
import {createReadStream,createWriteStream} from 'node:fs'
import {link,mkdtemp,open,readdir,realpath,rm,stat} from 'node:fs/promises'
import {extname,isAbsolute,join,relative,sep} from 'node:path'
import {Readable,Transform} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {loras} from '@imagine/shared'
import type {AssetMetadata,LoraAsset,LoraId,ModelCandidate} from '@imagine/shared'
import type {Engine} from '@imagine/comfy-adapter'

type KnownAsset=AssetMetadata & {compatible:boolean}
type Download=AssetMetadata & {id:string;url:string}
export const candidates:readonly Download[]=[
  {id:'furry-enhancer-v82',label:'Furry Enhancer V8.2',file:'Furry enhancer 2025V8.2.safetensors',
    architecture:'SDXL',base:'SDXL 1.0',category:'Furry / Kemono 画风',author:'Freek22',
    source:'https://civitai.com/models/310964?modelVersionId=1539781',
    url:'https://civitai.com/api/download/models/1539781?fileId=1439748',
    license:'Civitai 作者条目要求署名，商业权限限生成内容及 Civitai 托管，禁止衍生发布。',
    bytes:912549084,sha256:'42e75021ce0278827730015a2afd922086992c822005449111727cefdb49ac4a',
    triggers:['anthro','furry'],recommended:'0.5–1.0（作者单值）'},
  {id:'cinematic-lighting',label:'Cinematic Lighting with Moody Ambiance',file:'cinematic lighting with moody ambiance.safetensors',
    architecture:'SDXL',base:'SDXL 1.0',category:'光影与环境',author:'ntc-ai',
    source:'https://huggingface.co/ntc-ai/SDXL-LoRA-slider.cinematic-lighting-with-moody-ambiance',
    url:'https://huggingface.co/ntc-ai/SDXL-LoRA-slider.cinematic-lighting-with-moody-ambiance/resolve/697183247e4412b161a043266f96b15b6c741529/cinematic%20lighting%20with%20moody%20ambiance.safetensors',
    license:'MIT',bytes:8789076,sha256:'fb0e5744ef1b2e08d016f60d464940e06335a52fe20b1184476da09348368bdf',
    triggers:['cinematic lighting with moody ambiance'],recommended:'作者示例 2.0，CLIP 未单列'}
]
const known:readonly KnownAsset[]=[...Object.values(loras),
  {file:'FurSho.safetensors',label:'FurSho',architecture:'SD 1.5',base:'SD 1.5',
    author:'kurratsu99',source:'https://civitai.com/models/306752?modelVersionId=344323',triggers:['Furry','Male'],
    license:'Civitai 作者条目列出生成图及 Civitai 托管权限。',
    category:'画风',compatible:false,bytes:39078976,sha256:'9ff8b79f1b77da885e735926f89360d3a55cefea80710978342901bd33dca251'}
]
const extensions=new Set(['.ckpt','.pt','.pt2','.bin','.pth','.safetensors','.pkl','.sft'])
const safeName=(name:string)=>name.split(/[\\/]/).every(part=>Boolean(part)&&!/^\.{1,2}$|[<>:"|?*\x00-\x1f]|[. ]$/.test(part))
const identity=(name:string)=>name.replaceAll('\\','/').toLowerCase()

async function findFile(roots:readonly string[],name:string){
  if(!safeName(name))return
  for(const root of roots){
    const path=await realpath(join(root,name)).catch(()=>undefined)
    if(!path)continue
    const rel=relative(await realpath(root),path)
    if(!rel||rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))return
    if((await stat(path)).isFile())return path
  }
}
export async function safetensorsHeader(path:string,bytes:number){
  const handle=await open(path,'r')
  try{
    const prefix=Buffer.alloc(8)
    if((await handle.read(prefix)).bytesRead!==8)throw new Error('无效的 safetensors 文件头')
    const length=Number(prefix.readBigUInt64LE())
    if(length<2||length>16*1024*1024||length>bytes-8)throw new Error('无效的 safetensors 文件头长度')
    const header=Buffer.alloc(length)
    if((await handle.read(header,0,length,8)).bytesRead!==length)throw new Error('safetensors 文件头不完整')
    const {__metadata__:meta,...tensors}=JSON.parse(header.toString('utf8')) as Record<string,unknown>
    const keys=Object.keys(tensors)
    if(!keys.length||!keys.some(key=>/lora_(down|up|a|b)|\.lora\.|\.hada_|\.lokr_/i.test(key)))throw new Error('文件头缺少 LoRA 张量')
    const metadata=meta as Record<string,string>|undefined
    const base=metadata?.['modelspec.architecture']??metadata?.ss_base_model_version??''
    const architecture=/anima/i.test(base)||keys.some(k=>k.includes('.adaln_modulation_'))?'Anima':
      /sdxl|stable.diffusion.xl/i.test(base)||keys.some(k=>/^(lora_te[12]_|text_encoder_2\.)/.test(k))?'SDXL':
      keys.some(k=>k.startsWith('lora_te_'))?'SD 1.x（疑似）':'未知'
    return {architecture,base}
  }finally{await handle.close()}
}
type LibraryOptions={roots?:string[];approved?:string[];token?:string;
  known?:readonly KnownAsset[]; candidates?:readonly Download[]; fetch?:typeof fetch}
type FileEvidence={bytes:number;sha256:string;architecture:string;base:string}
export class ModelLibrary {
  private checks=new Map<string,{stamp:string;evidence:Promise<FileEvidence>}>()
  private jobs=new Map<string,{result:ModelCandidate;abort:AbortController;finished:Promise<void>}>()
  private readonly roots:string[]
  private readonly approved:Set<string>
  private readonly known:readonly KnownAsset[]
  private readonly catalog:readonly Download[]
  private readonly request:typeof fetch

  private readonly engine:Pick<Engine,'json'>
  private readonly options:LibraryOptions
  constructor(engine:Pick<Engine,'json'>,options:LibraryOptions={}){
    this.engine=engine
    this.options=options
    this.roots=(options.roots??[]).filter(isAbsolute)
    this.approved=new Set(options.approved)
    this.known=options.known??known
    this.catalog=options.candidates??candidates
    this.request=options.fetch??fetch
  }
  private async evidence(path:string){
    const before=await stat(path,{bigint:true})
    const stamp=[before.ino,before.size,before.mtimeNs,before.ctimeNs].join('/')
    const cached=this.checks.get(path)
    if(cached?.stamp===stamp)return cached.evidence
    const evidence=(async()=>{
      const hash=createHash('sha256')
      for await(const chunk of createReadStream(path))hash.update(chunk)
      const bytes=Number(before.size)
      const header=await safetensorsHeader(path,bytes).catch(()=>({architecture:'未知',base:''}))
      const after=await stat(path,{bigint:true})
      if([after.ino,after.size,after.mtimeNs,after.ctimeNs].join('/')!==stamp)throw new Error('模型文件已改变')
      return {bytes,sha256:hash.digest('hex'),...header}
    })()
    if(this.checks.size>=256)this.checks.clear()
    this.checks.set(path,{stamp,evidence})
    try{return await evidence}catch(error){if(this.checks.get(path)?.evidence===evidence)this.checks.delete(path);throw error}
  }
  private async asset(file:string,registered:boolean):Promise<LoraAsset>{
    const partial={file,label:file,category:'未分类',architecture:'未知',base:'未知',registered}
    const path=await findFile(this.roots,file).catch(()=>undefined)
    const evidence=path?await this.evidence(path).catch(()=>undefined):undefined
    if(!evidence)return {...partial,compatibility:'unreadable'}
    const entry=this.known.find(item=>item.sha256===evidence.sha256&&item.bytes===evidence.bytes)
    const candidate=this.catalog.find(item=>item.sha256===evidence.sha256&&item.bytes===evidence.bytes)
    return {...partial,...evidence,base:evidence.base||'未知',...(entry??candidate),file,
      compatibility:entry?(entry.compatible?'verified':'incompatible'):
        /^(Anima|SD 1\.x)/.test(evidence.architecture)?'incompatible':'pending'}
  }
  async verified(names:string[]):Promise<LoraId[]>{
    const ids=Object.keys(loras) as LoraId[]
    const available=await Promise.all(ids.map(async id=>{
      const item=loras[id]
      const file=names.find(name=>name===item.file)
      if(!item.compatible||!file)return
      const asset=await this.asset(file,true)
      if(asset.compatibility==='verified'&&asset.label===item.label)return id
    }))
    return available.filter((id):id is LoraId=>id!==undefined)
  }
  async inventory(){
    const names=await this.engine.json<string[]>('/models/loras').catch(()=>[])
    const knownNames=new Map(names.map(name=>[identity(name),name]))
    const files=new Map(knownNames)
    for(const root of this.roots){
      const entries=await readdir(root,{recursive:true,withFileTypes:true}).catch(()=>[])
      for(const entry of entries){
        if(!entry.isFile()||!extensions.has(extname(entry.name).toLowerCase()))continue
        const file=relative(root,join(entry.parentPath,entry.name))
        if(!files.has(identity(file)))files.set(identity(file),file)
      }
    }
    const assets:LoraAsset[]=[]
    for(const [key,file] of files)assets.push(await this.asset(file,knownNames.has(key)))
    return {configured:this.roots.length>0,assets,candidates:await Promise.all(this.catalog.map(async ({url,...item})=>{
      const job=this.jobs.get(item.id)?.result
      if(job?.state==='downloading')return job
      const installed=assets.some(asset=>asset.sha256===item.sha256&&asset.registered)
      const approved=this.approved.has(item.id)
      return {...item,approved,received:installed?item.bytes:job?.received??0,
        state:installed?'installed':job?.state==='failed'?'failed':approved?'ready':'approval',
        error:installed?undefined:job?.error} satisfies ModelCandidate
    }))}
  }
  start(id:string){
    const candidate=this.catalog.find(item=>item.id===id)
    if(!candidate)return 'unknown'
    if(!this.approved.has(id))return 'approval'
    if(!this.roots[0])return 'config'
    if([...this.jobs.values()].some(job=>job.result.state==='downloading'))return 'busy'
    const {url,...item}=candidate
    const result:ModelCandidate={...item,approved:true,received:0,state:'downloading'}
    const abort=new AbortController()
    const finished=this.install(candidate,result,abort.signal).then(()=>{
      result.state='installed'
    }).catch(error=>{
      result.state='failed'
      result.error=error instanceof DownloadError?error.message:'下载或安装失败，请检查网络、磁盘和 ComfyUI 目录。'
    })
    this.jobs.set(id,{result,abort,finished})
    return 'started'
  }
  async close(){
    for(const {abort} of this.jobs.values())abort.abort()
    await Promise.all([...this.jobs.values()].map(job=>job.finished))
  }
  private async install(item:Download,job:ModelCandidate,stop:AbortSignal){
    if(!safeName(item.file)||/[\\/]/.test(item.file)||extname(item.file)!=='.safetensors')throw new DownloadError('只允许下载 safetensors LoRA')
    const current=await this.engine.json<string[]>('/models/loras')
    if(current.some(file=>identity(file)===identity(item.file))||await findFile(this.roots,item.file))
      throw new DownloadError('同名文件已存在，请在 LoRA Library 核对')
    const root=await realpath(this.roots[0])
    const staging=await mkdtemp(join(root,'.imagine-'))
    const temp=join(staging,'weights.part')
    const signal=AbortSignal.any([stop,AbortSignal.timeout(15*60_000)])
    try{
      const response=await this.download(item.url,signal)
      const hash=createHash('sha256')
      const meter=new Transform({transform(chunk:Buffer,_encoding,done){
        job.received+=chunk.length
        if(job.received>item.bytes)return done(new DownloadError('下载文件大于发布版本'))
        hash.update(chunk);done(null,chunk)
      }})
      await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),meter,
        createWriteStream(temp,{flags:'wx'}),{signal})
      if(job.received!==item.bytes||hash.digest('hex')!==item.sha256)
        throw new DownloadError('文件大小或 SHA256 校验失败')
      const header=await safetensorsHeader(temp,item.bytes)
      if(header.architecture!=='未知'&&header.architecture!==item.architecture)
        throw new DownloadError('文件头架构与发布信息不一致')
      signal.throwIfAborted()
      await link(temp,join(root,item.file))
      const names=await this.engine.json<string[]>('/models/loras')
      if(!names.some(file=>identity(file)===identity(item.file)))throw new DownloadError('文件已通过校验并安装，等待 ComfyUI 注册')
    }finally{await rm(staging,{recursive:true,force:true})}
  }
  private async download(source:string,signal:AbortSignal){
    let url=new URL(source)
    for(let i=0;i<5;i++){
      if(url.protocol!=='https:'||url.username||url.password||url.port||
        !/^(civitai\.com|image\.civitai\.com|civitai-[a-z0-9-]+\.r2\.cloudflarestorage\.com|huggingface\.co|cdn-lfs(?:-us-1)?\.hf\.co|cas-bridge\.xethub\.hf\.co)$/.test(url.hostname))
        throw new DownloadError('下载目标超出允许的发布方地址')
      const headers=i===0&&url.hostname==='civitai.com'&&this.options.token?{Authorization:'Bearer '+this.options.token}:undefined
      const response=await this.request(url,{redirect:'manual',headers,signal})
      if([301,302,303,307,308].includes(response.status)){
        const next=response.headers.get('location')
        await response.body?.cancel()
        if(!next)break
        url=new URL(next,url)
        continue
      }
      if(response.ok&&response.body)return response
      await response.body?.cancel()
      throw new DownloadError('发布方返回 HTTP '+response.status+'，请检查官方渠道访问授权')
    }
    throw new DownloadError('发布方重定向异常')
  }
}
class DownloadError extends Error {}
export function modelOptions(){
  return {roots:process.env.IMAGINE_LORA_DIRS?.split(sep==='\\'?';':':').map(dir=>dir.trim()).filter(Boolean),
    approved:process.env.IMAGINE_APPROVED_MODELS?.split(',').map(id=>id.trim()),token:process.env.IMAGINE_CIVITAI_TOKEN}
}
