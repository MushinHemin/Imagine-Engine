import { Images, ListOrdered, Settings2, Sparkles } from 'lucide-react'

export const pages = [
  ['generate', '创作中心', Sparkles],
  ['queue', '生成队列', ListOrdered],
  ['gallery', '私人图库', Images],
  ['settings', '设置', Settings2]
] as const
const settingsSections = ['appearance', 'generation', 'prompts', 'models', 'system', 'data', 'account'] as const
export type Section = typeof settingsSections[number]
export type Destination = { page: 'generate' | 'queue' | 'gallery' } | {
  page: 'settings'; section: Section; panel?: 'presets'
}

export function readRoute(hash: string): Destination {
  const [key, section] = hash.replace(/^#/, '').split('/')
  if (key === 'queue' || key === 'gallery') return {page:key}
  if (key === 'library') return {page:'settings',section:'prompts'}
  if (key === 'profiles') return {page:'settings',section:'generation',panel:'presets'}
  if (key === 'system') return {page:'settings',section:'system'}
  if (key === 'settings') {
    return {page:'settings',section:settingsSections.find(value => value===section) ?? 'appearance',
      panel:section==='generation' && hash.endsWith('/presets')?'presets':undefined}
  }
  return {page:'generate'}
}
