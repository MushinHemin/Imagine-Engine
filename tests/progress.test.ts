import {expect,it} from 'vitest'
import {defaults} from '@imagine/shared'
import {fixture} from './fixture.ts'

it('maps real engine events to the correct persisted task without accepting unrelated progress',async()=>{
  const f=await fixture(false,true)
  try{
    const [id]=f.server.queue.create(defaults)
    await expect.poll(()=>f.engine.sent.length).toBe(1)
    await expect.poll(f.engine.connections).toBe(1)
    f.engine.emit({type:'progress',data:{prompt_id:'unrelated',node:'7',value:12,max:32}})
    await new Promise(resolve=>setTimeout(resolve,190))
    expect(f.server.store.job(id)?.progress).toBeNull()
    f.engine.emit({type:'executing',data:{prompt_id:id,node:'7'}})
    f.engine.emit({type:'progress',data:{prompt_id:id,node:'7',value:12,max:32}})
    await expect.poll(()=>f.server.store.job(id)?.progress).toBe(12)
    expect(f.server.store.job(id)?.progress_max).toBe(32)
    f.engine.complete(id)
    await f.server.queue.tick()
    expect(f.server.store.job(id)?.status).toBe('completed')
  }finally{await f.close()}
})
