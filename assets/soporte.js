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
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
function field(label,type,required=true){const l=el("label","family-field");l.append(el("span","",label));const i=document.createElement(type==="textarea"?"textarea":"input");if(type!=="textarea")i.type=type;i.required=required;i.maxLength=type==="textarea"?3000:254;l.append(i);return {wrap:l,input:i}}
function showForm(item){
 requestRoot.replaceChildren();trackingRoot.replaceChildren();
 const panel=el("div","family-booking");panel.append(el("h3","",item.label));
 panel.append(el("p","family-hint","Complete los datos para que el hospital pueda revisar y responder su comunicación."));
 const form=document.createElement("form"),name=field("Nombre y apellidos","text"),email=field("Correo electrónico","email"),message=field("Describa su comunicación","textarea");
 email.input.autocomplete="email";name.input.autocomplete="name";message.input.minLength=8;
 form.append(name.wrap,email.wrap,message.wrap);
 if(item.type==="satisfaction"){
  const rating=el("label","family-field");rating.append(el("span","","Califique su experiencia"));
  const select=document.createElement("select");select.required=true;select.append(new Option("Seleccione una valoración",""));
  ["1 · Muy insatisfecho","2 · Insatisfecho","3 · Regular","4 · Satisfecho","5 · Muy satisfecho"].forEach((v,i)=>select.append(new Option(v,String(i+1))));
  rating.append(select);form.append(rating);form.dataset.rating="1";
  select.addEventListener("change",()=>form.dataset.ratingValue=select.value);
 }
 const consentLabel=el("label","family-check"),consent=document.createElement("input");consent.type="checkbox";consent.required=true;
 consentLabel.append(consent,document.createTextNode("Autorizo el uso de estos datos para gestionar esta comunicación y responder por el correo indicado."));
 form.append(consentLabel,el("p","family-hint","No incluya contraseñas ni información clínica detallada. Este canal no atiende urgencias médicas."));
 const error=el("div","family-error","");error.hidden=true;form.append(error);
 const submit=el("button","family-btn","Enviar comunicación");submit.type="submit";form.append(submit);
 form.addEventListener("submit",async ev=>{
  ev.preventDefault();if(!form.reportValidity())return;submit.disabled=true;submit.textContent="Enviando…";error.hidden=true;
  const idempotency=crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(20)),x=>x.toString(16).padStart(2,"0")).join("");
  try{
   const response=await fetch(API+"/api/support",{method:"POST",headers:{"content-type":"application/json","idempotency-key":idempotency},body:JSON.stringify({type:item.type,full_name:name.input.value.trim(),email:email.input.value.trim(),message:message.input.value.trim(),rating:form.dataset.ratingValue?Number(form.dataset.ratingValue):null,consent:consent.checked})});
   const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||"No se pudo registrar la comunicación.");
   form.remove();const success=el("div","family-success");success.append(el("strong","","Comunicación registrada"),el("p","",data.message||"Conserve el código de seguimiento."));
   if(data.tracking_code){success.append(el("p","","Código de seguimiento: "+data.tracking_code));const copy=el("button","family-btn secondary","Copiar código");copy.type="button";copy.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(data.tracking_code);copy.textContent="Código copiado"}catch{copy.textContent=data.tracking_code}});success.append(copy)success.append(el("p","family-hint","Si no encuentra el correo de confirmación en la bandeja de entrada principal, revise las carpetas Spam o Correo no deseado y, si corresponde, la pestaña Promociones."));}
   panel.append(success);
  }catch(e){error.hidden=false;error.textContent=e.message;submit.disabled=false;submit.textContent="Enviar comunicación"}
 });
 panel.append(form);requestRoot.append(panel);panel.scrollIntoView({behavior:"smooth",block:"start"});
}
function showTracking(){
 requestRoot.replaceChildren();trackingRoot.replaceChildren();
 const panel=el("div","family-booking");panel.append(el("h3","","Consultar una comunicación"),el("p","family-hint","Introduzca el código de seguimiento recibido al enviar su comunicación."));
 const f=field("Código de seguimiento","text");f.input.maxLength=32;f.input.autocomplete="off";
 const btn=el("button","family-btn","Consultar estado");btn.type="button";const result=el("div","family-success","");result.hidden=true;const error=el("div","family-error","");error.hidden=true;
 btn.addEventListener("click",async()=>{error.hidden=true;result.hidden=true;const code=f.input.value.trim().toUpperCase();if(!/^[A-F0-9]{32}$/.test(code)){error.hidden=false;error.textContent="El código debe contener 32 caracteres hexadecimales.";return}
 try{const r=await fetch(API+"/api/support/"+code,{cache:"no-store"}),d=await r.json();if(!r.ok)throw new Error(d.error||"No se encontró la comunicación.");result.hidden=false;result.textContent="Estado: "+d.status+". "+(d.note||"") }catch(e){error.hidden=false;error.textContent=e.message}});
 panel.append(f.wrap,btn,error,result);trackingRoot.append(panel);panel.scrollIntoView({behavior:"smooth",block:"start"});
}
document.querySelectorAll(".support-list .support-item").forEach((item,index)=>{
 const label=item.querySelector("strong")?.textContent||item.querySelector("b")?.textContent||"Soporte";
 const action=el("button","family-btn secondary",index<7?"Abrir formulario":"Consultar");
 action.type="button";action.addEventListener("click",()=>index<7?showForm(categories[index]):showTracking());
 const detail=item.querySelector("div")||item;detail.append(action);
});
const style=document.createElement("style");
style.textContent=".support-list .family-btn{margin-top:10px}.family-booking{margin:18px 0;padding:18px;border:1px solid #d9e5ef;border-radius:16px;background:#f8fbfe;color:#183b59}.family-field{display:flex;flex-direction:column;gap:6px;margin:10px 0;font-size:13px;font-weight:650}.family-field input,.family-field textarea,.family-field select{width:100%;box-sizing:border-box;border:1px solid #c8d7e4;border-radius:9px;padding:11px;background:#fff;color:#193b58;font:inherit;font-weight:400}.family-field textarea{min-height:110px}.family-check{display:flex;gap:9px;align-items:flex-start;margin:12px 0;font-size:12px}.family-check input{width:20px;height:20px;flex:none}.family-actions{display:flex;gap:9px;flex-wrap:wrap}.family-btn{border:0;border-radius:10px;padding:11px 15px;background:#1769aa;color:white;font-weight:700;cursor:pointer}.family-btn.secondary{background:#e7eff6;color:#174b76}.family-btn:disabled{opacity:.5}.family-hint{font-size:12px;color:#5b7083}.family-error{background:#fff1f0;color:#8f2525;padding:10px;border-radius:9px;margin-top:10px}.family-success{background:#eaf7f0;color:#145b42;padding:14px;border-radius:10px;margin-top:12px;overflow-wrap:anywhere}";
document.head.append(style);
})();