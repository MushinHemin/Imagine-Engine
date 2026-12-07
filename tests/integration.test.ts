import {afterEach,beforeEach,expect,it} from 'vitest'
import {request as httpRequest} from 'node:http'
import {randomUUID} from 'node:crypto'
import {io} from 'socket.io-client'
import {defaults,defaultPreferences} from '@imagine/shared'
import type {Job,Picture} from '@imagine/shared'
import {createImagine} from '../apps/server/src/app.ts'
import {fixture} from './fixture.ts'
import {alternateCheckpoint} from './mock-engine.ts'

let f:Awaited<ReturnType<typeof fixture>>
let cookie=''
const pw=randomUUID()
const publicOrigin='https://imagine.example.invalid'
const secondaryOrigin='https://studio.example.test'
beforeEach(async()=>{cookie='';f=await fixture(false,false,{publicOrigin:publicOrigin+','+secondaryOrigin,checkpoint:alternateCheckpoint})})
afterEach(async()=>{await f.close()})
const request=(path:string,method='GET',body?:unknown,extra?:Record<string,string>)=>fetch(f.origin+'/api'+path,{
  method,headers:{Origin:f.origin,Connection:'close',Cookie:cookie,...(method==='GET'?{}:{'Content-Type':'application/json'}),...extra},
  ...(method==='GET'?{}:{body:JSON.stringify(body??{})})
})
async function setup(){
  const res=await request('/auth/setup','POST',{password:pw,code:f.code})
  expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toBe('no-store')
  const header=res.headers.get('set-cookie')!
  expect(header).toMatch(/HttpOnly/);expect(header).toMatch(/SameSite=Strict/)
  cookie=header.split(';')[0]
}
it('enforces auth, setup token, content type, origin, host and logout',async()=>{
  expect((await request('/jobs')).status).toBe(401)
  expect((await request('/auth/setup','POST',{password:pw,code:'0'.repeat(48)})).status).toBe(403)
  await setup()
  expect((await request('/jobs','POST',defaults,{Origin:'https://example.invalid'})).status).toBe(403)
  expect((await request('/settings','PUT',defaultPreferences,{'Content-Type':'text/plain'})).status).toBe(415)
  const wrongHost=await new Promise<number|undefined>((resolve,reject)=>{
    const req=httpRequest(f.origin+'/api/jobs',{headers:{Host:'other.invalid',Cookie:cookie}},res=>{res.resume();resolve(res.statusCode)})
    req.on('error',reject);req.end()
  })
  expect(wrongHost).toBe(421)
  expect((await request('/auth/setup','POST',{password:pw,code:f.code})).status).toBe(409)
  expect((await request('/auth/logout','POST')).status).toBe(200)
  expect((await request('/jobs')).status).toBe(401)
  expect((await request('/auth/login','POST',{password:pw})).status).toBe(200)
})
it('persists settings, restores a config transaction and supplies a readable database backup',async()=>{
  await setup()
  const p={...defaultPreferences,images:'contain'}
  expect((await request('/settings','PUT',p)).status).toBe(200)
  await request('/prompt','POST',{name:'Ceramics',kind:'favorite',positive:'vase',negative:"Synthetic fixture 6"})
  await request('/profile','POST',{name:'Portrait',params:defaults})
  const exported=await (await request('/settings/export')).json()
  expect(exported.settings.images).toBe('contain')
  expect(exported.prompts[0].name).toBe('Ceramics')
  expect(exported.profiles[0].name).toBe('Portrait')
  await f.restart()
  expect((await(await request('/settings')).json()).images).toBe('contain')
  expect((await request('/settings/import','PUT',{...exported,settings:{...p,images:'cover'}})).status).toBe(200)
  const backup=await request('/settings/backup')
  expect(backup.status).toBe(200)
  expect(Buffer.from(await backup.arrayBuffer()).subarray(0,16).toString()).toBe('SQLite format 3\0')
})
it('serializes GPU work, cancels a waiting job and reconciles history after restart',async()=>{
  await setup()
  expect((await request('/jobs','POST',{...defaults,lora:'kemono'})).status).toBe(422)
  expect((await request('/models/download/cinematic-lighting','POST')).status).toBe(403)
  const create=await request('/jobs','POST',{...defaults,width:512,height:768,positive:'Landscape',negative:"Synthetic fixture 6",count:3})
  expect(create.status).toBe(201)
  const {ids}=await create.json() as {ids:string[]}
  await f.server.queue.tick()
  expect(f.engine.sent.map(e=>e.id)).toEqual([ids[0]])
  expect(f.engine.sent[0].graph['1'].inputs.ckpt_name).toBe(alternateCheckpoint)
  expect(f.server.store.job(ids[0])?.checkpoint).toBe(alternateCheckpoint)
  expect((await request('/jobs/'+ids[1]+'/cancel','POST')).status).toBe(200)
  f.engine.setOffline(true)
  await f.server.queue.tick()
  expect(f.server.store.job(ids[0])?.status).toBe('running')
  await f.restart()
  f.engine.setOffline(false)
  f.engine.complete(ids[0])
  await f.server.queue.tick()
  await f.server.queue.tick()
  expect(f.engine.sent.map(e=>e.id)).toEqual([ids[0],ids[2]])
  expect(f.server.store.job(ids[0])?.status).toBe('completed')
  expect(f.server.store.job(ids[1])?.status).toBe('canceled')
  await request('/jobs/'+ids[2]+'/cancel','POST')
  await f.server.queue.tick();await f.server.queue.tick()
  expect(f.engine.canceled).toEqual([ids[2]])
  expect(f.server.store.job(ids[2])?.status).toBe('canceled')
  const gallery=await (await request('/gallery')).json() as Picture[]
  expect(gallery).toHaveLength(1)
  const pic=gallery[0].id
  const image=await request('/gallery/'+pic+'/image?download=1')
  expect(image.headers.get('content-type')).toBe('image/png')
  expect(image.headers.get('content-disposition')).toMatch(/^attachment/)
  expect(image.headers.get('cache-control')).toBe('no-store')
  await image.arrayBuffer()
  await request('/gallery/'+pic,'PATCH',{favorite:true,tags:['ceramics']})
  expect(await (await request('/gallery?favorite=1&q=ceramics')).json()).toHaveLength(1)
  await request('/gallery/'+pic,'DELETE')
  expect((await request('/gallery/'+pic+'/image')).status).toBe(404)
  expect((await request('/jobs/'+ids[2]+'/retry','POST')).status).toBe(201)
})
it('publishes changes over authenticated Socket.IO',async()=>{
  await setup()
  const socket=io(f.origin,{extraHeaders:{Cookie:cookie},transports:['polling','websocket'],forceNew:true})
  try{
    await new Promise<void>((ok,fail)=>{socket.once('connect',ok);socket.once('connect_error',fail)})
    const event=new Promise<void>(ok=>socket.once('change',ok))
    await request('/jobs','POST',defaults)
    await event
    const jobs=await (await request('/jobs')).json() as Job[]
    expect(jobs).toHaveLength(1)
  }finally{socket.close()}
})

it('requires the exact configured HTTPS origin and keeps authentication and local-only setup',async()=>{
  const proxy=(origin:string,requestOrigin=origin,secure=true,path='/api/jobs',method='GET',body:object={})=>new Promise<{status?:number;cookie?:string}>((resolve,reject)=>{
    const json=JSON.stringify(body)
    const req=httpRequest(f.origin+path,{method,headers:{Host:new URL(origin).host,Origin:requestOrigin,Cookie:cookie,
      'X-Forwarded-Proto':secure?'https':'http',...(method==='POST'?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(json)}:{})}},res=>{
      res.resume();resolve({status:res.statusCode,cookie:res.headers['set-cookie']?.[0]})
    })
    req.on('error',reject);req.end(method==='POST'?json:undefined)
  })
  expect((await proxy(publicOrigin)).status).toBe(401)
  expect((await proxy(publicOrigin,publicOrigin,true,'/api/auth/setup','POST',{password:pw,code:f.code})).status).toBe(403)
  await setup()
  expect((await proxy(publicOrigin)).status).toBe(200)
  expect((await proxy(secondaryOrigin)).status).toBe(200)
  expect((await proxy(publicOrigin,publicOrigin,false)).status).toBe(400)
  expect((await proxy(publicOrigin,secondaryOrigin,true,'/api/jobs','POST',defaults)).status).toBe(403)
  expect((await proxy('https://other.example.invalid')).status).toBe(421)
  const loggedIn=await proxy(publicOrigin,publicOrigin,true,'/api/auth/login','POST',{password:pw})
  expect(loggedIn.status).toBe(200)
  expect(loggedIn.cookie).toMatch(/; Secure(?:;|$)/)
})

it('rejects wildcard and non-origin configurations',async()=>{
  for(const origin of ['https://*.example.invalid','http://example.invalid','https://example.invalid/a','https://example.invalid/','https://'+encodeURIComponent('user')+'@example.invalid'])
    expect(()=>createImagine({root:process.cwd(),dataDir:f.dir,port:13001,comfyUrl:f.engine.url,publicOrigin:origin})).toThrow(/exact HTTPS DNS origins/)
})
