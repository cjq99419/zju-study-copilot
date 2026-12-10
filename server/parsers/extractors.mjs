import {spawnSync} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {chatCompletion} from '../llm/client.mjs';
import {parseAsr} from './asr.mjs';
import {DEFAULT_PARSERS} from './registry.mjs';

/**
 * Dispatches one local file through the enabled parser chain.
 *
 * Chain semantics: try parsers in ascending priority order and stop at the
 * first one that returns usable text. Failures are collected (never thrown)
 * so a missing optional dependency (pypdf/tesseract) falls through to the next
 * parser instead of breaking the import.
 */

const SCRIPT_PATH=path.join(path.dirname(fileURLToPath(import.meta.url)),'extract.py');

const MIME_BY_EXT=Object.freeze({
 '.pdf':'application/pdf',
 '.pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation',
 '.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 '.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 '.csv':'text/csv',
 '.txt':'text/plain',
 '.md':'text/markdown',
 '.srt':'text/plain',
 '.vtt':'text/vtt',
 '.json':'application/json',
 '.png':'image/png',
 '.jpg':'image/jpeg',
 '.jpeg':'image/jpeg',
 '.webp':'image/webp',
 '.mp3':'audio/mpeg',
 '.wav':'audio/wav',
 '.m4a':'audio/mp4',
 '.ogg':'audio/ogg',
 '.webm':'audio/webm',
 '.aac':'audio/aac'
});

function httpError(message,status=400){
 return Object.assign(new Error(message),{status});
}

export function guessMime(fileName){
 const ext=path.extname(String(fileName||'')).toLowerCase();
 return MIME_BY_EXT[ext]||'application/octet-stream';
}

function normalizeParts(parts){
 const output=[];
 for(const part of Array.isArray(parts)?parts:[]){
  if(typeof part==='string'){
   const value=part.trim();
   if(value)output.push({location:'文本',text:value});
   continue;
  }
  if(!part||typeof part!=='object')continue;
  const text=String(part.text??'').trim();
  const imageFile=typeof part.imageFile==='string'?part.imageFile.trim():'';
  if(!text&&!imageFile)continue;
  const normalized={location:String(part.location||`片段 ${output.length+1}`),text};
  if(imageFile)normalized.imageFile=imageFile;
  output.push(normalized);
 }
 return output;
}

function defaultParsersFor(fileName){
 const ext=path.extname(String(fileName||'')).toLowerCase();
 if(!ext)return [];
 return DEFAULT_PARSERS
  .filter(parser=>parser.enabled===1&&parser.extensions.includes(ext))
  .sort((a,b)=>a.priority-b.priority||a.id.localeCompare(b.id))
  .map(parser=>({...parser,extensions:[...parser.extensions],config:{...parser.config}}));
}

function pickParsers(parserStore,fileName){
 if(parserStore&&typeof parserStore.matchParsers==='function'){
  return parserStore.matchParsers(fileName).map(parser=>({
   ...parser,
   config:{...(parser.config||{})}
  }));
 }
 return defaultParsersFor(fileName);
}

function parseLastJson(stdout){
 const body=String(stdout||'').trim();
 if(!body)return null;
 try{
  const parsed=JSON.parse(body);
  return parsed&&typeof parsed==='object'?parsed:null;
 }catch{}
 const lines=body.split(/\r?\n/).reverse();
 for(const line of lines){
  const trimmed=line.trim();
  if(!trimmed.startsWith('{'))continue;
  try{return JSON.parse(trimmed)}catch{}
 }
 return null;
}

export function runPythonExtractor(filePath,{mode='auto',fileName='',renderDir='',python=process.env.ZSC_PYTHON||'python3',timeoutMs=180000}={}){
 if(!existsSync(SCRIPT_PATH))throw httpError('缺少 extract.py 解析脚本',500);
 const cliArgs=[SCRIPT_PATH,filePath,mode];
 if(fileName||renderDir)cliArgs.push(String(fileName||''));
 if(renderDir)cliArgs.push(String(renderDir||''));
 const result=spawnSync(python,cliArgs,{
  encoding:'utf8',
  timeout:timeoutMs,
  maxBuffer:64*1024*1024,
  env:{...process.env,PYTHONIOENCODING:'utf-8'}
 });
 if(result.error){
  return {status:'error',error:`Python 不可用：${result.error.message}`,parts:[]};
 }
 const parsed=parseLastJson(result.stdout);
 if(parsed)return parsed;
 return {
  status:'error',
  error:String(result.stderr||result.stdout||'extract.py 未返回 JSON').slice(0,500),
  parts:[]
 };
}

function buildVisionContent(filePath,fileName){
 const buffer=readFileSync(filePath);
 const dataUrl=`data:${guessMime(fileName)};base64,${buffer.toString('base64')}`;
 return [
  {type:'text',text:'请完整转写这张图片中的文字，保留公式、编号与表格结构；无法辨认的内容用 [无法辨认] 标注。只返回纯文本。'},
  {type:'image_url',image_url:{url:dataUrl}}
 ];
}

async function runVisionParser(parser,filePath,fileName,{llmStore,fetchImpl,signal}){
 if(!llmStore||typeof llmStore.resolveForRole!=='function'){
  return {ok:false,error:'未配置视觉模型'};
 }
 const model=llmStore.resolveForRole('vision');
 if(!model)return {ok:false,error:'未绑定支持视觉的模型'};
 const result=await chatCompletion(model,{
  messages:[{role:'user',content:buildVisionContent(filePath,fileName)}],
  maxTokens:Math.max(2048,Number(model.maxTokens)||0),
  temperature:0,
  disableThinking:true,
  fetchImpl,
  signal
 });
 const body=String(result.content||'').trim();
 if(!body)return {ok:false,error:'视觉模型未返回文字'};
 return {ok:true,parts:[{location:'视觉识别',text:body}]};
}

async function runWebhookParser(parser,filePath,fileName,{fetchImpl,signal}){
 const config=parser.config||{};
 const url=String(config.url||'').trim();
 if(!url)return {ok:false,error:'未配置 Webhook 地址'};
 let parsedUrl=null;
 try{parsedUrl=new URL(url)}catch{return {ok:false,error:'Webhook 地址不合法'}}
 if(parsedUrl.protocol!=='http:'&&parsedUrl.protocol!=='https:')return {ok:false,error:'Webhook 仅支持 http/https'};

 const buffer=readFileSync(filePath);
 const headers={'Content-Type':'application/json'};
 if(config.authHeader)headers.Authorization=String(config.authHeader);
 if(config.token)headers['X-Parser-Token']=String(config.token);

 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),30000);
 if(typeof timer.unref==='function')timer.unref();
 const onAbort=()=>{try{controller.abort(signal.reason)}catch{}};
 if(signal){
  if(signal.aborted)onAbort();
  else signal.addEventListener('abort',onAbort,{once:true});
 }
 let response;
 try{
  response=await fetchImpl(url,{
   method:'POST',
   headers,
   body:JSON.stringify({
    fileName,
    mimeType:guessMime(fileName),
    size:buffer.length,
    contentBase64:buffer.toString('base64')
   }),
   signal:controller.signal
  });
 }catch(error){
  return {ok:false,error:`Webhook 请求失败：${error.message||error}`};
 }finally{
  clearTimeout(timer);
  if(signal)signal.removeEventListener?.('abort',onAbort);
 }
 if(!response||response.ok!==true){
  return {ok:false,error:`Webhook 返回 ${response?.status||0}`};
 }
 let payload=null;
 try{payload=await response.json()}catch{payload=null}
 const parts=normalizeParts(
  Array.isArray(payload?.parts)?payload.parts
   :(typeof payload?.text==='string'?[{location:parser.name,text:payload.text}]:[])
 );
 if(!parts.length)return {ok:false,error:'Webhook 未返回可用的 parts'};
 return {ok:true,parts,segments:Array.isArray(payload?.segments)?payload.segments:[]};
}

export async function extractFile(filePath,fileName,{parserStore,llmStore,fetchImpl=fetch,signal,python,renderDir=''}={}){
 if(!filePath)throw httpError('缺少文件路径',400);
 if(!existsSync(filePath))throw httpError('文件不存在',404);
 const name=String(fileName||path.basename(filePath));
 const parsers=pickParsers(parserStore,name);
 const tried=[];
 const failures=[];
 const warnings=[];

 if(!parsers.length){
  return {
   status:'unsupported',
   parserId:'',
   parserType:'',
   format:'',
   parts:[],
   segments:[],
   tried,
   failures:[{parserId:'',error:'没有启用可处理该扩展名的解析器'}],
   warnings
  };
 }

 for(const parser of parsers){
  tried.push(parser.id);
  try{
   if(parser.type==='asr'){
    const parsed=parseAsr(readFileSync(filePath,'utf8'),{fileName:name});
    if(!parsed.parts.length){
     failures.push({parserId:parser.id,error:parsed.warnings?.[0]||'未解析到字幕内容'});
     warnings.push(...(parsed.warnings||[]));
     continue;
    }
    return {
     status:'ready',
     parserId:parser.id,
     parserType:parser.type,
     format:parsed.format,
     parts:normalizeParts(parsed.parts),
     segments:Array.isArray(parsed.segments)?parsed.segments:[],
     tried,
     failures,
     warnings:[...warnings,...(parsed.warnings||[])]
    };
   }

   if(parser.type==='python-office'||parser.type==='python-pdf'||parser.type==='python-ocr'){
    const mode=parser.type==='python-ocr'?'ocr':'auto';
    const output=runPythonExtractor(filePath,{mode,fileName:name,renderDir:parser.type==='python-pdf'?renderDir:'',python});
    const parts=normalizeParts(output.parts);
    if(output.status==='ready'&&parts.length){
     return {
      status:'ready',
      parserId:parser.id,
      parserType:parser.type,
      format:output.format||parser.type,
      parts,
      segments:[],
      tried,
      failures,
      warnings
     };
    }
    failures.push({parserId:parser.id,error:output.error||`解析状态：${output.status}`});
    if(output.status==='unavailable')warnings.push(output.error||`${parser.name} 不可用`);
    continue;
   }

   if(parser.type==='llm-vision'){
    if(!llmStore)continue;
    const output=await runVisionParser(parser,filePath,name,{llmStore,fetchImpl,signal});
    if(!output.ok){
     failures.push({parserId:parser.id,error:output.error});
     continue;
    }
    return {
     status:'ready',
     parserId:parser.id,
     parserType:parser.type,
     format:'llm-vision',
     parts:normalizeParts(output.parts),
     segments:[],
     tried,
     failures,
     warnings
    };
   }

   if(parser.type==='http-webhook'){
    const output=await runWebhookParser(parser,filePath,name,{fetchImpl,signal});
    if(!output.ok){
     failures.push({parserId:parser.id,error:output.error});
     continue;
    }
    return {
     status:'ready',
     parserId:parser.id,
     parserType:parser.type,
     format:'http-webhook',
     parts:normalizeParts(output.parts),
     segments:Array.isArray(output.segments)?output.segments:[],
     tried,
     failures,
     warnings
    };
   }

   failures.push({parserId:parser.id,error:`未知解析器类型：${parser.type}`});
  }catch(error){
   failures.push({parserId:parser.id,error:String(error?.message||error)});
  }
 }

 return {
  status:'unavailable',
  parserId:'',
  parserType:'',
  format:'',
  parts:[],
  segments:[],
  tried,
  failures,
  warnings
 };
}
