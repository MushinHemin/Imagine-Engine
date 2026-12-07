import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { defaultPreferences, settingsExport } from '@imagine/shared'
import type { Generation, Job, Picture, Preferences, ProfileItem, PromptItem } from '@imagine/shared'

export class Store {
  readonly db: DatabaseSync
  constructor(file: string) {
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;')
    const version = Number(this.db.prepare('PRAGMA user_version').get()?.user_version)
    if (version > 1) throw new Error('Database was created by a newer version of Imagine')
    if (version === 0) this.transaction(() => this.db.exec(`
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE sessions (token TEXT PRIMARY KEY, expires INTEGER NOT NULL);
      CREATE TABLE jobs (
        id TEXT PRIMARY KEY, group_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN
        ('waiting','running','completed','failed','canceled')), params TEXT NOT NULL,
        checkpoint TEXT NOT NULL, lora_file TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL,
        node TEXT, progress INTEGER, progress_max INTEGER, error TEXT, cancel_requested INTEGER NOT NULL DEFAULT 0,
        missing_since INTEGER, submit_state TEXT
      );
      CREATE UNIQUE INDEX only_one_active ON jobs(status) WHERE status='running';
      CREATE INDEX jobs_fifo ON jobs(status,created);
      CREATE TABLE pictures (
        id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), filename TEXT NOT NULL,
        subfolder TEXT NOT NULL, created INTEGER NOT NULL, favorite INTEGER NOT NULL DEFAULT 0,
        tags TEXT NOT NULL DEFAULT '[]', hidden INTEGER NOT NULL DEFAULT 0,
        UNIQUE(job_id,filename,subfolder)
      );
      CREATE TABLE library (id TEXT PRIMARY KEY, kind TEXT NOT NULL, body TEXT NOT NULL);
      PRAGMA user_version=1;
    `))
  }
  transaction<T>(work:()=>T):T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch(error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  value(key:string) {return this.db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value as string|undefined}
  put(key:string,value:string) {
    this.db.prepare('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,value)
  }
  preferences():Preferences {return JSON.parse(this.value('preferences') ?? JSON.stringify(defaultPreferences))}
  library(kind:'prompt'|'profile') {
    return this.db.prepare('SELECT id,body FROM library WHERE kind=? ORDER BY rowid DESC').all(kind)
      .map(row=>({...JSON.parse(String(row.body)),id:row.id})) as (PromptItem|ProfileItem)[]
  }
  add(kind:'prompt'|'profile', body:unknown) {
    const id=randomUUID()
    this.db.prepare('INSERT INTO library VALUES (?,?,?)').run(id,kind,JSON.stringify(body))
    return id
  }
  exportSettings() {
    const strip = ({ id: _id, ...item }: PromptItem|ProfileItem) => item
    return settingsExport.parse({version:1,settings:this.preferences(),prompts:this.library('prompt').map(strip),profiles:this.library('profile').map(strip)})
  }
  jobs():Job[] {
    return this.db.prepare(`SELECT * FROM jobs ORDER BY
      CASE status WHEN 'running' THEN 0 WHEN 'waiting' THEN 1 ELSE 2 END,
      CASE WHEN status='waiting' THEN created END, updated DESC, rowid ASC LIMIT 300`).all().map(toJob) as Job[]
  }
  job(id:string) {return toJob(this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id))}
  pictures(filter:{q:string; date?:string; from?:number; to?:number; favorite?:boolean; limit:number;offset:number}):Picture[] {
    const term='%'+filter.q.toLowerCase().replace(/[\\%_]/g, '\\$&')+'%'
    return this.db.prepare(`
      SELECT p.*,j.params,j.checkpoint,j.lora_file FROM pictures p JOIN jobs j ON p.job_id=j.id
      WHERE p.hidden=0 AND (?=0 OR p.favorite=1) AND (? IS NULL OR p.created>=?) AND (? IS NULL OR p.created<?)
      AND (lower(p.filename || ' ' || p.tags || ' ' || j.params || ' ' || j.checkpoint || ' ' || coalesce(j.lora_file,'')) LIKE ? ESCAPE '\\')
      ORDER BY p.created DESC,p.id LIMIT ? OFFSET ?`)
      .all(filter.favorite?1:0,filter.from??null,filter.from??null,filter.to??null,filter.to??null,term,filter.limit,filter.offset)
      .map(row=>({id:row.id,job_id:row.job_id,filename:row.filename,created:row.created,favorite:row.favorite,
        tags:JSON.parse(String(row.tags)),params:JSON.parse(String(row.params)),checkpoint:row.checkpoint,lora_file:row.lora_file}) as Picture)
  }
}

export function toJob(row?: Record<string,unknown>) {
  if (!row) return undefined
  const {missing_since,submit_state,...data}=row
  return {...data,params:JSON.parse(String(row.params)) as Generation,missing_since,submit_state} as Job & {
    missing_since:number|null;submit_state:string|null
  }
}
