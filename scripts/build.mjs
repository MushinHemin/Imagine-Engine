import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
const root=process.cwd()
execFileSync(process.execPath,[resolve(root,'node_modules/typescript/bin/tsc'),'--noEmit'],{stdio:'inherit',cwd:root})
execFileSync(process.execPath,[resolve(root,'node_modules/vite/bin/vite.js'),'build'],{stdio:'inherit',cwd:resolve(root,'apps/web')})
