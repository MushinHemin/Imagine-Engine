import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { promisify } from 'node:util'
import type { Request, Response } from 'express'
import type { Store } from './db.ts'

const derive=promisify(scrypt)
const sessionName='imagine_sid'
const duration=12*60*60*1000
export const digest=(value:string)=>createHash('sha256').update(value).digest('hex')
export function equal(a:string,b:string) {return timingSafeEqual(Buffer.from(digest(a),'hex'),Buffer.from(digest(b),'hex'))}
export function cookieToken(cookie='') {
  return /(?:^|;\s*)imagine_sid=([a-f0-9]{64})(?:;|$)/.exec(cookie)?.[1]
}
export async function passwordHash(password:string,salt=randomBytes(16).toString('hex')) {
  return salt+':'+(await derive(password,salt,64) as Buffer).toString('hex')
}
export class Auth {
  readonly store:Store
  readonly setupFile:string
  private attempts=new Map<string,{count:number;expires:number}>()
  constructor(store:Store,setupFile:string) {
    this.store=store;this.setupFile=setupFile
    if(!this.configured()){
      try{writeFileSync(setupFile,randomBytes(24).toString('hex'),{flag:'wx',mode:0o600})}
      catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error}
    }
  }
  configured(){return Boolean(this.store.value('password'))}
  session(cookie?:string){
    const token=cookieToken(cookie)
    if(!token)return undefined
    const key=digest(token)
    const row=this.store.db.prepare('SELECT expires FROM sessions WHERE token=? AND expires>?').get(key,Date.now())
    return row?{key,expires:Number(row.expires)}:undefined
  }
  rate(key:string){
    const now=Date.now()
    for(const [k,v] of this.attempts)if(v.expires<=now)this.attempts.delete(k)
    const entry=this.attempts.get(key)??{count:0,expires:now+5*60_000}
    entry.count++
    this.attempts.set(key,entry)
    return entry.count<=10
  }
  async setup(code:string,password:string){
    if(this.configured())return false
    const expected=readFileSync(this.setupFile,'utf8').trim()
    if(!equal(code,expected))return false
    const hash=await passwordHash(password)
    const done=this.store.transaction(()=>{
      if(this.configured())return false
      this.store.put('password',hash)
      return true
    })
    if(done)try{unlinkSync(this.setupFile)}catch{/* the credential makes the setup code unusable */}
    return done
  }
  async verify(password:string){
    const saved=this.store.value('password')
    if(!saved)return false
    return equal(saved,await passwordHash(password,saved.split(':')[0]))
  }
  login(req:Request,res:Response){
    const token=randomBytes(32).toString('hex')
    this.store.transaction(()=>{
      this.store.db.prepare('DELETE FROM sessions WHERE expires<=? OR token=?').run(Date.now(),this.session(req.headers.cookie)?.key??'')
      this.store.db.prepare('INSERT INTO sessions VALUES (?,?)').run(digest(token),Date.now()+duration)
    })
    res.cookie(sessionName,token,{httpOnly:true,sameSite:'strict',secure:req.secure,maxAge:duration,path:'/'})
  }
  logout(req:Request,res:Response){
    const session=this.session(req.headers.cookie)
    if(session)this.store.db.prepare('DELETE FROM sessions WHERE token=?').run(session.key)
    res.clearCookie(sessionName,{httpOnly:true,sameSite:'strict',secure:req.secure,path:'/'})
    return session?.key
  }
}
