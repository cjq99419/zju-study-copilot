import {createCipheriv,createDecipheriv,randomBytes,createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync,chmodSync,rmSync} from 'node:fs';
import path from 'node:path';

/**
 * Local-only AES-256-GCM encrypted vault for ZJU SSO credentials and CookieJar state.
 * Files are written strictly with 0600 permissions inside the local dataDir.
 * Raw passwords or cookie values must NEVER be exposed to logs or API responses.
 */
export function createVault(dataDir){
 mkdirSync(dataDir,{recursive:true,mode:0o700});
 const keyPath=path.join(dataDir,'vault.key');
 const vaultPath=path.join(dataDir,'vault.enc');

 function getKey(){
  if(!existsSync(keyPath)){
   const raw=randomBytes(32);
   writeFileSync(keyPath,raw,{mode:0o600,flag:'wx'});
   try{chmodSync(keyPath,0o600)}catch{}
   return raw;
  }
  const buf=readFileSync(keyPath);
  return buf.length===32?buf:createHash('sha256').update(buf).digest();
 }

 function readRaw(){
  if(!existsSync(vaultPath))return {};
  try{
   const blob=readFileSync(vaultPath);
   if(blob.length<29)return {};
   const iv=blob.subarray(0,12);
   const tag=blob.subarray(12,28);
   const ciphertext=blob.subarray(28);
   const decipher=createDecipheriv('aes-256-gcm',getKey(),iv);
   decipher.setAuthTag(tag);
   const plain=Buffer.concat([decipher.update(ciphertext),decipher.final()]).toString('utf8');
   const parsed=JSON.parse(plain);
   return parsed&&typeof parsed==='object'?parsed:{};
  }catch{
   return {};
  }
 }

 function writeRaw(obj){
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',getKey(),iv);
  const data=Buffer.from(JSON.stringify(obj),'utf8');
  const encrypted=Buffer.concat([cipher.update(data),cipher.final()]);
  const tag=cipher.getAuthTag();
  writeFileSync(vaultPath,Buffer.concat([iv,tag,encrypted]),{mode:0o600});
  try{chmodSync(vaultPath,0o600)}catch{}
 }

 function maskUsername(u){
  const s=String(u||'').trim();
  if(!s)return '';
  if(s.length<=4)return s[0]+'***';
  return s.slice(0,3)+'****'+s.slice(-2);
 }

 return {
  getCredentials(){
   const v=readRaw();
   if(!v.username||!v.password)return null;
   return {username:String(v.username),password:String(v.password),updatedAt:v.credentialsUpdatedAt||''};
  },
  setCredentials({username,password}){
   const u=String(username||'').trim();
   const p=String(password||'');
   if(!u)throw Object.assign(new Error('请填写统一身份认证学号'),{status:400});
   const current=readRaw();
   const finalPass=p||current.password||'';
   if(!finalPass)throw Object.assign(new Error('请填写统一身份认证密码'),{status:400});
   writeRaw({...current,username:u,password:finalPass,credentialsUpdatedAt:new Date().toISOString()});
   return this.getPublicStatus();
  },
  clearCredentials(){
   const current=readRaw();
   delete current.username;
   delete current.password;
   delete current.cookies;
   delete current.tokens;
   if(Object.keys(current).length)writeRaw(current);
   else if(existsSync(vaultPath))rmSync(vaultPath,{force:true});
  },
  getCookies(){
   const v=readRaw();
   return Array.isArray(v.cookies)?v.cookies:[];
  },
  setCookies(cookies){
   const current=readRaw();
   writeRaw({...current,cookies:Array.isArray(cookies)?cookies:[],cookiesUpdatedAt:new Date().toISOString()});
  },
  getTokens(){
   const v=readRaw();
   return v.tokens&&typeof v.tokens==='object'?v.tokens:{};
  },
  setTokens(tokens){
   const current=readRaw();
   writeRaw({...current,tokens:{...(current.tokens||{}),...(tokens||{})},tokensUpdatedAt:new Date().toISOString()});
  },
  getPublicStatus(){
   const v=readRaw();
   return {
    configured:Boolean(v.username&&v.password),
    usernameMasked:maskUsername(v.username),
    hasSessionCookies:Array.isArray(v.cookies)&&v.cookies.length>0,
    credentialsUpdatedAt:v.credentialsUpdatedAt||'',
    cookiesUpdatedAt:v.cookiesUpdatedAt||''
   };
  }
 };
}
