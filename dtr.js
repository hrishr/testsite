/* DTR Calculator (HRMDO tool) inside the leave card app.
   The computed late/undertime of each employee can be posted to that employee's leave card (matched by name). */
(function(){
let libsP=null,lastListHtml="",sumTimer=null;
/* ---- every DTR summary is stored in the database (one document per employee and year, a map of months) ---- */
function sumSig(r){const k=recCounts(r);return[r.name,r.month,recTot(r),k.tardy,k.ut,r.printedTotal].join("|")}
function queueSummaries(){clearTimeout(sumTimer);sumTimer=setTimeout(flushSummaries,1200)}
async function flushSummaries(){
  const todo=recs.filter(r=>!r.empty&&r.name&&/^\d{4}-\d{2}$/.test(r.month||"")&&r._sig!==sumSig(r));if(!todo.length)return;
  let saved=0,err=null;
  for(const r of todo){try{
    const y=n(r.month.slice(0,4)),mm=r.month.slice(5,7),k=recCounts(r),id=(String(r.name).match(/\(([^)]+)\)/)||[])[1]||"";
    const key=(id?id.toLowerCase().replace(/[^a-z0-9]+/g,"-"):wordsOf(r.name).slice().sort().join("-"))+"_"+y;
    await db.collection("dtrSummaries").doc(key).set({name:String(r.name).replace(/\s*\([^)]*\)\s*$/,"").trim(),empId:id,words:wordsOf(r.name),year:y,
      months:{[mm]:{minutes:recTot(r),tardyDays:k.tardy,undertimeDays:k.ut,printed:r.printedTotal==null?null:r.printedTotal,uploadedAt:new Date().toISOString()}},
      updatedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedBy:user.email},{merge:true});
    delete dtrCache[y];r._sig=sumSig(r);saved++}catch(e){err=e}}
  if(err)$("smsg").innerHTML="<small class='diff'>The DTR summary could not be stored: "+esc(err.message)+"</small>";
  else if(saved)$("smsg").innerHTML="<small>DTR summary stored in the database for <b>"+saved+"</b> employee(s). In a leave card, pick <b>T</b> in Particulars and the tardiness of that month is filled in from it.</small>"}
function loadJs(src){return new Promise((res,rej)=>{if(document.querySelector('script[data-lib="'+src+'"]'))return res();const s=document.createElement("script");s.src=src;s.dataset.lib=src;s.onload=res;s.onerror=()=>rej(new Error("Could not load "+src));document.head.appendChild(s)})}
function ensureLibs(){ // PDF readers are only downloaded when the DTR Calculator is used
  return libsP||(libsP=(async()=>{await loadJs("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.min.js");await loadJs("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");await loadJs("https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.31/jspdf.plugin.autotable.min.js")})().catch(e=>{libsP=null;throw e}))}

/* ---- link to the leave cards: the DTR name ("MARK ANGELO ZARA (E01-23-0029)") against the card name ("ZARA, Mark Angelo R.") ---- */
function wordsOf(s){return norm(String(s||"").replace(/\([^)]*\)/g," ")).split(" ").filter(w=>w.length>1)}
function cardWords(c){const p=String(c.name||"").split(",");return[...wordsOf(p[0]),...wordsOf(p[1])]}
function idOf(name){const m=String(name||"").match(/\(([^)]+)\)/);return m?m[1].trim().toLowerCase():""}
function dtrMatch(r){
  const year=n(String(r.month||"").slice(0,4)),dw=new Set(wordsOf(r.name)),id=idOf(r.name);
  const byId=id?all.filter(c=>c.empId&&String(c.empId).toLowerCase()===id):[];
  const hit=byId.length?byId:all.filter(c=>{const w=cardWords(c);return w.length>=2&&w.every(x=>dw.has(x))});
  const emps=[...new Set(hit.map(c=>norm(c.name)))];
  if(!emps.length)return{status:"none"};
  if(emps.length>1)return{status:"multi"};
  const card=hit.find(c=>n(c.year)===year);
  return card?{status:"ok",card}:{status:"noyear",emp:hit[0].name,year}}
async function post(i){ // adds (or updates) the "T d-h-m" line of that month on the leave card
  const r=recs[i],mt=dtrMatch(r),mins=recTot(r);
  if(mt.status!=="ok")return{ok:false,why:mt.status==="noyear"?"no "+mt.year+" leave card for "+mt.emp:mt.status==="multi"?"several employees match":"no leave card found"};
  if(!mins)return{ok:false,why:"no late/undertime this month"};
  await flushSave();
  const card=all.find(c=>c.id===mt.card.id),y=n(r.month.slice(0,4)),mi=n(r.month.slice(5,7))-1,mon=MONTHS[mi];
  const part=Math.floor(mins/480)+"-"+Math.floor((mins%480)/60)+"-"+(mins%60),eq=dayEq(mins);
  const rows=(card.rows||[]).map(x=>({...x}));let verb="updated";
  const at=rows.findIndex(x=>x.month===mon&&x.partCode==="T");
  if(at>=0)Object.assign(rows[at],{part,vAbsW:eq});
  else{verb="added";const t={month:mon,range:"1-"+days(mi,y),partCode:"T",part,vEarn:"",vAbsW:eq,vBal:"",vAbsWo:"",sEarn:"",sAbsW:"",sBal:"",sAbsWo:"",action:""};
    let e=rows.findIndex(x=>x.month===mon&&(x.vEarn||x.sEarn)); // before the earned row of that month
    if(e<0)e=rows.findIndex(x=>x.month===mon);                  // or before any other row of that month
    if(e<0)e=rows.findIndex(x=>MONTHS.indexOf(x.month)>mi);     // otherwise in date order: before the first later month
    if(e>=0)rows.splice(e,0,t);else rows.push(t)}
  recalcRows(rows);
  const idv=idOf(r.name),upd0={rows,updatedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedBy:user.email};if(idv&&!card.empId)upd0.empId=idv.toUpperCase();
  await col.doc(card.id).update(upd0);
  const upd={...card,rows,updatedAt:{seconds:Math.floor(Date.now()/1000)}};if(upd0.empId)upd.empId=upd0.empId;all[all.findIndex(c=>c.id===card.id)]=upd;
  if(curId===card.id)fill(upd);render();
  r.posted=mins;r.postedKey=r.name+"|"+r.month;return{ok:true,verb,name:card.name,mon,y,part,eq}}
async function postOne(i){
  let x;try{x=await post(i)}catch(e){x={ok:false,why:e.message}}
  $("pmsg").innerHTML=x.ok?"<small>Tardiness <b>"+x.part+"</b> (day equivalent <b>"+x.eq+"</b>) "+x.verb+" on the leave card of <b>"+esc(x.name)+"</b>, "+x.mon+" "+x.y+".</small>":"<small class='diff'>Not posted: "+esc(x.why)+".</small>";
  renderList()}

/* ---- a corrected name is remembered: the same wrongly spelled DTR is tagged to the corrected name the next time it is uploaded ---- */
const stripId=s=>String(s||"").replace(/\s*\([^)]*\)\s*$/,"").trim();
const dtrKey=s=>wordsOf(s).slice().sort().join(" ");
const nmDoc=k=>k.replace(/[^a-z0-9]+/g,"-").slice(0,120);
async function saveNameMap(readName,newName){
  const k=dtrKey(readName);if(!k)return;const m=await loadDtrNames(),to=stripId(newName);
  if(dtrKey(readName)===dtrKey(newName)){if(m[k]!==undefined){delete m[k];await db.collection("dtrNames").doc(nmDoc(k)).delete()}return}
  m[k]=to;await db.collection("dtrNames").doc(nmDoc(k)).set({key:k,from:stripId(readName),to,updatedBy:user.email,updatedAt:firebase.firestore.FieldValue.serverTimestamp()})}
async function applyNameMap(){ // after an upload: names that were corrected before are replaced by the corrected name
  const m=await loadDtrNames();
  recs.forEach(r=>{if(r.empty||!r.name)return;r.readName=r.name;const to=m[dtrKey(r.name)];
    if(to!==undefined){const id=(String(r.name).match(/\(([^)]+)\)/)||[])[1];r.name=to+(id?" ("+id+")":"");r.tagged=true}})}
async function tagName(it,name){ // the DTR of this employee is now tagged to this leave card name
  if(dtrKey(it.dtrName)!==dtrKey(name))await saveNameMap(it.dtrName,name);
  for(const ri of it.recs){const r=recs[ri];r.readName=r.readName||r.name;const id=idOf(r.name);r.name=stripId(name)+(id?" ("+id.toUpperCase()+")":"");r.tagged=true;delete r._sig}}

/* ---- bulk: create the leave cards of the employees in the DTR that have none ---- */
const PARTS=new Set(["de","del","dela","delos","delas","la","las","los","san","santa","santo","van","von","di","da","dos"]);
function fmtGiven(g){return String(g||"").split(" ").filter(Boolean).map(x=>{const t=x.replace(/\./g,"");return t.length===1?t.toUpperCase()+".":t.charAt(0).toUpperCase()+t.slice(1).toLowerCase()}).join(" ")}
function guessCardName(raw){ // "MARK ANGELO ZARA (E01-23-0029)" -> "ZARA, Mark Angelo"; "JUAN DELA CRUZ" -> "DELA CRUZ, Juan"
  const s=String(raw||"").replace(/\([^)]*\)/g," ").replace(/\s+/g," ").trim();
  if(s.includes(",")){const p=s.split(",");return p[0].trim().toUpperCase()+", "+fmtGiven(p.slice(1).join(" ").trim())}
  const w=s.split(" ");if(w.length<2)return s.toUpperCase();
  let k=w.length-1;while(k>1&&PARTS.has(w[k-1].toLowerCase()))k--;
  return w.slice(k).join(" ").toUpperCase()+", "+fmtGiven(w.slice(0,k).join(" "))}
function bulkCandidates(){ // employees of the DTR without a leave card for the year of the DTR
  const map=new Map();
  recs.forEach((r,i)=>{if(r.empty||!r.name||!/^\d{4}-\d{2}$/.test(r.month||""))return;
    const mt=dtrMatch(r);if(mt.status!=="none"&&mt.status!=="noyear")return;
    const year=n(r.month.slice(0,4)),id=idOf(r.name),key=(id||norm(r.name))+"|"+year;
    if(!map.has(key))map.set(key,{key,year,id:id.toUpperCase(),dtrName:r.name,existing:mt.status==="noyear",name:mt.status==="noyear"?mt.emp:guessCardName(r.name),recs:[]});
    map.get(key).recs.push(i)});
  return[...map.values()]}
function bulkDialog(){
  if($("bulk"))return;
  document.body.insertAdjacentHTML("beforeend",`<dialog id="dtr_bulk" class="dlg" style="width:min(900px,96vw)"><h3>CREATE LEAVE CARDS FROM THE DTR</h3>
   <p class="cfmsg" id="dtr_bulkmsg"></p>
   <div class="dgrid"><label>Department (for all, optional)<input id="dtr_bk_div" autocomplete="off"></label><div></div></div>
   <label class="chk"><input id="dtr_bk_all" type="checkbox" checked> Add the months of the year (1.250 earned each)</label>
   <label class="chk"><input id="dtr_bk_post" type="checkbox" checked> Also post the tardiness of this DTR to the new cards</label>
   <div class="bkwrap"><table class="lst"><thead><tr><th style="width:34px"><input type="checkbox" id="dtr_bk_sel" checked></th><th>Name in the DTR</th><th>Name on the leave card (SURNAME, Given name M.)</th><th>Department</th><th></th></tr></thead><tbody id="dtr_bk_rows"></tbody></table></div>
   <p id="dtr_bk_err" class="error"></p>
   <div class="dlgf"><button type="button" id="dtr_bk_cancel" class="btn ghost">Cancel</button><button type="button" id="dtr_bk_ok" class="btn">Create leave cards</button></div></dialog>`);
  $("bk_cancel").onclick=()=>$("bulk").close();
  $("bk_sel").onchange=e=>$("bk_rows").querySelectorAll("input[type=checkbox]").forEach(x=>x.checked=e.target.checked);
  $("bk_div").oninput=e=>$("bk_rows").querySelectorAll("input[data-d]").forEach(x=>x.value=e.target.value);
  $("bk_ok").onclick=createCards}
let bulkItems=[];
function offerBulk(manual){
  const list=bulkCandidates();
  if(!list.length){if(manual)$("pmsg").innerHTML="<small>Every employee in this DTR already has a leave card.</small>";return}
  bulkDialog();bulkItems=list;list.forEach(x=>{const ref=all.find(c=>norm(c.name)===norm(x.name));x.dept=(ref&&ref.division)||""});$("bk_div").value="";const yrs=[...new Set(list.map(x=>x.year))].join(", ");
  $("bulkmsg").textContent=list.length+" employee"+(list.length>1?"s":"")+" in this DTR "+(list.length>1?"have":"has")+" no leave card for "+yrs+". Check the names, then create them. Each employee is matched to the card by the name written here, so write it as SURNAME, Given name M.";
  $("bk_err").textContent="";$("bk_ok").disabled=false;$("bk_ok").textContent="Create leave cards";$("bk_sel").checked=true;
  $("bk_rows").innerHTML=list.map((x,i)=>`<tr><td><input type="checkbox" data-i="${i}" checked></td><td style="white-space:normal">${esc(x.dtrName)}</td><td><input class="bkname" data-n="${i}" value="${esc(x.name)}" ${x.existing?"readonly":""} style="width:100%;padding:6px 8px;border:1.5px solid #b9d4b6;border-radius:6px;font:13px inherit"></td><td><input data-d="${i}" value="${esc(x.dept||"")}" style="width:100%;min-width:130px;padding:6px 8px;border:1.5px solid #b9d4b6;border-radius:6px;font:13px inherit"></td><td style="white-space:nowrap"><small>${x.existing?"adds the "+x.year+" card (balance carried forward)":"new employee"}</small></td></tr>`).join("");
  $("bulk").showModal()}
async function createCards(){
  const picked=[...$("bk_rows").querySelectorAll("input[type=checkbox]")].filter(x=>x.checked).map(x=>+x.dataset.i);
  if(!picked.length)return $("bk_err").textContent="Tick at least one employee.";
  const all12=$("bk_all").checked,doPost=$("bk_post").checked;
  const made=[],skip=[],linked=[];$("bk_ok").disabled=true;
  for(const i of picked){
    const it=bulkItems[i],name=$("bk_rows").querySelector('[data-n="'+i+'"]').value.trim(),div=$("bk_rows").querySelector('[data-d="'+i+'"]').value.trim();
    if(!aliasesOf(name).length){skip.push(it.dtrName+": write the name as SURNAME, Given name M.");continue}
    if(all.some(c=>norm(c.name)===norm(name)&&n(c.year)===it.year)){ // the name was corrected to an employee that already has this card: tag the DTR to it
      try{await tagName(it,name);linked.push(name);made.push(it)}catch(e){skip.push(name+": "+e.message)}continue}
    $("bk_ok").textContent="Creating "+(made.length+skip.length+1)+" / "+picked.length+"...";
    const prev=chainYears(all.filter(c=>norm(c.name)===norm(name)&&n(c.year)<it.year)).pop(),ref=all.find(c=>norm(c.name)===norm(name));
    const card={name,division:div||(ref&&ref.division)||"",firstDay:(ref&&ref.firstDay)||"",year:String(it.year),aliases:aliasesOf(name),
      rows:buildYearRows(it.year,"",prev?f3(prev.ev):"",prev?f3(prev.es):"",all12),empId:it.id,createdBy:user.email,updatedBy:user.email};
    const add=autoMonths(card);if(add)Object.assign(card,add);
    try{const rf=await col.add({...card,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
      all.push({...card,id:rf.id,updatedAt:{seconds:Math.floor(Date.now()/1000)}});made.push(it);await tagName(it,name)}
    catch(e){skip.push(name+": "+e.message)}}
  all.sort((x,z)=>(x.name||"").localeCompare(z.name||"")||n(x.year)-n(z.year));render();
  let posted=0;
  if(doPost)for(const it of made)for(const ri of it.recs){if(!recTot(recs[ri]))continue;try{const x=await post(ri);if(x.ok)posted++}catch(e){}}
  $("bulk").close();renderList();
  const nNew=made.length-linked.length;
  $("pmsg").innerHTML="<small>Created <b>"+nNew+"</b> leave card"+(nNew===1?"":"s")+(linked.length?", tagged <b>"+linked.length+"</b> DTR name"+(linked.length===1?"":"s")+" to existing cards":"")+(doPost?" and posted the tardiness of "+posted+" month"+(posted===1?"":"s"):"")+"."+(skip.length?" Skipped - "+esc(skip.join("; ")):"")+"</small>"}

async function postAll(){
  let ok=0;const skip=[];
  for(let i=0;i<recs.length;i++){if(recs[i].empty)continue;let x;try{x=await post(i)}catch(e){x={ok:false,why:e.message}}if(x.ok)ok++;else skip.push((recs[i].name||"(unnamed)")+": "+x.why)}
  $("pmsg").innerHTML="<small>Posted "+ok+" to the leave cards."+(skip.length?" Skipped - "+esc(skip.join("; ")):"")+"</small>";renderList()}

const T=[.002,.004,.006,.008,.010,.012,.015,.017,.019,.021,.023,.025,.027,.029,.031,.033,.035,.037,.040,.042,.044,.046,.048,.050,.052,.054,.056,.058,.060,.062,.065,.067,.069,.071,.073,.075,.077,.079,.081,.083,.085,.087,.090,.092,.094,.096,.098,.100,.102,.104,.106,.108,.110,.112,.115,.117,.119,.121,.123,.125];
const SAMPLE={1:["8:03A","12:05P","12:19P","5:04P",3],5:["7:54A","11:41A","11:54A","5:01P",24],6:["7:52A","12:01P","12:12P","5:03P",0],7:["7:52A","12:02P","12:13P","5:07P",0],8:["8:13A","12:01P","12:06P","5:02P",13],14:["8:13A","12:10P","12:44P","5:05P",13],15:["8:09A","12:10P","12:14P","5:05P",9],19:["8:07A","11:34A","11:46A","5:04P",37],20:["8:23A","12:04P","12:10P","5:04P",23],26:["7:52A","11:31A","11:42A","",22],28:["8:33A","12:01P","12:08P","5:05P",33],29:["7:56A","12:02P","12:08P","5:08P",0]};
const $=id=>document.getElementById("dtr_"+id);
let recs=[],cur=0;
const sample=()=>{const rows={};for(const d in SAMPLE){const v=SAMPLE[d];rows[d]=[v[0],v[1],v[2],v[3],"","",v[4]]}return{name:"MARK ANGELO ZARA (E01-23-0029)",month:"2026-10",printedTotal:177,rows}};
const blank=()=>{const d=new Date();return{name:"",month:d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0"),printedTotal:null,rows:{},empty:true}};
const maskT=v=>{const d=String(v).replace(/\D/g,"").slice(0,4);return d.length>2?d.slice(0,-2)+":"+d.slice(-2):d};
const to12=(v,col)=>{const m=String(v).trim().match(/^(\d{1,2}):(\d{2})$/);if(!m)return v;let h=+m[1];if(col>=2){if(h>12&&h<=23)h-=12;else if(h==0)h=12}return h+":"+m[2]};
function parse(s,col){s=(s||"").trim().toLowerCase();if(!s)return null;const m=s.match(/^(\d{1,2})[:.]?(\d{2})\s*([ap])?m?$/);if(!m)return NaN;let h=+m[1],mi=+m[2];if(h>24||mi>59)return NaN;if(m[3]){if(m[3]=="p"&&h<12)h+=12;if(m[3]=="a"&&h==12)h=0}else if(col>=2&&h<12&&!((col==2||col==3)&&h==11))h+=12;return h*60+mi}
const SCH={sched1:{m:["7:30","17:00"],d:["8:00","17:00"]},sched2:{m:["7:30","18:00"],d:["9:00","18:00"]},sched3:{m:["7:00","16:00"],d:["7:00","16:00"]},sched4:{m:["7:30","16:30"],d:["7:30","16:30"]},cww:{m:["7:30","18:30"],d:["7:00","18:00"]},wfh:{m:["7:30","17:00"],d:["8:00","17:00"]}};
const sched=dow=>{const k=$("sch").value;let pr;if(k=="others")pr=dow==1?[$("mi1").value,$("mo1").value]:[$("mi2").value,$("mo2").value];else pr=SCH[k][dow==1?"m":"d"];return[parse(pr[0],0),parse($("s2").value,1),parse($("s3").value,2),parse(pr[1],3)]};
function rowCalc(v,S){const t=[0,1,2,3].map(i=>parse(v[i],i));if(t.some(isNaN))return{bad:1};const lo=v[7],uo=v[8],hl=lo!==undefined&&lo!==""&&!isNaN(+lo),hu=uo!==undefined&&uo!==""&&!isNaN(+uo);if(t.every(x=>x===null)&&!hl&&!hu)return null;
let late=0,ut=0;if(t[0]!=null)late+=Math.max(0,t[0]-S[0]);if(t[2]!=null)late+=Math.max(0,t[2]-S[2]);
if(t[1]!=null&&$("am").checked)ut+=Math.max(0,S[1]-t[1]);if(t[3]!=null)ut+=Math.max(0,S[3]-t[3]);
if(hl)late=Math.max(0,+lo);if(hu)ut=Math.max(0,+uo);
return{late,ut,tot:late+ut,inc:(t[0]==null&&t[1]==null)||(t[2]==null&&t[3]==null)}}
function recTot(r){let n=0;const [y,mo]=r.month.split("-").map(Number);for(const d in r.rows){const dow=new Date(y,mo-1,+d).getDay();if(dow==0||dow==6)continue;const c=rowCalc(r.rows[d],sched(dow));if(c&&!c.bad)n+=c.tot}return n}
function recCounts(r){let tardy=0,ut=0,absent=0;const [y,mo]=r.month.split("-").map(Number);const dim=new Date(y,mo,0).getDate();for(let d=1;d<=dim;d++){const dw=new Date(y,mo-1,d).getDay();if(dw==0||dw==6)continue;const v=r.rows[d],hasT=v&&[0,1,2,3].some(i=>String(v[i]||"").trim()!==""),lo=v&&v[7]!==undefined&&v[7]!==""&&!isNaN(+v[7])?+v[7]:0;if(!hasT||lo>=480)absent++}for(const d in r.rows){const dow=new Date(y,mo-1,+d).getDay();if(dow==0||dow==6)continue;const c=rowCalc(r.rows[d],sched(dow));if(c&&!c.bad){if(c.late>0)tardy++;if(c.ut>0)ut++}}return{tardy,ut,absent}}
const dayEq=n=>{const h=Math.floor(n/60),m=n%60;return(h*.125+(m?T[m-1]:0)).toFixed(3)};
function renderList(){
  queueSummaries();
  $("postall").disabled=true;
  if(recs.length==1&&recs[0].empty){$("cnt").textContent="(0)";$("lb").innerHTML='<tr style="cursor:default"><td colspan="10" style="text-align:center;color:var(--mut);height:70px;white-space:normal">No DTRs yet. Upload a PDF to begin.</td></tr>';return}
  $("cnt").textContent="("+recs.length+")";let postable=0;
  const html=recs.map((r,i)=>{const k=recCounts(r),t=recTot(r),h=Math.floor(t/60),m=t%60,p=r.printedTotal,mt=dtrMatch(r),ok=mt.status=="ok"&&t>0;if(ok)postable++;
    const lab=mt.status=="ok"?`<span class="lk ok" title="${esc(mt.card.name)}">${esc(mt.card.name)} · ${r.month.slice(0,4)}</span>`:mt.status=="noyear"?`<span class="lk warn">No ${mt.year} card for ${esc(mt.emp)}</span>`:mt.status=="multi"?`<span class="lk bad">Several employees match</span>`:`<span class="lk bad">No leave card found</span>`;
    const same=r.postedKey===(r.name+"|"+r.month),done=same&&r.posted===t&&t>0,txt=done?"Posted ✓":same&&r.posted!=null?"Update card":"Post to card";
    return`<tr style="${i==cur?'background:var(--wk)':''}"><td style="text-align:left">${esc(r.name||"(unnamed)")}${r.tagged?` <span class="lk ok" title="As printed on the DTR: ${esc(r.readName||"")}">name corrected</span>`:""}</td><td>${r.month}</td><td class="res">${t}</td><td>${h}h ${m}m</td><td>${dayEq(t)}</td><td>${k.tardy}</td><td>${k.ut}</td><td class="${p==null?'':p==t?'okc':'diff'}">${p==null?"—":p}</td><td style="text-align:left">${lab}</td><td><button class="g" data-post="${i}" ${ok&&!done?"":"disabled"}>${txt}</button></td></tr>`}).join("");
  if(html===lastListHtml){$("postall").disabled=!postable;return}lastListHtml=html;$("lb").innerHTML=html;
  $("lb").querySelectorAll("tr").forEach((tr,i)=>tr.onclick=()=>{cur=i;load()});
  $("lb").querySelectorAll("button[data-post]").forEach(b=>{b.onmousedown=ev=>ev.preventDefault();b.onclick=ev=>{ev.stopPropagation();b.disabled=true;postOne(+b.dataset.post)}}); // mousedown is cancelled so the time box keeps focus and the list is not redrawn under the click
  $("postall").disabled=!postable}
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
function build(){const r=recs[cur];const [y,mo]=r.month.split("-").map(Number);const n=new Date(y,mo,0).getDate();let h="";
for(let d=1;d<=n;d++){const dow=new Date(y,mo-1,d).getDay(),dd=String(d).padStart(2,"0");
if(dow==0||dow==6){h+=`<tr class="wk"><td>${dd}</td><td colspan="12">${dow==6?"SATURDAY":"SUNDAY"}</td></tr>`;continue}
const v=r.rows[d]||[];h+=`<tr data-d="${d}"><td>${dd}</td>`+[0,1,2,3,4,5].map(i=>`<td><input data-c="${i}" inputmode="numeric" maxlength="5" value="${esc(v[i]??"")}"></td>`).join("")+`<td class="lh"><span class="ce" contenteditable="plaintext-only" inputmode="numeric"></span></td><td class="l lm"><span class="ce" contenteditable="plaintext-only" inputmode="numeric"></span><input type="hidden" data-c="L" value="${esc(v[7]??"")}" ${v[7]?'data-ov="1"':""}></td><td class="u"><input data-c="U" inputmode="numeric" value="${esc(v[8]??"")}" ${v[8]?'data-ov="1"':""}></td><td class="res r"></td><td><input data-c="6" inputmode="numeric" value="${esc(v[6]??"")}"></td><td class="de"></td></tr>`}
$("tb").innerHTML=h;$("tb").querySelectorAll("td.lh .ce,td.lm .ce").forEach(sp=>sp.addEventListener("input",()=>{const tr=sp.closest("tr"),a=tr.querySelector(".lh .ce").textContent.trim(),b=tr.querySelector(".lm .ce").textContent.trim(),LI=tr.querySelector(".l input");if(a===""&&b===""){LI.value="";LI.dataset.ov=""}else{LI.value=(parseInt(a)||0)*60+(parseInt(b)||0);LI.dataset.ov="1"}store();delete recs[cur].empty;calc()}));$("tb").querySelectorAll("input").forEach(i=>{i.addEventListener("change",()=>{if(/^[0-5]$/.test(i.dataset.c)){i.value=to12(i.value,+i.dataset.c);store();calc()}});i.addEventListener("input",()=>{if(/^[0-5]$/.test(i.dataset.c))i.value=maskT(i.value);if(i.dataset.c==="L"||i.dataset.c==="U")i.dataset.ov=i.value.trim()===""?"":"1";store();delete recs[cur].empty;calc()})})}
function store(){const r=recs[cur];document.querySelectorAll("#dtr_tb tr[data-d]").forEach(tr=>{const q=[...tr.querySelectorAll("input")],g=k=>q[k].value.trim(),v=[g(0),g(1),g(2),g(3),g(4),g(5),g(8),q[6].dataset.ov?g(6):"",q[7].dataset.ov?g(7):""];if(v.some(x=>x))r.rows[tr.dataset.d]=v;else delete r.rows[tr.dataset.d]})}
function load(){const r=recs[cur];$("nm").value=r.name;$("m").value=r.month;build();calc()}
function calc(){const r=recs[cur],O=r.orig?JSON.parse(r.orig):null,[cy,cm]=r.month.split("-").map(Number);let tot=0,pr=0,hasP=false,tl=0,tu=0,tl2=0;
document.querySelectorAll("#dtr_tb tr[data-d]").forEach(tr=>{const I=[...tr.querySelectorAll("input")].map(i=>i.value);const ov=(O&&O[tr.dataset.d])||[];const SM=[0,1,2,3,4,5,7,8,6];tr.querySelectorAll("input").forEach((inp,k)=>inp.classList.toggle("ed",!!O&&((k==6||k==7)&&!inp.dataset.ov?false:inp.value.trim()!==(ov[SM[k]]||""))));
const LI=tr.querySelector(".l input"),UI=tr.querySelector(".u input"),V=[...I.slice(0,6),I[8],LI.dataset.ov?I[6]:"",UI.dataset.ov?I[7]:""];const L=tr.querySelector(".l"),U=tr.querySelector(".u"),R=tr.querySelector(".r"),DE=tr.querySelector(".de"),LH=tr.querySelector(".lh .ce"),LM=tr.querySelector(".lm .ce"),setHM=()=>{const t=LI.value.trim(),lv=Math.max(0,parseInt(t)||0);if(t===""){if(document.activeElement!==LH)LH.textContent="";if(document.activeElement!==LM)LM.textContent="";return}if(!LI.dataset.ov||document.activeElement!==LH)LH.textContent=Math.floor(lv/60);if(!LI.dataset.ov||document.activeElement!==LM)LM.textContent=lv%60;return lv};const Sd=sched(new Date(cy,cm-1,+tr.dataset.d).getDay()),c=rowCalc(V,Sd),tt=[0,1,2,3].map(i=>parse(I[i],i)),ins=tr.querySelectorAll("input");
ins[0].classList.toggle("lt",tt[0]!=null&&tt[0]>Sd[0]);ins[2].classList.toggle("lt",tt[2]!=null&&tt[2]>Sd[2]);
ins[1].classList.toggle("ut",$("am").checked&&tt[1]!=null&&tt[1]<Sd[1]);ins[3].classList.toggle("ut",tt[3]!=null&&tt[3]<Sd[3]);
L.classList.toggle("on",!!c&&c.late>0);tr.querySelector(".lh").classList.toggle("on",!!c&&c.late>0);U.classList.toggle("on",!!c&&c.ut>0);
if(c&&c.bad){if(!LI.dataset.ov)LI.value="";if(!UI.dataset.ov)UI.value="";R.textContent="?";DE.textContent="";setHM();R.className="res r diff";return}
if(!c){if(!LI.dataset.ov)LI.value="";if(!UI.dataset.ov)UI.value="";R.textContent="0"}else{if(!LI.dataset.ov)LI.value=c.late;if(!UI.dataset.ov)UI.value=c.ut;R.textContent=c.tot+(c.inc?"*":"");tot+=c.tot;tl+=c.late;tu+=c.ut}
{const lv=setHM();if(c&&lv)tl2+=lv}
DE.textContent=dayEq(c?c.tot:0);const pv=I[8].trim();R.className="res r";if(pv!==""){hasP=true;pr+=+pv||0;R.className="res r "+((+pv)==(c?c.tot:0)?"okc":"diff")}});
$("tde").textContent=dayEq(tot);$("tlh").textContent=Math.floor(tl2/60);$("tlm").textContent=tl2%60;$("tu").textContent=tu;$("tt").textContent=tot;{const pt=r.printedTotal!=null?r.printedTotal:(hasP?pr:null);$("tpp").textContent=pt==null?"—":pt;$("tpp").className=pt==null?"":(pt==tot?"okc":"diff")}
$("tm").textContent=tot+" min";const h=Math.floor(tot/60),m=tot%60;$("thm").textContent=h+"h "+m+"m";$("td").textContent=dayEq(tot);
$("tp").textContent=r.printedTotal!=null?r.printedTotal+" min":(hasP?pr+" min":"—");renderList()}
$("nm").oninput=()=>{recs[cur].name=$("nm").value;delete recs[cur].empty;renderList()};
$("m").onchange=()=>{if($("m").value){store();recs[cur].month=$("m").value;build();calc()}};
["s0","s1","s2","s3","s4"].forEach(i=>$(i).oninput=calc);$("sch").onchange=()=>{$("man").hidden=$("sch").value!="others";calc()};["mi1","mo1","mi2","mo2"].forEach(i=>{$(i).setAttribute("inputmode","numeric");$(i).maxLength=5;$(i).oninput=()=>{$(i).value=maskT($(i).value);calc()};$(i).onchange=()=>{if(i[1]=="o")$(i).value=to12($(i).value,3);calc()}});$("am").onchange=calc;
$("rst").onclick=()=>{const r=recs[cur];if(r.orig){r.rows=JSON.parse(r.orig);build();calc()}};
$("csv").onclick=async()=>{if(recs.length==1&&recs[0].empty)return;try{await ensureLibs()}catch(e){}
if(!window.jspdf){$("msg").innerHTML="<small class='diff'>The PDF tool couldn’t load. Check your connection and try again.</small>";return}
const doc=new window.jspdf.jsPDF({unit:"pt",format:"a4"});
doc.setFontSize(14);doc.setFont("helvetica","bold");doc.text("Late/Undertime Summary",40,42);
doc.setFont("helvetica","normal");doc.setFontSize(9);doc.text("Office of the Human Resource Management and Development",40,58);
doc.text("Generated "+new Date().toLocaleDateString("en-US",{year:"numeric",month:"long",day:"numeric"}),40,71);
const tots=recs.map(r=>recTot(r));
const body=recs.map((r,i)=>{const t=tots[i],k=recCounts(r);return[r.name||"(unnamed)",r.month,String(t),Math.floor(t/60)+"h "+t%60+"m",dayEq(t),String(k.tardy),String(k.ut),r.printedTotal==null?"—":String(r.printedTotal)]});
doc.autoTable({startY:84,head:[["Name","Month","L/UT (min)","h:m","Day equiv.","Tardiness","Undertime","DTR total"]],body,theme:"grid",
styles:{fontSize:8.5,cellPadding:3,lineColor:[217,221,227]},headStyles:{fillColor:[18,101,51],textColor:255},alternateRowStyles:{fillColor:[245,247,244]},
columnStyles:{1:{halign:"center"},2:{halign:"center",fontStyle:"bold"},3:{halign:"center"},4:{halign:"center"},5:{halign:"center"},6:{halign:"center"},7:{halign:"center"}},
didParseCell:d=>{if(d.section==="body"&&d.column.index===7){const p=recs[d.row.index].printedTotal;if(p!=null&&p!==tots[d.row.index])d.cell.styles.textColor=[198,40,40]}},
didDrawPage:d=>{doc.setFontSize(8);doc.setTextColor(120);doc.text("Page "+doc.internal.getNumberOfPages(),doc.internal.pageSize.getWidth()-70,doc.internal.pageSize.getHeight()-20);doc.setTextColor(0)}});
doc.save("dtr-summary.pdf")};




/* ---------- PDF reading ---------- */
const MON=["january","february","march","april","may","june","july","august","september","october","november","december"];
const TM=/(\d{1,2}):(\d{2})\s*([AP])/gi;
function lineOf(items,y,tol=3){return items.filter(i=>Math.abs(i.y-y)<=tol)}
function parseRegion(R){
 const hd=R.filter(i=>/^(IN|OUT)$/.test(i.s.trim()));if(!hd.length)return null;
 const top=Math.max(...hd.map(i=>i.y));const H=hd.filter(i=>Math.abs(i.y-top)<4).sort((a,b)=>a.x-b.x).slice(0,6).map(i=>i.x+i.w/2);
 if(H.length<4)return null;
 const txt=R.map(i=>i.s).join(" ");const mm=txt.match(new RegExp("("+MON.join("|")+")\\s*,?\\s*(\\d{4})","i"));
 const month=mm?mm[2]+"-"+String(MON.indexOf(mm[1].toLowerCase())+1).padStart(2,"0"):null;
 const nm=R.find(i=>/\(Name\)/i.test(i.s));let name="";
 if(nm){const above=R.filter(i=>i.y>nm.y+1&&i.y<nm.y+30).sort((a,b)=>a.y-b.y);if(above.length){const y0=above[0].y;name=lineOf(above,y0).sort((a,b)=>a.x-b.x).map(i=>i.s.trim()).join(" ").replace(/\s+/g," ").trim()}}
 const rows={};
 R.forEach(di=>{const dm=di.s.match(/^\s*(\d{2})(?=\s|$)/);if(!dm||di.x>H[0]-18)return;const d=+dm[1];if(d<1||d>31)return;
  const L=lineOf(R,di.y);const v=["","","","","","",""];let any=false;
  L.forEach(it=>{let m;TM.lastIndex=0;while((m=TM.exec(it.s))){const cx=it.x+it.w*(m.index+m[0].length/2)/it.s.length;let k=0,b=1e9;for(let j=0;j<H.length;j++){const dd=Math.abs(cx-H[j]);if(dd<b){b=dd;k=j}}if(b<30){v[k]=m[1]+":"+m[2];any=true}}});
  const nums=L.filter(it=>/^\d{1,3}$/.test(it.s.trim())&&it!==di&&it.x>(H.length>=6?H[5]+15:H[3]+40)).sort((a,b)=>b.x-a.x);
  if(nums.length){v[6]=nums[0].s.trim();any=true}
  if(any)rows[d]=v});
 let printedTotal=null;const tt=R.find(i=>/TOTAL/i.test(i.s));
 if(tt){const n=lineOf(R,tt.y).filter(i=>/^\d{1,4}$/.test(i.s.trim())).sort((a,b)=>b.x-a.x);if(n.length)printedTotal=+n[0].s}
 return{name,month:month||"2026-01",rows,printedTotal}}
function parsePage(items){
 const names=items.filter(i=>/\(Name\)/i.test(i.s)).map(i=>({...i,x:i.x+i.w/2})).sort((a,b)=>a.x-b.x);
 if(!names.length){const r=parseRegion(items);return r?[r]:[]}
 const cols=[];names.forEach(n=>{const c=cols.find(c=>Math.abs(c.x-n.x)<120);if(c)c.n.push(n);else cols.push({x:n.x,n:[n]})});
 cols.sort((a,b)=>a.x-b.x);const out=[];
 cols.forEach((c,ci)=>{const xlo=ci==0?-1e9:(cols[ci-1].x+c.x)/2,xhi=ci==cols.length-1?1e9:(c.x+cols[ci+1].x)/2;
  const ns=c.n.sort((a,b)=>b.y-a.y);ns.forEach((n,k)=>{const yhi=k==0?1e9:n.y+110,ylo=k==ns.length-1?-1e9:ns[k+1].y+110;
   const R=items.filter(i=>i.x>=xlo&&i.x<xhi&&i.y<=yhi&&i.y>ylo);const r=parseRegion(R);if(r)out.push(r)})});
 return out}
async function readPdf(file){
 pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js";
 const pdf=await pdfjsLib.getDocument({data:await file.arrayBuffer()}).promise;const out=[];
 for(let p=1;p<=pdf.numPages;p++){const tc=await(await pdf.getPage(p)).getTextContent();
  out.push(...parsePage(tc.items.filter(i=>i.str&&i.str.trim()).map(i=>({s:i.str,x:i.transform[4],y:i.transform[5],w:i.width}))))}
 const seen=new Set();return out.filter(r=>{const k=r.name+"|"+r.month+"|"+JSON.stringify(r.rows);if(seen.has(k))return false;seen.add(k);return true})}
$("f").onchange=async e=>{const f=e.target.files[0];if(!f)return;
 if(f.type.startsWith("image/")){const p=$("prev");p.src=URL.createObjectURL(f);p.style.display="block";$("msg").innerHTML="<small>Images can’t be read automatically. Copy the times into the table below, or upload the PDF instead.</small>";return}
 $("msg").innerHTML="<small>Reading PDF…</small>";
 try{await ensureLibs();const r=await readPdf(f);if(!r.length){$("msg").innerHTML="<small class='diff'>No DTRs found. The PDF may be a scan, or its layout differs from Form 48. You can still enter times by hand below.</small>";return}
  recs=r;recs.forEach(x=>x.orig=JSON.stringify(x.rows));cur=0;$("msg").innerHTML="<small>Found "+r.length+" DTR"+(r.length>1?"s":"")+". Check the values against your PDF before using them.</small>";await applyNameMap();load();offerBulk()}
 catch(err){console.error(err);$("msg").innerHTML="<small class='diff'>Couldn’t read this PDF here ("+esc(err.message||err)+"). You can still enter times by hand below.</small>"}};
const rows2=(a,b)=>{let h="";for(let m=a;m<=b;m++)h+=`<tr><td>${m}</td><td>${T[m-1].toFixed(3)}</td></tr>`;return h};
$("ch").innerHTML=[1,2,3,4,5,6,7,8].map(h=>`<tr><td>${h}</td><td>${(h*.125).toFixed(3)}</td></tr>`).join("");$("cm1").innerHTML=rows2(1,30);$("cm2").innerHTML=rows2(31,60);
recs=[blank()];load();

$("pmsg").insertAdjacentHTML("afterend",'<div id="dtr_smsg" style="margin:0 0 8px"></div>');
$("postall").insertAdjacentHTML("beforebegin",'<button class="g" id="dtr_makecards" title="Create the leave cards of the employees in this DTR that have none">Create missing leave cards</button> ');$("makecards").onmousedown=e=>e.preventDefault();$("makecards").onclick=()=>offerBulk(true);
$("nm").addEventListener("change",async()=>{const r=recs[cur];if(!r||r.empty||!r.readName)return; // the name was corrected in the calculator
  try{await saveNameMap(r.readName,r.name);r.tagged=dtrKey(r.readName)!==dtrKey(r.name);
    $("pmsg").innerHTML=r.tagged?"<small>Name remembered: the DTR printed as <b>"+esc(stripId(r.readName))+"</b> will be tagged to <b>"+esc(stripId(r.name))+"</b> the next time it is uploaded.</small>":"<small>Name correction removed.</small>";renderList()}
  catch(e){$("pmsg").innerHTML="<small class='diff'>The name could not be remembered: "+esc(e.message)+"</small>"}});
$("postall").onmousedown=e=>e.preventDefault();$("postall").onclick=postAll;
document.querySelectorAll("#dtrView .dtrtabs button").forEach(b=>b.onclick=()=>{document.querySelectorAll("#dtrView .dtrtabs button").forEach(x=>x.classList.toggle("on",x===b));$("v1").hidden=b.dataset.t!=="v1";$("v2").hidden=b.dataset.t!=="v2"});
window.dtrOpen=()=>{renderList()}; // refresh which leave cards match when the page is opened
})();
