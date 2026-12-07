import {createRequire} from 'node:module'
import {createServer} from 'node:http'
import type {AddressInfo} from 'node:net'
import {loras} from '@imagine/shared'
import type {Graph,History,Registry} from '@imagine/comfy-adapter'
export const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4uoAAAAASUVORK5CYII=','base64')
export const mockCheckpoint='example-checkpoint.safetensors'
export const alternateCheckpoint='fixture-alternate.safetensors'
export const mockSchema:Registry={
  CheckpointLoaderSimple:{input:{required:{ckpt_name:[[mockCheckpoint,alternateCheckpoint]]}},output:['MODEL','CLIP','VAE']},
  LoraLoader:{input:{required:{model:['MODEL'],clip:['CLIP'],lora_name:[Object.values(loras).map(model=>model.file)],
    strength_model:['FLOAT'],strength_clip:['FLOAT']}},output:['MODEL','CLIP']},
  CLIPTextEncode:{input:{required:{clip:['CLIP'],text:['STRING']}},output:['CONDITIONING']},
  EmptyLatentImage:{input:{required:{width:['INT',{min:16,max:16384,step:8}],height:['INT',{min:16,max:16384,step:8}],batch_size:['INT']}},output:['LATENT']},
  KSampler:{input:{required:{steps:['INT',{min:1,max:10000}],cfg:['FLOAT',{min:0,max:100}],
    sampler_name:[['euler_ancestral','euler']],scheduler:[['simple','normal']],model:['MODEL'],
    latent_image:['LATENT'],positive:['CONDITIONING'],negative:['CONDITIONING'],seed:['INT'],denoise:['FLOAT']}},output:['LATENT']},
  VAEDecode:{input:{required:{samples:['LATENT'],vae:['VAE']}},output:['IMAGE']},
  SaveImage:{input:{required:{images:['IMAGE'],filename_prefix:['STRING']}},output_node:true,output:[]},
  SaveImageAdvanced:{input:{required:{images:['IMAGE'],filename_prefix:['STRING'],format:['COMFY_DYNAMICCOMBO_V3']}},
    output_node:true,output:[]}
}
export async function mockEngine(auto=false){
  const history:Record<string,History>={}
  const sent:{id:string;graph:Graph}[]=[]
  const canceled:string[]=[]
  let current:string|undefined
  let offline=false
  let timer:ReturnType<typeof setTimeout>|undefined
  const complete=(id:string)=>{
    if(current===id)current=undefined
    history[id]={status:{status_str:'success',completed:true},outputs:{'32':{images:[{type:'output',subfolder:'Imagine',filename:'mock.png'}]}}}
  }
  const server=createServer(async(req,res)=>{
    const url=new URL(req.url!,'http://localhost')
    const path=url.pathname
    function reply(data:unknown,status=200){res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))}
    if(offline){reply({},503);return}
    if(path==='/queue'){reply({queue_running:current?[[0,current]]:[],queue_pending:[]});return}
    if(path==='/object_info'){reply(mockSchema);return}
    if(path==='/system_stats'){reply({system:{comfyui_version:'mock'},devices:[{name:'Mock GPU',vram_total:8589934592,vram_free:7340032000}]});return}
    if(path==='/models/checkpoints'){reply([mockCheckpoint,alternateCheckpoint]);return}
    if(path==='/models/loras'){reply(Object.values(loras).map(model=>model.file));return}
    if(path==='/models/upscale_models'){reply([]);return}
    if(path.startsWith('/history/')){const id=path.split('/').at(-1)!;reply(history[id]?{[id]:history[id]}:{});return}
    if(path==='/prompt'&&req.method==='POST'){
      let body=''
      for await(const chunk of req)body+=chunk
      const parsed=JSON.parse(body)
      if(current){reply({error:'Already working'},409);return}
      const id=String(parsed.prompt_id);current=id
      sent.push({id,graph:parsed.prompt})
      if(auto)timer=setTimeout(()=>complete(id),350)
      reply({prompt_id:id});return
    }
    if(path.endsWith('/cancel')&&req.method==='POST'){
      const id=path.split('/')[3]
      if(current!==id){reply({cancelled:false});return}
      clearTimeout(timer);current=undefined;canceled.push(id)
      history[id]={status:{status_str:'error',messages:[['execution_interrupted',{}]]}}
      reply({cancelled:true});return
    }
    if(path==='/view'&&url.searchParams.get('filename')==='mock.png'){res.writeHead(200,{'Content-Type':'image/png'});res.end(png);return}
    reply({},404)
  })
  const {WebSocketServer}=createRequire(import.meta.url)('ws') as {WebSocketServer:new (o:{server:typeof server;path:string})=>{
    clients:Set<{send:(message:string)=>void;terminate:()=>void}>;close:()=>void
  }}
  const ws=new WebSocketServer({server,path:'/ws'})
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
  return {url:'http://127.0.0.1:'+(server.address() as AddressInfo).port,sent,canceled,complete,
    connections:()=>ws.clients.size,emit:(message:unknown)=>{for(const client of ws.clients)client.send(JSON.stringify(message))},
    lose:()=>{current=undefined},setOffline:(value:boolean)=>{offline=value},
    close:()=>new Promise<void>(resolve=>{clearTimeout(timer);for(const client of ws.clients)client.terminate();ws.close();server.close(()=>resolve());server.closeAllConnections()})}
}
