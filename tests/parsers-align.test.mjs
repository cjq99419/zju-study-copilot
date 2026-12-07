import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import {openDatabase} from '../server/db.mjs';
import {createLlmStore} from '../server/llm/config.mjs';
import {createParserStore} from '../server/parsers/registry.mjs';
import {parseAsr} from '../server/parsers/asr.mjs';
import {extractFile,guessMime} from '../server/parsers/extractors.mjs';
import {
 CONTEXT_BUDGET,
 buildAlignmentContext,
 formatTimestamp,
 generateAlignedLessonNotes,
 persistAlignedLessonResult
} from '../server/parsers/align-engine.mjs';

const HAS_PYTHON=(()=>{
 try{
  const result=spawnSync('python3',['-c','print(1)'],{encoding:'utf8',timeout:20000});
  return !result.error&&result.status===0;
 }catch{
  return false;
 }
})();

function createTempDir(t){
 const dir=mkdtempSync(path.join(os.tmpdir(),'zsc-parser-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 return dir;
}

function createDb(t){
 const dir=createTempDir(t);
 const db=openDatabase(dir);
 t.after(()=>{try{db.close()}catch{}});
 return db;
}

function jsonResponse(body,status=200){
 return new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
}

function captureFetch(responseFactory){
 const calls=[];
 const fetchImpl=async (url,init)=>{
  calls.push({url,init,body:init?.body?JSON.parse(init.body):null});
  return responseFactory(calls.length,calls[calls.length-1]);
 };
 return {fetchImpl,calls};
}

function buildZip(files){
 const script=[
  'import json,sys,zipfile',
  'payload=json.loads(sys.argv[1])',
  'target=sys.argv[2]',
  'with zipfile.ZipFile(target,"w",zipfile.ZIP_DEFLATED) as archive:',
  '    for name,body in payload.items():',
  '        archive.writestr(name,body)',
  'print("ok")'
 ].join('\n');
 return {script,payload:JSON.stringify(files)};
}

const A_NS='xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';

function writePptxFixture(dir){
 const files={
  'ppt/slides/slide1.xml':`<p:sld ${A_NS}><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Regression Basics</a:t></a:r></a:p><a:p><a:r><a:t>Least squares objective</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
  'ppt/notesSlides/notesSlide1.xml':`<p:notes ${A_NS}><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Remind students the lab report is due next Friday</a:t></a:r></a:p><a:p><a:r><a:t>3</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>`,
  'ppt/slides/slide2.xml':`<p:sld ${A_NS}><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Regularization</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
 };
 const target=path.join(dir,'deck.pptx');
 const {script,payload}=buildZip(files);
 const result=spawnSync('python3',['-c',script,payload,target],{encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 return target;
}

function buildAnalysisInput(overrides={}){
 return {
  summary:'本讲介绍了最小二乘法与正则化的基本思路。',
  keyTakeaways:['最小二乘目标为残差平方和 [PPT P.1]','正则可以缓解过拟合 [PPT P.2]'],
  slideNotes:[
   {
    page:1,
    title:'最小二乘',
    tags:['重点','考点'],
    pptBullets:['残差平方和最小化'],
    teacherNote:'老师口头强调矩阵形式必须会推导',
    timestampSec:120
   },
   {
    page:2,
    title:'正则化',
    tags:['作业'],
    pptBullets:['L2 惩罚项'],
    teacherNote:'作业要求比较不同正则系数的影响',
    timestampSec:760
   }
  ],
  notesByStyle:{
   detailed:'## 详细笔记\n\n- [PPT P.1] 残差平方和 [02:00]',
   exam:'## 考点\n\n- 推导正规方程',
   outline:'- 最小二乘\n  - 正则化'
  },
  extractedAssignments:[
   {
    title:'第二周作业',
    description:'提交一页 PDF，或手写扫描件亦可',
    dueDate:'2026-03-15',
    dueTime:'23:59',
    dueText:'下周五 23:59 前',
    submitMethod:'课程平台',
    sourceRef:'[第2讲 01:12:30]',
    evidence:'下周五 23:59 前提交一页 PDF',
    confidence:'high'
   }
  ],
  ruleAlerts:[{category:'submission',summary:'需提交 PDF',evidence:'提交一页 PDF'}],
  warnings:[],
  ...overrides
 };
}

test('formatTimestamp renders minute and hour forms',()=>{
 assert.equal(formatTimestamp(0),'00:00');
 assert.equal(formatTimestamp(59),'00:59');
 assert.equal(formatTimestamp(90),'01:30');
 assert.equal(formatTimestamp(3599),'59:59');
 assert.equal(formatTimestamp(3600),'01:00:00');
 assert.equal(formatTimestamp(4330),'01:12:10');
 assert.equal(formatTimestamp(-5),'00:00');
 assert.equal(formatTimestamp(undefined),'00:00');
});

test('Zhiyun ASR JSON parses trans_content timestamps and parts',()=>{
 const raw=JSON.stringify({
  course:'x',
  trans_content:[
   {bg:'00:00:05',ed:'00:00:12',onebest:'今天我们讲最小二乘法'},
   {BeginSec:12,EndSec:20,onebest:'先看残差平方和的定义'},
   {BeginTime:'00:00:20',EndTime:'00:00:30',onebest:'老师提醒作业周五截止'}
  ]
 });
 const parsed=parseAsr(raw,{fileName:'lecture.json'});
 assert.equal(parsed.status,'ready');
 assert.equal(parsed.format,'json');
 assert.equal(parsed.segments.length,3);
 assert.deepEqual(parsed.segments[0],{startSec:5,endSec:12,text:'今天我们讲最小二乘法'});
 assert.equal(parsed.segments[2].startSec,20);
 assert.equal(parsed.parts.length,1);
 assert.match(parsed.parts[0].location,/^\[00:05-00:30\]$/);
 assert.match(parsed.parts[0].text,/最小二乘法/);
});

test('Zhiyun ASR JSON falls back to all_content and list arrays',()=>{
 const allContent=JSON.stringify({all_content:'[00:00:05] 第一段内容\n00:00:41 第二段内容'});
 const first=parseAsr(allContent,{fileName:'asr.json'});
 assert.equal(first.status,'ready');
 assert.equal(first.segments.length,2);
 assert.equal(first.segments[1].startSec,41);
 assert.equal(first.segments[1].text,'第二段内容');

 const listForm=JSON.stringify({data:{list:[{start:3,end:8,text:'list 形式字幕'}]}});
 const second=parseAsr(listForm,{fileName:'asr.json'});
 assert.equal(second.status,'ready');
 assert.deepEqual(second.segments[0],{startSec:3,endSec:8,text:'list 形式字幕'});

 const empty=parseAsr(JSON.stringify({foo:'bar'}));
 assert.equal(empty.status,'empty');
});

test('SRT and VTT subtitles parse timestamps, tags and cue settings',()=>{
 const srt=[
  '1',
  '00:00:01,000 --> 00:00:04,500',
  '第一句字幕',
  '',
  '2',
  '00:00:05,000 --> 00:00:09,000',
  '<i>第二句</i> 字幕',
  ''
 ].join('\n');
 const parsedSrt=parseAsr(srt,{fileName:'a.srt'});
 assert.equal(parsedSrt.format,'srt');
 assert.deepEqual(parsedSrt.segments[0],{startSec:1,endSec:4.5,text:'第一句字幕'});
 assert.equal(parsedSrt.segments[1].text,'第二句 字幕');

 const vtt=[
  'WEBVTT',
  '',
  'NOTE this is a note',
  '',
  '00:00.000 --> 00:02.500 align:start position:0%',
  'Hello world',
  '',
  '00:03.000 --> 00:05.000',
  '<c.yellow>第二段</c>',
  ''
 ].join('\n');
 const parsedVtt=parseAsr(vtt,{fileName:'a.vtt'});
 assert.equal(parsedVtt.format,'vtt');
 assert.equal(parsedVtt.segments.length,2);
 assert.equal(parsedVtt.segments[0].startSec,0);
 assert.equal(parsedVtt.segments[0].text,'Hello world');
 assert.equal(parsedVtt.segments[1].text,'第二段');
});

test('timestamped TXT and plain Markdown both produce usable parts',()=>{
 const timed=parseAsr('[00:01:02] 时间轴第一句\n00:02:30 时间轴第二句',{fileName:'a.txt'});
 assert.equal(timed.format,'txt-timed');
 assert.equal(timed.segments.length,2);
 assert.equal(timed.segments[1].startSec,150);

 const plain=parseAsr('# 课前预习\n\n第一段说明。\n\n第二段说明。',{fileName:'notes.md'});
 assert.equal(plain.format,'text');
 assert.equal(plain.segments.length,0);
 assert.ok(plain.parts.length>=1);
 assert.match(plain.parts[0].text,/第一段说明/);
 assert.match(plain.warnings[0],/时间轴/);

 const empty=parseAsr('   ');
 assert.equal(empty.status,'empty');
});

test('parser registry seeds the six defaults with stable priorities',t=>{
 const db=createDb(t);
 const store=createParserStore(db);
 const parsers=store.listParsers();
 assert.equal(parsers.length,6);
 assert.deepEqual(parsers.map(parser=>parser.id),[
  'builtin-asr','builtin-office','builtin-pdf','builtin-ocr','builtin-vision','custom-webhook'
 ]);
 assert.equal(parsers[0].type,'asr');
 assert.deepEqual(parsers[0].extensions,['.json','.srt','.vtt','.txt','.md']);
 assert.equal(parsers[0].priority,10);
 assert.equal(parsers[4].enabled,false);
 assert.equal(parsers[5].enabled,false);
 assert.equal(parsers[5].type,'http-webhook');
 assert.deepEqual(parsers[5].config,{url:'',authHeader:''});
});

test('parser matching respects extension, enabled flag and priority order',t=>{
 const db=createDb(t);
 const store=createParserStore(db);
 assert.deepEqual(store.matchParsers('lecture.TXT').map(parser=>parser.id),['builtin-asr']);
 assert.deepEqual(store.matchParsers('scan.PDF').map(parser=>parser.id),['builtin-pdf','builtin-ocr']);
 assert.deepEqual(store.matchParsers('photo.png').map(parser=>parser.id),['builtin-ocr']);
 assert.deepEqual(store.matchParsers('archive.zip'),[]);
 assert.deepEqual(store.matchParsers('noext'),[]);

 store.upsertParser({id:'builtin-vision',type:'llm-vision',name:'视觉模型识图',extensions:['.png','.jpg'],priority:50,enabled:true});
 assert.deepEqual(store.matchParsers('photo.png').map(parser=>parser.id),['builtin-ocr','builtin-vision']);

 const custom=store.upsertParser({
  type:'http-webhook',
  name:'即时解析',
  extensions:['md','.txt'],
  priority:5,
  enabled:true,
  config:{url:'http://127.0.0.1:1/parse'}
 });
 assert.equal(custom.id.startsWith('parser_'),true);
 assert.deepEqual(store.matchParsers('notes.md').map(parser=>parser.id),[custom.id,'builtin-asr']);
 assert.deepEqual(store.matchParsers('notes.txt').map(parser=>parser.id),[custom.id,'builtin-asr']);
});

test('parser registry validates, redacts webhook secrets and protects builtins',t=>{
 const db=createDb(t);
 const store=createParserStore(db);
 assert.throws(()=>store.upsertParser({type:'nope',name:'x',extensions:['.txt']}),error=>error.status===400);
 assert.throws(()=>store.upsertParser({type:'asr',name:'',extensions:['.txt']}),error=>error.status===400);
 assert.throws(()=>store.upsertParser({type:'asr',name:'x',extensions:[]}),error=>error.status===400);
 assert.throws(()=>store.upsertParser({id:'builtin-new',type:'asr',name:'x',extensions:['.txt']}),error=>error.status===400);
 assert.throws(()=>store.deleteParser('builtin-asr'),error=>error.status===400);
 assert.throws(()=>store.deleteParser('missing-parser'),error=>error.status===404);

 store.upsertParser({id:'custom-webhook',type:'http-webhook',name:'自定义解析 Webhook',extensions:['.pdf'],priority:60,enabled:true,config:{url:'https://example.com/parse',authHeader:'Bearer secret-token'}});
 const redacted=store.getParser('custom-webhook');
 assert.equal(redacted.config.authHeader,'');
 assert.equal(redacted.hasAuthHeader,true);
 assert.match(redacted.config.authHeaderPreview,/^Bearer/);
 const raw=store.getParser('custom-webhook',{redact:false});
 assert.equal(raw.config.authHeader,'Bearer secret-token');

 assert.deepEqual(store.deleteParser('custom-webhook'),{deleted:'custom-webhook'});
 assert.equal(store.getParser('custom-webhook'),null);
});

test('extractFile routes a text transcript through the ASR parser',async(t)=>{
 const dir=createTempDir(t);
 const file=path.join(dir,'lecture.txt');
 writeFileSync(file,'[00:00:10] 第一段\n[00:01:00] 第二段\n');
 const db=createDb(t);
 const store=createParserStore(db);
 const result=await extractFile(file,'lecture.txt',{parserStore:store});
 assert.equal(result.status,'ready');
 assert.equal(result.parserId,'builtin-asr');
 assert.equal(result.format,'txt-timed');
 assert.equal(result.segments.length,2);
 assert.match(result.parts[0].text,/第一段/);
 assert.deepEqual(result.tried,['builtin-asr']);
});

test('extractFile reports unsupported and missing files without throwing',async(t)=>{
 const dir=createTempDir(t);
 const db=createDb(t);
 const store=createParserStore(db);
 const file=path.join(dir,'blob.zzz');
 writeFileSync(file,'x');
 const unsupported=await extractFile(file,'blob.zzz',{parserStore:store});
 assert.equal(unsupported.status,'unsupported');
 assert.equal(unsupported.parts.length,0);
 assert.ok(unsupported.failures.length>=1);

 await assert.rejects(()=>extractFile(path.join(dir,'missing.txt'),'missing.txt',{parserStore:store}),error=>error.status===404);
 assert.equal(guessMime('a.PDF'),'application/pdf');
 assert.equal(guessMime('a.unknown'),'application/octet-stream');
});

test('extract.py reads PPTX slide text and speaker notes',{skip:!HAS_PYTHON?'python3 不可用':false},async(t)=>{
 const dir=createTempDir(t);
 const file=writePptxFixture(dir);
 const db=createDb(t);
 const store=createParserStore(db);
 const result=await extractFile(file,'deck.pptx',{parserStore:store,llmStore:null});
 assert.equal(result.status,'ready',JSON.stringify(result.failures));
 assert.equal(result.parserId,'builtin-office');
 assert.equal(result.format,'pptx');
 const locations=result.parts.map(part=>part.location);
 assert.ok(locations.includes('PPT P.1'),locations.join(','));
 assert.ok(locations.includes('PPT P.1 备注'),locations.join(','));
 assert.ok(locations.includes('PPT P.2'),locations.join(','));
 const slideOne=result.parts.find(part=>part.location==='PPT P.1');
 assert.match(slideOne.text,/Regression Basics/);
 assert.match(slideOne.text,/Least squares objective/);
 const notes=result.parts.find(part=>part.location==='PPT P.1 备注');
 assert.match(notes.text,/lab report is due next Friday/);
 assert.ok(!/^\d+$/m.test(notes.text));
 const second=result.parts.find(part=>part.location==='PPT P.2');
 assert.match(second.text,/Regularization/);
});

test('extractFile posts unknown formats to an enabled webhook parser',async(t)=>{
 const requests=[];
 const server=http.createServer((request,response)=>{
  const chunks=[];
  request.on('data',chunk=>chunks.push(chunk));
  request.on('end',()=>{
   requests.push({
    url:request.url,
    headers:request.headers,
    body:JSON.parse(Buffer.concat(chunks).toString('utf8'))
   });
   response.writeHead(200,{'content-type':'application/json'});
   response.end(JSON.stringify({parts:[{location:'远端解析',text:'webhook 返回的正文'}]}));
  });
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>server.close());
 const port=server.address().port;

 const dir=createTempDir(t);
 const file=path.join(dir,'slides.pptx');
 writeFileSync(file,'fake-bytes');
 const db=createDb(t);
 const store=createParserStore(db);
 store.upsertParser({
  id:'custom-webhook',
  type:'http-webhook',
  name:'自定义解析 Webhook',
  extensions:['.pptx'],
  priority:1,
  enabled:true,
  config:{url:`http://127.0.0.1:${port}/parse`,authHeader:'Bearer hook-token'}
 });

 const result=await extractFile(file,'slides.pptx',{parserStore:store});
 assert.equal(result.status,'ready');
 assert.equal(result.parserId,'custom-webhook');
 assert.equal(result.format,'http-webhook');
 assert.match(result.parts[0].text,/webhook 返回的正文/);
 assert.equal(requests.length,1);
 assert.equal(requests[0].url,'/parse');
 assert.equal(requests[0].headers.authorization,'Bearer hook-token');
 assert.equal(requests[0].body.fileName,'slides.pptx');
 assert.equal(requests[0].body.mimeType,'application/vnd.openxmlformats-officedocument.presentationml.presentation');
 assert.equal(Buffer.from(requests[0].body.contentBase64,'base64').toString('utf8'),'fake-bytes');
});

test('extractFile falls back to a vision model when local OCR is unavailable',async(t)=>{
 const dir=createTempDir(t);
 const png=path.join(dir,'scan.png');
 writeFileSync(png,Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]));
 const db=createDb(t);
 const store=createParserStore(db);
 // Only the vision parser matches .png here, so the assertion is deterministic.
 store.upsertParser({id:'builtin-ocr',type:'python-ocr',name:'本地 OCR 识别',extensions:['.tiff'],priority:40,enabled:true});
 store.upsertParser({id:'builtin-vision',type:'llm-vision',name:'视觉模型识图',extensions:['.png'],priority:50,enabled:true});

 const llmStore=createLlmStore(db,{env:{}});
 const model=llmStore.upsertModel({name:'Vision',protocol:'anthropic',baseUrl:'https://api.anthropic.com',model:'claude-vision',apiKey:'sk-vis',supportsVision:true});
 llmStore.setBindings({vision:model.id});

 const {fetchImpl,calls}=captureFetch(()=>jsonResponse({content:[{type:'text',text:'图片中的公式：y=ax+b'}],stop_reason:'end_turn'}));
 const result=await extractFile(png,'scan.png',{parserStore:store,llmStore,fetchImpl});
 assert.equal(result.status,'ready');
 assert.equal(result.parserId,'builtin-vision');
 assert.equal(result.format,'llm-vision');
 assert.equal(result.parts[0].text,'图片中的公式：y=ax+b');
 assert.equal(calls.length,1);
 const content=calls[0].body.messages[0].content;
 assert.equal(content[0].type,'text');
 assert.equal(content[1].type,'image');
 assert.equal(content[1].source.type,'base64');
 assert.equal(content[1].source.media_type,'image/png');
});

test('alignment context keeps long transcripts instead of truncating to 900 chars',()=>{
 const longSpeech=`ASR-START-${'甲'.repeat(2600)}-ASR-END`;
 const slides=[
  {page:1,title:'第一页',createdSec:0,endSec:60,asrExcerpt:longSpeech,pptBullets:['要点一']},
  {page:2,title:'第二页',createdSec:60,endSec:120,asrExcerpt:'第二页讲稿',pptBullets:['要点二']},
  {page:3,title:'第三页',createdSec:120,endSec:180,asrExcerpt:'第三页讲稿'}
 ];
 const materials=[{name:'lecture.pdf',parts:[{location:'PDF P.1',text:'MATERIAL-TEXT 补充材料'}]}];
 const context=buildAlignmentContext({slides,asrSegments:[],materials});
 assert.match(context.text,/ASR-END/);
 assert.ok(context.text.length>2600);
 assert.match(context.text,/MATERIAL-TEXT/);
 assert.equal(context.stats.slideCount,3);
 assert.equal(context.stats.materialPartCount,1);
 assert.equal(context.warnings.length,0);

 const many=Array.from({length:12},(_,index)=>({
  page:index+1,
  createdSec:index*300,
  endSec:(index+1)*300,
  asrExcerpt:`${index}-${'乙'.repeat(12000)}`
 }));
 const bounded=buildAlignmentContext({slides:many,budget:CONTEXT_BUDGET});
 assert.ok(bounded.text.length<=CONTEXT_BUDGET+2000,`context too large: ${bounded.text.length}`);
 assert.ok(bounded.warnings.some(warning=>/预算/.test(warning)));

 const localUpload=buildAlignmentContext({
  slides:[
   {page:1,title:'导论',pptBullets:['课程目标']},
   {page:2,title:'方法',pptBullets:['步骤']}
  ],
  asrSegments:[
   {startSec:0,endSec:30,text:'本地导入的讲稿第一段'},
   {startSec:30,endSec:60,text:'本地导入的讲稿第二段'}
  ]
 });
 assert.match(localUpload.text,/完整字幕时间轴/);
 assert.match(localUpload.text,/本地导入的讲稿第二段/);

 const transcriptOnly=buildAlignmentContext({
  slides:[],
  asrSegments:[{startSec:0,endSec:5,text:'纯字幕第一段'},{startSec:5,endSec:9,text:'纯字幕第二段'}],
  budget:CONTEXT_BUDGET
 });
 assert.match(transcriptOnly.text,/完整字幕时间轴/);
 assert.match(transcriptOnly.text,/\[00:05\] 纯字幕第二段/);
 assert.equal(transcriptOnly.stats.segmentCount,2);
});

test('generateAlignedLessonNotes calls an OpenAI model with full slide context',async()=>{
 const longSpeech=`ASR-START-${'甲'.repeat(2600)}-ASR-END`;
 const analysisInput=buildAnalysisInput();
 const {fetchImpl,calls}=captureFetch(()=>jsonResponse({choices:[{message:{content:JSON.stringify(analysisInput)},finish_reason:'stop'}],usage:{prompt_tokens:100,completion_tokens:200,total_tokens:300}}));

 const provider={protocol:'openai',baseUrl:'https://api.deepseek.com',apiKey:'sk-ds',model:'deepseek-flash',maxTokens:4096,timeoutMs:5000};
 const analysis=await generateAlignedLessonNotes({
  course:{name:'统计学'},
  lesson:{title:'第二讲 回归',date:'2026-03-08'},
  slides:[
   {page:1,title:'最小二乘',createdSec:120,endSec:300,asrExcerpt:longSpeech,pptBullets:['残差平方和']},
   {page:2,title:'正则化',createdSec:760,endSec:900,asrExcerpt:'正则化讲稿'}
  ],
  asrSegments:[],
  materials:[{name:'handout.pdf',parts:[{location:'PDF P.2',text:'MATERIAL-EVIDENCE 公式列表'}]}],
  style:'exam',
  llmModel:provider,
  fetchImpl
 });

 assert.equal(calls.length,1);
 assert.equal(calls[0].body.response_format.type,'json_object');
 assert.deepEqual(calls[0].body.thinking,{type:'disabled'});
 assert.equal(calls[0].body.max_tokens,6000);
 assert.equal(calls[0].body.stream,false);
 const prompt=calls[0].body.messages.map(message=>String(message.content)).join('\n');
 assert.match(prompt,/统计学/);
 assert.match(prompt,/第二讲 回归/);
 assert.match(prompt,/ASR-END/);
 assert.match(prompt,/MATERIAL-EVIDENCE/);
 assert.match(prompt,/\[PPT P\.N\]/);
 assert.match(prompt,/Slide p\.1 @ 02:00/);

 assert.equal(analysis.summary,analysisInput.summary);
 assert.equal(analysis.slideNotes.length,2);
 assert.deepEqual(analysis.slideNotes[0].tags,['重点','考点']);
 assert.match(analysis.slideNotes[0].teacherNote,/矩阵形式/);
 assert.equal(analysis.slideNotes[1].timestampSec,760);
 assert.equal(analysis.extractedAssignments.length,1);
 assert.equal(analysis.extractedAssignments[0].dueDate,'2026-03-15');
 assert.equal(analysis.extractedAssignments[0].dueTime,'23:59');
 assert.equal(analysis.extractedAssignments[0].confidence,'high');
 assert.equal(analysis.ruleAlerts[0].category,'submission');
 assert.equal(analysis.notesByStyle.exam.length>0,true);
 assert.equal(analysis.meta.modelUsed,'deepseek-flash');
 assert.deepEqual(analysis.meta.usage,{inputTokens:100,outputTokens:200,totalTokens:300});
});

test('generateAlignedLessonNotes parses Anthropic JSON wrapped in markdown fences',async()=>{
 const analysisInput=buildAnalysisInput();
 const fenced=`Sure, here are the notes:\n\n\`\`\`json\n${JSON.stringify(analysisInput)}\n\`\`\``;
 const {fetchImpl,calls}=captureFetch(()=>jsonResponse({
  content:[{type:'text',text:fenced}],
  stop_reason:'end_turn',
  usage:{input_tokens:10,output_tokens:20}
 }));

 const provider={protocol:'anthropic',baseUrl:'https://api.anthropic.com',apiKey:'sk-ant',model:'claude-3-5-sonnet-latest',maxTokens:4096,timeoutMs:5000};
 const analysis=await generateAlignedLessonNotes({
  course:{name:'Linear Algebra'},
  lesson:{title:'Eigenvalues'},
  slides:[{page:1,title:'Eigenvalues',createdSec:0,endSec:60,asrExcerpt:'eigenvalue definition'}],
  llmModel:provider,
  fetchImpl
 });

 assert.equal(calls[0].body.max_tokens,6000);
 assert.equal(calls[0].body.response_format,undefined);
 assert.equal(typeof calls[0].body.system,'string');
 assert.match(calls[0].body.system,/slide/i);
 assert.equal(calls[0].init.headers['x-api-key'],'sk-ant');
 assert.equal(analysis.summary,analysisInput.summary);
 assert.equal(analysis.slideNotes.length,2);
 assert.equal(analysis.notesByStyle.outline.includes('最小二乘'),true);
 assert.equal(analysis.meta.degraded,false);
});

test('generateAlignedLessonNotes degrades gracefully on non-JSON replies',async()=>{
 const {fetchImpl}=captureFetch(()=>jsonResponse({choices:[{message:{content:'抱歉，我无法按要求输出 JSON。'},finish_reason:'stop'}]}));
 const analysis=await generateAlignedLessonNotes({
  course:{name:'通用课程'},
  lesson:{title:'第一讲'},
  slides:[{page:1,title:'导论',createdSec:0,endSec:30,asrExcerpt:'课程介绍',pptBullets:['课程目标']}],
  llmModel:{protocol:'openai',baseUrl:'https://api.openai.com/v1',apiKey:'k',model:'gpt-4o-mini',maxTokens:4096},
  fetchImpl
 });
 assert.equal(analysis.meta.degraded,true);
 assert.ok(analysis.warnings.some(warning=>/合法 JSON/.test(warning)));
 assert.match(analysis.notesByStyle.detailed,/抱歉/);
 assert.equal(analysis.slideNotes.length,1);
 assert.equal(analysis.slideNotes[0].pptBullets[0],'课程目标');
 assert.equal(analysis.extractedAssignments.length,0);
 assert.equal(analysis.ruleAlerts.length,0);
});

test('generateAlignedLessonNotes rejects missing models and empty material',async()=>{
 await assert.rejects(
  ()=>generateAlignedLessonNotes({course:{},lesson:{},slides:[{page:1,asrExcerpt:'x'}],llmModel:null}),
  error=>error.status===400
 );
 await assert.rejects(
  ()=>generateAlignedLessonNotes({
   course:{name:'c'},
   lesson:{title:'l'},
   slides:[],
   asrSegments:[],
   materials:[],
   llmModel:{protocol:'openai',baseUrl:'https://api.openai.com/v1',apiKey:'k',model:'m',maxTokens:4096}
  }),
  error=>error.status===400
 );
});

test('persistAlignedLessonResult writes notes, enriches slides and dedupes assignments',t=>{
 const db=createDb(t);
 const now=new Date().toISOString();
 db.prepare('INSERT INTO courses(id,name,updated_at) VALUES(?,?,?)').run('course-1','统计学',now);
 db.prepare('INSERT INTO lessons(id,course_id,index_num,title,slides_json,updated_at) VALUES(?,?,?,?,?,?)').run(
  'lesson-1','course-1',2,'第二讲 回归',
  JSON.stringify([{page:1,title:'',imgUrl:'https://img/1.png',createdSec:120,endSec:300,tags:[],pptBullets:[],teacherNote:'',asrExcerpt:'x'}]),
  now
 );

 const analysis=buildAnalysisInput();
 const first=persistAlignedLessonResult(db,'lesson-1','course-1',analysis,{modelUsed:'deepseek-flash'});
 assert.equal(first.lessonId,'lesson-1');
 assert.equal(first.courseId,'course-1');
 assert.equal(first.assignmentsInserted,1);
 assert.equal(first.assignmentsUpdated,0);
 assert.equal(first.slideCount,2);

 const lesson=db.prepare('SELECT * FROM lessons WHERE id=?').get('lesson-1');
 assert.equal(lesson.note_status,'ready');
 assert.equal(lesson.summary,analysis.summary);
 const notes=JSON.parse(lesson.notes_json);
 assert.equal(notes.modelUsed,'deepseek-flash');
 assert.equal(notes.detailed,analysis.notesByStyle.detailed);
 assert.equal(notes.exam,analysis.notesByStyle.exam);
 assert.equal(notes.ruleAlerts[0].category,'submission');
 const slides=JSON.parse(lesson.slides_json);
 assert.equal(slides.length,2);
 assert.equal(slides[0].imgUrl,'https://img/1.png');
 assert.equal(slides[0].title,'最小二乘');
 assert.deepEqual(slides[0].tags,['重点','考点']);
 assert.equal(slides[0].pptBullets[0],'残差平方和最小化');
 assert.match(slides[0].teacherNote,/矩阵形式/);
 assert.equal(slides[1].page,2);

 const assignment=db.prepare('SELECT * FROM assignments WHERE lesson_id=?').get('lesson-1');
 assert.equal(assignment.source,'asr');
 assert.equal(assignment.title,'第二周作业');
 assert.equal(assignment.due_date,'2026-03-15');
 assert.equal(assignment.due_time,'23:59');
 assert.equal(assignment.due_text,'下周五 23:59 前');
 assert.equal(assignment.submit_method,'课程平台');
 assert.equal(assignment.source_ref,'[第2讲 01:12:30]');
 assert.equal(assignment.completed,0);

 db.prepare('UPDATE assignments SET completed=1 WHERE id=?').run(assignment.id);
 const rerun=persistAlignedLessonResult(db,'lesson-1','course-1',buildAnalysisInput({
  extractedAssignments:[{
   ...analysis.extractedAssignments[0],
   description:'提交一页 PDF（或手写扫描件）',
   dueText:'下周五 23:59 前（已更新）'
  }]
 }),{modelUsed:'deepseek-flash'});
 assert.equal(rerun.assignmentsInserted,0);
 assert.equal(rerun.assignmentsUpdated,1);
 const rows=db.prepare('SELECT * FROM assignments WHERE lesson_id=?').all('lesson-1');
 assert.equal(rows.length,1);
 assert.equal(rows[0].completed,1);
 assert.match(rows[0].description,/手写扫描件/);
 assert.match(rows[0].due_text,/已更新/);

 assert.throws(()=>persistAlignedLessonResult(db,'missing','course-1',analysis),error=>error.status===404);
});
