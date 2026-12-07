import { randomUUID } from 'node:crypto'
import { enabledLoras, loras } from '@imagine/shared'
import type { Generation, LoraId } from '@imagine/shared'
import { buildPrompt, EngineError, newSeed, validArtifact, validateGraph, validateParameters, workflowCheckpoint } from '@imagine/comfy-adapter'
import type { Engine, EngineEvent, Graph } from '@imagine/comfy-adapter'
import { toJob } from './db.ts'
import type { Store } from './db.ts'

export type Log = (level:'info'|'warn'|'error',event:string,detail?:string)=>void
type Snapshot = Awaited<ReturnType<Engine['inspect']>>
export class Queue {
  readonly store:Store
  readonly engine:Engine
  readonly workflow:Graph
  readonly notify:()=>void
  readonly log:Log
  private polling?:Promise<void>
  private timer?:ReturnType<typeof setInterval>
  private unsubscribe?:()=>void
  private cache?:{time:number;value:Snapshot}
  private waitingForInspection?:Promise<Snapshot>
  private progressAt=0
  private readonly verifyLoras:(names:string[])=>Promise<LoraId[]>
  constructor(store:Store,engine:Engine,workflow:Graph,notify:()=>void,log:Log,
    verifyLoras:(names:string[])=>Promise<LoraId[]>) {
    this.verifyLoras=verifyLoras
    this.store=store;this.engine=engine;this.workflow=workflow;this.notify=notify;this.log=log
  }
  start() {
    this.unsubscribe=this.engine.subscribe(event=>this.event(event))
    this.timer=setInterval(()=>void this.tick(),1600)
    void this.tick()
  }
  async stop() {
    clearInterval(this.timer);this.unsubscribe?.()
    await this.polling
  }
  async inspect(fresh=false):Promise<Snapshot> {
    if(this.waitingForInspection)return this.waitingForInspection
    if(!fresh && this.cache && Date.now()-this.cache.time<4000)return this.cache.value
    this.waitingForInspection=this.engine.inspect().then(value=>{
      this.cache={time:Date.now(),value}
      return value
    }).finally(()=>{this.waitingForInspection=undefined})
    return this.waitingForInspection
  }
  async assertReady(p:Generation,checkpoint=workflowCheckpoint(this.workflow)) {
    const s=await this.inspect()
    validateParameters(p,s.capabilities)
    if(!s.models.checkpoints.includes(checkpoint))throw new Error('Configured checkpoint is not registered in ComfyUI. Check IMAGINE_CHECKPOINT and refresh ComfyUI models.')
    await this.assertLoras(p,s.models.loras)
    validateGraph(buildPrompt(this.workflow,p,randomUUID(),checkpoint),s.registry)
  }
  private async assertLoras(params:Generation,names:string[]){
    const active=enabledLoras(params)
    if(!active.length)return
    const verified=await this.verifyLoras(names)
    const missing=active.find(({lora})=>!verified.includes(lora))
    if(missing)throw new Error('LoRA 未通过本机兼容性验证或未注册：'+loras[missing.lora].label)
  }
  create(params:Generation,checkpoint=workflowCheckpoint(this.workflow)) {
    const group=randomUUID()
    const ids:string[]=[]
    const files=enabledLoras(params).map(slot=>loras[slot.lora].file).join(', ')||null
    this.store.transaction(()=>{
      const now=Date.now()
      for(let index=0;index<params.count;index++){
        const id=randomUUID()
        const seed=params.random?newSeed():Number((BigInt(params.seed)+BigInt(index))%(1n<<53n))
        const child={...params,seed,count:1,random:false}
        this.store.db.prepare(`INSERT INTO jobs(id,group_id,status,params,checkpoint,lora_file,created,updated)
          VALUES(?,?,'waiting',?,?,?,?,?)`).run(id,group,JSON.stringify(child),checkpoint,
            files,now,now)
        ids.push(id)
      }
    })
    this.log('info','jobs.queued',String(ids.length));this.notify();void this.tick()
    return ids
  }
  cancel(id:string){
    const job=this.store.job(id)
    if(!job)return false
    if(job.status==='waiting')this.end(id,'canceled')
    else if(job.status==='running'){
      this.store.db.prepare('UPDATE jobs SET cancel_requested=1,updated=? WHERE id=?').run(Date.now(),id)
      this.notify();void this.tick()
    }
    return true
  }
  private event(event:EngineEvent){
    if(!event.data?.prompt_id)return
    const id=event.data.prompt_id
    if(event.type==='executing'){
      this.store.db.prepare("UPDATE jobs SET node=?,progress=NULL,progress_max=NULL WHERE id=? AND status='running'")
        .run(event.data.node??null,id)
      this.notify()
    }
    if(event.type==='progress' && Number.isFinite(event.data.value) && Number.isFinite(event.data.max) &&
       Date.now()-this.progressAt>150){
      this.progressAt=Date.now()
      this.store.db.prepare("UPDATE jobs SET progress=?,progress_max=?,node=COALESCE(?,node) WHERE id=? AND status='running'")
        .run(event.data.value!,event.data.max!,event.data.node??null,id)
      this.notify()
    }
    if(['execution_success','execution_error','execution_interrupted'].includes(event.type))void this.tick()
  }
  private end(id:string,status:'failed'|'completed'|'canceled',error?:string) {
    this.store.db.prepare('UPDATE jobs SET status=?,error=?,updated=?,node=NULL,progress=NULL,progress_max=NULL WHERE id=?')
      .run(status,error??null,Date.now(),id)
    if(error)this.log('error','job.failed',error)
    this.notify()
  }
  tick(){
    if(!this.polling)this.polling=this.run().catch(error=>{
      const message=error instanceof Error?error.message:'Engine unavailable'
      this.log('warn','engine.poll',message)
      this.cache=undefined
    }).finally(()=>{this.polling=undefined})
    return this.polling
  }
  private async run(){
    const running=toJob(this.store.db.prepare("SELECT * FROM jobs WHERE status='running'").get())
    const waiting=toJob(this.store.db.prepare("SELECT * FROM jobs WHERE status='waiting' ORDER BY created,rowid LIMIT 1").get())
    if(!running && !waiting)return
    const queue=await this.engine.queue()
    if(running){
      const history=(await this.engine.history(running.id))[running.id]
      if(history){
        const interrupted=history.status?.messages?.some(([name])=>name==='execution_interrupted')
        if(interrupted){this.end(running.id,'canceled');return}
        if(history.status?.status_str!=='success'){
          const msg=history.status?.messages?.find(([name])=>name==='execution_error')?.[1]
          const detail=typeof msg?.exception_type==='string'?msg.exception_type.slice(0,120):'Execution error'
          this.end(running.id,'failed','ComfyUI: '+detail)
          return
        }
        const images=(history.outputs?.['32']?.images??[]).filter(validArtifact)
        if(!images.length){this.end(running.id,'failed','ComfyUI completed without a supported PNG output');return}
        this.store.transaction(()=>{
          for(const image of images)this.store.db.prepare('INSERT OR IGNORE INTO pictures(id,job_id,filename,subfolder,created) VALUES(?,?,?,?,?)')
            .run(randomUUID(),running.id,image.filename,image.subfolder,Date.now())
          this.end(running.id,'completed')
        })
        return
      }
      const active=queue.queue_running.some(([,id])=>id===running.id)
      const pending=queue.queue_pending.some(([,id])=>id===running.id)
      if(active || pending){
        this.store.db.prepare('UPDATE jobs SET missing_since=NULL,submit_state=? WHERE id=?').run('accepted',running.id)
        if(running.cancel_requested){
          const result=await this.engine.cancel(running.id)
          if(pending && result.cancelled){
            const after=await this.engine.queue()
            if(![...after.queue_running,...after.queue_pending].some(([,id])=>id===running.id)){
              const final=(await this.engine.history(running.id))[running.id]
              if(!final)this.end(running.id,'canceled')
            }
          }
        }
        return
      }
      if(running.missing_since===null){
        this.store.db.prepare('UPDATE jobs SET missing_since=? WHERE id=?').run(Date.now(),running.id)
        return
      }
      if(Date.now()-running.missing_since>30000)
        this.end(running.id,'failed','ComfyUI queue/history lost this task. Confirm output before retry.')
      return
    }
    if(!waiting || queue.queue_running.length || queue.queue_pending.length)return
    let snapshot:Snapshot
    try{snapshot=await this.inspect(true)}catch{throw new Error('ComfyUI offline or unable to read its schema')}
    if(snapshot.queue.queue_running.length || snapshot.queue.queue_pending.length)return
    if(!snapshot.models.checkpoints.includes(waiting.checkpoint)){
      this.log('warn','engine.assets','Required checkpoint unavailable');return
    }
    let prompt:Graph
    try{
      await this.assertLoras(waiting.params,snapshot.models.loras)
      prompt=buildPrompt(this.workflow,waiting.params,waiting.id,waiting.checkpoint)
      validateParameters(waiting.params,snapshot.capabilities);validateGraph(prompt,snapshot.registry)
    }
    catch(error){this.end(waiting.id,'failed',error instanceof Error?error.message:'Workflow validation failed');return}
    // Claim before submission. A concurrent cancel can win while schema checks are in flight.
    const claim=this.store.db.prepare("UPDATE jobs SET status='running',submit_state='sending',updated=? WHERE id=? AND status='waiting'")
      .run(Date.now(),waiting.id)
    if(!claim.changes)return
    this.notify()
    try {
      const result=await this.engine.submit(waiting.id,prompt)
      if(result.prompt_id!==waiting.id)throw new Error('Unexpected ComfyUI prompt ID')
      this.store.db.prepare('UPDATE jobs SET submit_state=? WHERE id=?').run('accepted',waiting.id)
    }catch(error){
      if(error instanceof EngineError && error.status>=400 && error.status<500)
        this.end(waiting.id,'failed','ComfyUI rejected workflow (HTTP '+error.status+')')
      else this.log('warn','job.submit.uncertain','Checking the engine before taking any further action')
    }
  }
}
