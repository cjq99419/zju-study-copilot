import {randomUUID} from 'node:crypto';

/**
 * Minimal, dependency-free client for the only two LLM wire protocols that
 * this workspace supports.
 *
 * Both protocols are normalized to the exact same return shape:
 *   {content, toolCalls: [{id, name, arguments}], finishReason, usage}
 *
 * - OpenAI:    POST /v1/chat/completions (Authorization: Bearer)
 * - Anthropic: POST /v1/messages (x-api-key + anthropic-version)
 */

const DEFAULT_ENDPOINTS=Object.freeze({
 openai:'https://api.openai.com/v1/chat/completions',
 anthropic:'https://api.anthropic.com/v1/messages'
});

const ANTHROPIC_VERSION='2023-06-01';

function httpError(message,status=502){
 return Object.assign(new Error(message),{status});
}

function protocolOf(provider={}){
 return provider?.protocol==='anthropic'?'anthropic':'openai';
}

function trimBase(value){
 return String(value??'').trim().replace(/\/+$/,'');
}

export function endpointFor(provider={}){
 const protocol=protocolOf(provider);
 const base=trimBase(provider.baseUrl);
 if(!base)return DEFAULT_ENDPOINTS[protocol];
 if(protocol==='openai'){
  if(/\/chat\/completions$/i.test(base))return base;
  if(/\/v1$/i.test(base))return `${base}/chat/completions`;
  return `${base}/v1/chat/completions`;
 }
 if(/\/(?:v1\/)?messages$/i.test(base))return base;
 if(/\/v1$/i.test(base))return `${base}/messages`;
 return `${base}/v1/messages`;
}

function isDeepSeekThinkingModel(provider={}){
 return /(?:deepseek\.com|deepseek-flash)/i.test(`${provider.baseUrl||''} ${provider.model||''}`);
}

function normalizeUsage(usage){
 if(!usage||typeof usage!=='object')return null;
 const input=Number(usage.prompt_tokens??usage.input_tokens??0)||0;
 const output=Number(usage.completion_tokens??usage.output_tokens??0)||0;
 const total=Number(usage.total_tokens??(input+output))||0;
 return {inputTokens:input,outputTokens:output,totalTokens:total};
}

function mapAnthropicStop(stopReason){
 switch(stopReason){
  case 'tool_use':return 'tool_calls';
  case 'max_tokens':return 'length';
  case 'stop_sequence':
  case 'end_turn':return 'stop';
  default:return stopReason?String(stopReason):'stop';
 }
}

function normalizeOpenAiToolCall(tc={}){
 const fn=tc.function||{};
 let args=fn.arguments;
 if(args&&typeof args==='object')args=JSON.stringify(args);
 return {id:String(tc.id||''),name:String(fn.name||''),arguments:typeof args==='string'?args:''};
}

function normalizeOpenAiResponse(data={}){
 const choice=Array.isArray(data?.choices)?data.choices[0]||{}:{};
 const message=choice.message||{};
 let content='';
 if(typeof message.content==='string')content=message.content;
 else if(Array.isArray(message.content))content=message.content.map(part=>typeof part==='string'?part:String(part?.text||'')).join('');
 else if(typeof choice.text==='string')content=choice.text;
 const toolCalls=(Array.isArray(message.tool_calls)?message.tool_calls:[]).map(normalizeOpenAiToolCall);
 return {
  content,
  toolCalls,
  finishReason:choice.finish_reason||(toolCalls.length?'tool_calls':'stop'),
  usage:normalizeUsage(data?.usage)
 };
}

function normalizeAnthropicResponse(data={}){
 let content='';
 const toolCalls=[];
 for(const block of Array.isArray(data?.content)?data.content:[]){
  if(!block||typeof block!=='object')continue;
  if(block.type==='text')content+=String(block.text??'');
  else if(block.type==='tool_use')toolCalls.push({id:String(block.id||''),name:String(block.name||''),arguments:JSON.stringify(block.input??{})});
 }
 return {
  content,
  toolCalls,
  finishReason:mapAnthropicStop(data?.stop_reason)||(toolCalls.length?'tool_calls':'stop'),
  usage:normalizeUsage(data?.usage)
 };
}

function textBlocks(content){
 if(typeof content==='string')return content?[{type:'text',text:content}]:[];
 if(Array.isArray(content)){
  const blocks=[];
  for(const part of content){
   if(typeof part==='string'){
    if(part)blocks.push({type:'text',text:part});
    continue;
   }
   if(!part||typeof part!=='object')continue;
   if(part.type==='text')blocks.push({type:'text',text:String(part.text??'')});
   else if(part.type==='image_url'){
    const url=typeof part.image_url==='string'?part.image_url:String(part.image_url?.url||'');
    const match=/^data:([^;,]+);base64,(.+)$/i.exec(url);
    blocks.push(match
     ?{type:'image',source:{type:'base64',media_type:match[1],data:match[2]}}
     :{type:'image',source:{type:'url',url}});
   }else blocks.push(part);
  }
  return blocks;
 }
 return [];
}

function pushAnthropicTurn(turns,role,blocks){
 if(!blocks.length)return;
 const last=turns[turns.length-1];
 if(last&&last.role===role){
  last.content.push(...blocks);
  return;
 }
 turns.push({role,content:blocks});
}

function buildAnthropicMessages(messages,system){
 const turns=[];
 const systemParts=[];
 if(system)systemParts.push(String(system));
 for(const message of Array.isArray(messages)?messages:[]){
  if(!message||typeof message!=='object')continue;
  const role=String(message.role||'user');
  if(role==='system'){
   if(message.content)systemParts.push(String(message.content));
   continue;
  }
  if(role==='tool'){
   pushAnthropicTurn(turns,'user',[{
    type:'tool_result',
    tool_use_id:String(message.tool_call_id??message.toolCallId??''),
    content:typeof message.content==='string'?message.content:JSON.stringify(message.content??'')
   }]);
   continue;
  }
  if(role==='assistant'){
   const blocks=textBlocks(message.content);
   const calls=Array.isArray(message.toolCalls)?message.toolCalls:(Array.isArray(message.tool_calls)?message.tool_calls:[]);
   for(const call of calls){
    if(!call||typeof call!=='object')continue;
    const name=String(call?.function?.name??call?.name??'').trim();
    const rawArgs=call?.function?.arguments??call?.arguments;
    let input={};
    if(rawArgs&&typeof rawArgs==='object')input=rawArgs;
    else if(typeof rawArgs==='string'&&rawArgs.trim()){
     try{input=JSON.parse(rawArgs)}catch{input={raw:rawArgs}}
    }
    blocks.push({type:'tool_use',id:String(call.id||`toolu_${randomUUID().slice(0,12)}`),name,input});
   }
   pushAnthropicTurn(turns,'assistant',blocks);
   continue;
  }
  pushAnthropicTurn(turns,'user',textBlocks(message.content));
 }
 return {messages:turns,system:systemParts.filter(Boolean).join('\n\n')};
}

function buildOpenAiMessages(messages,system){
 const output=[];
 if(system)output.push({role:'system',content:String(system)});
 for(const message of Array.isArray(messages)?messages:[]){
  if(!message||typeof message!=='object')continue;
  const role=String(message.role||'user');
  if(role==='tool'){
   output.push({
    role:'tool',
    tool_call_id:String(message.tool_call_id??message.toolCallId??''),
    content:typeof message.content==='string'?message.content:JSON.stringify(message.content??'')
   });
   continue;
  }
  const calls=Array.isArray(message.toolCalls)?message.toolCalls:(Array.isArray(message.tool_calls)?message.tool_calls:[]);
  if(role==='assistant'&&calls.length){
   output.push({
    role:'assistant',
    content:typeof message.content==='string'?message.content:(message.content??''),
    tool_calls:calls.map(call=>{
     const name=String(call?.function?.name??call?.name??'');
     const rawArgs=call?.function?.arguments??call?.arguments??{};
     return {
      id:String(call?.id||''),
      type:'function',
      function:{
       name,
       arguments:typeof rawArgs==='string'?rawArgs:JSON.stringify(rawArgs)
      }
     };
    })
   });
   continue;
  }
  output.push({role,content:message.content??''});
 }
 return output;
}

function buildAnthropicTools(tools){
 if(!Array.isArray(tools)||!tools.length)return undefined;
 const mapped=[];
 for(const tool of tools){
  if(!tool||typeof tool!=='object')continue;
  if(tool.type==='function'&&tool.function){
   mapped.push({
    name:String(tool.function.name||''),
    description:String(tool.function.description||''),
    input_schema:tool.function.parameters||{type:'object',properties:{}}
   });
   continue;
  }
  if(tool.name&&tool.input_schema){
   mapped.push({name:String(tool.name),description:String(tool.description||''),input_schema:tool.input_schema});
  }
 }
 return mapped.length?mapped:undefined;
}

function withTimeout(signal,timeoutMs){
 const controller=new AbortController();
 const budget=Math.max(1000,Number(timeoutMs)||90000);
 const timer=setTimeout(()=>{
  try{controller.abort(httpError('模型请求超时',504))}catch{}
 },budget);
 if(typeof timer.unref==='function')timer.unref();
 const onAbort=()=>{
  try{controller.abort(signal.reason||httpError('模型请求已取消',499))}catch{}
 };
 if(signal){
  if(signal.aborted)onAbort();
  else signal.addEventListener('abort',onAbort,{once:true});
 }
 return {
  signal:controller.signal,
  cleanup(){
   clearTimeout(timer);
   if(signal)signal.removeEventListener?.('abort',onAbort);
  }
 };
}

function wrapNetworkError(error){
 if(!error)return httpError('模型请求失败',502);
 if(error.status)return error;
 const name=String(error.name||'');
 if(name==='AbortError'||name==='TimeoutError'||/abort/i.test(String(error.message||''))){
  return httpError('模型请求超时或被取消',504);
 }
 return httpError(`模型请求失败：${error.message||error}`,502);
}

function buildRequest(provider,{messages,system,tools,responseFormat,maxTokens,temperature,disableThinking,stream}){
 const protocol=protocolOf(provider);
 const budget=Math.max(1,Math.round(Number(maxTokens??provider.maxTokens??4096)||4096));
 const temp=temperature??provider.temperature;

 if(protocol==='openai'){
  const body={
   model:provider.model,
   messages:buildOpenAiMessages(messages,system),
   max_tokens:budget,
   stream:Boolean(stream)
  };
  if(Array.isArray(tools)&&tools.length)body.tools=tools;
  if(responseFormat)body.response_format=responseFormat;
  if(temp!==null&&temp!==undefined&&temp!=='')body.temperature=Number(temp);
  if(disableThinking===true&&isDeepSeekThinkingModel(provider))body.thinking={type:'disabled'};
  return {
   protocol,
   url:endpointFor(provider),
   headers:{'Content-Type':'application/json',Authorization:`Bearer ${provider.apiKey||''}`},
   body
  };
 }

 const {messages:anthropicMessages,system:anthropicSystem}=buildAnthropicMessages(messages,system);
 const body={
  model:provider.model,
  max_tokens:budget,
  messages:anthropicMessages,
  stream:Boolean(stream)
 };
 if(anthropicSystem)body.system=anthropicSystem;
 const anthropicTools=buildAnthropicTools(tools);
 if(anthropicTools)body.tools=anthropicTools;
 if(temp!==null&&temp!==undefined&&temp!=='')body.temperature=Number(temp);
 return {
  protocol,
  url:endpointFor(provider),
  headers:{
   'Content-Type':'application/json',
   'anthropic-version':ANTHROPIC_VERSION,
   'x-api-key':provider.apiKey||''
  },
  body
 };
}

async function postJson(provider,request,{signal,fetchImpl,timeoutMs}={}){
 const budget=Number(timeoutMs??provider?.timeoutMs)||90000;
 const timer=withTimeout(signal,budget);
 let response;
 try{
  response=await fetchImpl(request.url,{
   method:'POST',
   headers:request.headers,
   body:JSON.stringify(request.body),
   signal:timer.signal
  });
 }catch(error){
  throw wrapNetworkError(error);
 }finally{
  timer.cleanup();
 }
 if(!response||response.ok!==true){
  let detail='';
  try{detail=await response.text()}catch{}
  const status=Number(response?.status)||502;
  throw httpError(`模型请求失败 (${status})：${String(detail).slice(0,400)}`,status);
 }
 return response;
}

export async function chatCompletion(provider,{messages,system,tools,responseFormat,maxTokens,temperature,disableThinking=false,signal,timeoutMs,fetchImpl=fetch}={}){
 if(!provider||typeof provider!=='object')throw httpError('缺少模型配置',400);
 if(typeof fetchImpl!=='function')throw httpError('缺少 fetch 实现',500);
 const request=buildRequest(provider,{messages,system,tools,responseFormat,maxTokens,temperature,disableThinking,stream:false});
 const response=await postJson(provider,request,{signal,fetchImpl,timeoutMs});
 let raw='';
 try{
  raw=await response.text();
 }catch(error){
  throw wrapNetworkError(error);
 }
 let data=null;
 try{
  data=raw?JSON.parse(raw):{};
 }catch{
  throw httpError(`模型返回非 JSON 响应：${String(raw).slice(0,300)}`,502);
 }
 if(data&&data.error)throw httpError(`模型返回错误：${data.error.message||data.error.type||'未知错误'}`,502);
 return request.protocol==='anthropic'?normalizeAnthropicResponse(data):normalizeOpenAiResponse(data);
}

function parseSseLineChunk(buffer,onLine){
 let index;
 while((index=buffer.indexOf('\n'))>=0){
  let line=buffer.slice(0,index);
  buffer=buffer.slice(index+1);
  if(line.endsWith('\r'))line=line.slice(0,-1);
  onLine(line);
 }
 return buffer;
}

export async function streamChatCompletion(provider,{messages,system,tools,maxTokens,temperature,disableThinking=false,signal,onTextDelta,onToolCallDelta,fetchImpl=fetch}={}){
 if(!provider||typeof provider!=='object')throw httpError('缺少模型配置',400);
 if(typeof fetchImpl!=='function')throw httpError('缺少 fetch 实现',500);

 const request=buildRequest(provider,{messages,system,tools,maxTokens,temperature,disableThinking,stream:true});
 const budget=Number(provider?.timeoutMs)||90000;
 const timer=withTimeout(signal,budget);
 let response;
 try{
  response=await fetchImpl(request.url,{
   method:'POST',
   headers:request.headers,
   body:JSON.stringify(request.body),
   signal:timer.signal
  });
 }catch(error){
  timer.cleanup();
  throw wrapNetworkError(error);
 }
 if(!response||response.ok!==true){
  let detail='';
  try{detail=await response.text()}catch{}
  timer.cleanup();
  const status=Number(response?.status)||502;
  throw httpError(`模型请求失败 (${status})：${String(detail).slice(0,400)}`,status);
 }

 const state={content:'',finishReason:'stop',inputTokens:0,outputTokens:0,sawUsage:false};
 const openAiTools=new Map();
 const anthropicBlocks=new Map();
 let streamError=null;

 const emitText=(delta)=>{
  if(!delta)return;
  state.content+=delta;
  if(typeof onTextDelta==='function')onTextDelta(delta);
 };

 const handleDeltaTool=(index,id,name,argumentsDelta)=>{
  if(typeof onToolCallDelta==='function'){
   onToolCallDelta({index,id:id||'',name:name||'',argumentsDelta:argumentsDelta||''});
  }
 };

 const handleOpenAiChunk=(data)=>{
  if(data==='[DONE]')return;
  let parsed=null;
  try{parsed=JSON.parse(data)}catch{return}
  if(parsed?.error)throw httpError(`模型流式响应错误：${parsed.error.message||'未知错误'}`,502);
  const choice=Array.isArray(parsed?.choices)?parsed.choices[0]:null;
  if(choice){
   const delta=choice.delta||{};
   let textValue='';
   if(typeof delta.content==='string')textValue=delta.content;
   else if(Array.isArray(delta.content))textValue=delta.content.map(part=>typeof part==='string'?part:String(part?.text||'')).join('');
   emitText(textValue);
   if(Array.isArray(delta.tool_calls)){
    for(const call of delta.tool_calls){
     if(!call||typeof call!=='object')continue;
     const index=Number.isInteger(call.index)?call.index:0;
     const acc=openAiTools.get(index)||{id:'',name:'',arguments:''};
     if(call.id)acc.id=String(call.id);
     if(call.function?.name)acc.name=String(call.function.name);
     const argsDelta=typeof call.function?.arguments==='string'?call.function.arguments:'';
     if(argsDelta)acc.arguments+=argsDelta;
     openAiTools.set(index,acc);
     handleDeltaTool(index,acc.id,acc.name,argsDelta);
    }
   }
   if(choice.finish_reason)state.finishReason=String(choice.finish_reason);
  }
  if(parsed?.usage&&typeof parsed.usage==='object'){
   const usage=normalizeUsage(parsed.usage);
   if(usage){
    state.sawUsage=true;
    state.inputTokens=usage.inputTokens;
    state.outputTokens=usage.outputTokens;
   }
  }
 };

 const handleAnthropicEvent=(eventName,data)=>{
  let payload=null;
  try{payload=JSON.parse(data)}catch{return}
  const type=payload?.type||eventName;
  if(type==='error')throw httpError(`模型流式响应错误：${payload?.error?.message||'未知错误'}`,502);
  if(type==='message_start'){
   const usage=payload?.message?.usage;
   if(usage){
    state.sawUsage=true;
    state.inputTokens=Number(usage.input_tokens||0)||0;
   }
   return;
  }
  if(type==='content_block_start'){
   const index=Number.isInteger(payload.index)?payload.index:0;
   const block=payload.content_block||{};
   if(block.type==='tool_use'){
    anthropicBlocks.set(index,{id:String(block.id||''),name:String(block.name||''),arguments:''});
    handleDeltaTool(index,block.id,block.name,'');
   }
   if(block.type==='text'&&block.text)emitText(String(block.text));
   return;
  }
  if(type==='content_block_delta'){
   const index=Number.isInteger(payload.index)?payload.index:0;
   const delta=payload.delta||{};
   if(delta.type==='text_delta'&&delta.text)emitText(String(delta.text));
   else if(delta.type==='input_json_delta'){
    const acc=anthropicBlocks.get(index)||{id:'',name:'',arguments:''};
    const chunk=String(delta.partial_json||'');
    acc.arguments+=chunk;
    anthropicBlocks.set(index,acc);
    handleDeltaTool(index,acc.id,acc.name,chunk);
   }
   return;
  }
  if(type==='message_delta'){
   if(payload?.delta?.stop_reason)state.finishReason=mapAnthropicStop(payload.delta.stop_reason);
   if(payload?.usage){
    state.sawUsage=true;
    state.outputTokens=Number(payload.usage.output_tokens||0)||0;
   }
  }
 };

 const reader=response.body?.getReader?response.body.getReader():null;
 if(!reader){
  timer.cleanup();
  throw httpError('模型未返回可读取的流式响应',502);
 }
 const decoder=new TextDecoder();
 let buffer='';
 let eventName='';
 try{
  while(true){
   const {value,done}=await reader.read();
   if(done)break;
   buffer+=decoder.decode(value,{stream:true});
   buffer=parseSseLineChunk(buffer,line=>{
    if(!line)return;
    if(line.startsWith(':'))return;
    if(line.startsWith('event:')){
     eventName=line.slice(6).trim();
     return;
    }
    if(!line.startsWith('data:'))return;
    const data=line.slice(5).trim();
    if(!data)return;
    try{
     if(request.protocol==='anthropic')handleAnthropicEvent(eventName,data);
     else handleOpenAiChunk(data);
    }catch(error){
     streamError=error;
    }
   });
   if(streamError)break;
  }
  if(!streamError&&buffer.trim()){
   const tail=buffer.trim();
   if(tail.startsWith('data:')){
    const data=tail.slice(5).trim();
    if(data&&data!=='[DONE]'){
     if(request.protocol==='anthropic')handleAnthropicEvent(eventName,data);
     else handleOpenAiChunk(data);
    }
   }
  }
 }catch(error){
  throw wrapNetworkError(error);
 }finally{
  timer.cleanup();
  try{reader.releaseLock()}catch{}
 }
 if(streamError)throw streamError;

 const toolCalls=request.protocol==='anthropic'
  ?[...anthropicBlocks.entries()].sort((a,b)=>a[0]-b[0]).map(([,value])=>({id:value.id,name:value.name,arguments:value.arguments}))
  :[...openAiTools.entries()].sort((a,b)=>a[0]-b[0]).map(([,value])=>({id:value.id,name:value.name,arguments:value.arguments}));

 const usage=state.sawUsage
  ?{inputTokens:state.inputTokens,outputTokens:state.outputTokens,totalTokens:state.inputTokens+state.outputTokens}
  :null;

 return {
  content:state.content,
  toolCalls,
  finishReason:state.finishReason||(toolCalls.length?'tool_calls':'stop'),
  usage
 };
}

export async function testModelConnection(provider,{fetchImpl=fetch}={}){
 const startedAt=Date.now();
 try{
  const result=await chatCompletion(provider,{
   messages:[{role:'user',content:'Reply OK'}],
   maxTokens:16,
   temperature:0,
   disableThinking:true,
   timeoutMs:15000,
   fetchImpl
  });
  return {
   ok:true,
   latencyMs:Date.now()-startedAt,
   model:provider.model,
   protocol:protocolOf(provider),
   reply:String(result.content||'').trim()
  };
 }catch(error){
  return {
   ok:false,
   error:String(error?.message||error),
   status:Number(error?.status)||0,
   latencyMs:Date.now()-startedAt,
   model:provider?.model||'',
   protocol:protocolOf(provider)
  };
 }
}
