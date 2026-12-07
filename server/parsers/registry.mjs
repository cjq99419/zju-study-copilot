import {randomUUID} from 'node:crypto';
import path from 'node:path';

/**
 * Parser registry: which local extractor should handle which file extension.
 *
 * Parsers are evaluated in ascending priority order. The shipped defaults are
 * intentionally boring on purpose: plain text/ASR, local Python Office/PDF
 * extraction, optional local OCR, an opt-in vision-model fallback and an
 * opt-in custom HTTP webhook.
 */

export const DEFAULT_PARSERS=Object.freeze([
 Object.freeze({id:'builtin-asr',type:'asr',name:'ASR 字幕/文本',enabled:1,priority:10,extensions:Object.freeze(['.json','.srt','.vtt','.txt','.md']),config:Object.freeze({})}),
 Object.freeze({id:'builtin-office',type:'python-office',name:'Office 文档解析',enabled:1,priority:20,extensions:Object.freeze(['.pptx','.docx','.xlsx','.csv']),config:Object.freeze({})}),
 Object.freeze({id:'builtin-pdf',type:'python-pdf',name:'PDF 文本解析',enabled:1,priority:30,extensions:Object.freeze(['.pdf']),config:Object.freeze({})}),
 Object.freeze({id:'builtin-ocr',type:'python-ocr',name:'本地 OCR 识别',enabled:1,priority:40,extensions:Object.freeze(['.pdf','.png','.jpg','.jpeg','.webp']),config:Object.freeze({})}),
 Object.freeze({id:'builtin-vision',type:'llm-vision',name:'视觉模型识图',enabled:0,priority:50,extensions:Object.freeze(['.png','.jpg','.jpeg','.webp']),config:Object.freeze({})}),
 Object.freeze({id:'custom-webhook',type:'http-webhook',name:'自定义解析 Webhook',enabled:0,priority:60,extensions:Object.freeze(['.pdf','.pptx']),config:Object.freeze({url:'',authHeader:''})})
]);

export const PARSER_TYPES=Object.freeze(['asr','python-office','python-pdf','python-ocr','llm-vision','http-webhook']);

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

function parseJson(raw,fallback){
 if(raw===undefined||raw===null||raw==='')return fallback;
 if(typeof raw==='object')return raw;
 try{
  const parsed=JSON.parse(raw);
  return parsed&&typeof parsed==='object'?parsed:fallback;
 }catch{
  return fallback;
 }
}

function normalizeExtensions(input,fallback=[]){
 const list=Array.isArray(input)?input:(typeof input==='string'?input.split(','):fallback);
 const extensions=[];
 for(const item of list){
  let ext=text(item).toLowerCase();
  if(!ext)continue;
  if(!ext.startsWith('.'))ext=`.${ext}`;
  if(!/^\.[a-z0-9]{1,12}$/.test(ext))throw httpError(`扩展名格式不正确：${ext}`,400);
  if(!extensions.includes(ext))extensions.push(ext);
 }
 if(!extensions.length)throw httpError('至少需要一个文件扩展名',400);
 return extensions;
}

function rowToParser(row){
 if(!row)return null;
 return {
  id:row.id,
  type:row.type,
  name:row.name,
  enabled:Number(row.enabled)===1,
  priority:Number(row.priority)||100,
  extensions:parseJson(row.extensions,[]),
  config:parseJson(row.config,{}),
  updatedAt:row.updated_at||''
 };
}

function redactParser(parser){
 if(!parser)return null;
 const config={...(parser.config||{})};
 let hasAuthHeader=false;
 if(typeof config.authHeader==='string'&&config.authHeader){
  hasAuthHeader=true;
  config.authHeader='';
  const raw=parser.config.authHeader;
  config.authHeaderPreview=`${raw.slice(0,6)}${'*'.repeat(4)}`;
 }
 return {...parser,config,hasAuthHeader};
}

export function createParserStore(db){
 if(!db||typeof db.prepare!=='function')throw httpError('缺少数据库连接',500);
 const now=()=>new Date().toISOString();

 function listRows(){
  return db.prepare('SELECT * FROM parser_configs ORDER BY priority ASC, id ASC').all().map(rowToParser);
 }

 function seedDefaults(){
  const count=Number(db.prepare('SELECT COUNT(*) AS c FROM parser_configs').get()?.c)||0;
  if(count>0)return;
  const ts=now();
  const stmt=db.prepare('INSERT INTO parser_configs(id,type,name,enabled,priority,extensions,config,updated_at) VALUES(?,?,?,?,?,?,?,?)');
  for(const parser of DEFAULT_PARSERS){
   stmt.run(parser.id,parser.type,parser.name,parser.enabled,parser.priority,JSON.stringify([...parser.extensions]),JSON.stringify({...parser.config}),ts);
  }
 }

 seedDefaults();

 function getParser(id,{redact=true}={}){
  const key=text(id);
  if(!key)return null;
  const row=db.prepare('SELECT * FROM parser_configs WHERE id=?').get(key);
  const parser=rowToParser(row);
  if(!parser)return null;
  return redact?redactParser(parser):parser;
 }

 function listParsers({redact=true}={}){
  const rows=listRows();
  return redact?rows.map(redactParser):rows;
 }

 function upsertParser(input={}){
  if(!input||typeof input!=='object'||Array.isArray(input))throw httpError('解析器配置格式不正确',400);
  const existingId=text(input.id);
  const existing=existingId?getParser(existingId,{redact:false}):null;
  if(existingId.startsWith('builtin-')&&!existing)throw httpError('内置解析器标识不可新建',400);

  const id=existingId||`parser_${randomUUID().slice(0,8)}`;
  const type=text(input.type??existing?.type);
  if(!PARSER_TYPES.includes(type))throw httpError('解析器类型不支持',400);

  const name=text(input.name??existing?.name);
  if(!name)throw httpError('请填写解析器名称',400);

  const extensions=normalizeExtensions(input.extensions??existing?.extensions,existing?.extensions||[]);
  const priority=Number(input.priority??existing?.priority??100);
  if(!Number.isFinite(priority))throw httpError('优先级需为数字',400);
  const enabled=bool(input.enabled,existing?existing.enabled:true);

  const config=input.config===undefined?(existing?.config||{}):parseJson(input.config,{});
  if(!config||typeof config!=='object'||Array.isArray(config))throw httpError('解析器配置需为对象',400);

  db.prepare(`
   INSERT INTO parser_configs(id,type,name,enabled,priority,extensions,config,updated_at)
   VALUES(?,?,?,?,?,?,?,?)
   ON CONFLICT(id) DO UPDATE SET
    type=excluded.type,
    name=excluded.name,
    enabled=excluded.enabled,
    priority=excluded.priority,
    extensions=excluded.extensions,
    config=excluded.config,
    updated_at=excluded.updated_at
  `).run(id,type,name,enabled?1:0,Math.round(priority),JSON.stringify(extensions),JSON.stringify(config),now());

  return getParser(id,{redact:true});
 }

 function deleteParser(id){
  const parser=getParser(id,{redact:false});
  if(!parser)throw httpError('解析器不存在',404);
  if(parser.id.startsWith('builtin-'))throw httpError('内置解析器不可删除',400);
  db.prepare('DELETE FROM parser_configs WHERE id=?').run(parser.id);
  return {deleted:parser.id};
 }

 function matchParsers(fileName){
  const ext=path.extname(text(fileName)).toLowerCase();
  if(!ext)return [];
  return listRows().filter(parser=>parser.enabled&&Array.isArray(parser.extensions)&&parser.extensions.includes(ext));
 }

 function matchAllParsers(fileName){
  const ext=path.extname(text(fileName)).toLowerCase();
  if(!ext)return [];
  return listRows().filter(parser=>Array.isArray(parser.extensions)&&parser.extensions.includes(ext));
 }

 return {listParsers,getParser,upsertParser,deleteParser,matchParsers,matchAllParsers,seedDefaults};
}
