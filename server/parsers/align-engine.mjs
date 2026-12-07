import {randomUUID} from 'node:crypto';

import {chatCompletion} from '../llm/client.mjs';

/**
 * PPT x ASR slide-aligned note engine.
 *
 * Two input shapes are supported through the same pipeline:
 *  1. Cloud classroom replay: slides with page/createdSec/endSec/asrExcerpt.
 *  2. Local uploads: a PPTX/PDF/DOCX plus an ASR transcript (already parsed
 *     into `parts` by the parser registry).
 *
 * The generated JSON is normalized defensively: a slightly malformed model
 * reply degrades into warnings instead of crashing the request.
 */

export const CONTEXT_BUDGET=60000;

const SYSTEM_PROMPT=[
 'You are a lecture-note alignment engine inside a local-first academic study workspace.',
 '',
 'Inputs: (a) slide records in page order, (b) speech transcript segments whose timestamps correspond to those slides, and (c) parsed course material excerpts.',
 '',
 'Hard requirements:',
 '- Use only the supplied evidence. Never invent deadlines, formulas, names, page numbers, quotations or grading rules.',
 '- Preserve the lecturer\'s qualifiers exactly: optional vs required, either/or, recommended, bonus, exception, "at least", "no later than".',
 '- Keep slide text separate from teacher speech. teacherNote must state what the lecturer added, emphasized, corrected, or warned about beyond the slide bullets.',
 '- Cite slide evidence as [PPT P.N] and spoken evidence as [mm:ss] or [hh:mm:ss].',
 '- Preserve uncertainty. Unclear ASR wording, missing dates and contradictory statements belong in warnings; never guess a number or a date.',
 '- Assignments are often announced verbally. Extract only explicit requirements, copy the deadline wording verbatim into dueText, and quote the supporting sentence in evidence.',
 '- Return exactly one JSON object. No markdown fences, no prose outside the JSON.'
].join('\n');

const SCHEMA_HINT=[
 '{',
 '"summary": "2-3 sentence overview of what this lecture actually covered",',
 '"keyTakeaways": ["takeaway with [PPT P.3] or [mm:ss] citation"],',
 '"slideNotes": [{"page": 1, "title": "concise slide title", "tags": ["重点","考点","作业"], "pptBullets": ["key point printed on the slide"], "teacherNote": "what the lecturer explained beyond the slide text", "timestampSec": 120}],',
 '"notesByStyle": {"detailed": "full markdown notes with [PPT P.X] and [mm:ss] citations", "exam": "exam-focused review sheet with key formulas, concepts and pitfalls", "outline": "ultra-concise hierarchical outline"},',
 '"extractedAssignments": [{"title": "assignment title", "description": "faithful requirement preserving optional/or/must qualifiers", "dueDate": "YYYY-MM-DD or empty", "dueTime": "HH:MM or empty", "dueText": "original deadline wording", "submitMethod": "submission channel", "sourceRef": "[第X讲 01:12:30] or [PPT P.24]", "evidence": "exact quote from slide or transcript", "confidence": "high|medium|low"}],',
 '"ruleAlerts": [{"category": "attendance|assessment|submission|schedule|other", "summary": "rule actually stated", "evidence": "quote"}],',
 '"warnings": ["honest note about unclear ASR, missing dates or missing material"]',
 '}'
].join('\n');

function httpError(message,status=400){
 return Object.assign(new Error(message),{status});
}

export function formatTimestamp(sec){
 const total=Math.max(0,Math.round(Number(sec)||0));
 const hours=Math.floor(total/3600);
 const minutes=Math.floor((total%3600)/60);
 const seconds=total%60;
 const pad=value=>String(value).padStart(2,'0');
 return hours>0?`${pad(hours)}:${pad(minutes)}:${pad(seconds)}`:`${pad(minutes)}:${pad(seconds)}`;
}

function text(value){
 return value===null||value===undefined?'':String(value).trim();
}

function clip(value,limit){
 const body=String(value??'').replace(/\r\n?/g,'\n').trim();
 const max=Math.max(1,Math.floor(Number(limit)||1));
 if(body.length<=max)return body;
 const head=Math.max(1,Math.floor(max*0.72));
 const tail=Math.max(1,max-head-1);
 return `${body.slice(0,head)}…${body.slice(-tail)}`;
}

function normalizeSlides(slides){
 return (Array.isArray(slides)?slides:[]).map((slide,index)=>{
  const page=Number(slide?.page)>0?Math.round(Number(slide.page)):index+1;
  const createdSec=Number(slide?.createdSec);
  const endSec=Number(slide?.endSec);
  const bullets=Array.isArray(slide?.pptBullets)
   ?slide.pptBullets.map(text).filter(Boolean)
   :(text(slide?.pptBullets)?[text(slide.pptBullets)]:[]);
  return {
   ...slide,
   page,
   title:text(slide?.title),
   createdSec:Number.isFinite(createdSec)&&createdSec>=0?createdSec:0,
   endSec:Number.isFinite(endSec)&&endSec>0?endSec:0,
   asrExcerpt:text(slide?.asrExcerpt),
   pptBullets:bullets,
   ocrText:text(slide?.ocrText||slide?.text||'')
  };
 });

}

function normalizeTranscript(segments){
 const output=[];
 for(const segment of Array.isArray(segments)?segments:[]){
  if(!segment)continue;
  const body=text(segment.text);
  if(!body)continue;
  const startSec=Math.max(0,Number(segment.startSec)||0);
  const endSec=Math.max(startSec,Number(segment.endSec)||startSec);
  output.push({startSec,endSec,text:body});
 }
 output.sort((a,b)=>a.startSec-b.startSec);
 return output;
}

function segmentsInWindow(segments,startSec,endSec){
 if(!endSec||endSec<=startSec)return [];
 return segments.filter(segment=>segment.startSec>=startSec&&segment.startSec<endSec);
}

function buildSlideSection(slides,segments,budget){
 const perSlide=Math.max(320,Math.floor(budget/Math.max(1,slides.length)));
 const lines=[];
 let truncated=false;
 let used=0;
 for(const slide of slides){
  let speech=slide.asrExcerpt;
  if(!speech&&slide.createdSec>0&&slide.endSec>slide.createdSec){
   speech=segmentsInWindow(segments,slide.createdSec,slide.endSec)
    .map(segment=>`[${formatTimestamp(segment.startSec)}] ${segment.text}`)
    .join('\n');
  }
  const speechClip=clip(speech,perSlide);
  if(speechClip.length<speech.length)truncated=true;
  const pptSource=slide.pptBullets.length?slide.pptBullets.join('\n'):slide.ocrText;
  const pptClip=clip(pptSource,Math.max(220,Math.floor(perSlide/2)));
  const heading=`### Slide p.${slide.page}${slide.createdSec>0?` @ ${formatTimestamp(slide.createdSec)}`:''}${slide.title?` — ${slide.title}`:''}`;
  const block=[
   heading,
   pptClip?`PPT: ${pptClip}`:'PPT: （无文字层）',
   `SPEECH: ${speechClip||'（该页无可用字幕）'}`
  ].join('\n');
  if(used+block.length>budget&&lines.length){
   truncated=true;
   break;
  }
  lines.push(block);
  used+=block.length;
 }
 return {text:lines.join('\n\n'),truncated};
}

function buildTranscriptSection(segments,budget){
 const lines=[];
 let used=0;
 let truncated=false;
 for(const segment of segments){
  const line=`[${formatTimestamp(segment.startSec)}] ${segment.text}`;
  if(used+line.length>budget){
   truncated=true;
   break;
  }
  lines.push(line);
  used+=line.length;
 }
 return {text:lines.join('\n'),truncated};
}

function flattenMaterials(materials){
 const entries=[];
 for(const material of Array.isArray(materials)?materials:[]){
  if(!material||typeof material!=='object')continue;
  const name=text(material.name||material.fileName||material.path)||`材料 ${entries.length+1}`;
  const parts=Array.isArray(material.parts)
   ?material.parts
   :(text(material.text)?[{location:'正文',text:material.text}]:[]);
  for(const part of parts){
   const body=text(part?.text);
   if(!body)continue;
   entries.push({name,location:text(part?.location),text:body});
  }
 }
 return entries;
}

function buildMaterialSection(entries,budget){
 if(!entries.length||budget<200)return {text:'',truncated:false};
 const perPart=Math.max(400,Math.floor(budget/Math.max(1,entries.length)));
 const blocks=[];
 let used=0;
 let truncated=false;
 for(const entry of entries){
  const header=`### ${entry.name}${entry.location?` · ${entry.location}`:''}`;
  const body=clip(entry.text,perPart);
  if(body.length<entry.text.length)truncated=true;
  const block=`${header}\n${body}`;
  if(used+block.length>budget){
   truncated=true;
   break;
  }
  blocks.push(block);
  used+=block.length;
 }
 return {text:blocks.join('\n\n'),truncated};
}

export function buildAlignmentContext({slides=[],asrSegments=[],materials=[],budget=CONTEXT_BUDGET}={}){
 const normalizedSlides=normalizeSlides(slides);
 const segments=normalizeTranscript(asrSegments);
 const materialEntries=flattenMaterials(materials);
 const warnings=[];
 const sections=[];
 let remaining=Math.max(2000,Number(budget)||CONTEXT_BUDGET);

 if(normalizedSlides.length){
  const slideBudget=Math.floor(remaining*(materialEntries.length?0.64:0.94));
  const section=buildSlideSection(normalizedSlides,segments,slideBudget);
  if(section.text){
   sections.push({title:'幻灯片与对应讲稿',text:section.text});
   remaining-=section.text.length;
  }
  if(section.truncated)warnings.push('部分幻灯片讲稿超出上下文预算，已按比例压缩，请结合原始字幕核对细节');

  // Local uploads often have slide order without per-slide timestamps: keep the
  // whole transcript visible so the model can still quote spoken evidence.
  const slidesHaveSpeech=normalizedSlides.some(slide=>slide.asrExcerpt||(slide.createdSec>0&&slide.endSec>slide.createdSec));
  if(!slidesHaveSpeech&&segments.length){
   const transcript=buildTranscriptSection(segments,Math.max(2000,Math.floor(remaining*0.7)));
   if(transcript.text){
    sections.push({title:'完整字幕时间轴',text:transcript.text});
    remaining-=transcript.text.length;
   }
   if(transcript.truncated)warnings.push('字幕超出上下文预算，尾部内容已截断');
  }
 }else if(segments.length){
  const section=buildTranscriptSection(segments,Math.floor(remaining*(materialEntries.length?0.64:0.94)));
  if(section.text){
   sections.push({title:'完整字幕时间轴',text:section.text});
   remaining-=section.text.length;
  }
  if(section.truncated)warnings.push('字幕超出上下文预算，尾部内容已截断');
 }

 if(materialEntries.length){
  const section=buildMaterialSection(materialEntries,Math.max(2000,remaining-1200));
  if(section.text){
   sections.push({title:'课程材料摘录',text:section.text});
   remaining-=section.text.length;
  }
  if(section.truncated)warnings.push('部分课程材料超出上下文预算，已压缩');
 }

 return {
  text:sections.map(section=>`【${section.title}】\n${section.text}`).join('\n\n'),
  warnings,
  stats:{
   slideCount:normalizedSlides.length,
   segmentCount:segments.length,
   materialPartCount:materialEntries.length,
   chars:Math.max(0,Number(budget)||CONTEXT_BUDGET)-remaining
  }
 };
}

export function extractJsonPayload(content){
 const raw=text(content);
 if(!raw)return null;
 const candidates=[raw];
 const fenced=/```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
 if(fenced&&fenced[1])candidates.push(fenced[1]);
 const first=raw.indexOf('{');
 const last=raw.lastIndexOf('}');
 if(first>=0&&last>first)candidates.push(raw.slice(first,last+1));
 for(const candidate of candidates){
  const body=candidate.trim();
  if(!body)continue;
  try{
   const parsed=JSON.parse(body);
   if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))return parsed;
  }catch{}
 }
 return null;
}

function stringList(value){
 if(typeof value==='string'){
  return value.split(/\r?\n/).map(line=>line.replace(/^[-*•\d.\s]+/,'').trim()).filter(Boolean);
 }
 if(!Array.isArray(value))return [];
 return value
  .map(item=>{
   if(typeof item==='string')return item.trim();
   if(item&&typeof item==='object')return text(item.text||item.summary||item.title);
   return '';
  })
  .filter(Boolean);
}

function normalizeTags(value){
 return stringList(value).map(tag=>tag.replace(/^#/,'').trim()).filter(Boolean).slice(0,8);
}

function normalizeDateValue(value){
 const body=text(value);
 if(!body)return '';
 const iso=/^(\d{4})-(\d{2})-(\d{2})/.exec(body);
 if(iso)return `${iso[1]}-${iso[2]}-${iso[3]}`;
 const cn=/^(\d{4})[年/.](\d{1,2})[月/.](\d{1,2})/.exec(body);
 if(cn)return `${cn[1]}-${String(cn[2]).padStart(2,'0')}-${String(cn[3]).padStart(2,'0')}`;
 return '';
}

function normalizeTimeValue(value){
 const body=text(value);
 if(!body)return '';
 const match=/^(\d{1,2}):(\d{2})/.exec(body);
 if(!match)return '';
 const hour=Number(match[1]);
 const minute=Number(match[2]);
 if(hour>23||minute>59)return '';
 return `${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}`;
}

const ALERT_CATEGORIES=Object.freeze(['attendance','assessment','submission','schedule','other']);
const CONFIDENCE_LEVELS=Object.freeze(['high','medium','low']);

function normalizeAssignments(value){
 const output=[];
 for(const item of Array.isArray(value)?value:[]){
  if(!item||typeof item!=='object')continue;
  const title=text(item.title);
  const description=text(item.description||item.requirement||item.detail);
  if(!title&&!description)continue;
  output.push({
   title:title||description.slice(0,60),
   description:description||title,
   dueDate:normalizeDateValue(item.dueDate||item.due_date),
   dueTime:normalizeTimeValue(item.dueTime||item.due_time),
   dueText:text(item.dueText||item.due_text||item.deadlineText),
   submitMethod:text(item.submitMethod||item.submit_method),
   sourceRef:text(item.sourceRef||item.source_ref),
   evidence:text(item.evidence||item.quote),
   confidence:CONFIDENCE_LEVELS.includes(text(item.confidence).toLowerCase())?text(item.confidence).toLowerCase():'medium'
  });
 }
 return output;
}

function normalizeRuleAlerts(value){
 const output=[];
 for(const item of Array.isArray(value)?value:[]){
  if(!item||typeof item!=='object')continue;
  const summary=text(item.summary||item.text);
  if(!summary)continue;
  const category=ALERT_CATEGORIES.includes(text(item.category).toLowerCase())?text(item.category).toLowerCase():'other';
  output.push({category,summary,evidence:text(item.evidence||item.quote)});
 }
 return output;
}

function normalizeNotesByStyle(rawNotes,{summary,keyTakeaways,slideNotes,rawFallback=''}){
 const notes=rawNotes&&typeof rawNotes==='object'&&!Array.isArray(rawNotes)?rawNotes:{};
 const read=key=>{
  const value=notes[key];
  if(typeof value==='string')return value.trim();
  if(Array.isArray(value))return stringList(value).join('\n');
  if(value&&typeof value==='object')return text(value.markdown||value.text);
  return '';
 };
 const fallbackDetailed=()=>{
  if(rawFallback){
   const parts=[rawFallback];
   if(summary)parts.unshift(`## 课程概要\n\n${summary}`);
   return parts.join('\n\n');
  }
  const lines=[];
  if(summary)lines.push(`## 课程概要\n\n${summary}`);
  if(keyTakeaways.length)lines.push(`## 关键结论\n\n${keyTakeaways.map(item=>`- ${item}`).join('\n')}`);
  if(slideNotes.length){
   lines.push('## 逐页笔记');
   for(const note of slideNotes){
    const bullets=note.pptBullets.length?note.pptBullets.map(bullet=>`- ${bullet}`).join('\n'):'- （该页无文字层）';
    lines.push(`### [PPT P.${note.page}] ${note.title}\n\n${bullets}${note.teacherNote?`\n\n老师强调：${note.teacherNote}`:''}`);
   }
  }
  return lines.join('\n\n');
 };
 const detailed=read('detailed')||fallbackDetailed();
 const exam=read('exam')||[
  summary?`## 考点速览\n\n${summary}`:'',
  keyTakeaways.length?keyTakeaways.map(item=>`- ${item}`).join('\n'):'',
  slideNotes.filter(note=>note.tags.some(tag=>/考点|重点|作业/.test(tag)))
   .map(note=>`- [PPT P.${note.page}] ${note.title}：${note.pptBullets[0]||note.teacherNote||''}`).join('\n')
 ].filter(Boolean).join('\n\n');
 const outline=read('outline')||[
  summary?`- ${summary}`:'',
  ...slideNotes.map(note=>`  - [PPT P.${note.page}] ${note.title}`)
 ].filter(Boolean).join('\n');
 return {detailed,exam,outline};
}

function normalizeAnalysis(raw,{slides,segments,materials,style,modelUsed,contextStats,contextWarnings,rawFallback=''}={}){
 const summary=text(raw?.summary)||text(raw?.overview);
 const keyTakeaways=stringList(raw?.keyTakeaways||raw?.key_takeaways);
 const slideNotes=[];
 const rawNotes=Array.isArray(raw?.slideNotes)?raw.slideNotes:[];
 rawNotes.forEach((item,index)=>{
  if(!item||typeof item!=='object')return;
  const fallbackSlide=slides[index];
  const page=Number(item.page)>0?Math.round(Number(item.page)):(fallbackSlide?.page??index+1);
  const timestamp=Number(item.timestampSec??item.timestamp);
  slideNotes.push({
   page,
   title:text(item.title)||text(fallbackSlide?.title)||`第 ${page} 页`,
   tags:normalizeTags(item.tags),
   pptBullets:stringList(item.pptBullets||item.bullets||item.points),
   teacherNote:text(item.teacherNote||item.note||item.explanation),
   timestampSec:Number.isFinite(timestamp)&&timestamp>=0?Math.round(timestamp):(fallbackSlide?.createdSec||0)
  });
 });
 if(!slideNotes.length&&slides.length){
  for(const slide of slides){
   slideNotes.push({
    page:slide.page,
    title:slide.title||`第 ${slide.page} 页`,
    tags:[],
    pptBullets:slide.pptBullets,
    teacherNote:'',
    timestampSec:slide.createdSec||0
   });
  }
 }
 const notesByStyle=normalizeNotesByStyle(raw?.notesByStyle||raw?.notes,{summary,keyTakeaways,slideNotes,rawFallback});
 const warnings=[
  ...stringList(raw?.warnings),
  ...contextWarnings
 ];
 if(rawFallback)warnings.push('模型输出不是合法 JSON，已降级为纯文本笔记');
 return {
  summary:summary||(keyTakeaways[0]||''),
  keyTakeaways,
  slideNotes,
  notesByStyle,
  extractedAssignments:normalizeAssignments(raw?.extractedAssignments||raw?.assignments),
  ruleAlerts:normalizeRuleAlerts(raw?.ruleAlerts||raw?.rules),
  warnings,
  meta:{
   style:style||'detailed',
   modelUsed:modelUsed||'',
   slideCount:slides.length,
   segmentCount:segments.length,
   materialPartCount:Array.isArray(materials)?materials.length:0,
   contextChars:contextStats?.chars||0,
   generatedAt:new Date().toISOString(),
   degraded:Boolean(rawFallback)
  }
 };
}

function buildUserPrompt({course,lesson,style,context}){
 const courseName=text(course?.name||course?.title)||'未命名课程';
 const lessonTitle=text(lesson?.title)||'未命名课次';
 const lessonDate=text(lesson?.date);
 const styleHint={
  detailed:'详细学习笔记：完整保留推导、定义、例子与老师口头补充。',
  exam:'考试导向：突出考点、公式、易错点与可能的题型。',
  outline:'极简大纲：只保留层级结构与最关键的结论。'
 }[style]||'详细学习笔记：完整保留推导、定义、例子与老师口头补充。';
 return [
  `课程：${courseName}`,
  `课次：${lessonTitle}${lessonDate?`（${lessonDate}）`:''}`,
  `笔记风格：${styleHint}`,
  '',
  '【素材开始】',
  context.text||'（无课件与字幕素材）',
  '【素材结束】',
  '',
  '请输出 JSON，结构如下（字段名必须保持一致，未知字段留空字符串或空数组）：',
  SCHEMA_HINT
 ].join('\n');
}

export async function generateAlignedLessonNotes({
 course,
 lesson,
 slides=[],
 asrSegments=[],
 materials=[],
 style='detailed',
 llmModel,
 fetchImpl=fetch,
 signal
}={}){
 if(!llmModel||typeof llmModel!=='object')throw httpError('缺少用于笔记生成的模型配置',400);
 if(typeof fetchImpl!=='function')throw httpError('缺少 fetch 实现',500);

 const normalizedSlides=normalizeSlides(slides);
 const normalizedSegments=normalizeTranscript(asrSegments);
 const context=buildAlignmentContext({
  slides:normalizedSlides,
  asrSegments:normalizedSegments,
  materials,
  budget:CONTEXT_BUDGET
 });

 if(!context.text){
  throw httpError('缺少可对齐的课件、字幕或材料内容',400);
 }

 const userPrompt=buildUserPrompt({course,lesson,style,context});

 const response=await chatCompletion(llmModel,{
  messages:[{role:'user',content:userPrompt}],
  system:SYSTEM_PROMPT,
  responseFormat:{type:'json_object'},
  disableThinking:true,
  maxTokens:Math.max(Number(llmModel.maxTokens)||4096,6000),
  temperature:llmModel.temperature===null||llmModel.temperature===undefined?0.2:llmModel.temperature,
  fetchImpl,
  signal
 });

 const rawContent=String(response?.content||'');
 const parsed=extractJsonPayload(rawContent);
 if(!parsed){
  return normalizeAnalysis({}, {
   slides:normalizedSlides,
   segments:normalizedSegments,
   materials,
   style,
   modelUsed:llmModel.model||llmModel.name||'',
   contextStats:context.stats,
   contextWarnings:context.warnings,
   rawFallback:rawContent
  });
 }
 const analysis=normalizeAnalysis(parsed,{
  slides:normalizedSlides,
  segments:normalizedSegments,
  materials,
  style,
  modelUsed:llmModel.model||llmModel.name||'',
  contextStats:context.stats,
  contextWarnings:context.warnings
 });
 analysis.meta.usage=response?.usage||null;
 return analysis;
}

function parseJsonColumn(raw,fallback){
 if(raw===undefined||raw===null||raw==='')return fallback;
 try{
  const parsed=JSON.parse(raw);
  return parsed??fallback;
 }catch{
  return fallback;
 }
}

export function persistAlignedLessonResult(db,lessonId,courseId,analysis,{modelUsed=''}={}){
 if(!db||typeof db.prepare!=='function')throw httpError('缺少数据库连接',500);
 const key=text(lessonId);
 if(!key)throw httpError('缺少课次标识',400);
 const lesson=db.prepare('SELECT id,course_id,slides_json FROM lessons WHERE id=?').get(key);
 if(!lesson)throw httpError('课次不存在',404);
 const resolvedCourseId=text(courseId)||text(lesson.course_id);
 if(!resolvedCourseId)throw httpError('缺少课程标识',400);

 const now=new Date().toISOString();
 const slideNotes=Array.isArray(analysis?.slideNotes)?analysis.slideNotes:[];
 const notes=analysis?.notesByStyle&&typeof analysis.notesByStyle==='object'?analysis.notesByStyle:{};
 const notesJson={
  detailed:text(notes.detailed),
  exam:text(notes.exam),
  outline:text(notes.outline),
  keyTakeaways:stringList(analysis?.keyTakeaways),
  ruleAlerts:normalizeRuleAlerts(analysis?.ruleAlerts),
  warnings:stringList(analysis?.warnings),
  modelUsed:text(modelUsed||analysis?.meta?.modelUsed),
  updatedAt:now
 };

 const existingSlides=parseJsonColumn(lesson.slides_json,[]);
 const slides=Array.isArray(existingSlides)?existingSlides.map(slide=>({...slide})):[];
 const byPage=new Map(slideNotes.map(note=>[Number(note.page),note]));
 for(const slide of slides){
  const note=byPage.get(Number(slide?.page));
  if(!note)continue;
  slide.title=text(slide.title)||note.title;
  slide.tags=Array.isArray(note.tags)?note.tags:(Array.isArray(slide.tags)?slide.tags:[]);
  slide.pptBullets=Array.isArray(note.pptBullets)&&note.pptBullets.length?note.pptBullets:(slide.pptBullets||[]);
  slide.teacherNote=note.teacherNote||slide.teacherNote||'';
  if(slide.timestampSec===undefined)slide.timestampSec=note.timestampSec||0;
 }
 for(const note of slideNotes){
  if(slides.some(slide=>Number(slide?.page)===Number(note.page)))continue;
  slides.push({
   page:note.page,
   title:note.title,
   tags:note.tags,
   pptBullets:note.pptBullets,
   teacherNote:note.teacherNote,
   timestampSec:note.timestampSec||0,
   imgUrl:'',
   localPath:'',
   createdSec:note.timestampSec||0,
   endSec:0,
   intervals:[],
   asrExcerpt:''
  });
 }
 slides.sort((a,b)=>Number(a.page)-Number(b.page));

 db.prepare('UPDATE lessons SET summary=?,notes_json=?,slides_json=?,note_status=?,updated_at=? WHERE id=?')
  .run(text(analysis?.summary),JSON.stringify(notesJson),JSON.stringify(slides),'ready',now,key);

 let inserted=0;
 let updated=0;
 const assignments=Array.isArray(analysis?.extractedAssignments)?analysis.extractedAssignments:[];
 for(const assignment of assignments){
  const title=text(assignment?.title);
  if(!title)continue;
  const description=text(assignment?.description)||title;
  const dueDate=normalizeDateValue(assignment?.dueDate);
  const dueTime=normalizeTimeValue(assignment?.dueTime);
  const dueText=text(assignment?.dueText);
  const submitMethod=text(assignment?.submitMethod);
  const sourceRef=text(assignment?.sourceRef);
  const evidence=text(assignment?.evidence);
  const confidence=CONFIDENCE_LEVELS.includes(text(assignment?.confidence))?text(assignment.confidence):'medium';
  const existing=db.prepare('SELECT id FROM assignments WHERE lesson_id=? AND title=?').get(key,title);
  if(existing){
   db.prepare(`UPDATE assignments SET
     course_id=?,
     description=?,
     due_date=?,
     due_time=?,
     due_text=?,
     submit_method=?,
     source='asr',
     source_ref=?,
     evidence=?,
     confidence=?,
     updated_at=?
    WHERE id=?`).run(resolvedCourseId,description,dueDate,dueTime,dueText,submitMethod,sourceRef,evidence,confidence,now,existing.id);
   updated+=1;
   continue;
  }
  db.prepare(`INSERT INTO assignments(
    id,course_id,lesson_id,title,description,due_date,due_time,due_text,submit_method,
    source,source_ref,evidence,confidence,completed,submitted_remote,attachments_json,updated_at
   ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,'[]',?)`).run(
   `asg_${randomUUID().slice(0,12)}`,resolvedCourseId,key,title,description,dueDate,dueTime,dueText,submitMethod,
   'asr',sourceRef,evidence,confidence,now
  );
  inserted+=1;
 }

 return {
  lessonId:key,
  courseId:resolvedCourseId,
  summary:text(analysis?.summary),
  slideCount:slides.length,
  assignmentsInserted:inserted,
  assignmentsUpdated:updated,
  assignments:inserted+updated,
  updatedAt:now
 };
}
