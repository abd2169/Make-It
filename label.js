/* ===== NUTRITION LABEL SCANNER (Custom tab) ===== */
// Adds a "Scan nutrition label" box above the Custom form. Needs food.js loaded first.
const _paneHtmlBase=paneHtml;
paneHtml=function(){return (PANE==="custom"?labelUI():"")+_paneHtmlBase()};

function labelUI(){
  return `<div style="border:1px dashed #9cc4b2;border-radius:12px;padding:12px;margin-bottom:12px;background:#fff">
  <b>📷 Scan nutrition label</b>
  <p class="muted"><small>${S.settings.aikey?"Uses your Claude key for best accuracy.":"Reads the label on your device, no key needed. Add a Claude key in Profile for better accuracy."}</small></p>
  <input type="file" accept="image/*" capture="environment" onchange="labelPick(this.files[0])">
  <p id="lbmsg" class="muted"></p></div>`;
}
function loadScript(url,isLoaded){
  return new Promise((ok,no)=>{if(isLoaded())return ok();const s=document.createElement("script");s.src=url;s.onload=ok;s.onerror=()=>no(new Error("couldn't load the reader library (check your connection)"));document.head.appendChild(s)});
}

/* Turn raw label text into per-100g values */
function parseLabel(raw){
  const t=String(raw||"").toLowerCase().replace(/(\d),(\d)/g,"$1.$2").replace(/\s+/g," ");
  const num=re=>{const m=t.match(re);return m?parseFloat(m[1]):null};
  let c=num(/(\d+(?:\.\d+)?)\s*kcal/);
  if(c==null){const kj=num(/(\d+(?:\.\d+)?)\s*kj/);if(kj!=null)c=kj/4.184}
  if(c==null)c=num(/calories\D{0,6}(\d+(?:\.\d+)?)/);
  let p=num(/protein\D{0,12}?(\d+(?:\.\d+)?)\s*g/),cb=num(/carbohydrate\D{0,15}?(\d+(?:\.\d+)?)\s*g/),f=num(/fat\D{0,12}?(\d+(?:\.\d+)?)\s*g/);
  if(c==null&&p==null&&cb==null&&f==null)return null;
  const sv=num(/serving size[^()]*?\(?\s*(\d+(?:\.\d+)?)\s*g/);
  let basis="assumed",k=1;
  if(/100\s*(g|ml)/.test(t))basis="per100";
  else if(sv>0){basis="serving";k=100/sv}
  const v=x=>x==null?null:Math.round(x*k*10)/10;
  return {c:v(c),p:v(p),cb:v(cb),f:v(f),basis,serving:basis==="serving"?sv:null,name:null};
}

/* Claude vision path */
const LBLPROMPT='Read the nutrition facts on this food label. Respond with ONLY JSON and no other text: {"name":string or null,"kcal":number,"protein":number,"carbs":number,"fat":number,"per_100g":true or false,"serving_g":number or null}. Use the per 100g column if there is one (per_100g true). If only per-serving values are shown, give those values, set per_100g to false and serving_g to the serving size in grams. Use null for anything you cannot read. If this is not a nutrition label, respond with {}.';
async function labelAI(b64){
  const r=await fetch("https://api.anthropic.com/v1/messages",{method:"POST",
    headers:{"content-type":"application/json","x-api-key":S.settings.aikey,"anthropic-version":"2023-06-01","anthropic-dangerous-direct-browser-access":"true"},
    body:JSON.stringify({model:"claude-sonnet-5-5",max_tokens:500,messages:[{role:"user",content:[{type:"image",source:{type:"base64",media_type:"image/jpeg",data:b64}},{type:"text",text:LBLPROMPT}]}]})});
  const j=await r.json();
  if(!r.ok)throw new Error((j.error&&j.error.message)||("API error "+r.status));
  const txt=(j.content||[]).filter(x=>x.type==="text").map(x=>x.text).join("");
  const o=JSON.parse(txt.slice(txt.indexOf("{"),txt.lastIndexOf("}")+1));
  if(o.kcal==null&&o.protein==null&&o.carbs==null&&o.fat==null)return null;
  const per100=o.per_100g!==false,sv=+o.serving_g,k=per100?1:(sv>0?100/sv:1);
  const v=x=>x==null?null:Math.round(+x*k*10)/10;
  return {c:v(o.kcal),p:v(o.protein),cb:v(o.carbs),f:v(o.fat),basis:per100?"per100":(sv>0?"serving":"assumed"),serving:(!per100&&sv>0)?sv:null,name:o.name||null};
}

/* On-device OCR path (Tesseract.js) */
async function labelOCR(b64){
  await loadScript("https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js",()=>window.Tesseract);
  const res=await Tesseract.recognize("data:image/jpeg;base64,"+b64,"eng");
  return parseLabel(res.data.text);
}

async function labelPick(file){
  if(!file)return;const m=$("#lbmsg");m.textContent="Reading label… the first on-device scan can take a little while.";
  try{
    const b64=await toJpeg(file);let r=null,note="";
    if(S.settings.aikey){try{r=await labelAI(b64)}catch(e){note=" (Claude failed: "+e.message+". Used on-device reader instead.)";r=await labelOCR(b64)}}
    else r=await labelOCR(b64);
    if(!r){m.innerHTML='<span class="err">Couldn\'t find a nutrition table. Try a sharper, well-lit, straight-on photo, or type the numbers.</span>';return}
    fillLabel(r,note);
  }catch(e){m.innerHTML='<span class="err">'+esc(e.message)+'</span>'}
}
function fillLabel(r,note){
  const set=(id,v)=>{if(v!=null&&$(id))$(id).value=v};
  set("#c_c",r.c!=null?r0(r.c):null);set("#c_p",r.p);set("#c_cb",r.cb);set("#c_f",r.f);
  if(r.name&&$("#c_n")&&!$("#c_n").value)$("#c_n").value=r.name;
  if(r.serving)set("#c_g",r.serving);
  const how=r.basis==="per100"?"per 100g":r.basis==="serving"?`converted from a ${r.serving}g serving to per 100g`:"couldn't tell if these are per 100g or per serving, so I assumed per 100g";
  const miss=[["calories",r.c],["protein",r.p],["carbs",r.cb],["fat",r.f]].filter(x=>x[1]==null).map(x=>x[0]);
  $("#lbmsg").innerHTML=`Filled in (${how}).${miss.length?" Couldn't read: "+miss.join(", ")+".":""} <b>Check every number against the pack</b>, add a name, then tap Add.${esc(note||"")}`;
}