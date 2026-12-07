import { appendFileSync, existsSync, readFileSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Dashboard } from '@imagine/shared'
import type { Log } from './queue.ts'

export function logger(dir:string) {
  const file=join(dir,'imagine.log')
  const previous=join(dir,'imagine.previous.log')
  let last=''
  let at=0
  const write:Log=(level,event,detail)=>{
    const now=Date.now()
    const id=event+':'+detail
    if(id===last&&now-at<30_000)return
    last=id;at=now
    const row=JSON.stringify({time:new Date(now).toISOString(),level,event,detail:detail?.slice(0,500)})
    try{
      if(existsSync(file)&&statSync(file).size>1_000_000)renameSync(file,previous)
      appendFileSync(file,row+'\n',{mode:0o600})
    }catch{console.error('Imagine log file is not writable')}
  }
  const recent=():Dashboard['logs']=>{
    const lines=[previous,file].flatMap(path=>existsSync(path)?readFileSync(path,'utf8').split('\n'):[]).filter(Boolean)
    return lines.slice(-60).reverse().flatMap(line=>{try{return [JSON.parse(line)]}catch{return []}})
  }
  return {write,recent}
}
