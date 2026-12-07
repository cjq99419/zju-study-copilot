import {randomUUID} from 'node:crypto';

/**
 * Dual-protocol LLM configuration store.
 *
 * Only two wire protocols are supported on purpose:
 *  - 'openai'    -> POST {baseUrl}/v1/chat/completions
 *  - 'anthropic' -> POST {baseUrl}/v1/messages
 *
 * Everything (API keys, prompts, results) stays inside the local SQLite file.
 * API keys are never returned to the browser unless explicitly requested with
 * {redact: false} inside server-side code.
 */

export const LLM_PROTOCOLS=Object.freeze(['openai','anthropic']);
export const LLM_ROLES=Object.freeze(['align','copilot','vision']);

const DEFAULT_BASE_URLS=Object.freeze({
 openai:'https://api.openai.com/v1',
 anthropic:'https://api.anthropic.com'
});

const DEFAULT_MODELS=Object.freeze({
 openai:'gpt-4o-mini',
 anthropic:'claude-3-5-sonnet-latest'
});

function httpError(message,status=400){
 return Object.assign(new Error(message),{status});
}

function text(value){
 return value===null||value===undefined?'':String(value).trim();
}

function bool(value,fallback=false){
 if(value===undefined||value===null||value==='')return fallback;
 if(typeof value==='string')return !['0','false','no','off',''].includes(value.trim().toLowerCase());
 return Boolean(value);
}

function intInRange(value,{min,max,fallback}){
 if(value===undefined||value===null||value==='')return fallback;
 const n=Number(value);
 if(!Number.isFinite(n))throw httpError('数值字段格式不正确',400);
 const rounded=Math.round(n);
 if(rounded<min||rounded>max)throw httpError(`数值字段需在 ${min}-${max} 之间`,400);
 return rounded;
}

function numberOrNull(value,{min=-Infinity,max=Infinity}={}){
 if(value===undefined||value===null||value==='')return null;
 const n=Number(value);
 if(!Number.isFinite(n))throw httpError('数值字段格式不正确',400);
 if(n<min||n>max)throw httpError('数值字段超出允许范围',400);
 return n;
}

function normalizeBaseUrl(value,protocol){
 const raw=text(value).replace(/\/+$/,'');
 if(!raw)return DEFAULT_BASE_URLS[protocol];
 let parsed=null;
 try{parsed=new URL(raw)}catch{throw httpError('Base URL 不是合法地址',400)}
 if(parsed.protocol!=='http:'&&parsed.protocol!=='https:')throw httpError('Base URL 仅支持 http/https',400);
 return raw;
}

/**
 * Masks a secret for UI display: keeps a tiny recognizable prefix/suffix only.
 */
export function maskKey(key){
 const s=text(key);
 if(!s)return '';
 if(s.length<=6)return `${s.slice(0,1)}${'*'.repeat(Math.max(1,s.length-1))}`;
 if(s.length<=10)return `${s.slice(0,2)}${'*'.repeat(4)}${s.slice(-2)}`;
 return `${s.slice(0,4)}${'*'.repeat(6)}${s.slice(-4)}`;
}

function rowToModel(row){
 if(!row)return null;
 return {
  id:row.id,
  name:row.name,
  protocol:row.protocol,
  baseUrl:row.base_url,
  apiKey:row.api_key||'',
  model:row.model,
  maxTokens:Number(row.max_tokens)||4096,
  temperature:row.temperature===null||row.temperature===undefined?null:Number(row.temperature),
  timeoutMs:Number(row.timeout_ms)||90000,
  supportsVision:Number(row.supports_vision)===1,
  enabled:Number(row.enabled)===1,
  lastStatus:row.last_status||'',
  updatedAt:row.updated_at||''
 };
}

function redactModel(model){
 if(!model)return null;
 const {apiKey,...rest}=model;
 return {...rest,hasApiKey:Boolean(apiKey),apiKeyPreview:maskKey(apiKey)};
}

function pickProvider(model){
 return {
  id:model.id,
  name:model.name,
  protocol:model.protocol,
  baseUrl:model.baseUrl,
  apiKey:model.apiKey,
  model:model.model,
  maxTokens:model.maxTokens,
  temperature:model.temperature,
  timeoutMs:model.timeoutMs,
  supportsVision:model.supportsVision
 };
}

export function createLlmStore(db,{env=process.env}={}){
 if(!db||typeof db.prepare!=='function')throw new httpError('缺少数据库连接',500);
 const now=()=>new Date().toISOString();

 function listRows(){
  return db.prepare('SELECT * FROM llm_models ORDER BY name COLLATE NOCASE, id').all().map(rowToModel);
 }

 function getModel(id,{redact=false}={}){
  const key=text(id);
  if(!key)return null;
  const row=db.prepare('SELECT * FROM llm_models WHERE id=?').get(key);
  const model=rowToModel(row);
  if(!model)return null;
  return redact?redactModel(model):model;
 }

 function getBindings(){
  const map={align:'',copilot:'',vision:''};
  for(const row of db.prepare('SELECT role,model_id FROM llm_bindings').all()){
   if(LLM_ROLES.includes(row.role))map[row.role]=row.model_id||'';
  }
  return map;
 }

 function setBindings(patch={}){
  if(!patch||typeof patch!=='object'||Array.isArray(patch))throw httpError('绑定配置格式不正确',400);
  const ts=now();
  const stmt=db.prepare('INSERT INTO llm_bindings(role,model_id) VALUES(?,?) ON CONFLICT(role) DO UPDATE SET model_id=excluded.model_id');
  for(const [role,value] of Object.entries(patch)){
   if(!LLM_ROLES.includes(role))continue;
   const modelId=text(value);
   if(modelId&&!getModel(modelId,{redact:false}))throw httpError('绑定的模型不存在',400);
   stmt.run(role,modelId);
  }
  return getBindings();
 }

 function resolveForRole(role){
  if(!LLM_ROLES.includes(role))throw httpError('未知的模型用途',400);
  const bindings=getBindings();
  const bound=bindings[role]?getModel(bindings[role],{redact:false}):null;
  if(bound&&bound.enabled){
   if(role==='vision'&&!bound.supportsVision)return null;
   return pickProvider(bound);
  }
  const candidates=db.prepare('SELECT * FROM llm_models WHERE enabled=1 ORDER BY name COLLATE NOCASE, id').all().map(rowToModel);
  for(const candidate of candidates){
   if(role==='vision'&&!candidate.supportsVision)continue;
   return pickProvider(candidate);
  }
  return null;
 }

 function upsertModel(input={}){
  if(!input||typeof input!=='object'||Array.isArray(input))throw httpError('模型配置格式不正确',400);
  const existingId=text(input.id);
  const existing=existingId?getModel(existingId,{redact:false}):null;
  const id=existingId||`llm_${randomUUID().slice(0,8)}`;

  const name=text(input.name??existing?.name);
  if(!name)throw httpError('请填写模型名称',400);

  const protocol=text(input.protocol??existing?.protocol);
  if(!LLM_PROTOCOLS.includes(protocol))throw httpError("协议仅支持 'openai' 或 'anthropic'",400);

  const baseUrl=normalizeBaseUrl(input.baseUrl??existing?.baseUrl,protocol);

  const modelName=text(input.model??existing?.model);
  if(!modelName)throw httpError('请填写模型标识',400);

  const rawKey=input.apiKey;
  const incomingKey=rawKey===undefined||rawKey===null?'':String(rawKey);
  const apiKey=incomingKey.trim()?incomingKey.trim():(existing?.apiKey||'');

  const maxTokens=intInRange(input.maxTokens??existing?.maxTokens,{min:1,max:200000,fallback:4096});
  const timeoutMs=intInRange(input.timeoutMs??existing?.timeoutMs,{min:1000,max:600000,fallback:90000});
  const temperature=input.temperature===undefined?(existing?.temperature??null):numberOrNull(input.temperature,{min:0,max:2});
  const supportsVision=bool(input.supportsVision,existing?.supportsVision||false);
  const enabled=bool(input.enabled,existing?existing.enabled:true);

  const ts=now();
  db.prepare(`
   INSERT INTO llm_models(id,name,protocol,base_url,api_key,model,max_tokens,temperature,timeout_ms,supports_vision,enabled,last_status,updated_at)
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
   ON CONFLICT(id) DO UPDATE SET
    name=excluded.name,
    protocol=excluded.protocol,
    base_url=excluded.base_url,
    api_key=excluded.api_key,
    model=excluded.model,
    max_tokens=excluded.max_tokens,
    temperature=excluded.temperature,
    timeout_ms=excluded.timeout_ms,
    supports_vision=excluded.supports_vision,
    enabled=excluded.enabled,
    updated_at=excluded.updated_at
  `).run(id,name,protocol,baseUrl,apiKey,modelName,maxTokens,temperature,timeoutMs,supportsVision?1:0,enabled?1:0,existing?.lastStatus||'',ts);

  return getModel(id,{redact:true});
 }

 function updateStatus(id,statusText){
  const model=getModel(id,{redact:false});
  if(!model)throw httpError('模型不存在',404);
  db.prepare('UPDATE llm_models SET last_status=?,updated_at=? WHERE id=?').run(text(statusText).slice(0,500),now(),model.id);
  return getModel(model.id,{redact:true});
 }

 function deleteModel(id){
  const model=getModel(id,{redact:false});
  if(!model)throw httpError('模型不存在',404);
  db.prepare('DELETE FROM llm_models WHERE id=?').run(model.id);

  const remaining=listRows().filter(model=>model.enabled);
  const textFallback=remaining[0]||null;
  const visionFallback=remaining.find(model=>model.supportsVision)||null;
  const fallbackId=textFallback?textFallback.id:'';
  const visionFallbackId=visionFallback?visionFallback.id:'';

  for(const row of db.prepare('SELECT role,model_id FROM llm_bindings WHERE model_id=?').all(model.id)){
   const replacement=row.role==='vision'?visionFallbackId:fallbackId;
   db.prepare('UPDATE llm_bindings SET model_id=? WHERE role=?').run(replacement,row.role);
  }
  return {deleted:model.id,bindings:getBindings()};
 }

 function seedFromEnv(){
  try{
   const count=Number(db.prepare('SELECT COUNT(*) AS c FROM llm_models').get()?.c)||0;
   if(count>0)return null;
   const apiKey=text(env?.LLM_API_KEY);
   if(!apiKey)return null;
   const protocol=LLM_PROTOCOLS.includes(text(env?.LLM_PROTOCOL))?text(env?.LLM_PROTOCOL):'openai';
   const seeded=upsertModel({
    name:'默认模型',
    protocol,
    baseUrl:text(env?.LLM_BASE_URL)||DEFAULT_BASE_URLS[protocol],
    apiKey,
    model:text(env?.LLM_MODEL)||DEFAULT_MODELS[protocol],
    maxTokens:4096,
    temperature:null,
    timeoutMs:90000,
    supportsVision:false,
    enabled:true
   });
   const current=getBindings();
   if(!current.align&&!current.copilot&&!current.vision){
    setBindings({align:seeded.id,copilot:seeded.id,vision:''});
   }
   return seeded;
  }catch{
   // A broken env seed must never prevent the local app from booting.
   return null;
  }
 }

 seedFromEnv();

 return {
  listModels({redact=true}={}){
   const rows=listRows();
   return redact?rows.map(redactModel):rows;
  },
  getModel,
  upsertModel,
  updateStatus,
  deleteModel,
  getBindings,
  setBindings,
  resolveForRole
 };
}
