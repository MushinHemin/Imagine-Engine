import { resolve } from 'node:path'
import { createImagine } from './app.ts'
import { Engine, readGraph, buildPrompt, validateGraph, workflowCheckpoint } from '@imagine/comfy-adapter'
import { defaultPreferences,defaults,loras,loraStrength,loraSlotCount } from '@imagine/shared'
import type { LoraId } from '@imagine/shared'

const root=process.cwd()
const port=Number(process.env.IMAGINE_PORT??3789)
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Invalid IMAGINE_PORT')
const comfyUrl=process.env.IMAGINE_COMFY_URL??'http://127.0.0.1:8188'
if(process.argv.includes('--validate-workflow')){
  const inspect=await new Engine(comfyUrl).inspect()
  const graph=readGraph(resolve(root,'workflows/initial-light.api.json'),process.env.IMAGINE_CHECKPOINT)
  if(!inspect.models.checkpoints.includes(workflowCheckpoint(graph)))throw new Error('Configured checkpoint is not registered in ComfyUI')
  const ids=(Object.keys(loras) as LoraId[]).filter(id=>loras[id].compatible&&inspect.models.loras.includes(loras[id].file))
  const checked=['none',...ids] as const
  for(const lora of checked)validateGraph(buildPrompt(graph,{...defaults,lora},'audit'),inspect.registry)
  const loraSlots=Array.from({length:loraSlotCount},(_,index)=>{
    const lora=ids[index]
    return lora?{lora,enabled:true,weights:loraStrength(lora,defaultPreferences.weights)}:null
  })
  validateGraph(buildPrompt(graph,{...defaults,lora:'none',loraSlots},'audit'),inspect.registry)
  console.log(JSON.stringify({version:inspect.stats.system?.comfyui_version,models:inspect.models,checked:[...checked,'advanced']},null,2))
}else{
  const app=createImagine({root,dataDir:resolve(root,process.env.IMAGINE_DATA_DIR??'storage'),port,comfyUrl,
    publicOrigin:process.env.IMAGINE_PUBLIC_ORIGIN,checkpoint:process.env.IMAGINE_CHECKPOINT})
  await app.listen()
  console.log('Imagine at http://127.0.0.1:'+port)
  let closing=false
  async function close(){
    if(closing)return
    closing=true
    await app.close()
  }
  process.on('SIGINT',()=>void close())
  process.on('SIGTERM',()=>void close())
  // The Windows launcher uses stdin EOF to request a graceful shutdown.
  if(process.argv.includes('--managed')){
    process.stdin.resume()
    process.stdin.once('end',()=>{process.stdin.pause();void close()})
    process.stdin.once('data',()=>{process.stdin.pause();void close()})
  }
}
