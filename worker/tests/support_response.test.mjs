import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { adminRespondToComplaint } from "../src/support_admin.js";
import { encryptPrivatePayload } from "../src/family.js";

globalThis.crypto ??= webcrypto;
const KEY=Buffer.alloc(32,9).toString("base64");
const TOKEN="c".repeat(64);
const REQUEST_ID="request-00000000-0000-4000-8000-000000000001";

async function fixture() {
 const encrypted=await encryptPrivatePayload({PII_ENCRYPTION_KEY:KEY},{
  full_name:"Familia de prueba",email:"familia@example.org",message:"Descripción ficticia para probar la respuesta institucional.",
  tracking_code:"B".repeat(32),type:"complaint"
 });
 const state={resolution:null,requestStatus:"received",emailStatus:null,audit:[]};
 const db={
  state,
  prepare(sql) {
   let params=[];
   const stmt={
    bind(...values){params=values;return stmt;},
    async first(){
     if(sql.includes("FROM admin_sessions s JOIN admin_users"))return {session_id:"session-1",user_id:"admin-1",last_seen_at:"2026-12-18 10:00:00",expires_at:"2026-12-18 22:00:00",username:"hpjrm",email:"hpjrmenlinea@gmail.com",must_change_password:0};
     if(sql.includes("expires_at > CURRENT_TIMESTAMP"))return {valid:1,active:1};
     if(sql.includes("FROM support_resolutions r JOIN support_requests s"))return state.resolution?{...state.resolution,encrypted_payload:encrypted,request_type:"complaint"}:null;
     if(sql.includes("FROM support_requests WHERE id=?"))return {id:REQUEST_ID,request_type:"complaint",status:state.requestStatus,requested_at:"2026-12-17 15:00:00",due_at:null,encrypted_payload:encrypted};
     return null;
    },
    async run(){
     if(sql.includes("UPDATE support_resolutions SET response_email_status")){const value=sql.includes("'sent'")?"sent":params[0];state.emailStatus=value;if(state.resolution)state.resolution.response_email_status=value;}
     if(sql.includes("UPDATE support_requests SET status"))state.requestStatus="answered";
     if(sql.includes("INSERT INTO access_audit"))state.audit.push(params);
     return {success:true,meta:{changes:1}};
    }
   };
   stmt.params=()=>params;
   return stmt;
  },
  async batch(statements){
   const insert=statements.find(s=>s.params&&s.params().length===6);
   if(insert){const [id,support_request_id,decision,response_text,due_at,responded_by]=insert.params();state.resolution={id,support_request_id,decision,response_text,due_at,responded_by,response_email_status:"pending"};}
   state.requestStatus="answered";
   return statements.map(()=>({success:true,meta:{changes:1}}));
  }
 };
 const env={DB:db,PII_ENCRYPTION_KEY:KEY,EMAIL_FROM:"hpjrmenlinea@gmail.com",GMAIL_RELAY_URL:"https://relay.example.test/send",GMAIL_RELAY_SECRET:"test-secret"};
 return {db,env};
}
function request(body){return new Request("https://example.test/api/admin/support/complaints/"+REQUEST_ID+"/respond",{method:"POST",headers:{authorization:"Bearer "+TOKEN,"content-type":"application/json"},body:JSON.stringify(body)});}
const responseBody=async r=>r.json();

test("institutional reply is stored and emailed once",async()=>{
 const {db,env}=await fixture();const original=globalThis.fetch;let sends=0;
 globalThis.fetch=async()=>{sends++;return new Response(JSON.stringify({ok:true}),{status:200,headers:{"content-type":"application/json"}})};
 try{
  const response=await adminRespondToComplaint(request({decision:"family_right",response_text:"La institución revisó los hechos y comunica esta respuesta formal a la familia."}),env,REQUEST_ID);
  assert.equal(response.status,200);assert.equal(db.state.emailStatus,"sent");assert.equal(sends,1);
  const repeated=await adminRespondToComplaint(request({}),env,REQUEST_ID);
  assert.equal(repeated.status,409);assert.equal(sends,1);
 }finally{globalThis.fetch=original}
});
test("uncertain relay outcome is quarantined and cannot be blindly resent",async()=>{
 const {db,env}=await fixture();const original=globalThis.fetch;let sends=0;
 globalThis.fetch=async()=>{sends++;throw new TypeError("network connection lost")};
 try{
  const response=await adminRespondToComplaint(request({decision:"not_family_right",response_text:"La institución revisó los hechos y comunica esta respuesta formal a la familia."}),env,REQUEST_ID);
  assert.equal(response.status,503);assert.equal(db.state.emailStatus,"uncertain");assert.equal(sends,1);
  const repeated=await adminRespondToComplaint(request({}),env,REQUEST_ID);
  assert.equal(repeated.status,409);assert.equal(sends,1);
 }finally{globalThis.fetch=original}
});
