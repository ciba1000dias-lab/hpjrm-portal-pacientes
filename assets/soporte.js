(() => {
"use strict";
const API="https://hpjrm-portal-pacientes-api-dev.ciba-1000dias-125.workers.dev";
const requestRoot=document.getElementById("supportRequestRoot");
const trackingRoot=document.getElementById("supportTrackingRoot");
if(!requestRoot||!trackingRoot)return;
const categories=[
 {type:"information",label:"Información sobre trámites"},
 {type:"complaint",label:"Quejas y reclamaciones"},
 {type:"suggestion",label:"Sugerencias"},
 {type:"recognition",label:"Reconocimientos y agradecimientos"},
 {type:"incident",label:"Reportar dificultades"},
 {type:"contact",label:"Solicitar contacto institucional"},
 {type:"satisfaction",label:"Encuesta de satisfacción"}
];
const guidance={
 information:"Puede solicitar orientación sobre turnos y servicios, Archivo e historias clínicas, requisitos administrativos y otros servicios del hospital.",
 complaint:"Las reclamaciones se presentan identificadas. Describa claramente la situación e indique, si dispone de esa información, el servicio y la fecha del hecho. Recibirá automáticamente un correo de confirmación. El plazo de respuesta es de 24 horas: desde las 8:00 a. m. del día de recepción hasta las 8:00 a. m. del día siguiente. Conserve el código de seguimiento.",
 suggestion:"Se aceptan propuestas sobre servicios médicos, instalaciones y condiciones, organización y trámites. Puede añadir comentarios adicionales.",
 recognition:"Puede mencionar al trabajador por su nombre. Los reconocimientos solo podrán difundirse institucionalmente con autorización.",
 incident:"Puede reportar problemas para solicitar turnos, errores del portal, dificultades para consultar códigos de seguimiento, problemas de acceso o navegación y dificultades relacionadas con la atención recibida.",
 contact:"Las solicitudes de contacto institucional se envían a Atención a la Población del hospital. Atención presencial: lunes a viernes, de 8:00 a. m. a 10:00 a. m. Atención virtual: disponible las 24 horas.",
 satisfaction:"La encuesta es voluntaria y anónima. Permite evaluar la atención recibida y las instalaciones y condiciones del hospital. Puede añadir comentarios libres."
};
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
function field(label,type,required=true){const l=el("label","family-field");l.append(el("span","",label));const i=document.createElement(type==="textarea"?"textarea":"input");if(type!=="textarea")i.type=type;i.required=required;i.maxLength=type==="textarea"?3000:254;l.append(i);return {wrap:l,input:i}}

function openSupportModal(panel){
 const backdrop=el("div","support-modal-backdrop");
 const dialog=el("div","support-modal-dialog");
 dialog.setAttribute("role","dialog");dialog.setAttribute("aria-modal","true");dialog.setAttribute("aria-label",panel.querySelector("h3")?.textContent||"Formulario de soporte");
 const close=el("button","support-modal-close","×");close.type="button";close.setAttribute("aria-label","Cerrar");
 const previous=document.activeElement;
 const dismiss=()=>{backdrop.remove();document.removeEventListener("keydown",onKey);document.body.style.overflow="";if(previous?.isConnected)previous.focus()};
 const onKey=ev=>{if(ev.key==="Escape")dismiss();if(ev.key==="Tab"){const nodes=[...dialog.querySelectorAll("button,input,textarea,select,[tabindex]:not([tabindex='-1'])")].filter(n=>!n.disabled&&!n.hidden);if(!nodes.length)return;const first=nodes[0],last=nodes[nodes.length-1];if(ev.shiftKey&&document.activeElement===first){ev.preventDefault();last.focus()}else if(!ev.shiftKey&&document.activeElement===last){ev.preventDefault();first.focus()}}};
 close.addEventListener("click",dismiss);backdrop.addEventListener("click",ev=>{if(ev.target===backdrop)dismiss()});
 dialog.append(close,panel);backdrop.append(dialog);document.body.append(backdrop);document.body.style.overflow="hidden";document.addEventListener("keydown",onKey);
 (dialog.querySelector("input,textarea,select,button")||close).focus();
}
async function prepareAttachment(file){
 if(file.size>5*1024*1024)throw new Error("Cada archivo original debe pesar 5 MB o menos.");
 if(file.type.startsWith("image/")){
  let bitmap;
  try{bitmap=await createImageBitmap(file)}catch{throw new Error("No se pudo procesar la imagen seleccionada.")};
  let width=bitmap.width,height=bitmap.height;
  const scale=Math.min(1,1600/Math.max(width,height));width=Math.round(width*scale);height=Math.round(height*scale);
  const canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,width,height);ctx.drawImage(bitmap,0,0,width,height);bitmap.close?.();
  let blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",.78));
  for(let quality=.68;blob&&blob.size>300*1024&&quality>=.42;quality-=.08)blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",quality));
  while(blob&&blob.size>300*1024&&(canvas.width>800||canvas.height>800)){
   const next=document.createElement("canvas");next.width=Math.round(canvas.width*.8);next.height=Math.round(canvas.height*.8);
   next.getContext("2d").drawImage(canvas,0,0,next.width,next.height);canvas.width=next.width;canvas.height=next.height;canvas.getContext("2d").drawImage(next,0,0);blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",.55));
  }
  if(!blob||blob.size>300*1024)throw new Error("No se pudo reducir la imagen al tamaño permitido. Seleccione otra imagen.");
  const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error("No se pudo leer el archivo."));reader.readAsDataURL(blob)});
  const base=file.name.replace(/\\.[^.]+$/,"")||"imagen";
  return {name:base+".jpg",type:"image/jpeg",data:base64};
 }
 if(!["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document"].includes(file.type))throw new Error("Formato no admitido. Use JPG, PNG, PDF o Word.");
 if(file.size>300*1024)throw new Error("Los PDF y documentos Word deben pesar 300 KB o menos.");
 const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error("No se pudo leer el archivo."));reader.readAsDataURL(file)});
 return {name:file.name,type:file.type,data};
}

function ratingField(label){const l=el("label","family-field");l.append(el("span","",label));const s=document.createElement("select");s.required=true;s.append(new Option("Seleccione una valoración",""));["1 · Muy insatisfecho","2 · Insatisfecho","3 · Regular","4 · Satisfecho","5 · Muy satisfecho"].forEach((v,i)=>s.append(new Option(v,String(i+1))));l.append(s);return {wrap:l,input:s}}
function showForm(item){
 const anonymous=item.type==="satisfaction";
 const panel=el("div","family-booking");panel.append(el("h3","",item.label));
 panel.append(el("p","family-hint",guidance[item.type]||"Complete los datos para que el hospital pueda revisar su comunicación."));
 const form=document.createElement("form");
 let name=null,email=null,message=null,consent=null,attention=null,conditions=null,publicationConsent=null;
 if(!anonymous){
  name=field("Nombre y apellidos","text");email=field("Correo electrónico","email");email.input.autocomplete="email";name.input.autocomplete="name";
  message=field("Describa su comunicación","textarea");message.input.minLength=8;
  if(item.type==="complaint")message.input.placeholder="Describa claramente lo ocurrido e indique, si es posible, el servicio y la fecha del hecho.";
  if(item.type==="recognition")message.input.placeholder="Mencione al trabajador por su nombre y describa el motivo del reconocimiento.";
  if(item.type==="contact")message.input.placeholder="Indique con qué departamento necesita contactar y el motivo.";
  form.append(name.wrap,email.wrap,message.wrap);
  if(item.type==="recognition"){
   const attachLabel=el("label","family-field");attachLabel.append(el("span","","Fotografías o documentos (opcional)"));
   const attachInput=document.createElement("input");attachInput.type="file";attachInput.multiple=true;attachInput.accept="image/jpeg,image/png,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
   attachInput.setAttribute("aria-label","Adjuntar fotografías o documentos");
   attachLabel.append(attachInput,el("small","family-hint","Hasta 2 archivos. Las imágenes de hasta 5 MB se comprimen automáticamente. PDF y Word: máximo 300 KB por archivo. Formatos: JPG, PNG, PDF o Word."));
   form.append(attachLabel);form.dataset.attachments="1";
   publicationConsent=el("label","family-check");const publicationCheck=document.createElement("input");publicationCheck.type="checkbox";
   publicationConsent.append(publicationCheck,document.createTextNode("Autorizo la difusión institucional de este reconocimiento."));
   form.append(publicationConsent);
  }
  consent=el("label","family-check");const check=document.createElement("input");check.type="checkbox";check.required=true;
  consent.append(check,document.createTextNode("Autorizo el uso de estos datos para gestionar esta comunicación y responder por el correo indicado."));
  form.append(consent);
 }else{
  attention=ratingField("¿Cómo evalúa la atención recibida?");conditions=ratingField("¿Cómo evalúa las instalaciones y condiciones?");
  message=field("Comentarios adicionales (opcional)","textarea",false);message.input.required=false;message.input.placeholder="Puede dejar un comentario libre, si lo desea.";
  form.append(attention.wrap,conditions.wrap,message.wrap);
  form.append(el("p","family-hint","No escriba nombres, teléfonos, correos ni otros datos que permitan identificarle. La participación es voluntaria y anónima."));
 }
 form.append(el("p","family-hint","Este canal no atiende urgencias médicas."));
 const error=el("div","family-error","");error.hidden=true;form.append(error);
 const submit=el("button","family-btn",anonymous?"Enviar encuesta anónima":"Enviar comunicación");submit.type="submit";form.append(submit);
 form.addEventListener("submit",async ev=>{
  ev.preventDefault();if(!form.reportValidity())return;submit.disabled=true;submit.textContent="Enviando…";error.hidden=true;
  const idempotency=crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(20)),x=>x.toString(16).padStart(2,"0")).join("");
  const payload={
   type:item.type,
   full_name:anonymous?"":name.input.value.trim(),
   email:anonymous?"":email.input.value.trim(),
   message:message.input.value.trim(),
   rating_attention:anonymous?Number(attention.input.value):null,
   rating_conditions:anonymous?Number(conditions.input.value):null,
   consent:anonymous?false:consent.querySelector("input").checked,
   publication_consent:item.type==="recognition"?!!publicationConsent?.querySelector("input").checked:false
  };
  try{
  if(item.type==="recognition"){
   const input=form.querySelector('input[type="file"]'),files=[...(input?.files||[])];
   if(files.length>2)throw new Error("Puede adjuntar como máximo 2 archivos.");
   const originals=files.reduce((sum,file)=>sum+file.size,0);
   if(originals>10*1024*1024)throw new Error("El tamaño conjunto de los archivos originales no puede superar 10 MB.");
   payload.attachments=await Promise.all(files.map(prepareAttachment));
   if(payload.attachments.reduce((sum,file)=>sum+file.data.length,0)>840000)throw new Error("Los archivos siguen siendo demasiado grandes después de la compresión. Seleccione archivos más pequeños.");
  }
   const response=await fetch(API+"/api/support",{method:"POST",headers:{"content-type":"application/json","idempotency-key":idempotency},body:JSON.stringify(payload)});
   const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||"No se pudo registrar la comunicación.");
   form.remove();const success=el("div","family-success");
   success.append(el("strong","",anonymous?"Encuesta recibida":"Comunicación registrada"),el("p","",data.message||"La solicitud fue registrada."));
   if(data.tracking_code){success.append(el("p","","Código de seguimiento: "+data.tracking_code));const copy=el("button","family-btn secondary","Copiar código");copy.type="button";copy.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(data.tracking_code);copy.textContent="Código copiado"}catch{copy.textContent=data.tracking_code}});success.append(copy)}
   if(!anonymous)success.append(el("p","family-hint","Si no encuentra el correo de confirmación en la bandeja de entrada principal, revise Spam o Correo no deseado."));
   panel.append(success);
  }catch(e){error.hidden=false;error.textContent=e.message;submit.disabled=false;submit.textContent=anonymous?"Enviar encuesta anónima":"Enviar comunicación"}
 });
 panel.append(form);openSupportModal(panel);
}
function statusLabel(d){
 if(d.status_label)return d.status_label;
 const labels={received:"Recibida",under_review:"Estamos trabajando",answered:"Respuesta institucional emitida",closed:"Cerrada",confirmed:"Confirmada",pending_review:"Pendiente de revisión",cancelled:"Cancelada",rescheduled:"Reprogramada"};
 return labels[d.status]||d.status||"Estado no disponible";
}
function showTracking(mode){
 const complaintOnly=mode==="complaint";
 const panel=el("div","family-booking");panel.append(el("h3","",complaintOnly?"Consultar reclamaciones anteriores":"Consultar mis solicitudes"));
 panel.append(el("p","family-hint",complaintOnly?"Introduzca el código de seguimiento de la reclamación.":"Introduzca el código de seguimiento recibido para consultar una solicitud de turnos, exámenes, Archivo o soporte."));
 const f=field("Código de seguimiento","text");f.input.maxLength=32;f.input.autocomplete="off";
 const btn=el("button","family-btn","Consultar estado");btn.type="button";
 const result=el("div","family-success","");result.hidden=true;const error=el("div","family-error","");error.hidden=true;
 btn.addEventListener("click",async()=>{
  error.hidden=true;result.hidden=true;const code=f.input.value.trim().toUpperCase();
  if(!/^[A-F0-9]{32}$/.test(code)){error.hidden=false;error.textContent="El código debe contener 32 caracteres hexadecimales.";return}
  btn.disabled=true;
  try{
   let data=null,kind="";
   const supportResponse=await fetch(API+"/api/support/"+code,{cache:"no-store"});
   if(supportResponse.ok){data=await supportResponse.json();kind="support"}
   if(complaintOnly&&(!data||data.type!=="complaint"))throw new Error("No se encontró una reclamación con ese código.");
   if(!data&&!complaintOnly){
    const requestResponse=await fetch(API+"/api/requests/"+code,{cache:"no-store"});
    if(requestResponse.ok){data=await requestResponse.json();kind="request"}
   }
   if(!data)throw new Error("No se encontró una solicitud con ese código.");
   result.hidden=false;result.replaceChildren(el("strong","",statusLabel(data)),el("p","",data.note||data.decision||"Consulte esta información mediante el código de seguimiento."));
   if(data.type)result.append(el("p","family-hint","Tipo: "+data.type));
   if(data.received_at||data.receivedAt)result.append(el("p","family-hint","Fecha de recepción: "+(data.received_at||data.receivedAt)));
   if(data.decision)result.append(el("p","",data.decision));
   if(data.response)result.append(el("p","","Respuesta institucional: "+data.response));
   if(data.responded_at)result.append(el("p","family-hint","Fecha de respuesta: "+data.responded_at));
   if(data.due_at)result.append(el("p","family-hint","Fecha límite institucional: "+data.due_at));
   if(kind==="support"&&data.type==="complaint")result.append(el("p","family-hint","Plazo institucional de respuesta: 24 horas, desde las 8:00 a. m. del día de recepción hasta las 8:00 a. m. del día siguiente."));
  }catch(e){error.hidden=false;error.textContent=e.message}
  finally{btn.disabled=false}
 });
 panel.append(f.wrap,btn,error,result);openSupportModal(panel);
}
document.querySelectorAll(".support-list .support-item").forEach((item,index)=>{
 const actionLabel=index<7?"Abrir formulario":"Consultar";
 const action=el("span","support-card-action",actionLabel+" →");
 item.append(action);
 item.classList.add("support-card");
 item.setAttribute("role","button");item.setAttribute("tabindex","0");
 item.setAttribute("aria-label",actionLabel+": "+(item.querySelector("b")?.textContent||"Soporte"));
 const activate=()=>index<7?showForm(categories[index]):showTracking(index===7?"complaint":"all");
 item.addEventListener("click",activate);
 item.addEventListener("keydown",ev=>{if(ev.key==="Enter"||ev.key===" "){ev.preventDefault();activate()}});
});
const style=document.createElement("style");
style.textContent=`
.support-list{grid-template-columns:repeat(2,minmax(0,1fr));gap:13px}
.support-item.support-card{position:relative;min-height:112px;padding:17px 18px 42px;border-radius:13px;cursor:pointer;transition:border-color .16s,box-shadow .16s,transform .16s;outline:none}
.support-item.support-card:hover,.support-item.support-card:focus-visible{border-color:#9bbbd4;box-shadow:0 8px 22px rgba(18,59,99,.09);transform:translateY(-2px)}
.support-item.support-card:focus-visible{outline:3px solid #e6ad4c;outline-offset:2px}
.support-card-action{position:absolute;left:60px;bottom:14px;color:#1769aa;font-size:11px;font-weight:800}
.support-modal-backdrop{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;padding:14px;background:rgba(9,30,48,.48);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.support-modal-dialog{position:relative;width:min(100%,590px);max-height:min(90dvh,780px);overflow:auto;padding:24px;border:1px solid #c9dce9;border-radius:17px;background:#fff;box-shadow:0 22px 70px rgba(5,29,49,.3)}
.support-modal-dialog .family-booking{margin:0;padding:0;border:0;background:transparent}
.support-modal-dialog .family-booking h3{padding-right:40px;color:#123b63;font-size:21px}
.support-modal-close{position:sticky;float:right;top:0;z-index:2;width:36px;height:36px;border:1px solid #dce7ee;border-radius:50%;background:#fff;color:#31536b;font-size:23px;line-height:1}
.support-modal-dialog .family-field{font-size:12px}
.support-modal-dialog .family-field input,.support-modal-dialog .family-field textarea{min-height:44px}
.support-modal-dialog .family-field textarea{min-height:125px}
.support-modal-dialog .family-btn{min-height:44px}
@media(max-width:600px){.support-list{grid-template-columns:1fr}.support-modal-backdrop{padding:9px}.support-modal-dialog{padding:19px 15px;max-height:93dvh;border-radius:14px}}
@media(prefers-reduced-motion:reduce){.support-item.support-card{transition:none}}
.support-list .family-btn{margin-top:10px}.family-booking{margin:18px 0;padding:18px;border:1px solid #d9e5ef;border-radius:16px;background:#f8fbfe;color:#183b59}.family-field{display:flex;flex-direction:column;gap:6px;margin:10px 0;font-size:13px;font-weight:650}.family-field input,.family-field textarea,.family-field select{width:100%;box-sizing:border-box;border:1px solid #c8d7e4;border-radius:9px;padding:11px;background:#fff;color:#193b58;font:inherit;font-weight:400}.family-field textarea{min-height:110px}.family-check{display:flex;gap:9px;align-items:flex-start;margin:12px 0;font-size:12px}.family-check input{width:20px;height:20px;flex:none}.family-actions{display:flex;gap:9px;flex-wrap:wrap}.family-btn{border:0;border-radius:10px;padding:11px 15px;background:#1769aa;color:white;font-weight:700;cursor:pointer}.family-btn.secondary{background:#e7eff6;color:#174b76}.family-btn:disabled{opacity:.5}.family-hint{font-size:12px;color:#5b7083}.family-error{background:#fff1f0;color:#8f2525;padding:10px;border-radius:9px;margin-top:10px}.family-success{background:#eaf7f0;color:#145b42;padding:14px;border-radius:10px;margin-top:12px;overflow-wrap:anywhere}`;
document.head.append(style);
})();