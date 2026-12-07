import {createHash} from 'node:crypto'
import {mkdir,mkdtemp,readdir,readFile,rm} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {expect,it,vi} from 'vitest'
import {ModelLibrary,candidates} from '../apps/server/src/models.ts'

const digest=(value:Buffer)=>createHash('sha256').update(value).digest('hex')
const makeTensor=()=>{
  const header=Buffer.from(JSON.stringify({__metadata__:{'modelspec.architecture':'stable-diffusion-xl-v1-base/lora'},
    'lora_te1_text.lora_down.weight':{dtype:'F32',shape:[1],data_offsets:[0,4]}}))
  const prefix=Buffer.alloc(8)
  prefix.writeBigUInt64LE(BigInt(header.length))
  return Buffer.concat([prefix,header,Buffer.alloc(4)])
}
it('enforces model approvals, detects corrupt downloads, publishes verified files and refreshes registration',async()=>{
  const root=await mkdtemp(resolve('storage','test-models-'))
  const primary=join(root,'loras')
  await mkdir(primary)
  const buffer=makeTensor()
  const candidate={...candidates[1],bytes:buffer.length,sha256:digest(buffer)}
  const engine={json:async<T>()=>(await readdir(primary)).filter(name=>name.endsWith('.safetensors')) as T}
  const remote=vi.fn<typeof fetch>()
  const options={roots:[primary],candidates:[candidate],fetch:remote}
  const unapproved=new ModelLibrary(engine,options)
  expect(unapproved.start(candidate.id)).toBe('approval')
  expect(remote).not.toHaveBeenCalled()
  const library=new ModelLibrary(engine,{...options,approved:[candidate.id]})
  const corrupted=Buffer.from(buffer)
  corrupted[corrupted.length-1]=1
  remote.mockResolvedValueOnce(new Response(new Uint8Array(corrupted)))
  try{
    expect(library.start(candidate.id)).toBe('started')
    expect(library.start(candidate.id)).toBe('busy')
    await vi.waitFor(async()=>expect((await library.inventory()).candidates[0]).toMatchObject({state:'failed',error:expect.stringMatching(/SHA256/)}))
    expect(await readdir(primary)).toEqual([])
    remote.mockResolvedValueOnce(new Response(new Uint8Array(buffer)))
    expect(library.start(candidate.id)).toBe('started')
    await vi.waitFor(async()=>expect((await library.inventory()).candidates[0].state).toBe('installed'))
    expect(await readFile(join(primary,candidate.file))).toEqual(buffer)
    expect((await library.inventory()).assets).toEqual([expect.objectContaining({file:candidate.file,registered:true,compatibility:'pending'})])
  }finally{await library.close();await rm(root,{recursive:true})}
})
