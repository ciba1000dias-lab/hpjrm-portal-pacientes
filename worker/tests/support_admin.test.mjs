import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { adminSupportComplaints } from "../src/support_admin.js";
import { encryptPrivatePayload } from "../src/family.js";

globalThis.crypto ??= webcrypto;
const TOKEN="a".repeat(64);
const KEY=Buffer.alloc(32,7).toString("base64");

function makeDb(rows=[]) {
 const state={audit:[]};
 return {
  state,
  prepare(sql) {
   let params=[];
   const stmt={
    bind(...values){params=values;return stmt;},
    async first(){
     if(sql.includes("FROM admin_sessions s JOIN admin_users")) return {
      session_id:"session-1",user_id:"admin-1",last_seen_at:"2026-12-18 10:00:00",
      expires_at:"2026-12-18 22:00:00",username:"hpjrm",email:"hpjrmenlinea@gmail.com",must_change_password:0
     };
     if(sql.includes("SELECT (expires_at > CURRENT_TIMESTAMP)")) return {valid:1,active:1};
     return null;
    },
    async all(){return {results:rows};},
    async run(){if(sql.includes("INSERT INTO access_audit"))state.audit.push(params);return {success:true,meta:{changes:1}};}
   };
   return stmt;
  }
 };
}
test("complaint inbox requires a valid administrative session",async()=>{
 const response=await adminSupportComplaints(new Request("https://example.test/api/admin/support/complaints"),{DB:{prepare(){return {bind(){return this;},async first(){return null;}}}}});
 assert.equal(response.status,401);
});
test("complaint inbox decrypts only authorized complaint records and computes Cuba deadline",async()=>{
 const payload={full_name:"Familia de prueba",email:"familia@example.org",message:"Descripción de una situación ficticia para validar el panel.",tracking_code:"A".repeat(32)};
 const encrypted=await encryptPrivatePayload({PII_ENCRYPTION_KEY:KEY},payload);
 const db=makeDb([{
  id:"request-00000000-0000-4000-8000-000000000001",status:"received",
  requested_at:"2026-12-17 15:00:00",due_at:null,email_status:"sent",
  decision:null,response_text:null,responded_at:null, response_email_status:null,
  encrypted_payload:encrypted
 }]);
 const response=await adminSupportComplaints(new Request("https://example.test/api/admin/support/complaints",{headers:{authorization:"Bearer "+TOKEN}}),{DB:db,PII_ENCRYPTION_KEY:KEY});
 assert.equal(response.status,200);
 const data=await response.json();
 assert.equal(data.total,1);
 assert.equal(data.complaints[0].full_name,"Familia de prueba");
 assert.equal(data.complaints[0].email,"familia@example.org");
 assert.equal(data.complaints[0].due_at,"2026-12-18 13:00:00");
 assert.equal(db.state.audit.length,1);
});
