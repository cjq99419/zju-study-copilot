import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {openDatabase} from '../server/db.mjs';
import {LLM_PROTOCOLS,LLM_ROLES,createLlmStore,maskKey} from '../server/llm/config.mjs';
import {chatCompletion,endpointFor,streamChatCompletion,testModelConnection} from '../server/llm/client.mjs';

function createDb(t){
 const dir=mkdtempSync(path.join(os.tmpdir(),'zsc-llm-'));
 const db=openDatabase(dir);
 t.after(()=>{
  try{db.close()}catch{}
  rmSync(dir,{recursive:true,force:true});
 });
 return db;
}

function jsonResponse(body,status=200){
 return new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
}

function sseResponse(chunks){
 const encoder=new TextEncoder();
 const stream=new ReadableStream({
  start(controller){
   for(const chunk of chunks)controller.enqueue(encoder.encode(chunk));
   controller.close();
  }
 });
 return new Response(stream,{status:200,headers:{'content-type':'text/event-stream'}});
}

function captureFetch(responseFactory){
 const calls=[];
 const fetchImpl=async (url,init)=>{
  calls.push({url,init,body:init?.body?JSON.parse(init.body):null});
  return responseFactory(calls.length,calls[calls.length-1]);
 };
 return {fetchImpl,calls};
}

const openAiProvider={
 id:'m-openai',
 name:'OpenAI',
 protocol:'openai',
 baseUrl:'https://api.openai.com/v1',
 apiKey:'sk-test-openai',
 model:'gpt-4o-mini',
 maxTokens:2048,
 temperature:0.3,
 timeoutMs:5000,
 supportsVision:false
};

const anthropicProvider={
 id:'m-anthropic',
 name:'Anthropic',
 protocol:'anthropic',
 baseUrl:'https://api.anthropic.com',
 apiKey:'sk-ant-test',
 model:'claude-3-5-sonnet-latest',
 maxTokens:2048,
 temperature:0.3,
 timeoutMs:5000,
 supportsVision:true
};

test('protocol constants stay exactly openai + anthropic with three roles',()=>{
 assert.deepEqual([...LLM_PROTOCOLS],['openai','anthropic']);
 assert.deepEqual([...LLM_ROLES],['align','copilot','vision']);
});

test('maskKey never leaks the middle of a secret',()=>{
 assert.equal(maskKey(''),'');
 assert.equal(maskKey(null),'');
 const masked=maskKey('sk-1234567890abcdef');
 assert.ok(masked.startsWith('sk-1'));
 assert.ok(masked.endsWith('cdef'));
 assert.ok(!masked.includes('2345'));
 assert.ok(/^\*+$/.test(maskKey('123456').slice(1)));
});

test('endpointFor builds both protocol endpoints from every base URL shape',()=>{
 assert.equal(endpointFor({protocol:'openai',baseUrl:'https://api.openai.com/v1'}),'https://api.openai.com/v1/chat/completions');
 assert.equal(endpointFor({protocol:'openai',baseUrl:'https://api.openai.com/v1/'}),'https://api.openai.com/v1/chat/completions');
 assert.equal(endpointFor({protocol:'openai',baseUrl:'https://example.com/v1/chat/completions'}),'https://example.com/v1/chat/completions');
 assert.equal(endpointFor({protocol:'openai',baseUrl:'https://example.com'}),'https://example.com/v1/chat/completions');
 assert.equal(endpointFor({protocol:'openai',baseUrl:'https://api.deepseek.com'}),'https://api.deepseek.com/v1/chat/completions');
 assert.equal(endpointFor({protocol:'anthropic',baseUrl:'https://api.anthropic.com'}),'https://api.anthropic.com/v1/messages');
 assert.equal(endpointFor({protocol:'anthropic',baseUrl:'https://api.anthropic.com/v1'}),'https://api.anthropic.com/v1/messages');
 assert.equal(endpointFor({protocol:'anthropic',baseUrl:'https://proxy.example.com/v1/messages'}),'https://proxy.example.com/v1/messages');
 assert.equal(endpointFor({protocol:'anthropic',baseUrl:'http://127.0.0.1:8080/messages'}),'http://127.0.0.1:8080/messages');
 assert.equal(endpointFor({protocol:'anthropic',baseUrl:'https://gw.example.com'}),'https://gw.example.com/v1/messages');
});

test('OpenAI chat completion sends bearer auth, tools and parses tool calls',async()=>{
 const {fetchImpl,calls}=captureFetch(()=>jsonResponse({
  choices:[{message:{role:'assistant',content:'checking',tool_calls:[{id:'call_1',type:'function',function:{name:'lookup',arguments:'{"q":"x"}'}}]},finish_reason:'tool_calls'}],
  usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}
 }));

 const tools=[{type:'function',function:{name:'lookup',description:'look up',parameters:{type:'object',properties:{q:{type:'string'}}}}}];
 const result=await chatCompletion(openAiProvider,{
  system:'You are terse.',
  messages:[{role:'user',content:'hello'}],
  tools,
  responseFormat:{type:'json_object'},
  fetchImpl
 });

 assert.equal(calls.length,1);
 assert.equal(calls[0].url,'https://api.openai.com/v1/chat/completions');
 assert.equal(calls[0].init.headers.Authorization,'Bearer sk-test-openai');
 assert.equal(calls[0].body.model,'gpt-4o-mini');
 assert.equal(calls[0].body.max_tokens,2048);
 assert.equal(calls[0].body.stream,false);
 assert.deepEqual(calls[0].body.messages[0],{role:'system',content:'You are terse.'});
 assert.deepEqual(calls[0].body.messages[1],{role:'user',content:'hello'});
 assert.deepEqual(calls[0].body.tools,tools);
 assert.deepEqual(calls[0].body.response_format,{type:'json_object'});
 assert.equal(calls[0].body.temperature,0.3);

 assert.equal(result.content,'checking');
 assert.deepEqual(result.toolCalls,[{id:'call_1',name:'lookup',arguments:'{"q":"x"}'}]);
 assert.equal(result.finishReason,'tool_calls');
 assert.deepEqual(result.usage,{inputTokens:10,outputTokens:5,totalTokens:15});
});

test('DeepSeek thinking models get thinking disabled only when requested',async()=>{
 const deepseek={...openAiProvider,baseUrl:'https://api.deepseek.com',model:'deepseek-flash'};
 const first=captureFetch(()=>jsonResponse({choices:[{message:{content:'{}'},finish_reason:'stop'}]}));
 await chatCompletion(deepseek,{
  messages:[{role:'user',content:'json please'}],
  disableThinking:true,
  fetchImpl:first.fetchImpl
 });
 assert.deepEqual(first.calls[0].body.thinking,{type:'disabled'});

 const second=captureFetch(()=>jsonResponse({choices:[{message:{content:'{}'},finish_reason:'stop'}]}));
 await chatCompletion(deepseek,{messages:[{role:'user',content:'json please'}],fetchImpl:second.fetchImpl});
 assert.equal(second.calls[0].body.thinking,undefined);

 const third=captureFetch(()=>jsonResponse({choices:[{message:{content:'{}'},finish_reason:'stop'}]}));
 await chatCompletion(openAiProvider,{
  messages:[{role:'user',content:'json please'}],
  disableThinking:true,
  fetchImpl:third.fetchImpl
 });
 assert.equal(third.calls[0].body.thinking,undefined);
});

test('Anthropic chat completion translates system, tools and tool_result turns',async()=>{
 const {fetchImpl,calls}=captureFetch(()=>jsonResponse({
  content:[{type:'text',text:'It is 20C'},{type:'tool_use',id:'toolu_2',name:'weather',input:{city:'Hangzhou'}}],
  stop_reason:'tool_use',
  usage:{input_tokens:12,output_tokens:7}
 }));

 const result=await chatCompletion(anthropicProvider,{
  system:'sys from option',
  messages:[
   {role:'system',content:'sys from message'},
   {role:'user',content:'weather?'},
   {role:'assistant',content:'Let me check',toolCalls:[{id:'toolu_1',name:'weather',arguments:'{"city":"Hangzhou"}'}]},
   {role:'tool',tool_call_id:'toolu_1',content:'{"temp":20}'}
  ],
  tools:[{type:'function',function:{name:'weather',description:'look up weather',parameters:{type:'object',properties:{city:{type:'string'}}}}}],
  fetchImpl
 });

 assert.equal(calls[0].url,'https://api.anthropic.com/v1/messages');
 assert.equal(calls[0].init.headers['x-api-key'],'sk-ant-test');
 assert.equal(calls[0].init.headers['anthropic-version'],'2023-06-01');
 assert.equal(calls[0].init.headers.Authorization,undefined);
 assert.equal(calls[0].body.stream,false);
 assert.match(calls[0].body.system,/sys from option/);
 assert.match(calls[0].body.system,/sys from message/);
 assert.deepEqual(calls[0].body.tools,[{
  name:'weather',
  description:'look up weather',
  input_schema:{type:'object',properties:{city:{type:'string'}}}
 }]);

 const turns=calls[0].body.messages;
 assert.equal(turns.length,3);
 assert.equal(turns[0].role,'user');
 assert.equal(turns[1].role,'assistant');
 assert.equal(turns[1].content[0].type,'text');
 assert.equal(turns[1].content[0].text,'Let me check');
 assert.equal(turns[1].content[1].type,'tool_use');
 assert.equal(turns[1].content[1].id,'toolu_1');
 assert.deepEqual(turns[1].content[1].input,{city:'Hangzhou'});
 assert.equal(turns[2].role,'user');
 assert.equal(turns[2].content[0].type,'tool_result');
 assert.equal(turns[2].content[0].tool_use_id,'toolu_1');
 assert.equal(turns[2].content[0].content,'{"temp":20}');

 assert.equal(result.content,'It is 20C');
 assert.deepEqual(result.toolCalls,[{id:'toolu_2',name:'weather',arguments:'{"city":"Hangzhou"}'}]);
 assert.equal(result.finishReason,'tool_calls');
 assert.deepEqual(result.usage,{inputTokens:12,outputTokens:7,totalTokens:19});
});

test('Anthropic merges consecutive same-role turns (required by the protocol)',async()=>{
 const {fetchImpl,calls}=captureFetch(()=>jsonResponse({content:[{type:'text',text:'ok'}],stop_reason:'end_turn'}));
 await chatCompletion(anthropicProvider,{
  messages:[
   {role:'user',content:'one'},
   {role:'user',content:'two'},
   {role:'assistant',content:'three'},
   {role:'tool',tool_call_id:'t1',content:'a'},
   {role:'tool',tool_call_id:'t2',content:'b'}
  ],
  fetchImpl
 });
 const turns=calls[0].body.messages;
 assert.equal(turns.length,3);
 assert.deepEqual(turns[0].content.map(block=>block.text),['one','two']);
 assert.deepEqual(turns[2].content.map(block=>block.type),['tool_result','tool_result']);
});

test('streaming OpenAI SSE accumulates text, tool arguments and usage',async()=>{
 const {fetchImpl,calls}=captureFetch(()=>sseResponse([
  'data: {"choices":[{"delta":{"role":"assistant","content":"Hel"}}]}\n\n',
  'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
  'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_9","function":{"name":"sum","arguments":"{\\"a\\":"}}]}}]}\n\n',
  'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"1}"}}]}}]}\n\n',
  'data: {"choices":[{"finish_reason":"tool_calls"}]}\n\n',
  'data: {"usage":{"prompt_tokens":3,"completion_tokens":4,"total_tokens":7}}\n\n',
  'data: [DONE]\n\n'
 ]));

 const deltas=[];
 const toolDeltas=[];
 const result=await streamChatCompletion(openAiProvider,{
  messages:[{role:'user',content:'add'}],
  onTextDelta:delta=>deltas.push(delta),
  onToolCallDelta:delta=>toolDeltas.push(delta),
  fetchImpl
 });

 assert.equal(calls[0].body.stream,true);
 assert.equal(deltas.join(''),'Hello');
 assert.ok(toolDeltas.length>=2);
 assert.deepEqual(result.content,'Hello');
 assert.deepEqual(result.toolCalls,[{id:'call_9',name:'sum',arguments:'{"a":1}'}]);
 assert.equal(result.finishReason,'tool_calls');
 assert.deepEqual(result.usage,{inputTokens:3,outputTokens:4,totalTokens:7});
});

test('streaming Anthropic SSE yields the same normalized shape',async()=>{
 const {fetchImpl,calls}=captureFetch(()=>sseResponse([
  'event: message_start\n',
  'data: {"type":"message_start","message":{"usage":{"input_tokens":9}}}\n\n',
  'event: content_block_start\n',
  'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
  'event: content_block_delta\n',
  'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hi"}}\n\n',
  'event: content_block_stop\n',
  'data: {"type":"content_block_stop","index":0}\n\n',
  'event: content_block_start\n',
  'data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_5","name":"calc","input":{}}}\n\n',
  'event: content_block_delta\n',
  'data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"x\\":"}}\n\n',
  'event: content_block_delta\n',
  'data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"2}"}}\n\n',
  'event: content_block_stop\n',
  'data: {"type":"content_block_stop","index":1}\n\n',
  'event: message_delta\n',
  'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":6}}\n\n',
  'event: message_stop\n',
  'data: {"type":"message_stop"}\n\n'
 ]));

 const deltas=[];
 const result=await streamChatCompletion(anthropicProvider,{
  messages:[{role:'user',content:'calc'}],
  onTextDelta:delta=>deltas.push(delta),
  fetchImpl
 });

 assert.equal(calls[0].body.stream,true);
 assert.equal(calls[0].init.headers['x-api-key'],'sk-ant-test');
 assert.equal(deltas.join(''),'Hi');
 assert.deepEqual(result.content,'Hi');
 assert.deepEqual(result.toolCalls,[{id:'toolu_5',name:'calc',arguments:'{"x":2}'}]);
 assert.equal(result.finishReason,'tool_calls');
 assert.deepEqual(result.usage,{inputTokens:9,outputTokens:6,totalTokens:15});
});

test('non-2xx responses surface status and body instead of crashing',async()=>{
 const {fetchImpl}=captureFetch(()=>new Response('bad key',{status:401}));
 await assert.rejects(
  ()=>chatCompletion(openAiProvider,{messages:[{role:'user',content:'hi'}],fetchImpl}),
  error=>{
   assert.equal(error.status,401);
   assert.match(error.message,/401/);
   assert.match(error.message,/bad key/);
   return true;
  }
 );

 const brokenJson=captureFetch(()=>new Response('not json',{status:200}));
 await assert.rejects(
  ()=>chatCompletion(openAiProvider,{messages:[{role:'user',content:'hi'}],fetchImpl:brokenJson.fetchImpl}),
  error=>{
   assert.equal(error.status,502);
   assert.match(error.message,/非 JSON/);
   return true;
  }
 );
});

test('testModelConnection reports latency on success and status on failure',async()=>{
 const ok=captureFetch(()=>jsonResponse({choices:[{message:{content:'OK'},finish_reason:'stop'}]}));
 const deepseek={...openAiProvider,baseUrl:'https://api.deepseek.com',model:'deepseek-chat'};
 const success=await testModelConnection(deepseek,{fetchImpl:ok.fetchImpl});
 assert.equal(success.ok,true);
 assert.equal(success.reply,'OK');
 assert.equal(success.model,'deepseek-chat');
 assert.equal(success.protocol,'openai');
 assert.equal(typeof success.latencyMs,'number');
 assert.equal(ok.calls[0].body.max_tokens,16);
 assert.deepEqual(ok.calls[0].body.messages,[{role:'user',content:'Reply OK'}]);
 assert.deepEqual(ok.calls[0].body.thinking,{type:'disabled'});

 const bad=captureFetch(()=>new Response('nope',{status:401}));
 const failure=await testModelConnection(anthropicProvider,{fetchImpl:bad.fetchImpl});
 assert.equal(failure.ok,false);
 assert.equal(failure.status,401);
 assert.match(failure.error,/401/);
});

test('LLM store seeds one default model from env and redacts API keys',t=>{
 const db=createDb(t);
 const store=createLlmStore(db,{env:{
  LLM_PROTOCOL:'anthropic',
  LLM_BASE_URL:'https://api.anthropic.com',
  LLM_API_KEY:'sk-ant-seeded-key',
  LLM_MODEL:'claude-test'
 }});

 const models=store.listModels();
 assert.equal(models.length,1);
 assert.equal(models[0].protocol,'anthropic');
 assert.equal(models[0].model,'claude-test');
 assert.equal(models[0].apiKey,undefined);
 assert.equal(models[0].hasApiKey,true);
 assert.ok(models[0].apiKeyPreview.includes('sk-a'));
 assert.ok(!models[0].apiKeyPreview.includes('seeded'));

 const raw=store.getModel(models[0].id);
 assert.equal(raw.apiKey,'sk-ant-seeded-key');

 const bindings=store.getBindings();
 assert.equal(bindings.align,models[0].id);
 assert.equal(bindings.copilot,models[0].id);
 assert.equal(bindings.vision,'');

 const resolved=store.resolveForRole('align');
 assert.equal(resolved.id,models[0].id);
 assert.equal(resolved.apiKey,'sk-ant-seeded-key');
 assert.equal(store.resolveForRole('vision'),null);
});

test('LLM store validates input, preserves blank API keys and records status',t=>{
 const db=createDb(t);
 const store=createLlmStore(db,{env:{}});
 assert.throws(()=>store.upsertModel({name:'',protocol:'openai',baseUrl:'https://x.dev/v1',model:'m'}),error=>error.status===400);
 assert.throws(()=>store.upsertModel({name:'x',protocol:'gemini',baseUrl:'https://x.dev/v1',model:'m'}),error=>error.status===400);
 assert.throws(()=>store.upsertModel({name:'x',protocol:'openai',baseUrl:'ftp://x.dev',model:'m'}),error=>error.status===400);
 assert.throws(()=>store.upsertModel({name:'x',protocol:'openai',baseUrl:'https://x.dev/v1',model:''}),error=>error.status===400);
 assert.throws(()=>store.upsertModel({name:'x',protocol:'openai',baseUrl:'https://x.dev/v1',model:'m',maxTokens:0}),error=>error.status===400);

 const created=store.upsertModel({name:'Primary',protocol:'openai',baseUrl:'https://api.example.com/v1',model:'gpt-x',apiKey:'sk-keep-me'});
 assert.equal(created.maxTokens,4096);
 assert.equal(created.timeoutMs,90000);
 assert.equal(created.enabled,true);
 assert.equal(created.apiKey,undefined);

 const updated=store.upsertModel({id:created.id,name:'Primary renamed',protocol:'openai',baseUrl:'https://api.example.com/v1',model:'gpt-x',apiKey:'   '});
 assert.equal(updated.name,'Primary renamed');
 assert.equal(store.getModel(created.id).apiKey,'sk-keep-me');

 const replaced=store.upsertModel({id:created.id,name:'Primary renamed',protocol:'openai',baseUrl:'https://api.example.com/v1',model:'gpt-x',apiKey:'sk-new-key'});
 assert.equal(replaced.hasApiKey,true);
 assert.equal(store.getModel(created.id).apiKey,'sk-new-key');

 const status=store.updateStatus(created.id,'ok 200 in 123ms');
 assert.equal(status.lastStatus,'ok 200 in 123ms');
 assert.throws(()=>store.updateStatus('missing','x'),error=>error.status===404);
 assert.throws(()=>store.deleteModel('missing'),error=>error.status===404);
 assert.deepEqual(store.listModels({redact:false})[0].apiKey,'sk-new-key');
});

test('bindings resolve per role, fall back to first enabled model and clean up on delete',t=>{
 const db=createDb(t);
 const store=createLlmStore(db,{env:{}});
 const textModel=store.upsertModel({name:'A text',protocol:'openai',baseUrl:'https://a.example.com/v1',model:'a-model',apiKey:'ka'});
 const visionModel=store.upsertModel({name:'B vision',protocol:'openai',baseUrl:'https://b.example.com/v1',model:'b-model',apiKey:'kb',supportsVision:true,maxTokens:8192});

 assert.equal(store.resolveForRole('copilot').id,textModel.id);
 assert.equal(store.resolveForRole('vision').id,visionModel.id);

 store.setBindings({align:textModel.id,copilot:visionModel.id,vision:visionModel.id});
 assert.deepEqual(store.getBindings(),{align:textModel.id,copilot:visionModel.id,vision:visionModel.id});
 assert.equal(store.resolveForRole('copilot').id,visionModel.id);
 assert.equal(store.resolveForRole('vision').supportsVision,true);
 assert.throws(()=>store.setBindings({copilot:'ghost'}),error=>error.status===400);

 const result=store.deleteModel(visionModel.id);
 assert.equal(result.deleted,visionModel.id);
 assert.deepEqual(store.getBindings(),{align:textModel.id,copilot:textModel.id,vision:''});
 assert.equal(store.resolveForRole('vision'),null);
 assert.equal(store.resolveForRole('copilot').id,textModel.id);
});

test('disabled explicit bindings fall through to the next enabled model',t=>{
 const db=createDb(t);
 const store=createLlmStore(db,{env:{}});
 const disabled=store.upsertModel({name:'A disabled',protocol:'openai',baseUrl:'https://a.example.com/v1',model:'a-model',apiKey:'ka'});
 const enabled=store.upsertModel({name:'B enabled',protocol:'openai',baseUrl:'https://b.example.com/v1',model:'b-model',apiKey:'kb',supportsVision:true});
 store.setBindings({align:disabled.id,copilot:disabled.id,vision:enabled.id});

 store.upsertModel({id:disabled.id,name:'A disabled',protocol:'openai',baseUrl:'https://a.example.com/v1',model:'a-model',apiKey:'',enabled:false});
 assert.equal(store.resolveForRole('align').id,enabled.id);
 assert.equal(store.resolveForRole('copilot').id,enabled.id);

 store.upsertModel({id:disabled.id,name:'A disabled',protocol:'openai',baseUrl:'https://a.example.com/v1',model:'a-model',apiKey:'',enabled:true});
 assert.equal(store.resolveForRole('align').id,disabled.id);
});

test('OpenAI and Anthropic builders normalize OpenAI-nested function tool_calls and stream disableThinking',async()=>{
 const messages=[
  {role:'user',content:'查一下课程'},
  {
   role:'assistant',
   content:'',
   tool_calls:[{id:'call_nested',type:'function',function:{name:'list_my_courses',arguments:'{"includeDemo":false}'}}]
  },
  {role:'tool',tool_call_id:'call_nested',content:'{"courses":[]}'}
 ];
 const tools=[{name:'list_my_courses',description:'list courses',parameters:{type:'object',properties:{}}}];

 const openaiCapture=captureFetch(()=>jsonResponse({choices:[{message:{content:'ok'},finish_reason:'stop'}]}));
 await chatCompletion(openAiProvider,{messages,tools,fetchImpl:openaiCapture.fetchImpl});
 assert.deepEqual(openaiCapture.calls[0].body.messages[1].tool_calls,[{
  id:'call_nested',
  type:'function',
  function:{name:'list_my_courses',arguments:'{"includeDemo":false}'}
 }]);

 const anthCapture=captureFetch(()=>jsonResponse({
  content:[{type:'text',text:'ok'}],
  stop_reason:'end_turn',
  usage:{input_tokens:5,output_tokens:2}
 }));
 await chatCompletion(anthropicProvider,{messages,tools,fetchImpl:anthCapture.fetchImpl});
 assert.deepEqual(anthCapture.calls[0].body.messages[1],{
  role:'assistant',
  content:[{type:'tool_use',id:'call_nested',name:'list_my_courses',input:{includeDemo:false}}]
 });

 const streamCapture=captureFetch(()=>sseResponse([
  'data: {"choices":[{"delta":{"content":"done"},"finish_reason":"stop"}]}\n\n',
  'data: [DONE]\n\n'
 ]));
 const deepseekStreamProvider={...openAiProvider,baseUrl:'https://api.deepseek.com',model:'deepseek-chat'};
 const res=await streamChatCompletion(deepseekStreamProvider,{
  messages:[{role:'user',content:'hi'}],
  disableThinking:true,
  fetchImpl:streamCapture.fetchImpl
 });
 assert.equal(res.content,'done');
 assert.deepEqual(streamCapture.calls[0].body.thinking,{type:'disabled'});
});
