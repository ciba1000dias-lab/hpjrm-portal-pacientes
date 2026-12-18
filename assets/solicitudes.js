(() => {
"use strict";
const API="https://hpjrm-portal-pacientes-api-dev.ciba-1000dias-125.workers.dev";
let bookingEnabled=false;
const municipalities=["Bahía Honda","Mariel","Guanajay","Caimito","Bauta","Artemisa","San Antonio de los Baños","Güira de Melena","Alquízar","Candelaria","San Cristóbal","Otra provincia"];
const style=document.createElement("style");
style.textContent=`.family-booking{margin-top:16px;padding:18px;border:1px solid #d9e5ef;border-radius:16px;background:#f8fbfe;color:#183b59}.family-booking h3{margin:0 0 6px;font-size:19px}.family-booking p{line-height:1.5}.family-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.family-field{display:flex;flex-direction:column;gap:5px;margin:8px 0;font-size:13px;font-weight:650}.family-field input,.family-field select,.family-field textarea{width:100%;min-height:44px;box-sizing:border-box;border:1px solid #c8d7e4;border-radius:9px;padding:11px;background:#fff;color:#193b58;font:inherit;font-weight:400}.family-field textarea{min-height:76px;resize:vertical}.family-actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:12px}.family-btn{min-height:44px;border:0;border-radius:10px;padding:11px 15px;background:#1769aa;color:white;font-weight:700;cursor:pointer}.family-btn.secondary{background:#e7eff6;color:#174b76}.family-btn:disabled{opacity:.45;cursor:not-allowed}.family-hint{font-size:12px;color:#5b7083;font-weight:400}.family-error{color:#8f2525;background:#fff1f0;padding:10px;border-radius:9px;margin-top:10px}.family-success{color:#145b42;background:#eaf7f0;padding:14px;border-radius:10px;margin-top:12px;overflow-wrap:anywhere}.family-check{display:flex;gap:9px;align-items:flex-start;margin:12px 0;font-size:12px;line-height:1.45}.family-check input{width:20px;height:20px;flex:none;margin:0}.family-slot{border:1px solid #c8d7e4;border-radius:12px;padding:12px;background:#fff;margin:10px 0}.family-slot legend{font-size:13px;font-weight:700;padding:0 5px}@media(max-width:640px){.family-grid{grid-template-columns:1fr}.family-booking{padding:14px}}`;
document.head.append(style);

const modalStyle=document.createElement("style");
modalStyle.textContent=`
.family-modal-backdrop{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:18px;background:rgba(8,28,45,.42);backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px);animation:familyFadeIn .18s ease-out}
.family-modal-card{position:relative;width:min(100%,560px);max-height:min(88dvh,760px);overflow:auto;padding:22px;border:1px solid rgba(120,190,225,.72);border-radius:19px;background:rgba(255,255,255,.97);box-shadow:0 0 0 1px rgba(255,255,255,.72),0 0 24px rgba(49,151,214,.23),0 22px 70px rgba(5,29,49,.28);animation:familyCardIn .22s ease-out}
.family-modal-card:before{content:"";position:absolute;inset:-1px;border-radius:20px;padding:1px;background:linear-gradient(135deg,rgba(95,190,239,.9),rgba(255,255,255,.1) 48%,rgba(37,139,191,.55));-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;pointer-events:none}
.family-modal-card .family-booking{margin:0;padding:0;border:0;background:transparent}
.family-modal-card .family-booking>h3:first-child{font-size:21px;padding-right:34px;color:#123b5b}
.family-modal-close{position:absolute;right:15px;top:14px;z-index:2;width:34px;height:34px;border:1px solid #dce7ee;border-radius:50%;background:#fff;color:#31536b;font-size:21px;line-height:1}
.family-modal-card .family-step[hidden],.family-modal-card [hidden]{display:none!important}
.family-modal-card .family-step{animation:familyStepIn .18s ease-out}
.family-modal-card .family-wizard-nav{display:flex;justify-content:space-between;gap:10px;margin-top:14px}
.family-modal-card .family-step-label{margin:0 0 13px;color:#668092;font-size:11px;font-weight:750;letter-spacing:.06em;text-transform:uppercase}
.family-modal-card .family-actions{margin-top:15px}
.family-modal-card .family-field{margin:7px 0;font-size:12px}
.family-modal-card .family-field input,.family-modal-card .family-field select,.family-modal-card .family-field textarea{min-height:42px;padding:9px 10px;font-size:13px}
.family-modal-card .family-hint{font-size:11px;line-height:1.45}
.family-modal-card .family-grid{gap:8px 12px}
.family-modal-card .family-booking>h3:not(:first-child){font-size:15px;margin:12px 0 7px}
.family-modal-card .family-btn{min-height:41px;padding:9px 14px;font-size:12px}
@keyframes familyFadeIn{from{opacity:0}to{opacity:1}}
@keyframes familyCardIn{from{opacity:0;transform:translateY(10px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}
@keyframes familyStepIn{from{opacity:.65;transform:translateY(4px)}to{opacity:1;transform:none}}
@media(max-width:560px){.family-modal-backdrop{padding:10px}.family-modal-card{width:100%;max-height:92dvh;padding:18px 15px;border-radius:16px}.family-modal-card .family-booking>h3:first-child{font-size:19px}.family-modal-card .family-grid{grid-template-columns:1fr;gap:2px}.family-modal-card .family-field{margin:5px 0}.family-modal-card .family-wizard-nav{position:sticky;bottom:-1px;padding-top:10px;background:rgba(255,255,255,.96)}}
@media(prefers-reduced-motion:reduce){.family-modal-backdrop,.family-modal-card,.family-modal-card .family-step{animation:none!important}}
`;
document.head.append(modalStyle);
function openModal(panel,onClose){
 const backdrop=el("div","family-modal-backdrop"),card=el("div","family-modal-card");
 card.setAttribute("role","dialog");card.setAttribute("aria-modal","true");card.setAttribute("aria-label","Formulario de solicitud");
 const close=button("×","secondary");close.className="family-modal-close";close.setAttribute("aria-label","Cerrar formulario");
 const previousOverflow=document.body.style.overflow,activeElement=document.activeElement;
 const dismiss=()=>{backdrop.remove();document.removeEventListener("keydown",onKey);document.body.style.overflow=previousOverflow;if(typeof onClose==="function")onClose();if(activeElement?.isConnected)activeElement.focus()};
 const onKey=ev=>{if(ev.key==="Escape")dismiss()};
 close.addEventListener("click",dismiss);
 backdrop.addEventListener("click",ev=>{if(ev.target===backdrop)dismiss()});
 document.addEventListener("keydown",onKey);
 document.body.style.overflow="hidden";
 card.append(close,panel);backdrop.append(card);document.body.append(backdrop);
 close.focus();
}

const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
const button=(text,cls="")=>{const b=el("button","family-btn "+cls,text);b.type="button";return b};
const field=(label,type="text",required=false)=>{const wrap=el("label","family-field");wrap.append(el("span","",label));const input=document.createElement(type==="textarea"?"textarea":"input");if(type!=="textarea")input.type=type;input.required=required;wrap.append(input);return{wrap,input}};
const selectField=(label,values)=>{const wrap=el("label","family-field");wrap.append(el("span","",label));const input=document.createElement("select");input.required=true;input.append(new Option("Seleccione…",""));values.forEach(v=>input.append(new Option(v.label,v.value)));wrap.append(input);return{wrap,input}};
const today=()=>{const p=new Intl.DateTimeFormat("en-US",{timeZone:"America/Havana",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const g=t=>p.find(x=>x.type===t)?.value;return g("year")+"-"+g("month")+"-"+g("day")};
const key=()=>crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(20)),x=>x.toString(16).padStart(2,"0")).join("");
const age=b=>{if(!b)return"Se calculará automáticamente.";const d=new Date(b+"T12:00:00"),n=new Date();if(Number.isNaN(d.getTime())||d>n)return"Fecha no válida.";let y=n.getFullYear()-d.getFullYear(),m=n.getMonth()-d.getMonth();if(n.getDate()<d.getDate())m--;if(m<0){y--;m+=12}return y>0?y+" años y "+m+" meses":m+" meses"};
function buildForm({service,date,slots=[],endpoint="/api/appointments",archive=false}){
 const isNew=service?.id==="confeccion-hc",panel=el("div","family-booking");
 panel.classList.add("family-modal-content");
 panel.append(el("h3","",archive?"Solicitud de resumen de historia clínica":isNew?"Confección de historia clínica":"Datos para solicitar el turno"));
 panel.append(el("p","family-hint",archive?"Archivo revisará la solicitud y comprobará la disponibilidad de la historia clínica.":isNew?"Solo para pacientes que nunca han tenido historia clínica en el HPJRM.":"Complete los datos del paciente y de la persona responsable. La confirmación llegará al correo indicado."));
 if(isNew){panel.append(el("p","family-hint","Documentación para presentar: carné de identidad del menor, si dispone; carné de identidad del solicitante; remisión o indicación médica. Se ofrece un solo turno diario, a las 10:00 a. m., de lunes a viernes."));}
 if(archive){panel.append(el("p","family-hint","Puede solicitarlo madre, padre o tutor legal. Otro familiar debe presentar autorización escrita. Lleve los documentos de identidad del menor y del solicitante, explique el motivo y recoja el resumen personalmente. Plazo: 15 días hábiles tras la aceptación."));}
 const form=document.createElement("form"),grid=el("div","family-grid");form.noValidate=true;
 const name=field("Nombre y apellidos del paciente","text",true);name.input.maxLength=160;name.input.autocomplete="name";
 const dob=field("Fecha de nacimiento","date",true);dob.input.max=today();
 const address=field("Dirección particular","text",true);address.input.maxLength=300;address.input.autocomplete="street-address";
 const municipality=selectField("Municipio",municipalities.map(x=>({label:x,value:x})));
 [name,dob,address,municipality].forEach(x=>grid.append(x.wrap));form.append(grid);
 const ageLabel=el("p","family-hint","Edad calculada: "+age(""));dob.input.addEventListener("change",()=>ageLabel.textContent="Edad calculada: "+age(dob.input.value));form.append(ageLabel);
 form.append(el("h3","","Datos de la persona responsable"));
 const gg=el("div","family-grid"),guardian=field("Nombre y apellidos de madre, padre o persona responsable","text",true);guardian.input.maxLength=160;
 const relation=selectField("Vínculo con el paciente",[{label:"Madre",value:"madre"},{label:"Padre",value:"padre"},{label:"Tutor legal",value:"tutor"},{label:"Otro familiar o responsable",value:"otro"}]);
 [guardian,relation].forEach(x=>gg.append(x.wrap));form.append(gg);
 let reason=null,referral=null;
 if(service?.category==="consulta"){
  reason=field("Motivo de consulta (breve)","textarea",true);reason.input.maxLength=500;form.append(reason.wrap);
  const fs=document.createElement("fieldset");fs.className="family-slot";fs.append(el("legend","","¿Cuenta con remisión a esta especialidad?"));
  const yl=el("label","family-check"),yes=document.createElement("input");yes.type="radio";yes.name="referral";yes.value="yes";yes.required=true;yl.append(yes,document.createTextNode("Sí, cuento con remisión."));
  const nl=el("label","family-check"),no=document.createElement("input");no.type="radio";no.name="referral";no.value="no";nl.append(no,document.createTextNode("No cuento con remisión."));
  fs.append(yl,nl);form.append(fs);referral={yes,no};
 }
 let noHC=null,hc=null;
 if(isNew){const l=el("label","family-check");noHC=document.createElement("input");noHC.type="checkbox";noHC.required=true;l.append(noHC,document.createTextNode("Confirmo que el paciente nunca ha estado ingresado ni tiene historia clínica previa en el HPJRM."));form.append(l)}
 if(!isNew){hc=field("Número de historia clínica (si lo conoce)","text",false);hc.input.maxLength=40;form.append(hc.wrap)}
 let slot=null;
 if(service?.schedule_mode==="fixed_slots"){slot=selectField("Horario disponible",slots.map(x=>({label:x,value:x})));form.append(slot.wrap)}
 form.append(el("h3","","Canal de confirmación"));
 const cg=el("div","family-grid"),email=field("Correo electrónico donde recibirá la confirmación","email",true);
 email.input.autocomplete="email";email.input.maxLength=254;cg.append(email.wrap);form.append(cg);
 const consentLabel=el("label","family-check"),consent=document.createElement("input");consent.type="checkbox";consent.required=true;consentLabel.append(consent,document.createTextNode("Autorizo el uso de estos datos para gestionar esta solicitud y enviar comunicaciones relacionadas con el trámite."));form.append(consentLabel);
 form.append(el("p","family-hint","Los datos personales se transmiten cifrados y no se muestran en la agenda pública. La familia no necesita llevar la historia clínica original."));
 const error=el("div","family-error","");error.hidden=true;form.append(error);
 const submit=button(archive?"Enviar solicitud a Archivo":isNew?"Reservar horario de Archivo":"Confirmar solicitud");submit.type="submit";const actions=el("div","family-actions");actions.append(submit);form.append(actions);
 const nodes=[...form.children],channelIndex=nodes.findIndex(n=>n.tagName==="H3"&&n.textContent==="Canal de confirmación");
 const stepOne=el("section","family-step"),stepTwo=el("section","family-step"),stepThree=el("section","family-step");
 stepOne.append(el("p","family-step-label","Paso 1 de 3 · Datos del paciente"));
 stepTwo.append(el("p","family-step-label","Paso 2 de 3 · Información de la solicitud"));
 stepThree.append(el("p","family-step-label","Paso 3 de 3 · Confirmación"));
 nodes.slice(0,2).forEach(n=>stepOne.append(n));
 nodes.slice(2,channelIndex).forEach(n=>stepTwo.append(n));
 nodes.slice(channelIndex).forEach(n=>stepThree.append(n));
 form.replaceChildren(stepOne,stepTwo,stepThree);
 const steps=[stepOne,stepTwo,stepThree];let currentStep=0;
 const referralError=el("div","family-error","");referralError.hidden=true;stepTwo.append(referralError);
 const nav=el("div","family-wizard-nav"),backStep=button("← Anterior","secondary"),nextStep=button("Continuar →");
 backStep.addEventListener("click",()=>setStep(currentStep-1));
 nextStep.addEventListener("click",()=>{const invalid=[...steps[currentStep].querySelectorAll("input,select,textarea")].find(x=>!x.checkValidity());if(invalid){invalid.reportValidity();return}if(currentStep===1&&referral&&!referral.yes.checked){referralError.hidden=false;referralError.textContent="Para solicitar una consulta médica debe contar con remisión al servicio.";return}referralError.hidden=true;setStep(currentStep+1)});
 nav.append(backStep,nextStep);form.insertBefore(nav,stepThree);
 function setStep(index){currentStep=Math.max(0,Math.min(2,index));steps.forEach((s,i)=>s.hidden=i!==currentStep);backStep.hidden=currentStep===0;nextStep.hidden=currentStep===2;nav.hidden=currentStep===2;}
 setStep(0);
 form.addEventListener("submit",async ev=>{
  ev.preventDefault();error.hidden=true;
  steps.forEach(s=>s.hidden=false);
  const invalid=form.querySelector(":invalid");
  if(invalid){const owner=invalid.closest(".family-step");setStep(Math.max(0,steps.indexOf(owner)));invalid.reportValidity();return}
  setStep(2);
  if(referral&&!referral.yes.checked){error.hidden=false;error.textContent="Para solicitar una consulta médica debe contar con remisión al servicio.";return}
  if(isNew&&!noHC.checked){error.hidden=false;error.textContent="Este trámite solo corresponde a pacientes sin historia clínica previa.";return}
  if(slot&&!slot.input.value){error.hidden=false;error.textContent="Seleccione uno de los horarios disponibles.";return}
  const payload={patient:{full_name:name.input.value.trim(),birth_date:dob.input.value,address:address.input.value.trim(),municipality:municipality.input.value},
   guardian:{full_name:guardian.input.value.trim(),relationship:relation.input.value},
   contact:{channel:"email",email:email.input.value.trim()},
   reason:reason?.input.value.trim()||null,has_referral:referral?referral.yes.checked:false,no_existing_hc:isNew,hc_number:hc?.input.value.trim()||null};
  if(service&&!archive){payload.service_id=service.id;payload.date=date;if(slot)payload.slot_start=slot.input.value}
  submit.disabled=true;submit.textContent="Enviando solicitud…";
  try{
   const response=await fetch(API+endpoint,{method:"POST",headers:{"content-type":"application/json","idempotency-key":key()},body:JSON.stringify(payload)});
   const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||"No se pudo completar la solicitud.");
   form.remove();const success=el("div","family-success");
   success.append(el("strong","",archive?"Solicitud recibida":isNew?"Horario reservado":"Turno confirmado"));
   success.append(el("p","",result.message||"La solicitud se procesó correctamente."));
   if(result.appointment){const a=result.appointment;success.append(el("p","",a.service+" · "+a.date+" · "+(a.reference_time||"Hora pendiente")));if(a.instructions)success.append(el("p","",a.instructions))}
   if(result.tracking_code){success.append(el("p","","Código de seguimiento: "+result.tracking_code));const cp=button("Copiar código","secondary");cp.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(result.tracking_code);cp.textContent="Código copiado"}catch{cp.textContent="Seleccione y copie el código"}});success.append(cp)}
   success.append(el("p","family-hint","Conserve el código. También recibirá una comunicación en el correo indicado. Si no encuentra el correo de confirmación en la bandeja de entrada principal, revise las carpetas Spam o Correo no deseado y, si corresponde, la pestaña Promociones."));
   panel.append(success);
  }catch(e){error.hidden=false;error.textContent=e.message;submit.disabled=false;submit.textContent=archive?"Enviar solicitud a Archivo":isNew?"Reservar horario de Archivo":"Confirmar solicitud"}
 });
 panel.append(form);return panel;
}
function attach(target,service,date,slots=[]){
 if(!target||!service||!date)return;target.querySelector(".family-booking-trigger")?.remove();target.querySelector(".family-booking")?.remove();
 const trigger=button(bookingEnabled?(service.schedule_mode==="fixed_slots"?"Continuar con la reserva":"Solicitar este turno"):"Reservas no disponibles temporalmente","secondary");
 trigger.classList.add("family-booking-trigger");trigger.disabled=!bookingEnabled;
 if(bookingEnabled)trigger.addEventListener("click",()=>{openModal(buildForm({service,date,slots}),()=>{trigger.disabled=false});trigger.disabled=true});
 target.append(trigger);
}
function attachArchive(root,services=[],onSelect){
 if(!root||root.dataset.archiveForms==="1")return;root.dataset.archiveForms="1";const cards=[...root.children];if(!cards.length)return;
 const first=cards[0],second=cards[1],firstDetail=first.querySelector(".archive-detail")||first,secondDetail=second?.querySelector(".archive-detail")||second;
 const newHC=services.find(s=>s.id==="confeccion-hc");
 if(firstDetail){const b=button("Consultar agenda y reservar horario","secondary");b.disabled=!newHC;b.addEventListener("click",()=>{if(newHC&&typeof onSelect==="function")onSelect(newHC)});firstDetail.append(b,el("p","family-hint",bookingEnabled?"Se ofrece un solo turno diario a las 10:00 a. m., de lunes a viernes. Seleccione una fecha para consultar la disponibilidad.":"La agenda de confección de historia clínica no está disponible temporalmente."))}
 if(secondDetail){const b=button(bookingEnabled?"Solicitar resumen de historia clínica":"Servicio no disponible temporalmente",bookingEnabled?"":"secondary");b.disabled=!bookingEnabled;if(bookingEnabled)b.addEventListener("click",()=>{openModal(buildForm({service:{id:"resumen-hc",category:"archivo"},endpoint:"/api/archive/summary",archive:true}),()=>{b.disabled=false});b.disabled=true});secondDetail.append(b)}
}
function attachTracking(root){
 if(!root||root.dataset.trackingForm==="1")return;root.dataset.trackingForm="1";
 const panel=el("div","family-booking");panel.append(el("h3","","Consultar mis solicitudes"),el("p","family-hint","Introduzca el código de seguimiento. Para cancelar un turno deberá verificar la fecha de nacimiento."));
 const code=field("Código de seguimiento","text",true);code.input.maxLength=32;code.input.autocomplete="off";
 const dob=field("Fecha de nacimiento (para gestionar un turno)","date",false);
 const date=field("Nueva fecha (para reprogramar)","date",false);date.input.min=today();const max=new Date(today()+"T12:00:00Z");max.setUTCMonth(max.getUTCMonth()+6);max.setUTCDate(max.getUTCDate()-1);date.input.max=max.toISOString().slice(0,10);
 const error=el("div","family-error","");error.hidden=true;const result=el("div","family-success","");result.hidden=true;
 const lookup=button("Consultar estado"),cancel=button("Cancelar turno","secondary"),reschedule=button("Reprogramar turno","secondary");cancel.disabled=true;reschedule.disabled=true;
 lookup.addEventListener("click",async()=>{error.hidden=true;result.hidden=true;const c=code.input.value.trim().toUpperCase();if(!/^[A-F0-9]{32}$/.test(c)){error.hidden=false;error.textContent="El código debe tener 32 caracteres hexadecimales.";return}try{const r=await fetch(API+"/api/requests/"+c,{cache:"no-store"}),d=await r.json();if(!r.ok)throw new Error(d.error||"No se encontró la solicitud.");result.hidden=false;result.textContent="Estado: "+d.status+". "+(d.note||"")+(d.service?" Servicio: "+d.service+".":"")+(d.date?" Fecha: "+d.date+".":"")+(d.slot_start?" Hora: "+d.slot_start+".":"");cancel.disabled=!d.service||d.status!=="confirmed";reschedule.disabled=!d.service||d.status!=="confirmed"||d.schedule_mode==="fixed_slots"}catch(e){error.hidden=false;error.textContent=e.message}});
 cancel.addEventListener("click",()=>manage("cancel"));reschedule.addEventListener("click",()=>manage("reschedule"));
 async function manage(action){error.hidden=true;if(!dob.input.value){error.hidden=false;error.textContent="Indique la fecha de nacimiento para verificar la solicitud.";return}if(action==="reschedule"&&!date.input.value){error.hidden=false;error.textContent="Seleccione la nueva fecha.";return}try{const c=code.input.value.trim().toUpperCase(),r=await fetch(API+"/api/requests/"+c+"/"+action,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({birth_date:dob.input.value,date:date.input.value})}),d=await r.json();if(!r.ok)throw new Error(d.error||"No se pudo completar la operación.");result.hidden=false;result.textContent=d.message+(d.date?" Nueva fecha: "+d.date:"");cancel.disabled=true;reschedule.disabled=true}catch(e){error.hidden=false;error.textContent=e.message}}
 const actions=el("div","family-actions");actions.append(lookup,cancel,reschedule);panel.append(code.wrap,dob.wrap,date.wrap,actions,error,result);root.append(panel);
}
window.HPJRMBooking={attach,attachArchive,attachTracking,setEnabled:value=>{bookingEnabled=value===true}};
})();