import {describe,expect,it} from 'vitest'
import {Engine,readGraph,buildPrompt,validArtifact,validateGraph,capabilities,validateParameters} from '@imagine/comfy-adapter'
import {defaults,generation,loras} from '@imagine/shared'
import {alternateCheckpoint,mockCheckpoint,mockSchema} from './mock-engine.ts'
const template=readGraph('workflows/initial-light.api.json')
describe('official export adapter',()=>{
  it('passes prompts, settings, formal checkpoint, image branch and exactly one LoRA',()=>{
    const p={...defaults,positive:'Blue ceramic vase',negative:"Synthetic fixture 6",width:512,height:768,steps:12,cfg:4,seed:1729,
      sampler:'euler',scheduler:'normal',lora:'niji' as const,weights:{model:.71,clip:.83}}
    const graph=buildPrompt(template,p,'test')
    expect(graph['1'].inputs.ckpt_name).toBe(mockCheckpoint)
    expect(graph['5'].inputs.text).toBe(p.positive);expect(graph['6'].inputs.text).toBe(p.negative)
    expect(graph['22'].inputs).toMatchObject({lora_name:loras.niji.file,strength_model:.71,strength_clip:.83})
    expect(graph['7'].inputs).toMatchObject({steps:12,cfg:4,denoise:1,seed:1729,sampler_name:'euler',scheduler:'normal'})
    expect(graph['8'].inputs).toMatchObject({width:512,height:768,batch_size:1})
    expect(graph['32'].inputs.images).toEqual(['33',0])
    expect(graph['11']).toBeUndefined();expect(graph['31']).toBeUndefined()
    expect(template['5'].inputs.text).toBe('')
    validateGraph(graph,mockSchema)
  })
  it('rewires None and checks registration of A',()=>{
    const none=buildPrompt(template,{...defaults,lora:'none'},'test')
    expect(none['22']).toBeUndefined()
    expect(none['7'].inputs.model).toEqual(['1',0])
    expect(none['5'].inputs.clip).toEqual(['1',1])
    expect(buildPrompt(template,{...defaults,lora:'fluffy'},'test')['22'].inputs.lora_name).toBe(loras.fluffy.file)
    expect(buildPrompt(template,{...defaults,lora:'uwu',weights:{model:.75,clip:.8}},'test')['22'].inputs.lora_name).toBe(loras.uwu.file)
    validateGraph(none,mockSchema)
  })
  it('chains enabled slots in order with independent model and CLIP weights',()=>{
    const settings={...defaults,lora:'none' as const,loraSlots:[
      {lora:'fluffy' as const,enabled:true,weights:{model:.8,clip:.65}},
      {lora:'kemono' as const,enabled:false,weights:{model:1.2,clip:1}},
      {lora:'uwu' as const,enabled:true,weights:{model:.6,clip:.9}}
    ]}
    const graph=buildPrompt(template,generation.parse(settings),'stack')
    expect(graph['22'].inputs).toMatchObject({lora_name:loras.fluffy.file,model:['1',0],clip:['1',1],strength_clip:.65})
    expect(graph['lora_2'].inputs).toMatchObject({lora_name:loras.uwu.file,model:['22',0],clip:['22',1],
      strength_model:.6,strength_clip:.9})
    expect(graph['lora_3']).toBeUndefined()
    expect(graph['7'].inputs.model).toEqual(['lora_2',0])
    expect(graph['5'].inputs.clip).toEqual(['lora_2',1])
    expect(graph['6'].inputs.clip).toEqual(['lora_2',1])
    validateGraph(graph,mockSchema)
    expect(generation.safeParse({...settings,lora:'fluffy'}).success).toBe(false)
    expect(generation.safeParse({...settings,loraSlots:[...settings.loraSlots,null]}).success).toBe(false)
    const allEnabled=generation.parse({...settings,loraSlots:settings.loraSlots.map(slot=>({...slot,enabled:true}))})
    expect(()=>buildPrompt(template,allEnabled,'invalid')).toThrow(/不兼容/)
    allEnabled.loraSlots![1]={lora:'niji',enabled:true,weights:{model:.5,clip:.7}}
    expect(buildPrompt(template,allEnabled,'full')['7'].inputs.model).toEqual(['lora_3',0])
    allEnabled.loraSlots![1].weights={model:0,clip:0}
    expect(buildPrompt(template,allEnabled,'zero')['7'].inputs.model).toEqual(['lora_2',0])
    const allDisabled=generation.parse({...settings,loraSlots:[null,null,null]})
    expect(buildPrompt(template,allDisabled,'empty')['5'].inputs.clip).toEqual(['1',1])
  })
  it('uses the configured checkpoint and validates the selected image output',()=>{
    const configured=readGraph('workflows/initial-light.api.json',alternateCheckpoint)
    const graph=buildPrompt(configured,defaults,'fixture')
    expect(graph['1'].inputs.ckpt_name).toBe(alternateCheckpoint)
    expect(graph['32'].class_type).toBe('SaveImage')
    expect(graph['32'].inputs).not.toHaveProperty('format')
    validateGraph(graph,{...mockSchema,SaveImageAdvanced:undefined!})
    expect(()=>validateGraph(graph,{...mockSchema,SaveImage:undefined!})).toThrow(/Missing ComfyUI node/)
    const advanced=structuredClone(graph)
    advanced['32'].class_type='SaveImageAdvanced'
    advanced['32'].inputs.format='png'
    validateGraph(advanced,mockSchema)
  })
  it('normalizes localhost to the IPv4 loopback and retains URL restrictions',()=>{
    expect(new Engine('http://localhost:8188').base.hostname).toBe('127.0.0.1')
    expect(()=>new Engine('http://example.invalid:8188')).toThrow()
    expect(()=>new Engine('http://localhost:8188/path')).toThrow()
  })
  it('rejects invalid live parameters and unsafe engine filenames',()=>{
    expect(()=>validateParameters({...defaults,width:833},capabilities(mockSchema))).toThrow()
    expect(()=>validateParameters({...defaults,sampler:'unknown'},capabilities(mockSchema))).toThrow()
    expect(validArtifact({filename:'sample.png',subfolder:'Imagine/day',type:'output'})).toBe(true)
    for(const subfolder of ['..','a/../b',"X:\\fixture",'/root','a//b','trailing.','a/NUL:'])
      expect(validArtifact({filename:'sample.png',subfolder,type:'output'})).toBe(false)
  })
})
