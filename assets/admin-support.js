'use strict';
(() => {
 const API='https://hpjrm-portal-pacientes-api-dev.ciba-1000dias-125.workers.dev';
 const $=id=>document.getElementById(id);
 let selected='';
 const token=()=>sessionStorage.getItem('hpjrm_admin_token')||'';
 async function api(path,options={}) {
  const response=await fetch(API+path,{...options,headers:{'content-type':'application/json',authorization:'Bearer '+token(),...(options.headers||{})},cache:'no-store'});
  const data=await response.json().catch(()=>({error:'Respuesta no válida.'}));
  if(!response.ok) throw new Error(data.error||'No se pudo completar la operación.');
  return data;
 }
 function feedback(text,ok=false) {
  const box=$('complaintFeedback');box.textContent=text;box.className='message show'+(ok?' ok':'');
 }
 function date(value) {
  if(!value)return 'No disponible';
  const normalized=value.includes('T')?value:value.replace(' ','T')+'Z';
  return new Date(normalized).toLocaleString('es-CU');
 }
 async function load() {
  const summary=$('complaintSummary'),list=$('complaintList');
  summary.textContent='Consultando registro protegido…';list.replaceChildren();
  try {
   const data=await api('/api/admin/support/complaints');
   summary.textContent=data.total+' reclamaciones registradas. Prioridad según vencimiento del plazo institucional.';
   if(!data.total){list.textContent='No hay reclamaciones registradas.';return}
   data.complaints.forEach(item=>{
    const card=document.createElement('article');card.className='module';
    const title=document.createElement('strong');title.textContent=item.full_name||'Familia solicitante';card.append(title);
    const status=document.createElement('span');
    status.textContent=(item.status==='answered'?'Respuesta emitida':item.status==='closed'?'Cerrada':item.overdue?'Plazo vencido':'Pendiente')+' · '+(item.email||'Sin correo');card.append(status);
    const meta=document.createElement('p');meta.className='muted';meta.textContent='Recibida: '+date(item.received_at)+' · Vence: '+date(item.due_at);card.append(meta);
    const action=document.createElement('button');action.type='button';action.className='logout';
    action.textContent=item.response_email_status==='uncertain'?'Entrega incierta: verificar':item.response_email_status==='failed'?'Reintentar envío':item.response_text?'Ver respuesta':'Revisar reclamación';
    action.addEventListener('click',()=>open(item));card.append(action);list.append(card);
   });
  } catch(error) {summary.textContent='No se pudo cargar el registro: '+error.message}
 }
 function open(item) {
  selected=item.id;$('complaintEditor').classList.remove('hidden');
  $('complaintTitle').textContent='Reclamación de '+(item.full_name||'familia solicitante');
  $('complaintMeta').textContent='Correo: '+(item.email||'No disponible')+' · Recibida: '+date(item.received_at)+' · Vencimiento: '+date(item.due_at)+(item.overdue?' · PLAZO VENCIDO':'');
  $('complaintMessage').textContent=item.message||'Sin descripción.';
  $('complaintDecision').value=item.decision||'';
  $('complaintResponse').value=item.response_text||'';
  const saved=!!item.response_text,sent=item.response_email_status==='sent',uncertain=item.response_email_status==='uncertain';
  $('complaintDecision').disabled=saved;$('complaintResponse').disabled=saved;
  $('sendComplaintResponse').disabled=sent||uncertain;
  $('sendComplaintResponse').textContent=sent?'Respuesta enviada':uncertain?'Entrega incierta: verifique el correo':saved?'Reintentar envío de respuesta':'Guardar y enviar respuesta';
  $('complaintFeedback').className='message';
  if(uncertain)feedback('La entrega no pudo confirmarse. Compruebe primero las bandejas de correo antes de solicitar otro envío.');
  $('complaintEditor').scrollIntoView({behavior:'smooth',block:'start'});
 }
 $('refreshComplaints')?.addEventListener('click',load);
 $('sendComplaintResponse')?.addEventListener('click',async()=>{
  if(!selected)return;
  const button=$('sendComplaintResponse');button.disabled=true;
  try{
   const result=await api('/api/admin/support/complaints/'+encodeURIComponent(selected)+'/respond',{
    method:'POST',body:JSON.stringify({decision:$('complaintDecision').value,response_text:$('complaintResponse').value})
   });
   feedback(result.message,true);await load();
  }catch(error){feedback(error.message);button.disabled=false}
 });
 const dashboard=$('dashboard');
 if(dashboard&&typeof MutationObserver!=='undefined'){
  const observer=new MutationObserver(()=>{if(!dashboard.classList.contains('hidden'))load()});
  observer.observe(dashboard,{attributes:true,attributeFilter:['class']});
 }
})();
