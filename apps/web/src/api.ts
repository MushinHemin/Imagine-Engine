export async function api<T>(path:string,method='GET',data?:unknown):Promise<T>{
  const res=await fetch('/api'+path,{method,cache:'no-store',credentials:'same-origin',
    ...(method==='GET'?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(data??{})})})
  if(res.status===401&&!path.startsWith('/auth/'))dispatchEvent(new Event('imagine:logout'))
  if(!res.ok){const body=await res.json().catch(()=>({}));throw new Error(body.error??'HTTP '+res.status)}
  return res.json()
}
