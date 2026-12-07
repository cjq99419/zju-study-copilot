/**
 * ASR transcript parsing: Zhiyun classroom JSON exports, SRT, VTT, timestamped
 * TXT and plain Markdown/TXT notes.
 *
 * All shapes are normalized to:
 *   {status, format, segments: [{startSec, endSec, text}], parts: [{location, text}], warnings}
 */

import {readFileSync} from 'node:fs';
import path from 'node:path';

function stamp(sec){
 const total=Math.max(0,Math.round(Number(sec)||0));
 const h=Math.floor(total/3600);
 const m=Math.floor((total%3600)/60);
 const s=total%60;
 const pad=n=>String(n).padStart(2,'0');
 return h>0?`${pad(h)}:${pad(m)}:${pad(s)}`:`${pad(m)}:${pad(s)}`;
}

function toSeconds(value){
 if(value===null||value===undefined||value==='')return null;
 if(typeof value==='number')return Number.isFinite(value)?Math.max(0,value):null;
 const s=String(value).trim();
 if(!s)return null;
 if(/^\d+(?:\.\d+)?$/.test(s))return Number(s);
 const colon=/^(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(s);
 if(colon){
  const h=Number(colon[1]||0);
  const m=Number(colon[2]);
  const sec=Number(colon[3]);
  const ms=Number(String(colon[4]||'0').padEnd(3,'0'));
  return h*3600+m*60+sec+ms/1000;
 }
 const unit=/^(\d+(?:\.\d+)?)\s*(ms|s)$/i.exec(s);
 if(unit)return Number(unit[1])/(unit[2].toLowerCase()==='ms'?1000:1);
 return null;
}

function cleanText(value){
 if(value===null||value===undefined)return '';
 if(Array.isArray(value))return value.map(cleanText).filter(Boolean).join(' ');
 return String(value)
  .replace(/<[^>]{1,80}>/g,' ')
  .replace(/\u00a0/g,' ')
  .replace(/[ \t]+/g,' ')
  .replace(/^[\s\-–—]+|[\s]+$/g,'')
  .trim();
}

function normalizeSegments(segments){
 const out=[];
 for(const segment of Array.isArray(segments)?segments:[]){
  if(!segment)continue;
  const text=cleanText(segment.text);
  if(!text)continue;
  const startSec=Math.max(0,Number(segment.startSec)||0);
  const endSec=Math.max(startSec,Number(segment.endSec)||startSec);
  out.push({startSec,endSec,text});
 }
 out.sort((a,b)=>a.startSec-b.startSec);
 return out;
}

function buildParts(segments,{chunkChars=1800,chunkSegments=30}={}){
 const parts=[];
 let bucket=[];
 let chars=0;
 const flush=()=>{
  if(!bucket.length)return;
  const body=bucket.map(segment=>segment.text).filter(Boolean).join('\n');
  if(body){
   parts.push({
    location:`[${stamp(bucket[0].startSec)}-${stamp(bucket[bucket.length-1].endSec)}]`,
    text:body
   });
  }
  bucket=[];
  chars=0;
 };
 for(const segment of segments){
  if(bucket.length&&(chars+segment.text.length>chunkChars||bucket.length>=chunkSegments))flush();
  bucket.push(segment);
  chars+=segment.text.length;
 }
 flush();
 return parts;
}

function plainTextParts(text,{chunkChars=2000,label='文本'}={}){
 const body=String(text||'').replace(/\r\n?/g,'\n').trim();
 if(!body)return [];
 const blocks=body.split(/\n{2,}/).map(block=>block.trim()).filter(Boolean);
 const parts=[];
 let current=[];
 let chars=0;
 const flush=()=>{
  if(!current.length)return;
  parts.push({location:`${label} ${parts.length+1}`,text:current.join('\n\n')});
  current=[];
  chars=0;
 };
 for(const block of blocks.length?blocks:[body]){
  if(current.length&&chars+block.length>chunkChars)flush();
  current.push(block);
  chars+=block.length;
 }
 flush();
 return parts;
}

function parseSrtLike(body,{format}={}){
 const segments=[];
 const blocks=String(body||'').replace(/\r\n?/g,'\n').split(/\n{2,}/);
 const timeLine=/^\s*((?:\d{1,3}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d{1,3}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)/;
 for(const block of blocks){
  const lines=block.split('\n').map(line=>line.trim()).filter((line,index)=>!(index===0&&/^\d+$/.test(line)));
  if(!lines.length)continue;
  const timeIndex=lines.findIndex(line=>timeLine.test(line));
  if(timeIndex<0)continue;
  const match=timeLine.exec(lines[timeIndex]);
  const startSec=toSeconds(match[1])??0;
  const endSec=toSeconds(match[2])??startSec;
  const text=cleanText(lines.slice(timeIndex+1).join(' '));
  if(text)segments.push({startSec,endSec,text});
 }
 return {
  status:segments.length?'ready':'empty',
  format:format||'srt',
  segments:normalizeSegments(segments),
  parts:buildParts(normalizeSegments(segments)),
  warnings:segments.length?[]:['未解析到带时间轴的字幕片段']
 };
}

const TIMESTAMP_LINE=/^\s*[\[(【]?((?:\d{1,3}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)[\])】]?\s*(?:-->|->|—|–|\||:)?\s*(.*)$/;

function parseTimestampedText(body){
 const segments=[];
 const lines=String(body||'').replace(/\r\n?/g,'\n').split('\n');
 for(const line of lines){
  if(!line.trim())continue;
  const match=TIMESTAMP_LINE.exec(line);
  if(!match)continue;
  const startSec=toSeconds(match[1]);
  if(startSec===null)continue;
  const text=cleanText(match[2]);
  if(!text)continue;
  segments.push({startSec,endSec:startSec,text});
 }
 const normalized=normalizeSegments(segments);
 return {
  status:normalized.length?'ready':'empty',
  format:'txt-timed',
  segments:normalized,
  parts:buildParts(normalized),
  warnings:[]
 };
}

function entrySegments(entries){
 const segments=[];
 for(const entry of entries){
  if(!entry||typeof entry!=='object')continue;
  const text=entry.onebest??entry.text??entry.content??entry.sentence??entry.transcript??entry.words??'';
  const cleaned=cleanText(text);
  if(!cleaned)continue;
  const startSec=toSeconds(entry.BeginSec??entry.bg??entry.begin??entry.startSec??entry.start??entry.BeginTime??entry.from??null)??0;
  const endSec=toSeconds(entry.EndSec??entry.ed??entry.end??entry.endSec??entry.EndTime??entry.to??null)??startSec;
  segments.push({startSec,endSec,text:cleaned});
 }
 return normalizeSegments(segments);
}

function collectJsonEntries(data){
 if(Array.isArray(data))return data;
 if(!data||typeof data!=='object')return [];
 for(const key of ['trans_content','list','segments','result','subtitles','sentences']){
  if(Array.isArray(data[key]))return data[key];
 }
 if(data.data&&typeof data.data==='object'){
  const nested=collectJsonEntries(data.data);
  if(nested.length)return nested;
 }
 return [];
}

function tryParseJson(text){
 const body=String(text||'').trim();
 if(!body)return null;
 if(!/^[\[{]/.test(body))return null;
 try{return JSON.parse(body)}catch{return null}
}

export function parseAsr(raw,{fileName=''}={}){
 const body=typeof raw==='string'?raw:String(raw??'');
 const lower=String(fileName||'').toLowerCase();
 const json=tryParseJson(body);

 if(json){
  let segments=entrySegments(collectJsonEntries(json));
  if(!segments.length&&typeof json.all_content==='string'){
   const parsed=parseTimestampedText(json.all_content);
   segments=parsed.segments;
   if(!segments.length&&json.all_content.trim()){
    segments=[{startSec:0,endSec:0,text:cleanText(json.all_content)}];
   }
  }
  if(!segments.length&&typeof json.text==='string'&&json.text.trim()){
   segments=[{startSec:0,endSec:0,text:cleanText(json.text)}];
  }
  const normalized=normalizeSegments(segments);
  return {
   status:normalized.length?'ready':'empty',
   format:'json',
   segments:normalized,
   parts:buildParts(normalized),
   warnings:normalized.length?[]:['JSON 中未找到可用字幕内容']
  };
 }

 if(lower.endsWith('.srt')||/^\s*1\s*\n\s*\d{1,3}:\d{2}:\d{2}[,.]\d{1,3}\s*-->/.test(body)){
  return parseSrtLike(body,{format:'srt'});
 }
 if(lower.endsWith('.vtt')||/^WEBVTT/.test(body.trim())){
  const withoutHeader=body.replace(/^\uFEFF?WEBVTT[^\n]*\n/,'').replace(/\n(?:NOTE|STYLE|REGION)[\s\S]*?(?=\n{2,}|$)/g,'');
  return parseSrtLike(withoutHeader,{format:'vtt'});
 }

 const timed=parseTimestampedText(body);
 if(timed.status==='ready')return timed;

 const parts=plainTextParts(body);
 return {
  status:parts.length?'ready':'empty',
  format:'text',
  segments:[],
  parts,
  warnings:parts.length?['该文本没有时间轴，无法按时间对齐幻灯片']:['文本为空']
 };
}

export function parseAsrFile(filePath,{fileName=''}={}){
 const body=readFileSync(filePath,'utf8');
 return parseAsr(body,{fileName:fileName||path.basename(String(filePath||''))});
}
