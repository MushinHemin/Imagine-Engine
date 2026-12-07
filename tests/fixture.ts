import {createServer} from 'node:net'
import type {AddressInfo} from 'node:net'
import {mkdtempSync,realpathSync,rmSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {loras} from '@imagine/shared'
import {resolve,relative,join} from 'node:path'
import {createImagine} from '../apps/server/src/app.ts'
import {mockEngine} from './mock-engine.ts'
export async function fixture(auto=false,worker=false,config:{publicOrigin?:string;checkpoint?:string}={}){
  const root=process.cwd()
  const storage=realpathSync(resolve('storage'))
  const dir=mkdtempSync(join(storage,'test-'))
  const engine=await mockEngine(auto)
  const reservation=createServer()
  await new Promise<void>(ok=>reservation.listen(0,'127.0.0.1',ok))
  const port=(reservation.address() as AddressInfo).port
  await new Promise<void>(ok=>reservation.close(()=>ok()))
  const modelsDir=join(dir,'loras')
  mkdirSync(modelsDir)
  const known=Object.values(loras).map(item=>{
    const data=Buffer.from(item.file)
    writeFileSync(join(modelsDir,item.file),data)
    return {...item,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}
  })
  const options={root,dataDir:dir,comfyUrl:engine.url,port,worker,...config,models:{roots:[modelsDir],known}}
  let server=createImagine(options)
  await server.listen()
  const origin='http://127.0.0.1:'+port
  const code=readFileSync(join(dir,'setup-key.txt'),'utf8')
  return {engine,origin,code,dir,get server(){return server},
    restart:async()=>{await server.close();server=createImagine(options);await server.listen()},
    close:async()=>{
      await server.close();await engine.close()
      if(/^test-[^\\/]+$/.test(relative(storage,realpathSync(dir))))rmSync(dir,{recursive:true})
    }}
}
