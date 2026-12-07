import {Download} from 'lucide-react'
import type {Dashboard} from '@imagine/shared'
import {Badge,Card,Empty,gib,time} from './components.tsx'

export function System({value:s}:{value?:Dashboard}){
  const engine=s?.comfy
  return <div className="stack">
    <div className="metrics">
      <Card title="ComfyUI"><strong>{engine?.online?'在线':'离线'}</strong><p>{engine?.version??engine?.issue??'等待连接'}</p></Card>
      <Card title="GPU 可用显存"><strong>{gib(engine?.vramFree)}</strong><p>总计 {gib(engine?.vramTotal)}</p></Card>
      <Card title="可用内存"><strong>{gib(s?.host.ramFree)}</strong><p>总计 {gib(s?.host.ramTotal)}</p></Card>
      <Card title="Imagine 队列"><strong>{s?.queue.waiting??'—'} 等待</strong><p>{s?.queue.current?1:0} 执行</p></Card>
    </div>
    <Card title="运行环境"><dl className="detail-list">
      <div><dt>GPU</dt><dd>{engine?.gpu??'—'}</dd></div>
      <div><dt>CPU</dt><dd>{s?.host.cpu??'—'}{s?.host.loadPercent!=null?' · '+s.host.loadPercent+'%':''}</dd></div>
      <div><dt>存储可用</dt><dd>{gib(s?.host.diskFree)} / {gib(s?.host.diskTotal)}</dd></div>
      <div><dt>当前任务</dt><dd>{s?.queue.current?.id??'空闲'}</dd></div>
      <div><dt>引擎队列</dt><dd>{engine?.engineRunning??'—'} 执行 · {engine?.engineWaiting??'—'} 等待</dd></div>
      <div><dt>Imagine 界面</dt><dd><Badge>0.1.1</Badge></dd></div>
      <div><dt>Imagine 后端</dt><dd><Badge>{s?.imagine??'—'}</Badge></dd></div>
    </dl></Card>
    <Card title="日志与最近错误"><a className="button" href="/api/system/report"><Download size={16}/>导出诊断</a>
      {s?.errors.map((e,i)=><p key={i} className="callout">{time(e.updated)} · {e.error}</p>)}
      {s?.logs.length?<div className="logs">{s.logs.map((e,i)=><div key={i}><time>{time(Date.parse(e.time))}</time>
        <span>{e.level.toUpperCase()}</span><span>{e.event} {e.detail}</span></div>)}</div>:<Empty>暂无日志记录。</Empty>}
    </Card>
  </div>
}
