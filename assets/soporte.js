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
function ratingField(label){const l=el("label","family-field");l.append(el("span","",label));const s=document.createElement("select");s.required=true;s.append(new Option("Seleccione una valoración",""));["1 · Muy insatisfecho","2 · Insatisfecho","3 · Regular","4 · Satisfecho","5 · Muy satisfecho"].forEach((v,i)=>s.append(new Option(v,String(i+1))));l.append(s);return {wrap:l,input:s}}
function showForm(item){
 requestRoot.replaceChildren();trackingRoot.replaceChildren();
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
   attachLabel.append(attachInput,el("small","family-hint","Hasta 2 archivos. Formatos: JPG, PNG, PDF o Word. Tamaño máximo: 300 KB por archivo."));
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
   if(files.length>2){error.hidden=false;error.textContent="Puede adjuntar como máximo 2 archivos.";submit.disabled=false;submit.textContent="Enviar comunicación";return}
   if(files.some(file=>file.size>300*1024)){error.hidden=false;error.textContent="Cada archivo debe pesar 300 KB o menos.";submit.disabled=false;submit.textContent="Enviar comunicación";return}
   const total=files.reduce((sum,file)=>sum+file.size,0);
   if(total>600*1024){error.hidden=false;error.textContent="El tamaño total de los archivos no puede superar 600 KB.";submit.disabled=false;submit.textContent="Enviar comunicación";return}
   payload.attachments=await Promise.all(files.map(file=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve({name:file.name,type:file.type,data:String(reader.result)});reader.onerror=()=>reject(new Error("No se pudo leer uno de los archivos."));reader.readAsDataURL(file)})));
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
 panel.append(form);requestRoot.append(panel);panel.scrollIntoView({behavior:"smooth",block:"start"});
}
function statusLabel(d){
 if(d.status_label)return d.status_label;
 const labels={received:"Recibida",under_review:"Estamos trabajando",answered:"Respuesta institucional emitida",closed:"Cerrada",confirmed:"Confirmada",pending_review:"Pendiente de revisión",cancelled:"Cancelada",rescheduled:"Reprogramada"};
 return labels[d.status]||d.status||"Estado no disponible";
}
function showTracking(mode){
 requestRoot.replaceChildren();trackingRoot.replaceChildren();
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
   if(kind==="support"&&data.type==="complaint")result.append(el("p","family-hint","Plazo institucional de respuesta: 24 horas, desde las 8:00 a. m. del día de recepción hasta las 8:00 a. m. del día siguiente."));
  }catch(e){error.hidden=false;error.textContent=e.message}
  finally{btn.disabled=false}
 });
 panel.append(f.wrap,btn,error,result);trackingRoot.append(panel);panel.scrollIntoView({behavior:"smooth",block:"start"});
}
document.querySelectorAll(".support-list .support-item").forEach((item,index)=>{
 const label=item.querySelector("strong")?.textContent||item.querySelector("b")?.textContent||"Soporte";
 const action=el("button","family-btn secondary",index<7?"Abrir formulario":"Consultar");
 action.type="button";action.addEventListener("click",()=>index<7?showForm(categories[index]):showTracking(index===7?"complaint":"all"));
 const detail=item.querySelector("div")||item;detail.append(action);
});
const style=document.createElement("style");
style.textContent=".support-list .family-btn{margin-top:10px}.family-booking{margin:18px 0;padding:18px;border:1px solid #d9e5ef;border-radius:16px;background:#f8fbfe;color:#183b59}.family-field{display:flex;flex-direction:column;gap:6px;margin:10px 0;font-size:13px;font-weight:650}.family-field input,.family-field textarea,.family-field select{width:100%;box-sizing:border-box;border:1px solid #c8d7e4;border-radius:9px;padding:11px;background:#fff;color:#193b58;font:inherit;font-weight:400}.family-field textarea{min-height:110px}.family-check{display:flex;gap:9px;align-items:flex-start;margin:12px 0;font-size:12px}.family-check input{width:20px;height:20px;flex:none}.family-actions{display:flex;gap:9px;flex-wrap:wrap}.family-btn{border:0;border-radius:10px;padding:11px 15px;background:#1769aa;color:white;font-weight:700;cursor:pointer}.family-btn.secondary{background:#e7eff6;color:#174b76}.family-btn:disabled{opacity:.5}.family-hint{font-size:12px;color:#5b7083}.family-error{background:#fff1f0;color:#8f2525;padding:10px;border-radius:9px;margin-top:10px}.family-success{background:#eaf7f0;color:#145b42;padding:14px;border-radius:10px;margin-top:12px;overflow-wrap:anywhere}";
document.head.append(style);
})();