import {useEffect,useId,useRef,useState} from 'react'
import type {CSSProperties,KeyboardEvent,ReactNode} from 'react'
import {ChevronDown, X} from 'lucide-react'
import {pages} from './routes.ts'
import type {Destination} from './routes.ts'

export function Capsule({page,waiting}:{page:Destination['page'];waiting:number}){
  const active=pages.findIndex(([key])=>key===page)
  return <nav className="dock glass" aria-label="主导航" style={{'--dock-index':active} as CSSProperties}>
    <span className="dock-indicator" aria-hidden="true"/>
    {pages.map(([key,label,Icon])=><a href={'#'+key} key={key} aria-current={page===key?'page':undefined}>
      <span className="dock-icon"><Icon size={20} strokeWidth={1.8}/>{key==='queue'&&waiting>0&&
        <span className="dock-count" title={waiting+' 个等待中'} aria-hidden="true">{waiting>99?'99+':waiting}</span>}</span><span>{label}</span>
    </a>)}
  </nav>
}

export function Fold({title,children,note}:{title:string;children:ReactNode;note?:string}){
  return <details className="fold"><summary><span>{title}</span>{note&&<small>{note}</small>}<ChevronDown size={16}/></summary>
    <div className="fold-body">{children}</div></details>
}

function reducesMotion(){
  return document.documentElement.dataset.motion==='reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches
}
export function Modal({title,children,onDismiss,onKeys,onEscape,wide=false}:{
  title:string;children:ReactNode;onDismiss:()=>void;onKeys?:(e:KeyboardEvent<HTMLDialogElement>)=>void;
  onEscape?:()=>boolean;wide?:boolean
}){
  const ref=useRef<HTMLDialogElement>(null)
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const [leaving,setLeaving]=useState(false)
  const label=useId()
  useEffect(()=>{
    const dialog=ref.current
    const focused=document.activeElement
    dialog?.showModal()
    const before=document.body.style.overflow
    document.body.style.overflow='hidden'
    return ()=>{
      clearTimeout(timer.current)
      dialog?.close()
      document.body.style.overflow=before
      if(focused instanceof HTMLElement&&focused.isConnected)focused.focus({preventScroll:true})
    }
  },[])
  function close(){
    if(leaving)return
    if(reducesMotion()){onDismiss();return}
    setLeaving(true)
    timer.current=setTimeout(onDismiss,225)
  }
  return <dialog ref={ref} className={'modal glass '+(leaving?'leaving ':'')+(wide?'immersive':'')} aria-labelledby={label}
    onCancel={e=>{e.preventDefault();if(!onEscape?.())close()}} onKeyDown={onKeys}
    onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <div className="modal-content">
      <header className="modal-bar"><h2 id={label}>{title}</h2>
        <button type="button" aria-label="关闭详情" className="icon" onClick={close}><X size={20}/></button></header>
      {children}
    </div>
  </dialog>
}

export function SafeImage({src,alt,loading='lazy',className=''}:{
  src:string;alt:string;loading?:'eager'|'lazy';className?:string
}){
  const [state,setState]=useState<'loading'|'loaded'|'failed'>('loading')
  return <div className={'safe-image '+className} data-image-state={state}>
    {state==='failed'?<span className="image-unavailable">无法读取图片</span>:
      <img src={src} alt={alt} loading={loading} decoding="async" onLoad={()=>setState('loaded')} onError={()=>setState('failed')}/>}
  </div>
}

export function useKeyboardDock(){
  useEffect(()=>{
    const viewport=window.visualViewport
    const coarse=matchMedia('(pointer: coarse)')
    function update(){
      const active=document.activeElement
      const typing=active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLInputElement&&!['checkbox','radio','file','button'].includes(active.type))
      const shrunken=viewport && document.documentElement.clientHeight-viewport.height>130
      document.documentElement.dataset.keyboard=typing&&coarse.matches&&shrunken?'open':'closed'
    }
    function focus(){requestAnimationFrame(update)}
    viewport?.addEventListener('resize',update)
    addEventListener('focusin',focus)
    addEventListener('focusout',focus)
    return ()=>{
      viewport?.removeEventListener('resize',update)
      removeEventListener('focusin',focus)
      removeEventListener('focusout',focus)
      delete document.documentElement.dataset.keyboard
    }
  },[])
}
