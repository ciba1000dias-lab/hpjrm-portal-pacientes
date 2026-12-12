(() => {
  "use strict";
  const API = "https://hpjrm-portal-pacientes-api-dev.ciba-1000dias-125.workers.dev";
  const municipalities = ["Bahía Honda","Mariel","Guanajay","Caimito","Bauta","Artemisa","San Antonio de los Baños","Güira de Melena","Alquízar","Candelaria","San Cristóbal","Otra provincia"];
  const style = document.createElement("style");
  style.textContent = `
    .family-booking{margin-top:16px;padding:18px;border:1px solid #d9e5ef;border-radius:16px;background:#f8fbfe;color:#183b59}
    .family-booking h3{margin:0 0 6px;font-size:19px}.family-booking p{line-height:1.5}
    .family-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
    .family-field{display:flex;flex-direction:column;gap:5px;margin:8px 0;font-size:13px;font-weight:650}
    .family-field input,.family-field select,.family-field textarea{width:100%;box-sizing:border-box;border:1px solid #c8d7e4;border-radius:9px;padding:11px;background:#fff;color:#193b58;font:inherit;font-weight:400}
    .family-field textarea{min-height:76px;resize:vertical}
    .family-actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:12px}
    .family-btn{border:0;border-radius:10px;padding:11px 15px;background:#1769aa;color:white;font-weight:700;cursor:pointer}
    .family-btn.secondary{background:#e7eff6;color:#174b76}.family-btn:disabled{opacity:.45;cursor:not-allowed}
    .family-hint{font-size:12px;color:#5b7083;font-weight:400}.family-error{color:#a52a2a;background:#fff1f0;padding:10px;border-radius:9px;margin-top:10px}
    .family-success{color:#145b42;background:#eaf7f0;padding:12px;border-radius:10px;margin-top:12px;overflow-wrap:anywhere}
    .family-radio{display:flex;gap:14px;flex-wrap:wrap;font-size:14px;font-weight:500}
    .family-radio label{display:flex;align-items:center;gap:6px}
    @media(max-width:640px){.family-grid{grid-template-columns:1fr}.family-booking{padding:14px}}
  `;
  document.head.append(style);
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
  const button=(text,cls="")=>{const b=el("button","family-btn "+cls,text);b.type="button";return b};
  const field=(label,type="text",required=false)=>{const wrap=el("label","family-field");wrap.append(el("span","",label));const input=document.createElement(type==="textarea"?"textarea":"input");if(type!=="textarea")input.type=type;input.required=required;wrap.append(input);return {wrap,input};};
  const selectField=(label,values,required=true)=>{const wrap=el("label","family-field");wrap.append(el("span","",label));const s=document.createElement("select");s.required=required;s.append(new Option("Seleccione…",""));values.forEach(v=>s.append(new Option(v,v)));wrap.append(s);return {wrap,input:s};};
  const ageText=(birth)=>{if(!birth)return "Se calculará automáticamente.";const b=new Date(birth+"T12:00:00"),now=new Date();if(Number.isNaN(b.getTime())||b>now)return "Fecha no válida.";let y=now.getFullYear()-b.getFullYear(),m=now.getMonth()-b.getMonth();if(now.getDate()<b.getDate())m--;if(m<0){y--;m+=12;}return y>0?y+" años y "+m+" meses":m+" meses";};
  const randomKey=()=>crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(20)),x=>x.toString(16).padStart(2,"0")).join("");
  function buildFamilyForm({service,date,endpoint,archive=false}) {
    const panel=el("div","family-booking");
    panel.append(el("h3","",archive?"Solicitud de resumen de historia clínica":"Datos para solicitar el turno"));
    panel.append(el("p","family-hint",archive?"La solicitud será recibida por Archivo y revisada antes de su aprobación.":"Complete los datos del paciente y elija cómo desea recibir las notificaciones."));
    const form=document.createElement("form");
    const grid=el("div","family-grid");
    const name=field("Nombre y apellidos del paciente","text",true);name.input.maxLength=160;name.input.autocomplete="name";
    const dob=field("Fecha de nacimiento","date",true);dob.input.max=new Date().toISOString().slice(0,10);
    const age=el("div","family-field");age.append(el("span","","Edad calculada"),el("span","family-hint",ageText("")));
    dob.input.addEventListener("change",()=>age.lastChild.textContent=ageText(dob.input.value));
    const address=field("Dirección particular","text",true);address.input.maxLength=300;address.input.autocomplete="street-address";
    const municipality=selectField("Municipio",municipalities,true);
    [name,dob,address,municipality].forEach(x=>grid.append(x.wrap));form.append(grid,age);
    let reason=null,referral=null;
    if(service?.category==="consulta"){
      reason=field("Motivo de consulta (una oración)","textarea",true);reason.input.maxLength=500;form.append(reason.wrap);
      const group=el("fieldset","family-field");group.append(el("legend","","¿Cuenta con remisión a esta especialidad?"));
      const radios=el("div","family-radio");
      const yes=document.createElement("input");yes.type="radio";yes.name="referral";yes.value="yes";yes.required=true;
      const no=document.createElement("input");no.type="radio";no.name="referral";no.value="no";
      const yl=el("label");yl.append(yes,document.createTextNode("Sí"));
      const nl=el("label");nl.append(no,document.createTextNode("No"));
      radios.append(yl,nl);group.append(radios);form.append(group);
      referral={yes,no};
      no.addEventListener("change",()=>{submit.disabled=true;error.textContent="Para solicitar una consulta médica debe contar con remisión al servicio."});
      yes.addEventListener("change",()=>{submit.disabled=false;error.textContent=""});
    }
    form.append(el("h3","","Canal de notificación"));
    const phone=field("Teléfono (opcional)","tel",false);phone.input.autocomplete="tel";form.append(phone.wrap);
    const channelGroup=el("div","family-radio");
    const emailRadio=document.createElement("input");emailRadio.type="radio";emailRadio.name="channel";emailRadio.value="email";emailRadio.checked=true;
    const tgRadio=document.createElement("input");tgRadio.type="radio";tgRadio.name="channel";tgRadio.value="telegram";
    const er=el("label");er.append(emailRadio,document.createTextNode("Correo electrónico"));
    const tr=el("label");tr.append(tgRadio,document.createTextNode("Telegram"));
    channelGroup.append(er,tr);form.append(channelGroup);
    const email=field("Correo electrónico válido","email",true);email.input.autocomplete="email";form.append(email.wrap);
    const tgPanel=el("div","family-booking");tgPanel.hidden=true;tgPanel.style.marginTop="8px";tgPanel.style.background="#fff";
    tgPanel.append(el("p","family-hint","Telegram requiere que abra el bot institucional y pulse Iniciar. El teléfono no sustituye esta vinculación."));
    const linkBtn=button("Vincular Telegram","secondary"),verifyBtn=button("Verificar vinculación","secondary");verifyBtn.disabled=true;
    const tgStatus=el("p","family-hint","Telegram aún no está vinculado.");tgPanel.append(linkBtn,verifyBtn,tgStatus);form.append(tgPanel);
    let telegramCode=null,tgAnchor=null;
    const toggle=()=>{const tg=tgRadio.checked;email.wrap.hidden=tg;email.input.required=!tg;tgPanel.hidden=!tg;};
    emailRadio.addEventListener("change",toggle);tgRadio.addEventListener("change",toggle);
    linkBtn.addEventListener("click",async()=>{linkBtn.disabled=true;tgStatus.textContent="Preparando enlace…";try{const r=await fetch(API+"/api/telegram/link",{method:"POST"});const d=await r.json();if(!r.ok)throw new Error(d.error||"No se pudo iniciar Telegram.");telegramCode=d.code;verifyBtn.disabled=false;tgStatus.textContent="Abra el bot, pulse Iniciar y luego regrese para verificar.";if(tgAnchor)tgAnchor.remove();tgAnchor=document.createElement("a");tgAnchor.href=d.start_url;tgAnchor.target="_blank";tgAnchor.rel="noopener noreferrer";tgAnchor.className="family-btn secondary";tgAnchor.textContent="Abrir Telegram";tgPanel.insertBefore(tgAnchor,verifyBtn);}catch(e){tgStatus.textContent=e.message;}finally{linkBtn.disabled=false;}});
    verifyBtn.addEventListener("click",async()=>{if(!telegramCode)return;verifyBtn.disabled=true;try{const r=await fetch(API+"/api/telegram/link-status?code="+encodeURIComponent(telegramCode));const d=await r.json();if(d.linked){tgStatus.textContent="Telegram vinculado correctamente.";tgStatus.style.color="#145b42";}else{tgStatus.textContent=d.expired?"El enlace expiró. Genere uno nuevo.":"Aún no se ha recibido el mensaje de inicio del bot.";verifyBtn.disabled=false;}}catch(e){tgStatus.textContent="No se pudo verificar la vinculación.";verifyBtn.disabled=false;}});
    const error=el("div","family-error","");error.hidden=true;form.append(error);
    const submit=button(archive?"Enviar solicitud a Archivo":"Confirmar solicitud");submit.type="submit";
    if(referral)submit.disabled=true;
    form.append(el("p","family-hint","Los datos personales se transmitirán al sistema institucional protegido. No se mostrarán en la agenda pública."));
    const actions=el("div","family-actions");actions.append(submit);form.append(actions);
    form.addEventListener("submit",async ev=>{
      ev.preventDefault();error.hidden=false;error.textContent="Procesando…";submit.disabled=true;
      const channel=tgRadio.checked?"telegram":"email";
      const payload={patient:{full_name:name.input.value.trim(),birth_date:dob.input.value,address:address.input.value.trim(),municipality:municipality.input.value},
        contact:{channel,email:channel==="email"?email.input.value.trim():null,phone:phone.input.value.trim()||null,telegram_link_code:channel==="telegram"?telegramCode:null},
        reason:reason?.input.value.trim()||null,has_referral:referral?referral.yes.checked:false};
      if(channel==="telegram"&&!telegramCode){error.textContent="Vincule Telegram antes de enviar la solicitud.";submit.disabled=false;return;}
      if(channel==="telegram"&&tgStatus.textContent!=="Telegram vinculado correctamente."){error.textContent="Verifique la vinculación de Telegram antes de continuar.";submit.disabled=false;return;}
      if(referral&&!referral.yes.checked){error.textContent="Para solicitar una consulta médica debe contar con remisión.";submit.disabled=true;return;}
      if(!form.reportValidity()){error.textContent="Revise los campos obligatorios.";submit.disabled=false;return;}
      if(service){payload.service_id=service.id;payload.date=date;}
      if(archive&&service?.id)payload.service_id=service.id;
      try{
        const response=await fetch(API+endpoint,{method:"POST",headers:{"content-type":"application/json","idempotency-key":randomKey()},body:JSON.stringify(payload)});
        const result=await response.json();
        if(!response.ok)throw new Error(result.error||"No se pudo completar la solicitud.");
        form.replaceChildren();
        const success=el("div","family-success");
        success.append(el("strong","",archive?"Solicitud recibida":"Turno confirmado automáticamente"));
        success.append(el("p","",result.message||"La solicitud se procesó correctamente."));
        if(result.tracking_code)success.append(el("p","","Código de seguimiento: "+result.tracking_code));
        success.append(el("p","family-hint","Guarde este código. Podrá consultar el estado desde Soporte y retroalimentación."));
        panel.append(success);
      }catch(e){error.textContent=e.message;error.hidden=false;submit.disabled=false;}
    });
    panel.append(form);
    return panel;
  }
  function attach(target,service,date){
    if(!target||!service||!date)return;
    target.querySelector(".family-booking-trigger")?.remove();
    target.querySelector(".family-booking")?.remove();
    const trigger=button("Solicitar este turno");trigger.classList.add("family-booking-trigger");
    trigger.addEventListener("click",()=>{target.querySelector(".family-booking")?.remove();target.append(buildFamilyForm({service,date,endpoint:"/api/appointments"}));trigger.disabled=true;});
    target.append(trigger);
  }
  function attachArchive(root){
    if(!root||root.dataset.archiveForm==="1")return;root.dataset.archiveForm="1";
    const summary=root.querySelectorAll(".archive-accordion")[1];
    if(!summary)return;
    const detail=summary.querySelector(".archive-detail");if(!detail)return;
    const trigger=button("Solicitar resumen de historia clínica");
    trigger.addEventListener("click",()=>{detail.querySelector(".family-booking")?.remove();detail.append(buildFamilyForm({service:{id:"summary-hc",category:"archivo"},endpoint:"/api/archive/summary",archive:true}));trigger.disabled=true;});
    detail.append(trigger);
  }
  function attachTracking(root){
    if(!root||root.dataset.trackingForm==="1")return;root.dataset.trackingForm="1";
    const panel=el("div","family-booking");panel.append(el("h3","","Consultar mis solicitudes"));
    panel.append(el("p","family-hint","Introduzca el código de seguimiento para consultar el estado administrativo. Para cancelar o reprogramar un turno también deberá verificar la fecha de nacimiento."));
    const code=field("Código de seguimiento","text",true);code.input.maxLength=32;code.input.autocomplete="off";
    const dob=field("Fecha de nacimiento (para gestionar un turno)","date",false);
    const date=field("Nueva fecha (para reprogramar)","date",false);date.input.min=new Date().toISOString().slice(0,10);
    const error=el("div","family-error","");error.hidden=true;
    const result=el("div","family-success","");result.hidden=true;
    const lookup=button("Consultar estado"),cancel=button("Cancelar turno","secondary"),reschedule=button("Reprogramar turno","secondary");
    cancel.disabled=true;reschedule.disabled=true;
    lookup.addEventListener("click",async()=>{error.hidden=true;result.hidden=true;const c=code.input.value.trim().toUpperCase();if(!/^[A-F0-9]{32}$/.test(c)){error.hidden=false;error.textContent="El código debe tener 32 caracteres hexadecimales.";return;}try{const r=await fetch(API+"/api/requests/"+c);const d=await r.json();if(!r.ok)throw new Error(d.error||"No se encontró la solicitud.");result.hidden=false;result.textContent="Estado: "+d.status+". "+(d.note||"")+(d.service?" Servicio: "+d.service+".":"")+(d.date?" Fecha: "+d.date+".":"");cancel.disabled=!d.service||d.status!=="confirmed";reschedule.disabled=!d.service||d.status!=="confirmed";}catch(e){error.hidden=false;error.textContent=e.message;}});
    cancel.addEventListener("click",()=>manage("cancel"));
    reschedule.addEventListener("click",()=>manage("reschedule"));
    async function manage(action){error.hidden=true;if(!dob.input.value){error.hidden=false;error.textContent="Indique la fecha de nacimiento para verificar la solicitud.";return;}if(action==="reschedule"&&!date.input.value){error.hidden=false;error.textContent="Seleccione la nueva fecha.";return;}try{const c=code.input.value.trim().toUpperCase();const r=await fetch(API+"/api/requests/"+c+"/"+action,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({birth_date:dob.input.value,date:date.input.value})});const d=await r.json();if(!r.ok)throw new Error(d.error||"No se pudo completar la operación.");result.hidden=false;result.textContent=d.message+(d.date?" Nueva fecha: "+d.date:"");cancel.disabled=true;reschedule.disabled=true;}catch(e){error.hidden=false;error.textContent=e.message;}}
    panel.append(code.wrap,dob.wrap,date.wrap,el("div","family-actions"),error,result);
    const actions=panel.querySelector(".family-actions");actions.append(lookup,cancel,reschedule);
    root.append(panel);
  }
  window.HPJRMBooking={attach,attachArchive,attachTracking};
})();