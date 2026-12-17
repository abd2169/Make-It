/* ===== CAMERA SCANNERS — everything runs on your device, no API key ===== */
let scan=null,BCRES=null,PLATE=[],busy=false,lastKey=null,lastPlate="",OCRW=null,CLIP=null;
const TESS_URL="https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
const ZX_URL="https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js";
const CLIP_URL="https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2";

function loadScript(url,isLoaded){
  return new Promise((ok,no)=>{if(isLoaded())return ok();const s=document.createElement("script");s.src=url;s.onload=ok;s.onerror=()=>no(new Error("couldn't load a helper library (check your internet connection)"));document.head.appendChild(s)});
}
const note=(t,err)=>{const m=$("#scanmsg");if(m)m.innerHTML=err?'<span class="err">'+esc(t)+'</span>':esc(t)};
function camErr(e){
  const n=e&&e.name;
  if(!window.isSecureContext)return "This page isn't secure, so the browser blocks the camera. Open the app from its https:// link (your GitHub Pages address), or from http://localhost.";
  if(n==="NotAllowedError"||n==="SecurityError")return "Camera permission is blocked. Tap the lock icon in the address bar, allow Camera for this site, then try again.";
  if(n==="NotFoundError"||n==="OverconstrainedError")return "No camera was found on this device.";
  if(n==="NotReadableError")return "The camera is busy. Close other apps or tabs that are using it, then try again.";
  if(n==="NotSupportedError")return "This browser can't use the camera here. Try Chrome or Safari from your https:// link.";
  return "Couldn't start the camera ("+((e&&(e.message||e.name))||"unknown")+").";
}
async function openCam(){
  const v=$("#vid");
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){const e=new Error("no mediaDevices");e.name="NotSupportedError";throw e}
  const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:1920},height:{ideal:1080}}});
  v.hidden=false;v.srcObject=stream;await v.play();return stream;
}
function stopScan(){
  if(!scan)return;
  try{clearInterval(scan.timer)}catch{}
  try{scan.stream&&scan.stream.getTracks().forEach(t=>t.stop())}catch{}
  try{scan.reader&&scan.reader.reset()}catch{}
  scan=null;busy=false;const v=$("#vid");if(v){v.hidden=true;v.srcObject=null}
}
function grab(max){
  const v=$("#vid");if(!v||!v.videoWidth)return null;
  const s=Math.min(1,max/Math.max(v.videoWidth,v.videoHeight)),c=document.createElement("canvas");
  c.width=r0(v.videoWidth*s);c.height=r0(v.videoHeight*s);c.getContext("2d").drawImage(v,0,0,c.width,c.height);
  return c.toDataURL("image/jpeg",.85);
}

/* ---------- BARCODE ---------- */
function barcodePane(){
  return `<p class="muted">Open the camera and point it at a barcode. It's detected automatically. If the live camera won't open, use <b>Take a photo</b>.</p>
  <video id="vid" playsinline muted hidden></video><p id="scanmsg" class="muted"></p>
  <button onclick="startBarcode()">Open camera</button>
  <button class="alt" onclick="$('#bcphoto').click()">📷 Take a photo</button>
  <input id="bcphoto" type="file" accept="image/*" capture="environment" hidden onchange="barcodePhoto(this.files[0]);this.value=''">
  <div class="grid" style="margin-top:10px"><input id="bc" inputmode="numeric" placeholder="or type the barcode"><button class="s" onclick="lookup($('#bc').value)">Look up</button></div>
  <div id="bcres">${bcHtml()}</div>`;
}
// decode a still photo of a barcode
async function barcodePhoto(file){
  if(!file)return;note("Reading the barcode…");
  try{
    const c=await fileToCanvas(file,1600);let code=null;
    if("BarcodeDetector" in window){try{const r=await new BarcodeDetector({formats:["ean_13","ean_8","upc_a","upc_e"]}).detect(c);if(r.length)code=r[0].rawValue}catch{}}
    if(!code){
      await loadScript(ZX_URL,()=>window.ZXing);
      const hints=new Map();hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS,[ZXing.BarcodeFormat.EAN_13,ZXing.BarcodeFormat.EAN_8,ZXing.BarcodeFormat.UPC_A,ZXing.BarcodeFormat.UPC_E]);hints.set(ZXing.DecodeHintType.TRY_HARDER,true);
      const img=new Image();img.src=c.toDataURL("image/jpeg",.92);await new Promise((ok,no)=>{img.onload=ok;img.onerror=no});
      code=(await new ZXing.BrowserMultiFormatReader(hints).decodeFromImageElement(img)).getText();
    }
    note("Found barcode "+code);lookup(code);
  }catch{note("Couldn't find a barcode in that photo. Get closer, keep the bars flat and in focus, or type the number.",true)}
}
async function startBarcode(){
  stopScan();const v=$("#vid");
  try{
    if("BarcodeDetector" in window){
      const stream=await openCam();
      const det=new BarcodeDetector({formats:["ean_13","ean_8","upc_a","upc_e"]});
      scan={stream,timer:setInterval(async()=>{try{const r=await det.detect(v);if(r.length){const c=r[0].rawValue;stopScan();lookup(c)}}catch{}},400)};
    }else{
      note("Loading scanner…");v.hidden=false;await loadScript(ZX_URL,()=>window.ZXing);
      const hints=new Map();hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS,[ZXing.BarcodeFormat.EAN_13,ZXing.BarcodeFormat.EAN_8,ZXing.BarcodeFormat.UPC_A,ZXing.BarcodeFormat.UPC_E]);hints.set(ZXing.DecodeHintType.TRY_HARDER,true);
      const reader=new ZXing.BrowserMultiFormatReader(hints,300);scan={reader};
      reader.decodeFromVideoDevice(null,"vid",res=>{if(res){const c=res.getText();stopScan();lookup(c)}});
    }
    note("Scanning… hold the barcode steady.");
  }catch(e){stopScan();note(camErr(e)+" You can type the barcode instead.",true)}
}
function parseOFF(j){
  if(!j||j.status!==1||!j.product)return null;
  const n=j.product.nutriments||{};let c=n["energy-kcal_100g"];
  if(c==null&&n["energy_100g"]!=null)c=n["energy_100g"]/4.184;
  if(c==null)return null;
  const brand=j.product.brands?String(j.product.brands).split(",")[0]:"";
  const name=[brand,j.product.product_name].filter(Boolean).join(" ")||"Scanned product";
  const sv=+j.product.serving_quantity;
  return {name,per:{c:+c,p:+(n.proteins_100g||0),cb:+(n.carbohydrates_100g||0),f:+(n.fat_100g||0)},g:sv>0?sv:100};
}
async function lookup(code){
  code=String(code||"").replace(/\D/g,"");const out=$("#bcres");if(code.length===12)code="0"+code;
  if(!code){out.innerHTML='<p class="err">Enter a barcode number.</p>';return}
  out.innerHTML='<p class="muted">Looking up '+code+'…</p>';
  try{
    const r=await fetch("https://world.openfoodfacts.org/api/v2/product/"+code+".json?fields=product_name,brands,nutriments,serving_quantity");
    const p=parseOFF(await r.json());
    if(!p){BCRES=null;out.innerHTML='<p class="err">Not found in Open Food Facts. Try the Label tab.</p>';return}
    BCRES=p;out.innerHTML=bcHtml();
  }catch{out.innerHTML='<p class="err">Lookup failed. Check your internet connection.</p>'}
}
function bcHtml(){
  if(!BCRES)return "";const p=BCRES.per;
  return `<div class="row"><span><b>${esc(BCRES.name)}</b><br><small>Per 100g: ${r0(p.c)} kcal · ${p.p.toFixed(1)}P · ${p.cb.toFixed(1)}C · ${p.f.toFixed(1)}F</small></span></div>
  <div class="grid" style="margin-top:8px"><label>Amount (g)<input id="bg" type="number" value="${BCRES.g}"></label><button class="s" onclick="addBC()">Add</button></div>
  <p class="muted"><small>From Open Food Facts (free community database). Compare with the pack if it matters.</small></p>`;
}
function addBC(){const g=+$("#bg").value;if(BCRES&&g>0)addE(BCRES.name,g,BCRES.per)}

/* ---------- NUTRITION LABEL (live OCR) ---------- */
function labelPane(){
  return `<p class="muted">Open the camera and hold the nutrition table in view, close and flat, in good light. When it has read calories, protein, carbs and fat it stops and shows them for you to confirm.</p>
  <video id="vid" playsinline muted hidden></video><p id="scanmsg" class="muted"></p><p id="scandbg" class="muted" style="font-size:11px;word-break:break-word"></p>
  <button onclick="startLabel()">Open camera</button><button class="alt" onclick="labelNow()">Capture now</button>
  <button class="alt" onclick="$('#lbphoto').click()">📷 Take a photo</button>
  <input id="lbphoto" type="file" accept="image/*" capture="environment" hidden onchange="labelUpload(this.files[0]);this.value=''">
  <details style="margin-top:12px"><summary class="muted">Already threw the packaging away? Upload a photo of the label</summary>
  <input type="file" accept="image/*" onchange="labelUpload(this.files[0])" style="margin-top:8px"></details>`;
}
/* ---- turning what the reader saw into per-100g numbers ---- */
// rebuild table rows from word positions, so "Fat" stays on the same line as its number
function rowsFromWords(words){
  const ws=(words||[]).filter(w=>w&&w.text&&w.text.trim()&&w.bbox).map(w=>({t:w.text.trim(),x0:w.bbox.x0,cy:(w.bbox.y0+w.bbox.y1)/2,h:Math.max(1,w.bbox.y1-w.bbox.y0)}));
  ws.sort((a,b)=>a.cy-b.cy);const rows=[];
  for(const w of ws){
    const r=rows.find(r=>Math.abs(r.cy-w.cy)<Math.max(r.h,w.h)*0.6);
    if(r){r.w.push(w);r.cy=(r.cy*(r.w.length-1)+w.cy)/r.w.length;r.h=Math.max(r.h,w.h)}else rows.push({cy:w.cy,h:w.h,w:[w]});
  }
  return rows.sort((a,b)=>a.cy-b.cy).map(r=>r.w.sort((a,b)=>a.x0-b.x0).map(w=>w.t).join(" ")).join("\n");
}
// first number after a label on one line. The reader often turns the letter g into a 9 ("5.0g" -> "5.09"),
// so numbers without a clear "g" get a second candidate with a trailing 9 removed.
function macroCands(lines,labelRe,skipRe){
  for(const ln of lines){
    if(skipRe&&skipRe.test(ln))continue;
    const m=ln.match(labelRe);if(!m)continue;
    const rest=ln.slice(m.index+m[0].length),re=/(\d+(?:\.\d+)?)\s?(mg\b|g\b|%)?/g;let t;
    while((t=re.exec(rest))){
      const s=t[1],u=t[2]||"";
      if(u==="%"||u==="mg")continue;
      if(u==="g")return [parseFloat(s)];
      const dec=(s.split(".")[1]||"").length,full=parseFloat(s),cut=parseFloat(s.slice(0,-1));
      if(s.endsWith("9")&&s.includes(".")&&dec===2)return [cut,full];   // "5.09" is nearly always "5.0g"
      if(s.endsWith("9")&&!s.includes(".")&&s.length>=2)return [full,cut]; // "309" could be 30g, "29" could be 2g or 29
      return [full];
    }
  }
  return null;
}
// pick the readings that make calories ≈ 4·protein + 4·carbs + 9·fat
function chooseMacros(c,P,CB,F){
  const ok=l=>l?(l.find(v=>v<=100)??l[0]):null;
  if(!P||!CB||!F)return{p:ok(P),cb:ok(CB),f:ok(F)};
  let best=null;
  for(const p of P)for(const cb of CB)for(const f of F){
    if(p>100||cb>100||f>100||p+cb+f>105)continue;
    const pen=P.indexOf(p)+CB.indexOf(cb)+F.indexOf(f),err=(c==null?0:Math.abs(4*p+4*cb+9*f-c))+pen*6;
    if(!best||err<best.err)best={p,cb,f,err};
  }
  return best||{p:ok(P),cb:ok(CB),f:ok(F)};
}
function parseLabel(raw){
  const lines=String(raw||"").toLowerCase().replace(/(\d),(\d)/g,"$1.$2").split(/\n+/).map(x=>x.replace(/\s+/g," ").trim()).filter(Boolean);
  const t=lines.join(" \n ");let c=null,m=t.match(/(\d+(?:\.\d+)?)\s*k\s?c\s?a\s?[l1i]/);
  if(m)c=+m[1];
  else{m=t.match(/(\d+(?:\.\d+)?)\s*k\s?[j\]\)\}\|]/);if(m)c=+m[1]/4.184;else{m=t.match(/calories\D{0,8}?(\d+(?:\.\d+)?)/);if(m)c=+m[1]}}
  const P=macroCands(lines,/protein/),CB=macroCands(lines,/c.rbohydrate|carbs?\b/),F=macroCands(lines,/fat/,/saturat|trans|mono|poly/);
  if(c==null&&!P&&!CB&&!F)return null;
  const q=chooseMacros(c,P,CB,F);
  const sv=+((t.match(/serving size[^()]*?\(?\s*(\d+(?:\.\d+)?)\s*[g9]\s*\)/)||t.match(/serving size[^()0-9]*(\d+(?:\.\d+)?)\s*[g9]\b/)||t.match(/serving size[^()]*?(\d+(?:\.\d+)?)\s*g\b/)||[])[1]||0);
  let basis="assumed",k=1;
  if(/per\s*100|100\s*(?:g|9|ml)\b/.test(t))basis="per100";
  else if(sv>0){basis="serving";k=100/sv}
  const v=x=>x==null?null:Math.round(x*k*10)/10;
  return {c:v(c),p:v(q.p),cb:v(q.cb),f:v(q.f),basis,serving:basis==="serving"?sv:null};
}
// are all four values present and do they make sense together? (guards against misread digits)
function labelValid(r){
  if(!r||[r.c,r.p,r.cb,r.f].some(x=>x==null)||!(r.c>0))return false;
  if(r.p>100||r.cb>100||r.f>100||r.p+r.cb+r.f>105||r.c>950)return false;
  return Math.abs(4*r.p+4*r.cb+9*r.f-r.c)<=0.2*r.c+15;
}
const labelCount=r=>r?[r.c,r.p,r.cb,r.f].filter(x=>x!=null).length:0;
function readLabel(data){
  const a=parseLabel(rowsFromWords(data.words)),b=parseLabel(data.text),good=r=>labelValid(r)&&r.basis!=="assumed";
  if(good(a))return a;if(good(b))return b;if(labelValid(a))return a;if(labelValid(b))return b;
  return labelCount(a)>=labelCount(b)?a:b;
}
// Keep what every frame saw. Each field is decided by majority vote, so a line the reader missed in one
// frame is filled in by the next, and a one-off misread is outvoted.
let LVOTE={c:{},p:{},cb:{},f:{},basis:{},serving:{}};
const lvReset=()=>{LVOTE={c:{},p:{},cb:{},f:{},basis:{},serving:{}}};
function lvAdd(r){
  if(!r)return;
  for(const k of ["c","p","cb","f"])if(r[k]!=null){const key=String(r0(r[k]*10)/10);LVOTE[k][key]=(LVOTE[k][key]||0)+1}
  LVOTE.basis[r.basis]=(LVOTE.basis[r.basis]||0)+1;if(r.serving)LVOTE.serving[r.serving]=(LVOTE.serving[r.serving]||0)+1;
}
const lvTop=o=>{let b=null,n=0;for(const k in o)if(o[k]>n){n=o[k];b=k}return b==null?null:{v:b,n}};
function labelBest(){
  const t={c:lvTop(LVOTE.c),p:lvTop(LVOTE.p),cb:lvTop(LVOTE.cb),f:lvTop(LVOTE.f)};
  const real=Object.keys(LVOTE.basis).filter(b=>b!=="assumed"),bs=real.length?real.sort((a,b)=>LVOTE.basis[b]-LVOTE.basis[a])[0]:"assumed",sv=lvTop(LVOTE.serving);
  return {c:t.c?+t.c.v:null,p:t.p?+t.p.v:null,cb:t.cb?+t.cb.v:null,f:t.f?+t.f.v:null,basis:bs,serving:sv&&bs==="serving"?+sv.v:null,
    sure:["c","p","cb","f"].every(k=>t[k]&&t[k].n>=2)};
}
// returns a finished reading once every value has been seen at least twice and they add up
function labelFeed(r){
  lvAdd(r);const b=labelBest();
  return b.sure&&labelValid(b)&&b.basis!=="assumed"?b:null;
}
/* ---- reading frames ---- */
// grayscale + contrast stretch + enlarge: much easier for the text reader
function prepCanvas(src){
  const sc=src.width<1500?1.6:1,c=document.createElement("canvas");c.width=r0(src.width*sc);c.height=r0(src.height*sc);
  const x=c.getContext("2d");x.imageSmoothingQuality="high";x.drawImage(src,0,0,c.width,c.height);
  const im=x.getImageData(0,0,c.width,c.height),d=im.data,n=c.width*c.height,h=new Uint32Array(256);
  for(let i=0;i<n;i++){const g=(d[4*i]*299+d[4*i+1]*587+d[4*i+2]*114)/1000|0;d[4*i]=g;h[g]++}
  let a=0,lo=0,hi=255;const cut=n*0.02;
  for(let v=0;v<256;v++){a+=h[v];if(a>cut){lo=v;break}}
  a=0;for(let v=255;v>=0;v--){a+=h[v];if(a>cut){hi=v;break}}
  const k=hi>lo?255/(hi-lo):1;
  for(let i=0;i<n;i++){const g=Math.max(0,Math.min(255,((d[4*i]-lo)*k)|0));d[4*i]=d[4*i+1]=d[4*i+2]=g}
  x.putImageData(im,0,0);return c;
}
function frameCanvas(max){
  const v=$("#vid");if(!v||!v.videoWidth)return null;
  const s=Math.min(1,max/Math.max(v.videoWidth,v.videoHeight)),c=document.createElement("canvas");
  c.width=r0(v.videoWidth*s);c.height=r0(v.videoHeight*s);c.getContext("2d").drawImage(v,0,0,c.width,c.height);return c;
}
function fileToCanvas(file,max){
  return new Promise((ok,no)=>{
    const fr=new FileReader();fr.onerror=()=>no(new Error("Couldn't read the photo"));
    fr.onload=()=>{const img=new Image();img.onerror=()=>no(new Error("Couldn't open the photo"));
      img.onload=()=>{const s=Math.min(1,max/Math.max(img.width,img.height)),c=document.createElement("canvas");c.width=r0(img.width*s);c.height=r0(img.height*s);c.getContext("2d").drawImage(img,0,0,c.width,c.height);ok(c)};
      img.src=fr.result};
    fr.readAsDataURL(file);
  });
}
async function ocrData(canvas){
  await loadScript(TESS_URL,()=>window.Tesseract);
  const img=prepCanvas(canvas);
  try{if(!OCRW)OCRW=await Tesseract.createWorker("eng");return (await OCRW.recognize(img)).data}
  catch{return (await Tesseract.recognize(img,"eng")).data}
}
function usePrefill(r){
  const how=r.basis==="per100"?"per 100g":r.basis==="serving"?`converted from a ${r.serving}g serving to per 100g`:"couldn't tell if these are per 100g or per serving, so I assumed per 100g";
  const miss=[["calories",r.c],["protein",r.p],["carbs",r.cb],["fat",r.f]].filter(x=>x[1]==null).map(x=>x[0]);
  PREFILL={n:"",g:r.serving||100,c:r.c,p:r.p,cb:r.cb,f:r.f,msg:`✅ Read from the label (${how}).${miss.length?" Couldn't read: "+miss.join(", ")+".":""} <b>Check the numbers against the pack</b>, add a name, then tap Add.`};
  stopScan();PANE="custom";foodTab();
}
function showRead(data){
  const d=$("#scandbg");if(d)d.textContent="Reading: "+String(data.text||"").replace(/\s+/g," ").trim().slice(0,160);
  const b=labelBest(),f=[["calories",b.c],["protein",b.p],["carbs",b.cb],["fat",b.f]];
  const have=f.filter(x=>x[1]!=null).map(x=>x[0]+" "+r0(x[1])),need=f.filter(x=>x[1]==null).map(x=>x[0]);
  note(have.length?`Found ${have.join(", ")}.${need.length?" Still need "+need.join(", ")+".":" Checking it matches…"} Keep the table close, flat and steady.`:"Looking for a nutrition table… move closer and fill the view with the table.");
}
async function startLabel(){
  stopScan();lvReset();
  try{
    const stream=await openCam();scan={stream};
    note("Loading the text reader… the first time takes a moment.");
    await loadScript(TESS_URL,()=>window.Tesseract);
    if(!scan)return;
    scan.timer=setInterval(labelTick,1500);note("Hold the nutrition table close, flat and steady…");
  }catch(e){stopScan();note(camErr(e)+" You can use the upload option below.",true)}
}
async function labelTick(){
  if(busy||!scan)return;busy=true;
  try{
    const f=frameCanvas(1600);if(!f)return;
    const data=await ocrData(f);if(!scan)return;
    const r=readLabel(data),hit=labelFeed(r);
    if(hit)usePrefill(hit);else showRead(data);
  }catch(e){note(e.message,true)}finally{busy=false}
}
async function labelNow(){
  if(!scan){note("Open the camera first.",true);return}
  note("Reading…");
  try{const f=frameCanvas(1600),data=f&&await ocrData(f),r=data&&readLabel(data);r&&labelCount(r)?usePrefill(r):note("Couldn't find a nutrition table. Move closer, hold it flat and try again.",true)}
  catch(e){note(e.message,true)}
}
async function labelUpload(file){
  if(!file)return;note("Reading your photo… the first time takes a moment.");
  try{const data=await ocrData(await fileToCanvas(file,2000)),r=readLabel(data);
    if(r&&labelCount(r))usePrefill(r);else note("Couldn't find a nutrition table in that photo. Try a sharper, straight-on one, or type it in Custom.",true)}
  catch(e){note(e.message,true)}
}

/* ---------- PLATE (on-device food recogniser) ---------- */
// id, what the model looks for, name, kcal, protein, carbs, fat (per 100g, as eaten/cooked), typical grams
// Standard cooked-food values from general knowledge (not individually verified)
const PLATE_DB=[
["chicken","grilled chicken breast","Chicken breast (cooked)",165,31,0,3.6,150],
["beef","cooked minced beef","Beef mince (cooked, lean)",175,26,0,7.5,120],
["salmon","baked salmon fillet","Salmon (cooked)",206,22,0,12,130],
["fish","baked white fish fillet","White fish (cooked)",105,23,0,0.9,150],
["shrimp","cooked shrimp","Shrimp (cooked)",99,24,0.2,0.3,100],
["eggs","boiled eggs","Eggs (boiled)",155,12.6,1.1,10.6,100],
["tofu","fried tofu","Firm tofu",144,17.3,2.8,8.7,150],
["rice","cooked white rice","Rice (cooked)",130,2.7,28,0.3,180],
["pasta","cooked pasta","Pasta (cooked)",158,5.8,31,0.9,200],
["quinoa","cooked quinoa","Quinoa (cooked)",120,4.4,21,1.9,150],
["potato","boiled potatoes","Potatoes (boiled)",87,1.9,20,0.1,200],
["fries","french fries","French fries",312,3.4,41,15,100],
["sweetpotato","baked sweet potato","Sweet potato (baked)",90,2,21,0.2,200],
["bread","slices of bread","Bread",250,9,46,3,60],
["broccoli","steamed broccoli","Broccoli (cooked)",35,2.4,7.2,0.4,100],
["salad","green salad leaves","Green salad",23,2.9,3.6,0.4,60],
["tomato","sliced tomatoes","Tomatoes",18,0.9,3.9,0.2,80],
["cucumber","sliced cucumber","Cucumber",15,0.7,3.6,0.1,80],
["carrot","cooked carrots","Carrots (cooked)",35,0.8,8,0.2,80],
["avocado","sliced avocado","Avocado",160,2,8.5,14.7,70],
["banana","a banana","Banana",89,1.1,23,0.3,100],
["apple","an apple","Apple",52,0.3,14,0.2,150],
["porridge","a bowl of oatmeal porridge","Porridge (cooked oats)",71,2.5,12,1.5,250],
["yogurt","a bowl of greek yogurt","Greek yogurt",60,10,3.6,0.4,150],
["cottage","cottage cheese","Cottage cheese",98,11,3.4,4.3,100],
["cheese","slices of cheese","Cheddar cheese",403,22.9,3.4,33.3,30],
["pizza","a slice of pizza","Pizza",266,11,33,10,120],
["beans","cooked beans","Beans (cooked)",132,8.9,24,0.5,120],
["chickpeas","cooked chickpeas","Chickpeas (cooked)",164,8.9,27,2.6,120],
["lentils","cooked lentils","Lentils (cooked)",116,9,20,0.4,150]
];
const plateLabel=d=>"a photo of "+d[1];
function platePane(){
  return `<p class="muted">Open the camera and point it at your plate. It suggests what it sees. You set the amounts, because a photo can't judge portion size. It only knows common foods, so use <b>Search</b> for anything else.</p>
  <video id="vid" playsinline muted hidden></video><p id="scanmsg" class="muted"></p>
  <button onclick="startPlate()">Open camera</button><button class="alt" onclick="plateNow()">Capture now</button>
  <button class="alt" onclick="$('#plphoto').click()">📷 Take a photo</button>
  <input id="plphoto" type="file" accept="image/*" capture="environment" hidden onchange="platePhoto(this.files[0]);this.value=''">
  <div id="plres">${plateHtml()}</div>`;
}
async function platePhoto(file){
  if(!file)return;note("Loading the food recogniser… the first time downloads a model, so it can take a while.");
  try{const c=await fileToCanvas(file,448),res=await (await getClip())(c.toDataURL("image/jpeg",.9));showPlate(plateSugs(res,0.05))}
  catch(e){note(e.message||"Couldn't read that photo.",true)}
}
async function getClip(){
  if(CLIP)return CLIP;
  const {pipeline}=await import(CLIP_URL);
  const pipe=await pipeline("zero-shot-image-classification","Xenova/clip-vit-base-patch32");
  const labels=PLATE_DB.map(plateLabel);
  CLIP=async img=>(await pipe(img,labels)).sort((a,b)=>b.score-a.score);
  return CLIP;
}
function plateSugs(res,minScore){
  return res.filter((x,i)=>i===0||x.score>=minScore).slice(0,4).map(x=>{
    const d=PLATE_DB.find(p=>plateLabel(p)===x.label);
    return d?{name:d[2],g:d[7],on:true,per:{c:d[3],p:d[4],cb:d[5],f:d[6]},score:x.score}:null;
  }).filter(Boolean);
}
// auto-catch: the same top guess, confident, on two checks in a row
function plateFeed(res){
  const top=res&&res[0];
  if(!top||top.score<0.3){lastPlate="";return null}
  if(top.label===lastPlate)return plateSugs(res,0.1);
  lastPlate=top.label;return null;
}
function showPlate(list){stopScan();PLATE=list;$("#plres").innerHTML=plateHtml();note(list.length?"Got it. Tick what's on your plate and set the grams.":"Couldn't recognise anything. Try the Quick add or Custom tab.")}
async function startPlate(){
  stopScan();lastPlate="";PLATE=[];$("#plres").innerHTML="";
  try{
    const stream=await openCam();scan={stream};
    note("Loading the food recogniser… the first time downloads a model, so it can take a while.");
    await getClip();if(!scan)return;
    scan.timer=setInterval(plateTick,2500);note("Hold your plate in view…");
  }catch(e){stopScan();note(camErr(e),true)}
}
async function plateTick(){
  if(busy||!scan)return;busy=true;
  try{const img=grab(448);if(!img)return;const res=await (await getClip())(img);if(!scan)return;const hit=plateFeed(res);if(hit)showPlate(hit)}
  catch(e){note(e.message,true)}finally{busy=false}
}
async function plateNow(){
  if(!scan){note("Open the camera first.",true);return}
  note("Looking…");
  try{const img=grab(448);const res=img&&await (await getClip())(img);res?showPlate(plateSugs(res,0.05)):note("No picture yet. Wait a second and try again.",true)}
  catch(e){note(e.message,true)}
}
function plateHtml(){
  if(!PLATE.length)return "";
  return PLATE.map((x,i)=>`<div class="row"><span><label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" ${x.on?"checked":""} onchange="PLATE[${i}].on=this.checked"> ${esc(x.name)}</label>
  <small>${r0(x.per.c*x.g/100)} kcal · ${r0(x.per.p*x.g/100)}P · ${r0(x.per.cb*x.g/100)}C · ${r0(x.per.f*x.g/100)}F</small></span>
  <span><input type="number" value="${r0(x.g)}" style="width:80px" onchange="PLATE[${i}].g=+this.value||1;$('#plres').innerHTML=plateHtml()"> g</span></div>`).join("")+`<button onclick="addPlate()">Add selected</button><button class="alt" onclick="pane('quick')">🔎 Not right? Search instead</button>`;
}
function addPlate(){
  const sel=PLATE.filter(x=>x.on);if(!sel.length)return;
  sel.forEach(x=>(S.log[FD]=S.log[FD]||[]).push({id:uid(),meal:OPEN,name:x.name,g:r0(x.g),per:x.per}));
  put("log");PLATE=[];OPEN=null;foodTab();
}
