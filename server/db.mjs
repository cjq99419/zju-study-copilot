import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,chmodSync} from 'node:fs';
import path from 'node:path';

export const DEFAULT_APP_SETTINGS=Object.freeze({
 identityType:'yjsy', // 'yjsy' (graduate)
 sources:{jw:true,zhiyun:true,courses:false},
 syncSchedule:'manual', // 'manual' | 'after30m' | 'nightly'
 autoAlignNotes:true,
 autoExtractHw:true,
 defaultNoteStyle:'detailed', // 'detailed' | 'exam' | 'outline'
 obsidianSync:false,
 obsidianDir:'',
 theme:'light', // 'light' | 'eyecare' | 'dark'
 academicYear:new Date().getFullYear(),
 academicCalendar:null,
 localTermStart:'',
 bellProfile:'auto', // 'auto' | 'main' | 'engineer'
 onboardingCompleted:false,
 demoMode:false,
 timetableModel:{mode:'builtin'}, // builtin | custom (custom model stored in llm_models)
 timetableImport:null, // last successful yjsy timetable import metadata
 zhiyunAutoSync:{
  enabled:true,
  intervalMinutes:60,
  quietHours:{enabled:true,start:'23:00',end:'07:00'}
 }
});

export function openDatabase(dataDir){
 mkdirSync(dataDir,{recursive:true,mode:0o700});
 const dbPath=path.join(dataDir,'study-copilot.sqlite');
 const db=new DatabaseSync(dbPath);
 try{chmodSync(dbPath,0o600)}catch{}
 db.exec(`
  PRAGMA journal_mode=WAL;
  PRAGMA busy_timeout=10000;
  PRAGMA foreign_keys=ON;

  CREATE TABLE IF NOT EXISTS app_settings(
   key TEXT PRIMARY KEY,
   value TEXT NOT NULL,
   updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS llm_models(
   id TEXT PRIMARY KEY,
   name TEXT NOT NULL,
   protocol TEXT NOT NULL CHECK(protocol IN ('openai','anthropic')),
   base_url TEXT NOT NULL,
   api_key TEXT NOT NULL DEFAULT '',
   model TEXT NOT NULL,
   max_tokens INTEGER NOT NULL DEFAULT 4096,
   temperature REAL,
   timeout_ms INTEGER NOT NULL DEFAULT 90000,
   supports_vision INTEGER NOT NULL DEFAULT 0,
   enabled INTEGER NOT NULL DEFAULT 1,
   last_status TEXT NOT NULL DEFAULT '',
   updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS llm_bindings(
   role TEXT PRIMARY KEY CHECK(role IN ('align','copilot','vision')),
   model_id TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS parser_configs(
   id TEXT PRIMARY KEY,
   type TEXT NOT NULL,
   name TEXT NOT NULL,
   enabled INTEGER NOT NULL DEFAULT 1,
   priority INTEGER NOT NULL DEFAULT 100,
   extensions TEXT NOT NULL,
   config TEXT NOT NULL DEFAULT '{}',
   updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS courses(
   id TEXT PRIMARY KEY,
   name TEXT NOT NULL,
   code TEXT NOT NULL DEFAULT '',
   teacher TEXT NOT NULL DEFAULT '',
   semester TEXT NOT NULL DEFAULT '',
   campus TEXT NOT NULL DEFAULT '',
   location TEXT NOT NULL DEFAULT '',
   description TEXT NOT NULL DEFAULT '',
   credits REAL,
   color TEXT NOT NULL DEFAULT '#1D5BBF',
   source_ids TEXT NOT NULL DEFAULT '{}', -- JSON {yjsy, zhiyun, courses}
   schedule_json TEXT NOT NULL DEFAULT '[]', -- JSON [{dayOfWeek, startPeriod, endPeriod, startTime, endTime, weeks, room, termLabel}]
   rules_json TEXT NOT NULL DEFAULT '{}', -- JSON {attendance, assessment, submission, notes, links}
   source_locked INTEGER NOT NULL DEFAULT 0,
   is_demo INTEGER NOT NULL DEFAULT 0,
   last_synced_at TEXT NOT NULL DEFAULT '',
   updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS lessons(
   id TEXT PRIMARY KEY,
   course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
   index_num INTEGER NOT NULL DEFAULT 1,
   title TEXT NOT NULL,
   date TEXT NOT NULL DEFAULT '',
   start_time TEXT NOT NULL DEFAULT '',
   end_time TEXT NOT NULL DEFAULT '',
   location TEXT NOT NULL DEFAULT '',
   lecturer TEXT NOT NULL DEFAULT '',
   zhiyun_course_id TEXT NOT NULL DEFAULT '',
   zhiyun_sub_id TEXT NOT NULL DEFAULT '',
   zhiyun_binding_id TEXT NOT NULL DEFAULT '',
   media_hash TEXT NOT NULL DEFAULT '',
   collected_at TEXT NOT NULL DEFAULT '',
   evidence_status TEXT NOT NULL DEFAULT 'none', -- 'none' | 'ready'
   replay_url TEXT NOT NULL DEFAULT '',
   asr_status TEXT NOT NULL DEFAULT 'none', -- 'none' | 'pending' | 'ready' | 'unavailable'
   ppt_status TEXT NOT NULL DEFAULT 'none', -- 'none' | 'ready' | 'unavailable'
   note_status TEXT NOT NULL DEFAULT 'none', -- 'none' | 'ready' | 'failed'
   summary TEXT NOT NULL DEFAULT '',
   notes_json TEXT NOT NULL DEFAULT '{}', -- JSON {detailed, exam, outline, keyTakeaways, ruleAlerts, warnings, modelUsed, updatedAt}
   slides_json TEXT NOT NULL DEFAULT '[]', -- JSON [{page, title, imgUrl, localPath, createdSec, endSec, intervals, tags, pptBullets, teacherNote, asrExcerpt}]
   asr_json TEXT NOT NULL DEFAULT '[]', -- JSON [{startSec, endSec, text}]
   updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_lessons_course ON lessons(course_id, date, index_num);

  CREATE TABLE IF NOT EXISTS zhiyun_bindings(
   id TEXT PRIMARY KEY,
   course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
   zhiyun_course_id TEXT NOT NULL,
   section_key TEXT NOT NULL DEFAULT '',
   teacher_signature TEXT NOT NULL DEFAULT '',
   title TEXT NOT NULL DEFAULT '',
   teacher TEXT NOT NULL DEFAULT '',
   confidence REAL NOT NULL DEFAULT 0,
   source TEXT NOT NULL DEFAULT 'auto', -- 'auto' | 'manual'
   status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'replaced' | 'inactive'
   last_collected_at TEXT NOT NULL DEFAULT '',
   created_at TEXT NOT NULL,
   updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_zhiyun_active_course
    ON zhiyun_bindings(course_id) WHERE status = 'active';

  CREATE TABLE IF NOT EXISTS collection_jobs(
   id TEXT PRIMARY KEY,
   course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
   binding_id TEXT NOT NULL DEFAULT '',
   mode TEXT NOT NULL DEFAULT 'update', -- 'new' | 'update' | 'full'
   status TEXT NOT NULL DEFAULT 'queued', -- queued | running | success | partial | failed
   stage TEXT NOT NULL DEFAULT '',
   total INTEGER NOT NULL DEFAULT 0,
   done INTEGER NOT NULL DEFAULT 0,
   cursor TEXT NOT NULL DEFAULT '',
   details_json TEXT NOT NULL DEFAULT '{}',
   error TEXT NOT NULL DEFAULT '',
   created_at TEXT NOT NULL,
   started_at TEXT NOT NULL DEFAULT '',
   finished_at TEXT NOT NULL DEFAULT '',
   updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_collection_jobs_course ON collection_jobs(course_id, created_at);

  CREATE TABLE IF NOT EXISTS zhiyun_sync_state(
   course_id TEXT PRIMARY KEY REFERENCES courses(id) ON DELETE CASCADE,
   status TEXT NOT NULL DEFAULT 'idle', -- idle | pending | queued | running | ready | partial | needs_binding | needs_search | auth_required | failed
   binding_id TEXT NOT NULL DEFAULT '',
   job_id TEXT NOT NULL DEFAULT '',
   reason TEXT NOT NULL DEFAULT '',
   attempts INTEGER NOT NULL DEFAULT 0,
   last_checked_at TEXT NOT NULL DEFAULT '',
   next_check_at TEXT NOT NULL DEFAULT '',
   updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_zhiyun_sync_next ON zhiyun_sync_state(next_check_at);

  CREATE TABLE IF NOT EXISTS assignments(
   id TEXT PRIMARY KEY,
   course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
   lesson_id TEXT NOT NULL DEFAULT '',
   title TEXT NOT NULL,
   description TEXT NOT NULL DEFAULT '',
   due_date TEXT NOT NULL DEFAULT '',
   due_time TEXT NOT NULL DEFAULT '',
   due_text TEXT NOT NULL DEFAULT '',
   submit_method TEXT NOT NULL DEFAULT '',
   source TEXT NOT NULL DEFAULT 'manual', -- 'courses' | 'asr' | 'manual' | 'local'
   source_ref TEXT NOT NULL DEFAULT '', -- external id or '[PPT P.12]' / '[回放 01:12:30]'
   evidence TEXT NOT NULL DEFAULT '',
   confidence TEXT NOT NULL DEFAULT 'high',
   completed INTEGER NOT NULL DEFAULT 0,
   submitted_remote INTEGER NOT NULL DEFAULT 0,
   attachments_json TEXT NOT NULL DEFAULT '[]',
   updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_assignments_course ON assignments(course_id, due_date);

  CREATE TABLE IF NOT EXISTS materials(
   id TEXT PRIMARY KEY,
   course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
   lesson_id TEXT NOT NULL DEFAULT '',
   name TEXT NOT NULL,
   mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
   size INTEGER NOT NULL DEFAULT 0,
   sha256 TEXT NOT NULL DEFAULT '',
   local_path TEXT NOT NULL DEFAULT '',
   remote_url TEXT NOT NULL DEFAULT '',
   source TEXT NOT NULL DEFAULT 'local', -- 'courses' | 'zhiyun' | 'local'
   parse_status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'ready' | 'unavailable'
   parser_id TEXT NOT NULL DEFAULT '',
   parsed_parts_json TEXT NOT NULL DEFAULT '[]',
   created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_materials_course ON materials(course_id, lesson_id);

  CREATE TABLE IF NOT EXISTS sync_logs(
   id TEXT PRIMARY KEY,
   started_at TEXT NOT NULL,
   finished_at TEXT NOT NULL DEFAULT '',
   status TEXT NOT NULL DEFAULT 'running', -- 'running' | 'success' | 'partial' | 'failed' | 'challenge_required'
   sources_json TEXT NOT NULL DEFAULT '[]',
   summary TEXT NOT NULL DEFAULT '',
   details_json TEXT NOT NULL DEFAULT '{}',
   error TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS copilot_messages(
   id TEXT PRIMARY KEY,
   session_id TEXT NOT NULL DEFAULT 'default',
   role TEXT NOT NULL CHECK(role IN ('user','assistant')),
   content TEXT NOT NULL,
   citations_json TEXT NOT NULL DEFAULT '[]',
   scope_json TEXT NOT NULL DEFAULT '{}',
   created_at TEXT NOT NULL
  );

  CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(
   terms,
   body UNINDEXED,
   meta UNINDEXED,
   course_id UNINDEXED,
   doc_type UNINDEXED
  );
 `);

 // 兼容旧库：新增列只在缺列时执行一次。
 const courseColumns = new Set(
   db.prepare('PRAGMA table_info(courses)').all().map((row) => String(row.name))
 );
 if (!courseColumns.has('description')) {
   db.exec("ALTER TABLE courses ADD COLUMN description TEXT NOT NULL DEFAULT ''");
 }

 const lessonColumns = new Set(
   db.prepare('PRAGMA table_info(lessons)').all().map((row) => String(row.name))
 );
 for (const [name, definition] of [
   ['zhiyun_binding_id', "TEXT NOT NULL DEFAULT ''"],
   ['media_hash', "TEXT NOT NULL DEFAULT ''"],
   ['collected_at', "TEXT NOT NULL DEFAULT ''"],
   ['evidence_status', "TEXT NOT NULL DEFAULT 'none'"]
 ]) {
   if (!lessonColumns.has(name)) {
     db.exec(`ALTER TABLE lessons ADD COLUMN ${name} ${definition}`);
   }
 }

 return db;
}

export function createSettingsStore(db){
 const now=()=>new Date().toISOString();
 function getAll(){
  const merged=structuredClone(DEFAULT_APP_SETTINGS);
  for(const row of db.prepare('SELECT key,value FROM app_settings').all()){
   try{merged[row.key]=JSON.parse(row.value)}catch{}
  }
  return merged;
 }
 function update(patch={}){
  if(!patch||typeof patch!=='object'||Array.isArray(patch))throw Object.assign(new Error('设置格式不正确'),{status:400});
  const ts=now();
  const stmt=db.prepare('INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at');
  for(const [key,value] of Object.entries(patch)){
   if(!(key in DEFAULT_APP_SETTINGS))continue;
   stmt.run(key,JSON.stringify(value),ts);
  }
  return getAll();
 }
 return {getAll,update};
}
