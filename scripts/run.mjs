import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { createImagine } from '../apps/server/src/app.ts'

const root=process.cwd()
const port=Number(process.env.IMAGINE_PORT??3789)
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Invalid IMAGINE_PORT')
const control=resolve(root,'storage/server-control.json')
const nonce=randomUUID()
const stop=resolve(root,'storage/stop-'+nonce)
const candidate=resolve(root,'storage/control-'+nonce)
const app=createImagine({root,dataDir:resolve(root,process.env.IMAGINE_DATA_DIR??'storage'),port,
  comfyUrl:process.env.IMAGINE_COMFY_URL??'http://127.0.0.1:8188',publicOrigin:process.env.IMAGINE_PUBLIC_ORIGIN,
  checkpoint:process.env.IMAGINE_CHECKPOINT})
try{
  await app.listen()
  writeFileSync(candidate,JSON.stringify({pid:process.pid,port,nonce}),{mode:0o600})
  renameSync(candidate,control)
}catch(error){
  rmSync(candidate,{force:true})
  await app.close()
  throw error
}
let closing=false
const check=setInterval(()=>{if(existsSync(stop))void close()},350)
async function close(){
  if(closing)return
  closing=true;clearInterval(check)
  try{await app.close()}
  finally{
    rmSync(stop,{force:true})
    if(existsSync(control)&&JSON.parse(readFileSync(control,'utf8')).nonce===nonce)rmSync(control,{force:true})
  }
}
console.log('Imagine http://127.0.0.1:'+port)
process.on('SIGINT',()=>void close())
process.on('SIGTERM',()=>void close())
