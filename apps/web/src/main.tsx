import {StrictMode,Suspense,lazy,useEffect,useState} from 'react'
import {createPortal} from 'react-dom'
import {createRoot} from 'react-dom/client'
import {io} from 'socket.io-client'
import {ArrowRight, LogOut, X} from 'lucide-react'
import {defaultPreferences,defaults,loraStrength} from '@imagine/shared'
import type {Dashboard,Generation,Job,Preferences} from '@imagine/shared'
import {api} from './api.ts'
import {Badge,Brand,Card,Field} from './components.tsx'
import type {Action} from './components.tsx'
import {Capsule,useKeyboardDock} from './glass.tsx'
import {pages,readRoute} from './routes.ts'
import {Generate} from './generate.tsx'
import './style.css'

const collection=()=>import('./collection.tsx')
const QueuePage=lazy(()=>collection().then(module=>({default:module.QueuePage})))
const Gallery=lazy(()=>collection().then(module=>({default:module.Gallery})))
const Settings=lazy(()=>import('./management.tsx').then(module=>({default:module.Settings})))

export type Motion='auto'|'reduce'
type Auth={configured:boolean;signedIn:boolean}
function readMotion():Motion {
  try{return localStorage.getItem('imagine.motion')==='reduce'?'reduce':'auto'}catch{return 'auto'}
}

function App(){
  const [route,setRoute]=useState(()=>readRoute(location.hash))
  const [auth,setAuth]=useState<Auth>()
  const [draft,setDraft]=useState(defaults)
  const [prefs,setPrefs]=useState(defaultPreferences)
  const [jobs,setJobs]=useState<Job[]>([])
  const [system,setSystem]=useState<Dashboard>()
  const [live,setLive]=useState(false)
  const [busy,setBusy]=useState(false)
  const [motion,setMotion]=useState(readMotion)
  const [notice,setNotice]=useState<{text:string;bad?:boolean}>()
  useKeyboardDock()
  useEffect(()=>{
    document.documentElement.dataset.motion=motion
    try{localStorage.setItem('imagine.motion',motion)}catch{/* private browsing */}
  },[motion])
  const flash=(text:string)=>setNotice({text})
  const act:Action=async fn=>{
    setBusy(true);setNotice(undefined)
    try{await fn()}catch(e){setNotice({text:e instanceof Error?e.message:'操作失败',bad:true})}finally{setBusy(false)}
  }
  async function refresh(){setJobs(await api<Job[]>('/jobs'))}
  const logout=()=>act(async()=>{await api('/auth/logout','POST');dispatchEvent(new Event('imagine:logout'))})
  useEffect(()=>{
    const nav=()=>{setRoute(readRoute(location.hash));window.scrollTo(0,0)}
    const reset=()=>{setAuth(x=>x?{...x,signedIn:false}:x);setDraft(defaults);setJobs([]);setPrefs(defaultPreferences);setSystem(undefined)}
    addEventListener('hashchange',nav);addEventListener('imagine:logout',reset)
    api<Auth>('/auth/status').then(setAuth).catch(e=>setNotice({text:e.message,bad:true}))
    return ()=>{removeEventListener('hashchange',nav);removeEventListener('imagine:logout',reset)}
  },[])
  useEffect(()=>{
    if(!auth?.signedIn)return
    let active=true
    const queue=()=>api<Job[]>('/jobs').then(r=>{if(active)setJobs(r)}).catch(()=>{})
    const status=()=>api<Dashboard>('/system').then(r=>{if(active)setSystem(r)}).catch(()=>{})
    api<Preferences>('/settings').then(r=>{
      if(active){setPrefs(r);setDraft({...defaults,...r.defaults,weights:r.defaults.lora==='none'?r.defaults.weights:loraStrength(r.defaults.lora,r.weights)})}
    }).catch(e=>{if(active)setNotice({text:e.message,bad:true})})
    void status();void queue()
    const socket=io()
    let debounce:ReturnType<typeof setTimeout>
    socket.on('connect',()=>{if(active)setLive(true);void queue()})
    socket.on('disconnect',()=>{if(active)setLive(false)})
    socket.on('change',()=>{clearTimeout(debounce);debounce=setTimeout(()=>void queue(),120)})
    const timer=setInterval(()=>{void status();void queue()},5000)
    return ()=>{active=false;clearTimeout(debounce);clearInterval(timer);socket.close();setLive(false)}
  },[auth?.signedIn])
  useEffect(()=>{
    if(!notice||notice.bad)return
    const id=setTimeout(()=>setNotice(undefined),3800)
    return ()=>clearTimeout(id)
  },[notice])
  const reuse=(value:Generation)=>{setDraft(value);location.hash='generate';flash('已载入创作中心')}
  const toast=notice&&<div className={'toast glass '+(notice.bad?'bad':'good')} role={notice.bad?'alert':'status'}>
    <span>{notice.text}</span><button className="icon" aria-label="关闭通知" onClick={()=>setNotice(undefined)}><X size={17}/></button>
  </div>
  if(!auth)return <main className="auth"><Brand/><Card title="连接 Imagine">
    {notice?<button onClick={()=>location.reload()}>重新连接</button>:<p>正在读取工作区…</p>}</Card>{toast}</main>
  if(!auth.signedIn)return <><AuthForm setup={!auth.configured} busy={busy} act={act}
    done={()=>setAuth({configured:true,signedIn:true})}/>{toast}</>
  const waiting=jobs.filter(job=>job.status==='waiting').length
  const heading=pages.find(([key])=>key===route.page)?.[1]
  return <div className={'shell '+prefs.density}>
    <a href="#imagine-main" className="skip-link" onClick={e=>{e.preventDefault();document.getElementById('imagine-main')?.focus()}}>跳到主内容</a>
    <div className="app-bar"><Brand/><div className="row">
      <a className="engine-link" href="#settings/system"><Badge state={system?.comfy.online?'good':'offline'}>
        <i/>{system?.comfy.online?'ComfyUI 在线':'ComfyUI 离线'}</Badge></a>
      <button className="icon session-icon" aria-label="退出登录" onClick={()=>void logout()}><LogOut size={18}/></button>
    </div></div>
    <main id="imagine-main" tabIndex={-1} className="workspace">
      <div className="page-enter" key={route.page}>
        <header className="page-head"><h1>{heading}</h1></header>
        <Suspense fallback={<Card><p role="status" className="muted">正在载入页面…</p></Card>}>
        {route.page==='generate'&&<Generate {...{draft,setDraft,prefs,system,jobs,act,busy,flash,reuse,refresh}}/>}
        {route.page==='queue'&&<QueuePage {...{jobs,live,act,refresh,reuse}}/>}
        {route.page==='gallery'&&<Gallery {...{prefs,act,reuse}} revision={jobs.filter(j=>j.status==='completed').map(j=>j.id).join('|')}/>}
        {route.page==='settings'&&<Settings section={route.section} panel={route.panel} {...{prefs,draft,act,flash,motion,setMotion,jobs,system,reuse,logout}}
          capability={system?.comfy.capabilities} onChange={setPrefs}/>}
        </Suspense>
      </div>
    </main>
    <Capsule page={route.page} waiting={waiting}/>{mountToast(toast)}
  </div>
}
function mountToast(toast:React.ReactNode){
  const modal=document.querySelector('dialog[open] .modal-content')
  return modal&&toast?createPortal(toast,modal):toast
}
function AuthForm({setup,busy,act,done}:{setup:boolean;busy:boolean;act:Action;done:()=>void}){
  const [password,setPassword]=useState('')
  const [code,setCode]=useState('')
  return <main className="auth page-enter"><Brand/><Card className="auth-card">
    <h1>{setup?'首次设置':'登录 Imagine'}</h1>
    <form className="stack" onSubmit={e=>{e.preventDefault();void act(async()=>{
      await api(setup?'/auth/setup':'/auth/login','POST',setup?{password,code:code.trim()}:{password});done()
    })}}>
      {setup&&<><p className="muted">在 Windows 主机读取 setup-key.txt（位于数据目录，默认 storage） 中的一次性密钥。密码至少 12 位。</p>
        <Field label="设置密钥"><input autoComplete="off" required value={code} onChange={e=>setCode(e.target.value)}/></Field></>}
      <Field label="密码"><input type="password" autoComplete={setup?'new-password':'current-password'} minLength={setup?12:1} required
        value={password} onChange={e=>setPassword(e.target.value)}/></Field>
      <button className="primary" disabled={busy}>{setup?'创建工作区':'登录'}<ArrowRight size={17}/></button>
    </form></Card>
  </main>
}
createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>)
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{})
