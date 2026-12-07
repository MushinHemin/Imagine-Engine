import express from 'express'
import type { NextFunction, Request, Response } from 'express'
import { createServer } from 'node:http'
import { availableParallelism, cpus, freemem, totalmem } from 'node:os'
import { mkdirSync, rmSync, statfsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { backup } from 'node:sqlite'
import { Server } from 'socket.io'
import { z } from 'zod'
import { Engine, readGraph, workflowCheckpoint } from '@imagine/comfy-adapter'
import { generation, preferences, profileItem, promptItem, settingsExport } from '@imagine/shared'
import type { Dashboard, Job } from '@imagine/shared'
import { Store } from './db.ts'
import { Queue } from './queue.ts'
import { Auth } from './security.ts'
import { logger } from './log.ts'
import { ModelLibrary, modelOptions } from './models.ts'
import release from '../../../package.json' with {type:'json'}

class HttpError extends Error {
  readonly status:number
  constructor(status:number,message:string){super(message);this.status=status}
}
const idSchema=z.uuid()
const password=z.string().min(12).max(128)
const setUp=z.object({password,code:z.string().length(48)}).strict()
const login=z.object({password:z.string().min(1).max(128)}).strict()
const tagEdit=z.object({favorite:z.boolean().optional(),tags:z.array(z.string().trim().min(1).max(40)).max(25).optional()}).strict()
const gallery=z.object({q:z.string().max(120).default(''),date:z.iso.date().optional(),offsetMinutes:z.coerce.number().int().min(-840).max(840).default(0),
  favorite:z.enum(['1','0']).default('0'),limit:z.coerce.number().int().min(1).max(100).default(48),
  offset:z.coerce.number().int().min(0).max(100000).default(0)})
const loopbackHosts=(port:number)=>['127.0.0.1:'+port,'localhost:'+port]
type Options={root:string;dataDir:string;comfyUrl:string;port:number;publicOrigin?:string;checkpoint?:string;worker?:boolean;
  models?:ConstructorParameters<typeof ModelLibrary>[1]}

function origins(options:Options) {
  const local=loopbackHosts(options.port).map(host=>'http://'+host)
  const configured=options.publicOrigin?.trim()
  if(!configured)return local
  const exact=configured.split(',').map(value=>{
    const origin=value.trim()
    const u=URL.parse(origin)
    const dnsName=/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
    if(!u||u.origin!==origin||u.protocol!=='https:'||!dnsName.test(u.hostname))
      throw new Error('IMAGINE_PUBLIC_ORIGIN must contain exact HTTPS DNS origins without wildcards, paths or credentials')
    return u.origin
  })
  return [...local,...new Set(exact)]
}
export function createImagine(options:Options){
  const allowed=origins(options)
  const publicHosts=new Set(allowed.slice(2).map(origin=>new URL(origin).host))
  const workflow=readGraph(join(options.root,'workflows','initial-light.api.json'),options.checkpoint)
  const checkpoint=workflowCheckpoint(workflow)
  mkdirSync(options.dataDir,{recursive:true})
  const store=new Store(join(options.dataDir,'imagine.sqlite'))
  const comfySession=store.transaction(()=>{
    const existing=store.value('comfy_client_id')
    if(existing)return existing
    const id=randomUUID()
    store.put('comfy_client_id',id)
    return id
  })
  const engine=new Engine(options.comfyUrl,comfySession)
  const models=new ModelLibrary(engine,options.models??modelOptions())
  const auth=new Auth(store,join(options.dataDir,'setup-key.txt'))
  const log=logger(options.dataDir)
  const app=express()
  const server=createServer(app)
  const hostValid=(host:string|undefined)=>allowed.some(o=>new URL(o).host===host)
  const originValid=(origin:string|undefined,host:string|undefined)=>!!origin && allowed.includes(origin) && new URL(origin).host===host
  app.disable('x-powered-by')
  app.set('trust proxy','loopback')
  const io=new Server(server,{
    allowRequest:(req,done)=>done(null,hostValid(req.headers.host)&&
      (!publicHosts.has(req.headers.host??'')||(req.socket.remoteAddress==='127.0.0.1'&&req.headers['x-forwarded-proto']==='https'))&&
      (!req.headers.origin||originValid(req.headers.origin,req.headers.host))&&
      !!auth.session(req.headers.cookie)),
    serveClient:false,maxHttpBufferSize:4096
  })
  io.use((socket,next)=>{
    const session=auth.session(socket.request.headers.cookie)
    if(!session)return next(new Error('Unauthorized'))
    socket.data.session=session
    next()
  })
  io.on('connection',socket=>{
    const session=socket.data.session as {key:string;expires:number}
    void socket.join(session.key)
    const timer=setTimeout(()=>socket.disconnect(true),Math.max(0,session.expires-Date.now()))
    socket.once('disconnect',()=>clearTimeout(timer))
  })
  const queue=new Queue(store,engine,workflow,()=>io.emit('change'),log.write,names=>models.verified(names))
  app.use((req,res,next)=>{
    if(!hostValid(req.headers.host))return res.status(421).json({error:'Unknown host'})
    if(publicHosts.has(req.headers.host??'')&&!req.secure)
      return res.status(400).json({error:'HTTPS required'})
    res.set({
      'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'X-Frame-Options':'DENY','Permissions-Policy':'camera=(), microphone=(), geolocation=()'
    })
    if(req.secure)res.set('Strict-Transport-Security','max-age=31536000')
    next()
  })
  app.use('/api',(req,res,next)=>{
    if(!['GET','HEAD'].includes(req.method)){
      if(!originValid(req.headers.origin,req.headers.host))
        return res.status(403).json({error:'Origin rejected'})
      if(!req.is('application/json'))return res.status(415).json({error:'JSON required'})
    }
    next()
  },express.json({limit:'2mb'}))
  app.get('/api/health',(_req,res)=>{store.db.prepare('SELECT 1').get();res.json({status:'ok',version:release.version})})
  app.get('/api/auth/status',(req,res)=>res.json({configured:auth.configured(),signedIn:!!auth.session(req.headers.cookie)}))
  app.post('/api/auth/setup',async(req,res)=>{
    if(req.secure||!loopbackHosts(options.port).includes(req.headers.host??''))throw new HttpError(403,'请在 Windows 本机完成首次设置')
    if(!auth.rate('setup'))throw new HttpError(429,'请五分钟后再试')
    if(auth.configured())throw new HttpError(409,'账户已经设置')
    const data=setUp.parse(req.body)
    if(!await auth.setup(data.code,data.password))throw new HttpError(403,'设置密钥无效')
    auth.login(req,res);res.json({signedIn:true})
  })
  app.post('/api/auth/login',async(req,res)=>{
    if(!auth.rate('login'))throw new HttpError(429,'请五分钟后再试')
    if(!await auth.verify(login.parse(req.body).password))throw new HttpError(401,'密码错误')
    auth.login(req,res);res.json({signedIn:true})
  })
  app.use('/api',(req,_res,next)=>{
    if(!auth.session(req.headers.cookie))return next(new HttpError(401,'请先登录'))
    next()
  })
  app.post('/api/auth/logout',(req,res)=>{
    const key=auth.logout(req,res)
    if(key)io.in(key).disconnectSockets(true)
    res.json({signedIn:false})
  })
  app.get('/api/jobs',(_req,res)=>res.json(store.jobs()))
  app.post('/api/jobs',async(req,res)=>{
    const p=generation.parse(req.body)
    try{await queue.assertReady(p)}catch(error){throw new HttpError(422,error instanceof Error?error.message:'ComfyUI 未就绪')}
    res.status(201).json({ids:queue.create(p)})
  })
  app.post('/api/jobs/:id/cancel',(req,res)=>{
    if(!queue.cancel(idSchema.parse(req.params.id)))throw new HttpError(404,'任务不存在')
    res.json({ok:true})
  })
  app.post('/api/jobs/:id/retry',async(req,res)=>{
    const job=store.job(idSchema.parse(req.params.id))
    if(!job)throw new HttpError(404,'任务不存在')
    if(!['failed','canceled'].includes(job.status))throw new HttpError(409,'仅可重试失败或取消的任务')
    try{await queue.assertReady(job.params,job.checkpoint)}catch(error){throw new HttpError(422,error instanceof Error?error.message:'ComfyUI 未就绪')}
    res.status(201).json({ids:queue.create(job.params,job.checkpoint)})
  })
  app.get('/api/gallery',(req,res)=>{
    const f=gallery.parse(req.query)
    const from=f.date?Date.parse(f.date+'T00:00:00.000Z')+f.offsetMinutes*60_000:undefined
    res.json(store.pictures({...f,from,to:from===undefined?undefined:from+86_400_000,favorite:f.favorite==='1'}))
  })
  app.get('/api/gallery/:id/image',async(req,res)=>{
    const row=store.db.prepare('SELECT filename,subfolder FROM pictures WHERE id=? AND hidden=0').get(idSchema.parse(req.params.id))
    if(!row)throw new HttpError(404,'图片记录不存在')
    try{
      const upstream=await engine.view({filename:String(row.filename),subfolder:String(row.subfolder),type:'output'})
      if(!upstream.body || upstream.headers.get('content-type')?.split(';')[0]!=='image/png')
        throw new Error('Unexpected image type')
      if(req.query.download==='1')res.attachment(String(row.filename))
      res.type('png')
      await pipeline(Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]),res)
    }catch{
      if(!res.headersSent && !res.destroyed)throw new HttpError(502,'ComfyUI 无法读取这张原图')
    }
  })
  app.patch('/api/gallery/:id',(req,res)=>{
    const id=idSchema.parse(req.params.id)
    const p=tagEdit.parse(req.body)
    const changes=store.db.prepare('UPDATE pictures SET favorite=coalesce(?,favorite),tags=coalesce(?,tags) WHERE id=? AND hidden=0')
      .run(p.favorite===undefined?null:Number(p.favorite),p.tags?JSON.stringify([...new Set(p.tags)]):null,id).changes
    if(!changes)throw new HttpError(404,'图片记录不存在')
    res.json({ok:true})
  })
  app.delete('/api/gallery/:id',(req,res)=>{
    const changed=store.db.prepare('UPDATE pictures SET hidden=1 WHERE id=? AND hidden=0').run(idSchema.parse(req.params.id))
    if(!changed.changes)throw new HttpError(404,'图片记录不存在')
    res.json({ok:true})
  })
  const addLibrary=(kind:'prompt'|'profile',schema:typeof promptItem|typeof profileItem)=>{
    app.get('/api/'+kind,(_req,res)=>res.json(store.library(kind)))
    app.post('/api/'+kind,(req,res)=>{
      if(store.library(kind).length>=1000)throw new HttpError(409,'已达到条目上限')
      res.status(201).json({id:store.add(kind,schema.parse(req.body))})
    })
    app.put('/api/'+kind+'/:id',(req,res)=>{
      const result=store.db.prepare('UPDATE library SET body=? WHERE id=? AND kind=?')
        .run(JSON.stringify(schema.parse(req.body)),idSchema.parse(req.params.id),kind)
      if(!result.changes)throw new HttpError(404,'条目不存在')
      res.json({ok:true})
    })
    app.delete('/api/'+kind+'/:id',(req,res)=>{
      const result=store.db.prepare('DELETE FROM library WHERE id=? AND kind=?').run(idSchema.parse(req.params.id),kind)
      if(!result.changes)throw new HttpError(404,'条目不存在')
      res.json({ok:true})
    })
  }
  addLibrary('prompt',promptItem)
  addLibrary('profile',profileItem)
  app.get('/api/settings',(_req,res)=>res.json(store.preferences()))
  app.put('/api/settings',(req,res)=>{
    store.put('preferences',JSON.stringify(preferences.parse(req.body)));res.json({ok:true})
  })
  app.get('/api/settings/export',(_req,res)=>res.attachment('imagine-config.json').json(store.exportSettings()))
  app.put('/api/settings/import',(req,res)=>{
    const data=settingsExport.parse(req.body)
    store.transaction(()=>{
      store.put('preferences',JSON.stringify(data.settings))
      store.db.exec('DELETE FROM library')
      for(const item of data.prompts)store.add('prompt',item)
      for(const item of data.profiles)store.add('profile',item)
    })
    res.json({ok:true})
  })
  let backingUp=false
  app.get('/api/settings/backup',async(_req,res)=>{
    if(backingUp)throw new HttpError(409,'备份正在进行')
    backingUp=true
    const target=join(options.dataDir,'backup-'+randomUUID()+'.sqlite')
    try{
      await backup(store.db,target)
      await new Promise<void>((done,fail)=>res.download(target,'imagine-backup.sqlite',error=>error?fail(error):done()))
    }finally{
      backingUp=false
      rmSync(target,{force:true})
    }
  })
  const cpuTicks=()=>cpus().reduce((result,cpu)=>({
    idle:result.idle+cpu.times.idle,total:result.total+Object.values(cpu.times).reduce((a,b)=>a+b,0)
  }),{idle:0,total:0})
  let cpuSample={now:Date.now(),...cpuTicks()}
  let cpuLoad:number|null=null
  function loadPercent(){
    const now=Date.now()
    if(now-cpuSample.now>=900){
      const ticks=cpuTicks()
      const delta=ticks.total-cpuSample.total
      if(delta>0)cpuLoad=Math.round(Math.max(0,Math.min(1,1-(ticks.idle-cpuSample.idle)/delta))*100)
      cpuSample={now,...ticks}
    }
    return cpuLoad
  }
  async function dashboard():Promise<Dashboard> {
    let comfy:Dashboard['comfy']
    try{
      const s=await queue.inspect()
      const gpu=s.stats.devices?.[0]
      comfy={online:true,checkpoint,version:s.stats.system?.comfyui_version,gpu:gpu?.name,vramTotal:gpu?.vram_total,vramFree:gpu?.vram_free,
        models:s.models,verifiedLoras:await models.verified(s.models.loras),capabilities:s.capabilities,engineRunning:s.queue.queue_running.length,engineWaiting:s.queue.queue_pending.length}
    }catch(error){comfy={online:false,checkpoint,issue:error instanceof Error?error.message:'ComfyUI offline'}}
    const disk=statfsSync(options.dataDir)
    const all=store.jobs()
    const waiting=Number(store.db.prepare("SELECT count(*) AS n FROM jobs WHERE status='waiting'").get()?.n)
    return {imagine:release.version,comfy,host:{ramTotal:totalmem(),ramFree:freemem(),
      cpu:(cpus()[0]?.model??'CPU')+' · '+availableParallelism()+' threads',loadPercent:loadPercent(),
      diskTotal:disk.blocks*disk.bsize,diskFree:disk.bavail*disk.bsize},
      queue:{current:all.find(j=>j.status==='running')??null,waiting},
      errors:store.db.prepare("SELECT error,updated FROM jobs WHERE error IS NOT NULL ORDER BY updated DESC LIMIT 12").all() as Dashboard['errors'],
      logs:log.recent()}
  }
  app.get('/api/models/lora',async(_req,res)=>res.json(await models.inventory()))
  app.post('/api/models/download/:id',async(req,res)=>{
    const result=await models.start(req.params.id)
    if(result==='unknown')throw new HttpError(404,'候选模型不存在')
    if(result==='approval')throw new HttpError(403,'此候选尚未批准下载')
    if(result==='config')throw new HttpError(409,'请先配置 ComfyUI 的 LoRA 目录')
    if(result==='busy')throw new HttpError(409,'已有模型正在下载')
    res.status(202).json({ok:true})
  })
  app.get('/api/system',async(_req,res)=>res.json(await dashboard()))
  app.get('/api/system/report',async(_req,res)=>{
    const {queue:status,...report}=await dashboard()
    const current:Pick<Job,'status'|'created'>|null=status.current?{status:status.current.status,created:status.current.created}:null
    res.attachment('imagine-diagnostics.json').json({...report,queue:{waiting:status.waiting,current}})
  })
  app.use('/api',(_req,res)=>res.status(404).json({error:'接口不存在'}))
  const dist=resolve(options.root,'apps/web/dist')
  app.use(express.static(dist,{index:false}))
  app.get(/.*/,(_req,res)=>res.sendFile(join(dist,'index.html'),{cacheControl:false}))
  app.use((error:unknown,_req:Request,res:Response,next:NextFunction)=>{
    if(res.headersSent)return next(error)
    if(error instanceof z.ZodError)return res.status(400).json({error:error.issues.map(i=>i.path.join('.')+' '+i.message).join('; ')})
    if(error instanceof HttpError)return res.status(error.status).json({error:error.message})
    const status=(error as {status?:number})?.status
    if(status===400||status===413)return res.status(status).json({error:status===413?'请求过大':'无效 JSON'})
    log.write('error','example.invalid',error instanceof Error?error.name:'Unknown error')
    res.status(500).json({error:'Imagine 无法完成请求。请查看系统日志。'})
  })
  return {server,store,queue,log,listen:()=>new Promise<void>((done,fail)=>{
    server.once('error',fail)
    server.listen(options.port,'127.0.0.1',()=>{
      server.off('error',fail)
      if(options.worker!==false)queue.start()
      log.write('info','server.started')
      done()
    })
  }),close:async()=>{
    await Promise.all([queue.stop(),models.close()])
    await new Promise<void>(done=>{io.close(()=>done());server.closeIdleConnections()})
    store.db.close()
  }}
}
