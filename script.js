/* ---- 1. Paste your Firebase web app config here (Project settings > Your apps) ---- */
const firebaseConfig = {
  apiKey: "AIzaSyCuwwqLUV34AeKR9YJRt44aoSeQYSoHDQs",
  authDomain: "leave-computation.firebaseapp.com",
  projectId: "leave-computation",
  storageBucket: "leave-computation.firebasestorage.app",
  messagingSenderId: "701888959391",
  appId: "1:701888959391:web:4a8e8c93ee863b0c50a3aa"
};
const ALLOWED_DOMAIN = "cbsua.edu.ph";
const SUPER_ADMIN = "hris.hr@cbsua.edu.ph";

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth(), db = firebase.firestore(), col = db.collection("leaveCards"), admins = db.collection("admins");
const $ = id => document.getElementById(id);
function printAs(o) { // page orientation for this print only (card = landscape, leave form = portrait)
  const st = document.createElement("style"); st.textContent = `@page{size:A4 ${o};margin:${o === "portrait" ? "8mm" : "10mm"}}`;
  document.head.appendChild(st);
  const done = () => { st.remove(); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done); window.print();
}
const MONTHS = ["Jan.","Feb.","Mar.","Apr.","May","June","July","Aug.","Sept.","Oct.","Nov.","Dec."];
const F = ["month","range","partCode","part","vEarn","vAbsW","vBal","vAbsWo","sEarn","sAbsW","sBal","sAbsWo","action"];
let curId = null, all = [], user = null, isAdmin = false, isSuper = false;

/* ---- auth & roles ---- */
$("in").onclick = () => auth.signInWithPopup(new firebase.auth.GoogleAuthProvider().setCustomParameters({hd: ALLOWED_DOMAIN})).catch(e => $("err").textContent = e.message);
$("out").onclick = () => auth.signOut();
auth.onAuthStateChanged(async u => {
  if (u && !(u.email || "").toLowerCase().endsWith("@" + ALLOWED_DOMAIN)) {
    $("err").textContent = "Use your CBSUA Institutional Email assigned to you.";
    return auth.signOut();
  }
  if (unsubCards) { unsubCards(); unsubCards = null; }
  if (unsubApps) { unsubApps(); unsubApps = null; }
  apps = []; appUser = null; all = []; curId = null;
  user = u; isAdmin = isSuper = false;
  if (u) {
    const em = u.email.toLowerCase();
    isSuper = em === SUPER_ADMIN;
    try { isAdmin = isSuper || (await admins.doc(em).get()).exists; } catch (e) {}
  }
  $("login").hidden = !!u; $("app").hidden = !u; $("out").hidden = !u;
  $("who").textContent = u ? u.email : "";
  if (u) { const av = $("avatar"); av.style.backgroundImage = u.photoURL ? `url("${u.photoURL}")` : ""; av.textContent = u.photoURL ? "" : (u.displayName || u.email)[0].toUpperCase(); }
  if (u) { $("role").textContent = isAdmin ? (isSuper ? "SUPER ADMIN" : "ADMIN") : ""; applyRole(); appInit = false; curApp = null; showView(isAdmin ? "cards" : "credits");
    if (!isAdmin) $("name").value = u.displayName || u.email;   // show the signed-in name right away
    startApps();
    if (isAdmin) await loadList(); else await watchCards();
    if (!isAdmin && all.length) { curId = all[0].id; fill(all[0]); render(); }
    else { clearCard(); if (!isAdmin) $("name").value = u.displayName || u.email; }
    if (!isAdmin) showView("credits"); }
});
function applyRole() {
  document.body.classList.toggle("viewer", !isAdmin);
  document.querySelectorAll("#app .card input, #app .card select").forEach(e => e.disabled = !isAdmin);
  $("navnew").hidden = !isAdmin; $("navcards").hidden = !isAdmin; $("navdtr").hidden = !isAdmin;
  $("navadm").hidden = !isSuper;
  const lbl = (id, t) => { $(id).querySelector(".lbl").textContent = t; $(id).querySelector(".tip").textContent = t; };
  lbl("navcards", isAdmin ? "Leave Cards" : "My Leave Card"); lbl("navapplied", isAdmin ? "Leave Applications" : "Leave Applied");
  $("newApp").hidden = isAdmin; $("navcred").hidden = $("navavail").hidden = $("navapply").hidden = $("navapproved").hidden = isAdmin;
  if (!isSuper && !$("adminView").hidden) showView("cards");
  document.querySelectorAll(".np button").forEach(b => b.hidden = !isAdmin);
}

/* ---- table ---- */
const n = v => parseFloat(v) || 0, f3 = v => (Math.round(v * 1000) / 1000).toFixed(3);
const days = (m, y) => [31, (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m];
const earnedFor = (r, mi) => { // Table II: days x 1.25 / 30; a whole month = 1.250; day 31 earns nothing
  const m = /(\d+)\s*-\s*(\d+)/.exec(r || ""); if (!m) return "";
  let a = +m[1]; const b = +m[2], y = n($("yr").value) || new Date().getFullYear();
  const [sy, sm, sd] = ($("first").value || "").split("-").map(Number);
  if (sy === y && sm - 1 === mi) a = Math.max(a, sd);          // started mid-month: days before are not counted
  return earnedCalc(a, b, mi, y);
};
function earnedCalc(a, b, mi, y) {
  if (mi >= 0 && a === 1 && b >= days(mi, y)) return "1.250";
  const d = Math.min(b, 30) - a + 1; // day 31 earns nothing
  return f3(Math.max(d, 0) * 1.25 / 30);
}
const setEarned = (tr, r) => { const e = earnedFor(r, MONTHS.indexOf(tr.querySelector('[data-k="month"]').value)); if (e) ["vEarn", "sEarn"].forEach(k => tr.querySelector(`[data-k="${k}"]`).value = e); };
const rangeFor = m => { // the first month of a new employee starts on the 1st day of service
  const y = n($("yr").value) || new Date().getFullYear(), [sy, sm, sd] = ($("first").value || "").split("-").map(Number);
  return sy === y && sm - 1 === m ? `${sd}-${days(m, y)}` : `1-${days(m, y)}`;
};
const LEAVES = [["T", "Tardiness / Undertime"], ["A", "Absent"], ["VL", "Vacation Leave"], ["FL", "Mandatory/Forced Leave"], ["SL", "Sick Leave"], ["ML", "Maternity Leave"], ["PL", "Paternity Leave"], ["SPL", "Special Privilege Leave"], ["SOLO", "Solo Parent Leave"], ["STUDY", "Study Leave"], ["VAWC", "10-Day VAWC Leave"], ["RP", "Rehabilitation Privilege"], ["SLBW", "Special Leave Benefits for Women"], ["CL", "Special Emergency (Calamity) Leave"], ["AL", "Adoption Leave"], ["WL", "Wellness Leave"]];
const phOf = c => !c ? "" : c === "T" ? "0-0-0" : "0"; // T = days-hours-minutes, the others = days
/* ---- DTR summaries stored by the DTR Calculator: picking T in Particulars takes the minutes of that month from them ---- */
const dtrCache = {}; // year -> stored summaries
let dtrNames = null; // corrected DTR names: printed name (sorted words) -> corrected name
async function loadDtrNames() { if (dtrNames) return dtrNames; dtrNames = {}; try { (await db.collection("dtrNames").get()).docs.forEach(d => { const v = d.data(); if (v.key) dtrNames[v.key] = v.to; }); } catch (e) {} return dtrNames; }
const nameWords = t => norm(String(t || "").replace(/\([^)]*\)/g, " ")).split(" ").filter(w => w.length > 1);
async function loadDtrYear(y) { return dtrCache[y] || (dtrCache[y] = (await db.collection("dtrSummaries").where("year", "==", y).get()).docs.map(d => ({id: d.id, ...d.data()}))); }
async function dtrFor(card, y, mi) { // stored summary of this employee for the month (matched by name), or null
  const p = String(card.name || "").split(","), cw = [...nameWords(p[0]), ...nameWords(p[1])], mm = String(mi + 1).padStart(2, "0");
  if (cw.length < 2 && !card.empId) return null;
  const nm = await loadDtrNames();
  for (const d of await loadDtrYear(y)) { const to = nm[nameWords(d.name).slice().sort().join(" ")], tw = new Set(nameWords(to || "")), tagged = to !== undefined && cw.length >= 2 && cw.every(w => tw.has(w)); const dw = new Set(d.words || []), idHit = tagged || card.empId && d.empId && String(card.empId).toLowerCase() === String(d.empId).toLowerCase(); if ((idHit || cw.every(w => dw.has(w))) && d.months && d.months[mm]) return d.months[mm]; }
  return null;
}
const cardNote = t => { $("msg").textContent = t; setTimeout(() => { if ($("msg").textContent === t) $("msg").textContent = ""; }, 7000); };
async function pullDtr(tr) {
  const g = k => tr.querySelector(`[data-k="${k}"]`), c = all.find(x => x.id === curId);
  if (!c || g("partCode").value !== "T") return;
  const mi = MONTHS.indexOf(g("month").value);
  if (mi < 0) return cardNote("Choose the month of this row, then T: the tardiness is taken from the stored DTR.");
  let st = null;
  try { st = await dtrFor(c, n(c.year), mi); } catch (e) { return cardNote("Could not read the stored DTR summaries: " + e.message); }
  if (g("partCode").value !== "T") return;
  if (!st) { g("part").placeholder = "0-0-0"; return cardNote(`No DTR is stored for ${c.name}, ${MONTHS[mi]} ${c.year}. Upload it in the DTR Calculator first.`); }
  const m = st.minutes || 0;
  g("part").value = `${Math.floor(m / 480)}-${Math.floor((m % 480) / 60)}-${m % 60}`;
  autoAbs(tr); calc(); scheduleSave(); cardNote(`Tardiness of ${MONTHS[mi]} ${c.year} taken from the stored DTR: ${g("part").value}`);
}
function insertAbove(tr) { // the "+" on the table line: a new empty row above this row
  const nr = addRow(); $("rows").insertBefore(nr, tr); calc(); applyRole(); scheduleSave();
  nr.querySelector('[data-k="month"]').focus();
}
let hotRow = null; // the "+" is shown only while the pointer is on the line above a row (not for the whole row)
const setHot = tr => { if (hotRow === tr) return; if (hotRow) hotRow.classList.remove("lnhot"); hotRow = tr; if (tr) tr.classList.add("lnhot"); };
(() => {
  const box = document.querySelector("#cardPanel .scroll");
  box.addEventListener("mousemove", e => {
    if (e.target.closest && e.target.closest(".ins")) return;            // keep it while the pointer is on the + itself
    let near = null;
    for (const tr of $("rows").rows) { const top = tr.getBoundingClientRect().top; if (Math.abs(e.clientY - top) <= (tr === hotRow ? 12 : 6)) { near = tr; break; } }
    setHot(near);
  });
  box.addEventListener("mouseleave", () => setHot(null));
})();
function addRow(d = {}) {
  const tr = document.createElement("tr"), esc = v => (v ?? "").toString().replace(/"/g, "&quot;");
  const opts = '<option value="">--</option>' + MONTHS.map(m => `<option${d.month === m ? " selected" : ""}>${m}</option>`).join("");
  const lopts = '<option value=""></option>' + LEAVES.map(([c, nm]) => `<option value="${c}" data-n="${nm}"${d.partCode === c ? " selected" : ""}>${c}</option>`).join("");
  const cell = k => /Earn$/.test(k) // Earned: "+" until credit is added
    ? `<td class="ea${d[k] ? "" : " empty"}"><button type="button" class="plus" title="Add earned credit">+</button><input data-k="${k}" value="${esc(d[k])}"></td>`
    : `<td><input data-k="${k}" value="${esc(d[k])}" ${/Bal$/.test(k) ? 'class="bal"' : ""}></td>`;
  tr.innerHTML = `<td><button type="button" class="ins" title="Insert a row above">+</button><div class="per2"><select data-k="month">${opts}</select><input data-k="range" value="${esc(d.range)}" placeholder="1-31"></div></td>` +
    `<td><div class="pc${d.partCode ? " on" : ""}"><select data-k="partCode">${lopts}</select><span class="br">[</span><input data-k="part" value="${esc(d.part)}" placeholder="${phOf(d.partCode)}"><span class="br">]</span></div></td>` +
    F.slice(4).map(cell).join("") +
    `<td class="np"><button type="button" class="x" title="Delete row">&times;</button></td>`;
  const sel = tr.querySelector('[data-k="partCode"]'); // closed: short code, open: code and leave name
  const shorten = () => [...sel.options].forEach(o => o.textContent = o.value);
  const expand = () => [...sel.options].forEach(o => o.textContent = o.value ? `${o.value} - ${o.dataset.n}` : "");
  sel.addEventListener("focus", expand); sel.addEventListener("blur", shorten); sel.addEventListener("change", () => setTimeout(shorten, 0));
  tr.querySelector(".x").onclick = () => { tr.remove(); calc(); scheduleSave(); };
  tr.querySelector(".ins").onclick = () => insertAbove(tr);
  tr.querySelectorAll(".plus").forEach(b => b.onclick = () => { // add the earned credit (partial in the 1st month of service)
    const inp = b.parentElement.querySelector("input"), r = tr.querySelector('[data-k="range"]').value;
    const v = (r && earnedFor(r, MONTHS.indexOf(tr.querySelector('[data-k="month"]').value))) || "1.250";
    tr.querySelectorAll('[data-k="vEarn"],[data-k="sEarn"]').forEach(e => { if (e === inp || e.value === "") e.value = v; }); // VL and SL together
    calc(); scheduleSave();
  });
  tr.querySelector('[data-k="month"]').onchange = e => { const i = MONTHS.indexOf(e.target.value), r = i < 0 ? "" : rangeFor(i); tr.querySelector('[data-k="range"]').value = r; calc(); if (tr.querySelector('[data-k="partCode"]').value === "T" && !tr.querySelector('[data-k="part"]').value) pullDtr(tr); };
  tr.addEventListener("input", e => { const k = e.target.dataset.k;
    if (k === "partCode") { tr.querySelector(".pc").classList.toggle("on", !!e.target.value); tr.querySelector('[data-k="part"]').placeholder = phOf(e.target.value); }
    if (k === "part" || k === "partCode") autoAbs(tr);
    if (!/Bal$/.test(k)) calc();
    if (k === "partCode" && e.target.value === "T") pullDtr(tr); });
  $("rows").appendChild(tr);
  return tr;
}
/* Particulars -> ABS. UND. W/P: T[0-0-29] = tardy/undertime (days-hours-minutes), A(2) = absent days, FL(5)/VL(n) = leave days, SL(n) = sick leave */
const MIN_T = [.002,.004,.006,.008,.010,.012,.015,.017,.019,.021,.023,.025,.027,.029,.031,.033,.035,.037,.040,.042,.044,.046,.048,.050,.052,.054,.056,.058,.060,.062,.065,.067,.069,.071,.073,.075,.077,.079,.081,.083,.085,.087,.090,.092,.094,.096,.098,.100,.102,.104,.106,.108,.110,.112,.115,.117,.119,.121,.123,.125]; // CSC table: minutes to day equivalent
const minDay = m => Math.floor(m / 60) * 0.125 + (m % 60 ? MIN_T[m % 60 - 1] : 0); // hours x .125 + minutes table
function recalcRows(rows) { // same rules as calc(), on plain row data
  let pv = null, ps = null;
  rows.forEach((r, i) => {
    const run = (prev, e, a, b) => {
      const has = (r[e] || "") !== "" || (r[a] || "") !== "";
      if (i === 0 && !has) return n(r[b]);
      if (prev === null) prev = 0;
      if (!has && (r[b] || "") === "") return prev;
      const v = prev + n(r[e]) - n(r[a]); r[b] = f3(v); return v;
    };
    pv = run(pv, "vEarn", "vAbsW", "vBal"); ps = run(ps, "sEarn", "sAbsW", "sBal");
  });
  return rows;
}
function parseParticulars(t) {
  const out = {v: 0, s: 0, any: false}, RX = /([A-Za-z]+)\s*[\[(]\s*(\d+(?:\.\d+)?(?:\s*-\s*\d+(?:\.\d+)?){0,2})\s*[\])]/g;
  let m;
  while ((m = RX.exec(t || ""))) {
    const code = m[1].toUpperCase(), p = m[2].split("-").map(x => parseFloat(x));
    const isV = ["T", "UT", "U", "A", "ABS", "FL", "VL", "TARDY", "LATE", "UND"].includes(code), isS = code === "SL";
    if (!isV && !isS) continue;
    let d;
    if (p.length === 3) d = p[0] + minDay(p[1] * 60 + p[2]); else if (p.length === 1) d = p[0]; else continue;
    out[isS ? "s" : "v"] += d; out.any = true;
  }
  return out;
}
function autoAbs(tr) {
  const g = k => tr.querySelector(`[data-k="${k}"]`), code = g("partCode").value, p = parseParticulars(code ? `${code}[${g("part").value}]` : g("part").value);
  [["v", "vAbsW"], ["s", "sAbsW"]].forEach(([k, key]) => {
    const el = g(key);
    if (p[k] > 0) { el.value = f3(p[k]); el.dataset.auto = "1"; }
    else if (el.dataset.auto) { el.value = ""; delete el.dataset.auto; }
  });
}
function calc() { // balance = previous balance + earned - absence with pay
  let pv = null, ps = null;
  [...$("rows").rows].forEach((tr, i) => {
    const g = k => tr.querySelector(`[data-k="${k}"]`);
    const run = (prev, e, a, b) => {
      const hasData = g(e).value !== "" || g(a).value !== "";
      if (i === 0 && !hasData) return n(g(b).value);
      if (prev === null) prev = 0;
      if (!hasData && g(b).value === "") return prev;
      const v = prev + n(g(e).value) - n(g(a).value);
      g(b).value = f3(v); return v;
    };
    ["vEarn", "sEarn"].forEach(k => { const el = g(k); el.parentElement.classList.toggle("empty", el.value === ""); });
    tr.classList.toggle("isfwd", i === 0 && !g("vEarn").value && !g("vAbsW").value && !g("sEarn").value && !g("sAbsW").value && (g("vBal").value !== "" || g("sBal").value !== ""));
    pv = run(pv, "vEarn", "vAbsW", "vBal");
    ps = run(ps, "sEarn", "sAbsW", "sBal");
  });
}
function applyStart() { // rows before the start month are dropped; the start month begins on the day of service
  const [sy, sm] = ($("first").value || "").split("-").map(Number);
  if (!sy || sy !== n($("yr").value)) return;
  [...$("rows").rows].forEach(tr => {
    const i = MONTHS.indexOf(tr.querySelector('[data-k="month"]').value);
    if (i < 0) return;
    if (i < sm - 1) tr.remove();
    else if (i === sm - 1) {
      const r = rangeFor(i); tr.querySelector('[data-k="range"]').value = r;
      if (tr.querySelector('[data-k="vEarn"]').value || tr.querySelector('[data-k="sEarn"]').value) setEarned(tr, r);
    }
  });
  calc();
}
$("first").onchange = $("yr").onchange = applyStart;
$("addRowPlus").onclick = () => { addRow(); applyRole(); scheduleSave(); }; // "+" under the last row


/* ---- name matching: the card is found from the name on the employee's CBSUA Google account ---- */
const norm = t => (t || "").toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim();
function aliasesOf(full) { // "ABLAY, Atilano A." -> "Atilano Ablay", "Ablay Atilano", "Atilano A. Ablay", ... in 3 letter-cases
  if (!full.includes(",")) return [];
  const [sur, giv] = full.split(",").map(norm), g = giv.split(" ").filter(Boolean);
  const words = g.filter(w => w.length > 1), mi = g.filter(w => w.length === 1).join(" ");
  if (!sur || !words.length) return [];
  const firsts = [...new Set([words.join(" "), words[0]])], base = new Set();
  firsts.forEach(f => {
    base.add(`${f} ${sur}`); base.add(`${sur} ${f}`);
    if (mi) [mi, mi + "."].forEach(m => { base.add(`${f} ${m} ${sur}`); base.add(`${sur} ${f} ${m}`); });
  });
  const title = t => t.replace(/(^|\s)(\S)/g, (_, a, b) => a + b.toUpperCase());
  return [...new Set([...base].flatMap(t => [t, t.toUpperCase(), title(t)]))];
}
const myKey = () => user.displayName || "";

/* ---- records ---- */
function data() {
  return {
    name: $("name").value.trim(), division: $("div").value.trim(), firstDay: $("first").value, year: $("yr").value, aliases: aliasesOf($("name").value),
    rows: [...$("rows").rows].map(tr => Object.fromEntries(F.map(k => [k, tr.querySelector(`[data-k="${k}"]`).value]))),
    updatedBy: user.email, updatedAt: firebase.firestore.FieldValue.serverTimestamp()
  };
}
function fill(c) {
  $("name").value = c.name || ""; $("div").value = c.division || ""; $("first").value = c.firstDay || ""; $("yr").value = c.year || "";
  $("rows").innerHTML = ""; (c.rows || []).forEach(addRow); calc(); applyRole();
}
function clearCard() { curId = null; fill({}); syncCardPanel(); }
function syncCardPanel() { // admins see a card only after searching for one
  const none = isAdmin && !curId;
  $("cardPanel").hidden = none; $("cardEmpty").hidden = !none;
  const c = all.find(x => x.id === curId);
  $("curname").textContent = isAdmin && c ? `${c.name}${c.year ? " \u00b7 " + c.year : ""}` : "";
}
async function openCard(c) {
  await flushSave(); curId = c.id; fill(c); setStatus("");
  $("q").value = ""; $("cards").hidden = true; render();
}
function renderResults() { // search list in the top bar: one line per employee (all years together)
  const q = norm($("q").value), ul = $("cards"), g = new Map();
  all.forEach(c => { const k = norm(c.name); if (!g.has(k)) g.set(k, []); g.get(k).push(c); });
  const list = [...g.values()].map(x => x.sort((a, b) => n(b.year) - n(a.year))).filter(x => !q || norm(`${x[0].name} ${x[0].division || ""} ${x.map(c => c.year).join(" ")}`).includes(q)).slice(0, 60);
  ul.innerHTML = list.length ? "" : '<li class="none">No employee found</li>';
  list.forEach(x => {
    const yrs = x.length > 1 ? `${x[x.length - 1].year}-${x[0].year}` : x[0].year || "", li = document.createElement("li");
    li.className = x.some(c => c.id === curId) ? "on" : "";
    li.innerHTML = `<b>${x[0].name}</b><small>${x[0].division || ""}${yrs ? " \u00b7 " + yrs : ""}</small>`; li.onclick = () => openCard(x[0]); ul.appendChild(li);
  });
  ul.hidden = false;
}
$("q").oninput = $("q").onfocus = renderResults;
document.addEventListener("click", e => {
  if (!e.target.closest("#cardTop .srch")) $("cards").hidden = true;
  if (!e.target.closest("#appTop .srch")) $("ures").hidden = true;
});
/* new leave card (dialog in the sidebar) */
function confirmBox(title, msg, okText = "OK", danger = false) { // themed replacement for confirm()
  return new Promise(res => {
    const d = $("confirmDlg"); $("cfTitle").textContent = title; $("cfMsg").textContent = msg;
    $("cfOk").textContent = okText; $("cfOk").className = "btn" + (danger ? " dng" : "");
    const done = v => { d.oncancel = null; if (d.open) d.close(); res(v); };
    $("cfOk").onclick = () => done(true); $("cfCancel").onclick = () => done(false); d.oncancel = () => done(false);
    d.showModal();
  });
}
const alertBox = (title, html) => { $("alertTitle").textContent = title; $("alertMsg").innerHTML = html; $("alertDlg").showModal(); };
$("alertOk").onclick = () => $("alertDlg").close();
let ncMode = "new";
const lastBal = c => { const r = [...(c.rows || [])].reverse().find(x => x.vBal !== "" || x.sBal !== "") || {}; return {v: r.vBal || "", s: r.sBal || ""}; };
function buildYearRows(year, firstDay, vf, sf, all12) { // balance forwarded row + the months of the year
  const [sy, sm, sd] = (firstDay || "").split("-").map(Number), now = new Date(), cy = now.getFullYear();
  let v = n(vf), s = n(sf); const rows = [];
  if (vf !== "" || sf !== "") rows.push({month: "", range: "", partCode: "", part: "", vEarn: "", vAbsW: "", vBal: f3(v), vAbsWo: "", sEarn: "", sAbsW: "", sBal: f3(s), sAbsWo: "", action: "Balance forwarded"});
  const started = year < cy ? 11 : year === cy ? now.getMonth() : -1; // months that have begun
  const from = sy === year ? sm - 1 : 0, to = all12 ? started : (sy === year ? sm - 1 : -1);
  for (let i = from; i <= to; i++) {
    const a = sy === year && i === sm - 1 ? sd : 1, e = earnedCalc(a, days(i, year), i, year); v += n(e); s += n(e);
    rows.push({month: MONTHS[i], range: `${a}-${days(i, year)}`, partCode: "", part: "", vEarn: e, vAbsW: "", vBal: f3(v), vAbsWo: "", sEarn: e, sAbsW: "", sBal: f3(s), sAbsWo: "", action: ""});
  }
  return rows;
}
function openNc(mode) { // "new" = a new employee, "year" = another year for the employee that is open
  ncMode = mode; const cur = all.find(x => x.id === curId), yr = mode === "year" && cur;
  $("ncTitle").textContent = yr ? "ADD YEAR - " + cur.name : "NEW LEAVE CARD";
  $("ncName").value = yr ? cur.name : ""; $("ncDiv").value = yr ? cur.division || "" : ""; $("ncFirst").value = yr ? cur.firstDay || "" : "";
  ["ncName", "ncDiv", "ncFirst"].forEach(i => { $(i).readOnly = !!yr; });
  const mine = yr ? all.filter(x => norm(x.name) === norm(cur.name)) : [], top = Math.max(0, ...mine.map(x => n(x.year)));
  $("ncYear").value = yr ? Math.min(top + 1, new Date().getFullYear()) || new Date().getFullYear() : new Date().getFullYear();
  $("ncVl").value = $("ncSl").value = ""; $("ncAll").checked = true; $("ncErr").textContent = ""; $("ncNote").textContent = "";
  if (yr) fwdFor(); $("newDlg").showModal(); (yr ? $("ncYear") : $("ncName")).focus();
}
function fwdFor() { // balance forwarded = balance at the end of the previous year of this employee
  const name = $("ncName").value.trim(), y = n($("ncYear").value);
  const prev = chainYears(all.filter(x => norm(x.name) === norm(name) && n(x.year) < y)).pop();
  if (!prev) { if (ncMode === "year") $("ncVl").value = $("ncSl").value = ""; return; }
  $("ncVl").value = f3(prev.ev); $("ncSl").value = f3(prev.es);
}
$("ncYear").addEventListener("change", fwdFor);
$("ncName").addEventListener("change", () => { // an employee that already has cards: carry the balance forward
  if (ncMode !== "new") return;
  const mine = all.filter(x => norm(x.name) === norm($("ncName").value)); $("ncNote").textContent = "";
  if (!mine.length) return;
  const ref = [...mine].sort((a, b) => n(b.year) - n(a.year))[0];
  if (!$("ncDiv").value) $("ncDiv").value = ref.division || ""; if (!$("ncFirst").value) $("ncFirst").value = ref.firstDay || "";
  $("ncYear").value = Math.min(n(ref.year) + 1, new Date().getFullYear()); fwdFor();
  $("ncNote").textContent = `This employee already has a leave card (${mine.map(x => x.year).sort().join(", ")}). The balance is carried forward.`;
});
$("navnew").onclick = () => openNc("new");
$("ncCancel").onclick = () => $("newDlg").close();
$("ncOk").onclick = async () => {
  const name = $("ncName").value.trim(), aliases = aliasesOf(name), year = n($("ncYear").value), first = $("ncFirst").value, sy = n(first.slice(0, 4));
  if (!aliases.length) return $("ncErr").textContent = "Write the name as SURNAME, Given name M.";
  if (!(year >= 1990 && year <= 2100)) return $("ncErr").textContent = "Enter the year of the card (for example 2023).";
  if (sy && year < sy) return $("ncErr").textContent = `The employee started in ${sy}; the card year cannot be earlier.`;
  if (all.some(c => norm(c.name) === norm(name) && n(c.year) === year)) return $("ncErr").textContent = `A leave card for ${year} already exists for this employee.`;
  let vf = $("ncVl").value, sf = $("ncSl").value;
  if (vf === "" && sf === "") { const prev = chainYears(all.filter(x => norm(x.name) === norm(name) && n(x.year) < year)).pop(); if (prev) { vf = f3(prev.ev); sf = f3(prev.es); } } // always carry the balance
  const rows = buildYearRows(year, first, vf, sf, $("ncAll").checked);
  const card = {name, division: $("ncDiv").value.trim(), firstDay: first, year: String(year), aliases, rows, createdBy: user.email, updatedBy: user.email};
  const add = autoMonths(card); if (add) Object.assign(card, add);
  try {
    const ref = await col.add({...card, updatedAt: firebase.firestore.FieldValue.serverTimestamp()});
    const item = {...card, id: ref.id, updatedAt: {seconds: Math.floor(Date.now() / 1000)}};
    all.push(item); all.sort((x, z) => (x.name || "").localeCompare(z.name || "") || n(x.year) - n(z.year));
    $("newDlg").close(); showView("cards"); await openCard(item);
  } catch (e) { $("ncErr").textContent = e.message; }
};
let saveTimer = null, saving = false, dirty = false;
const setStatus = t => { $("msg").textContent = t; };
function scheduleSave() { if (!isAdmin) return; clearTimeout(saveTimer); setStatus("Unsaved changes..."); saveTimer = setTimeout(autoSave, 1200); }
async function flushSave() { if (saveTimer) { clearTimeout(saveTimer); await autoSave(); } }
async function autoSave() { // every change is saved by itself
  saveTimer = null;
  if (!isAdmin) return;
  if (saving) { dirty = true; return; }
  const d = data();
  if (!d.name) return setStatus("Enter the employee name to start saving.");
  if (!d.aliases.length) return setStatus("Write the name as SURNAME, Given name M. to save.");
  saving = true; setStatus("Saving...");
  try {
    if (curId) await col.doc(curId).set(d, {merge: true});
    else { const ref = await col.add({...d, createdBy: user.email}); curId = ref.id; }
    const item = {...d, id: curId, updatedAt: {seconds: Math.floor(Date.now() / 1000)}}, i = all.findIndex(x => x.id === curId);
    if (i >= 0) all[i] = {...all[i], ...item}; else all.push(item);
    all.sort((x, y) => (x.name || "").localeCompare(y.name || "")); render();
    setStatus("All changes saved \u2713");
  } catch (e) { setStatus("Error: " + e.message); }
  saving = false; if (dirty) { dirty = false; scheduleSave(); }
}
const edited = e => { if (e.target.closest("#cardPanel")) scheduleSave(); };
$("cardView").addEventListener("input", edited); $("cardView").addEventListener("change", edited);
window.addEventListener("pagehide", () => { if (saveTimer) autoSave(); });
window.addEventListener("beforeprint", () => { // Ctrl+P: always A4 (card landscape, leave form portrait)
  if ($("app").hidden) return;
  const o = !$("cardView").hidden ? "landscape" : !$("applyView").hidden ? "portrait" : null; if (!o) return;
  const st = document.createElement("style"); st.id = "pgland"; st.textContent = `@page{size:A4 ${o};margin:${o === "portrait" ? "8mm" : "10mm"}}`; document.head.appendChild(st);
});
window.addEventListener("afterprint", () => { const st = $("pgland"); if (st) st.remove(); });
let unsubCards = null;
function watchCards() { // employees: their card(s) update live when HRMDO changes them
  if (unsubCards) unsubCards();
  return new Promise(resolve => {
    let first = true; const done = () => { if (first) { first = false; resolve(); } };
    unsubCards = col.where("aliases", "array-contains", myKey()).onSnapshot(s => {
      all = s.docs.map(d => ({id: d.id, ...d.data()})).sort((a, b) => n(b.year) - n(a.year)); loadErr = "";
      if (first) done(); else refreshViews();
    }, e => { all = []; loadErr = e.message; render(); done(); });
  });
}
function refreshViews() { // keep the year that is open, redraw whichever page is showing
  const cur = all.find(c => c.id === curId) || all[0];
  if (cur) { curId = cur.id; fill(cur); } else { curId = null; fill({}); $("name").value = user.displayName || user.email; }
  render();
  if (!$("creditsView").hidden) renderCredits();
  if (!$("availView").hidden) renderAvail();
  if (!$("applyView").hidden) updateCredits();
}
let loadErr = "";
function autoMonths(c) { // adds rows for months that have begun since the last row (earned 1.250, Particulars empty)
  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  if (n(c.year) !== y || !(c.rows || []).length) return null;
  const idx = r => MONTHS.indexOf(r.month);
  const lastIdx = Math.max(-1, ...c.rows.filter(r => r.vEarn || r.sEarn).map(idx)); // months that already earned
  const [ay, am] = (c.autoMonth || "").split("-").map(Number), autoIdx = ay === y ? am - 1 : -1;
  const from = Math.max(lastIdx, autoIdx) + 1;
  if (lastIdx < 0 || from > m) return null;
  const prev = [...c.rows].reverse().find(r => r.vBal !== "" || r.sBal !== "") || {};
  let v = n(prev.vBal), s = n(prev.sBal); const rows = [...c.rows];
  for (let i = from; i <= m; i++) {
    v += 1.25; s += 1.25;
    rows.push({month: MONTHS[i], range: `1-${days(i, y)}`, partCode: "", part: "", vEarn: "1.250", vAbsW: "", vBal: f3(v), vAbsWo: "", sEarn: "1.250", sAbsW: "", sBal: f3(s), sAbsWo: "", action: ""});
  }
  return {rows, autoMonth: `${y}-${String(m + 1).padStart(2, "0")}`};
}
async function loadList() {
  loadErr = "";
  try {
    const s = isAdmin ? await col.orderBy("name").get() : await col.where("aliases", "array-contains", myKey()).get();
    all = s.docs.map(d => ({id: d.id, ...d.data()}));
    if (isAdmin) all.forEach(c => { // new month rows (does not change "updatedAt")
      const add = autoMonths(c);
      if (add) { Object.assign(c, add); col.doc(c.id).update(add).catch(() => {}); }
    });
    if (isAdmin) all.forEach(c => { // refresh name matching for cards saved before it existed
      const a = aliasesOf(c.name || "");
      if (a.length && JSON.stringify(a) !== JSON.stringify(c.aliases || [])) { c.aliases = a; col.doc(c.id).update({aliases: a}).catch(() => {}); }
    });
    if (!isAdmin) all.sort((a, b) => n(b.year) - n(a.year)); // newest year first
  } catch (e) { all = []; loadErr = e.message; }
  render();
}
function render() {
  syncCardPanel();
  if (!isAdmin) { // employees: only year buttons above their own card
    $("years").hidden = false;
    $("years").innerHTML = all.length ? "" : `<span class="vmsg">${loadErr ? "Cannot load your leave card: " + loadErr : "No leave card found for the name on your account (" + (user.displayName || user.email) + "). Please inform HRMDO."}</span>`;
    all.forEach(c => {
      const b = document.createElement("button");
      b.textContent = c.year || "No year"; b.className = c.id === curId ? "on" : "";
      b.onclick = () => { curId = c.id; fill(c); render(); };
      $("years").appendChild(b);
    });
    return;
  }
  const cur = all.find(x => x.id === curId); // admins: all years of the open employee, summary, + Add year
  $("years").hidden = !cur; $("years").innerHTML = ""; $("sumBox").innerHTML = ""; $("fwdBar").hidden = true;
  if (cur) {
    const mine = all.filter(x => norm(x.name) === norm(cur.name)), ch = chainYears(mine);
    [...mine].sort((a, b) => n(a.year) - n(b.year)).forEach(x => {
      const b = document.createElement("button"); b.textContent = x.year || "No year"; b.className = x.id === curId ? "on" : "";
      b.onclick = () => openCard(x); $("years").appendChild(b);
    });
    const add = document.createElement("button"); add.textContent = "+ Add year"; add.className = "addyr"; add.onclick = () => openNc("year"); $("years").appendChild(add);
    $("sumBox").innerHTML = summaryHtml(ch, "YEARLY SUMMARY - " + cur.name);
    const i = ch.findIndex(y => y.card.id === cur.id), me = ch[i], prev = ch[i - 1];
    if (prev && me && !me.fwd) { // the year before has a balance that this card does not start from
      $("fwdBar").hidden = false;
      $("fwdBar").innerHTML = `<span>No balance is forwarded from <b>${prev.year}</b> to this card. ${prev.year} ended with <b>${f3(prev.ev)}</b> Vacation and <b>${f3(prev.es)}</b> Sick Leave.</span><button class="btn" id="fwdBtn">Add balance forwarded</button>`;
      $("fwdBtn").onclick = () => { const tr = addRow({action: "Balance forwarded", vBal: f3(prev.ev), sBal: f3(prev.es)}); $("rows").insertBefore(tr, $("rows").firstChild); calc(); applyRole(); scheduleSave(); $("fwdBar").hidden = true; };
    }
  }
  if (!$("cards").hidden) renderResults();
}

/* ---- admin management (super admin only) ---- */
let appInit = false;
function showView(v) { // sidebar views: cards / credits / avail / apply / applied / approved / admins
  if (!$("cardView").hidden && v !== "cards") flushSave();
  if ((v === "admins" && !isSuper) || ((v === "cards" || v === "dtr") && !isAdmin)) v = isAdmin ? "cards" : "credits";
  const views = {dtr: "dtrView", cards: "cardView", admins: "adminView", apply: "applyView", credits: "creditsView", avail: "availView", applied: "appliedView", approved: "approvedView"};
  Object.entries(views).forEach(([k, id]) => $(id).hidden = k !== v);
  [["navcards", "cards"], ["navdtr", "dtr"], ["navcred", "credits"], ["navavail", "avail"], ["navapply", "apply"], ["navapplied", "applied"], ["navapproved", "approved"], ["navadm", "admins"]].forEach(([id, k]) => $(id).classList.toggle("on", v === k));
  if (v === "dtr" && typeof dtrOpen === "function") dtrOpen();
  if (v === "admins") loadAdmins();
  if (v === "credits") renderCredits();
  if (v === "avail") renderAvail();
  if (v === "applied") renderApplied();
  if (v === "approved") renderApproved();
  if (v === "apply") { if (!appInit) { appInit = true; newApp(); } updateCredits(); }
}
$("navcards").onclick = () => showView("cards");
$("navdtr").onclick = () => showView("dtr");
$("navadm").onclick = () => showView("admins");
$("navapply").onclick = () => showView("apply");
$("navcred").onclick = () => showView("credits");
$("navavail").onclick = () => showView("avail");
$("navapplied").onclick = () => showView("applied");
$("navapproved").onclick = () => showView("approved");
async function loadAdmins() {
  const s = await admins.get();
  $("alist").innerHTML = `<li><span>${SUPER_ADMIN} <small>(super admin)</small></span></li>`;
  s.docs.forEach(d => {
    const li = document.createElement("li");
    li.innerHTML = `<span>${d.id}</span><button>Remove</button>`;
    li.querySelector("button").onclick = async () => { if (await confirmBox("Remove admin", "Remove " + d.id + " as an admin?", "Remove", true)) { await admins.doc(d.id).delete(); loadAdmins(); } };
    $("alist").appendChild(li);
  });
}
$("aadd").onclick = async () => {
  const em = $("aemail").value.trim().toLowerCase();
  $("amsg").textContent = "";
  if (!em.endsWith("@" + ALLOWED_DOMAIN)) return $("amsg").textContent = "Use an @" + ALLOWED_DOMAIN + " email.";
  await admins.doc(em).set({addedBy: user.email, addedAt: firebase.firestore.FieldValue.serverTimestamp()});
  $("aemail").value = ""; loadAdmins();
};

/* ---- sidebar collapse (remembered) ---- */
try { if (localStorage.getItem("sbCollapsed") === "1") $("sidebar").classList.add("collapsed"); } catch (e) {}
$("toggle").onclick = () => {
  const c = $("sidebar").classList.toggle("collapsed");
  try { localStorage.setItem("sbCollapsed", c ? "1" : "0"); } catch (e) {}
};

/* ---- Apply for Leave: CSC Form No. 6 (Revised 2020) ---- */
const appsCol = db.collection("leaveApplications");
let apps = [], curApp = null;
const TYPES = [["Vacation Leave","Sec. 51, Rule XVI, Omnibus Rules Implementing E.O. No. 292"],["Mandatory/Forced Leave","Sec. 25, Rule XVI, Omnibus Rules Implementing E.O. No. 292"],["Sick Leave","Sec. 43, Rule XVI, Omnibus Rules Implementing E.O. No. 292"],["Maternity Leave","R.A. No. 11210 / IRR issued by CSC, DOLE and SSS"],["Paternity Leave","R.A. No. 8187 / CSC MC No. 71, s. 1998, as amended"],["Wellness Leave",""],["Special Privilege Leave","Sec. 21, Rule XVI, Omnibus Rules Implementing E.O. No. 292"],["Solo Parent Leave","RA No. 8972 / CSC MC No. 8, s. 2004"],["Study Leave","Sec. 68, Rule XVI, Omnibus Rules Implementing E.O. No. 292"],["10-Day VAWC Leave","RA No. 9262 / CSC MC No. 15, s. 2005"],["Rehabilitation Privilege","Sec. 55, Rule XVI, Omnibus Rules Implementing E.O. No. 292"],["Special Leave Benefits for Women","RA No. 9710 / CSC MC No. 25, s. 2010"],["Special Emergency (Calamity) Leave","CSC MC No. 2, s. 2012, as amended"],["Adoption Leave","R.A. No. 8552"]];
const tx = (name, ph = "") => `<input type="text" name="${name}" placeholder="${ph}">`;
const cb = (name, val, label, cite = "") => `<label class="cb"><input type="checkbox" name="${name}" value="${val}"><span>${label}${cite ? ` <small>(${cite})</small>` : ""}</span></label>`;
const cbl = (name, val, label, line, ph = "") => `<label class="cb"><input type="checkbox" name="${name}" value="${val}"><span>${label}</span>${tx(line, ph)}</label>`;
const sign = (n, p, label, ph1, ph2) => `<span class="u full"></span><input type="text" class="bn" name="${n}" placeholder="${ph1}"><input type="text" class="bp" name="${p}" placeholder="${ph2}"><div>${label}</div>`;
const ro = n => `<input type="text" class="cc" name="${n}" readonly tabindex="-1">`;
const U = (c = "") => `<span class="u ${c}"></span>`;
function buildForm() { // copy of CS Form No. 6, Revised 2020 (CBSUA)
  $("appFs").innerHTML = `<div class="pg">
  <div class="rev">Civil Service Form No. 6<br>Revised 2020</div>
  <div class="hd">
    <div class="l"><img src="logo.png" alt=""><img src="bagong.png" alt=""></div>
    <div class="c"><div>Republic of the Philippines</div><div class="t2">CENTRAL BICOL STATE UNIVERSITY OF AGRICULTURE</div><div>San Jose, Pili, Camarines Sur 4418</div><div><i>Website: <span class="lk">www.cbsua.edu.ph</span></i></div><div><i>Email Address: <span class="lk">op@cbsua.edu.ph</span></i></div><div><i>Trunkline: (054) 871-5531;871-5533</i></div></div>
    <div class="r"><img src="tuv.png" alt=""></div>
  </div>
  <h1 class="ttl">APPLICATION FOR LEAVE</h1>
  <div class="rw one"><div class="p"><div class="hl">1.&nbsp; OFFICE/DEPARTMENT</div>${tx("office")}</div>
    <div class="p"><div class="nm"><span class="hl">2.&nbsp; NAME :</span><span class="hl c">(Last)</span><span class="hl c">(First)</span><span class="hl c">(Middle)</span><span></span>${tx("last")}${tx("first")}${tx("middle")}</div></div></div>
  <div class="rw three"><div class="ln"><span class="hl">3.&nbsp; DATE OF FILING</span><input type="date" name="filed"></div><div class="ln"><span class="hl">4.&nbsp; POSITION</span>${tx("position", "e.g. Instructor I")}</div><div class="ln"><span class="hl">5.&nbsp; SALARY</span>${tx("salary", "e.g. 33,947.00 PHP")}</div></div>
  <div class="sbar">6.&nbsp; DETAILS OF APPLICATION</div>
  <div class="two">
    <div><div class="hl">6.A&nbsp; TYPE OF LEAVE TO BE AVAILED OF</div><div class="gap"></div>${TYPES.map(([t, c]) => cb("type", t, t, c)).join("")}
      <div class="it" style="margin-top:16px">Others:</div><div class="ln">${tx("typeOther")}</div></div>
    <div><div class="hl">6.B&nbsp; DETAILS OF LEAVE</div><div class="gap"></div>
      <div class="it">In case of Vacation/Special Privilege Leave:</div>${cbl("place", "Within the Philippines", "Within the Philippines", "withinPh")}${cbl("place", "Abroad", "Abroad (Specify)", "abroad")}
      <div class="it">In case of Sick Leave:</div>${cbl("sick", "In Hospital", "In Hospital (Specify Illness)", "hospital")}${cbl("sick", "Out Patient", "Out Patient (Specify Illness)", "outpatient")}<div class="ln">${tx("sickMore")}</div>
      <div class="it">In case of Special Leave Benefits for Women:</div><div class="ln"><span>(Specify Illness)</span>${tx("women")}</div><div class="ln">${tx("womenMore")}</div>
      <div class="it">In case of Study Leave:</div>${cb("study", "Completion of Master's Degree", "Completion of Master's Degree")}${cb("study", "BAR/Board Examination Review", "BAR/Board Examination Review")}
      <div class="it">Other purpose:</div>${cb("other", "Monetization of Leave Credits", "Monetization of Leave Credits")}${cb("other", "Terminal Leave", "Terminal Leave")}</div>
  </div>
  <div class="two">
    <div><div class="hl">6.C&nbsp; NUMBER OF WORKING DAYS APPLIED FOR</div><div class="ln lg"><input type="number" step="0.5" min="0" name="days" placeholder="e.g. 5" style="text-align:center"></div><div class="hl ind">INCLUSIVE DATES</div><div class="ln dp">${tx("dates", "e.g. December 21-23, 28-29, 2026")}<button type="button" class="calbtn" id="calBtn" title="Pick the dates">&#128197;</button><input type="text" name="dateList" hidden><div class="calpop" id="calPop" hidden></div></div></div>
    <div><div class="hl">6.D&nbsp; COMMUTATION</div>${cb("comm", "Not Requested", "Not Requested")}${cb("comm", "Requested", "Requested")}<div class="off"><div class="sg" id="sigName"></div><div>(Signature of Applicant)</div></div></div>
  </div>
  <div class="sbar">7.&nbsp; DETAILS OF ACTION ON APPLICATION</div>
  <div class="two s7">
    <div><div class="hl">7.A&nbsp; CERTIFICATION OF LEAVE CREDITS</div><div class="ln mid">As of <input type="text" class="asof" name="asOf" readonly tabindex="-1"></div>
      <table class="crt"><tr><td class="nb"></td><td>Vacation Leave</td><td>Sick Leave</td></tr><tr><td><i>Total Earned</i></td><td>${ro("vlEarned")}</td><td>${ro("slEarned")}</td></tr><tr><td><i>Less this application</i></td><td>${ro("vlLess")}</td><td>${ro("slLess")}</td></tr><tr><td><i>Balance</i></td><td>${ro("vlBal")}</td><td>${ro("slBal")}</td></tr></table>
      <div class="off"><span class="u full"></span><div>(Authorized Officer)</div></div></div>
    <div><div class="hl">7.B&nbsp; RECOMMENDATION</div><label class="cb"><input type="checkbox" disabled><span>For approval</span></label>
      <label class="cb"><input type="checkbox" disabled><span>For disapproval due to</span>${U("grow")}</label>${U("full ml")}${U("full ml")}${U("full ml")}
      <div class="off">${sign("officerName", "officerPos", "(Authorized Officer)", "e.g. Juan D. Dela Cruz", "e.g. Program Chairperson")}</div></div>
  </div>
  <div class="two s7">
    <div><div class="hl">7.C&nbsp; APPROVED FOR:</div><div class="ap">${U("s")} days with pay</div><div class="ap">${U("s")} days without pay</div><div class="ap">${U("s")} others (Specify)</div></div>
    <div><div class="hl">7.D&nbsp; DISAPPROVED DUE TO:</div>${U("full ml")}${U("full ml")}${U("full ml")}</div>
  </div>
  <div class="fin"><div class="w">${sign("officialName", "officialPos", "<b>(Authorized Official)</b>", "e.g. Maria S. Santos, PhD", "e.g. Vice President for Academic Affairs")}</div></div></div>`;
}
buildForm();
const appForm = () => $("appForm");
const appFlash = t => { $("appMsg").textContent = t; setTimeout(() => $("appMsg").textContent = "", 5000); };
const sig = () => {}; // 6.D keeps only the signature line (no printed name)
appForm().addEventListener("input", sig);
function fmtSalary(v, final) { // 33947 -> 33,947 while typing, 33,947.00 PHP when done
  const t = String(v).replace(/[^\d.]/g, ""), i = t.indexOf("."), dp = i < 0 ? null : t.slice(i + 1).replace(/\./g, "").slice(0, 2);
  let ip = (i < 0 ? t : t.slice(0, i)).replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (final) return !ip && dp === null ? "" : `${ip || "0"}.${(dp || "").padEnd(2, "0")} PHP`;
  return ip + (dp !== null ? "." + dp : "");
}
appForm().addEventListener("input", e => { // First / Middle / Last name in capitals
  const el = e.target; if (!["last", "first", "middle"].includes(el.name)) return;
  const p = el.selectionStart; el.value = el.value.toUpperCase(); el.setSelectionRange(p, p);
});
appForm().addEventListener("input", e => {
  const el = e.target; if (el.name !== "salary") return;
  const keep = el.value.slice(0, el.selectionStart).replace(/[^\d.]/g, "").length; // keep the caret next to the same digit
  el.value = fmtSalary(el.value, false);
  let p = 0, k = 0; while (p < el.value.length && k < keep) { if (/[\d.]/.test(el.value[p])) k++; p++; }
  el.setSelectionRange(p, p);
});
appForm().addEventListener("focusin", e => { if (e.target.name === "salary") e.target.value = fmtSalary(e.target.value, false); });
appForm().addEventListener("focusout", e => { if (e.target.name === "salary") e.target.value = fmtSalary(e.target.value, true); });
function fillForm(d) {
  const f = appForm(); f.reset();
  Object.entries(d).forEach(([k, v]) => { if (v == null || typeof v === "object") return;
    f.querySelectorAll(`[name="${k}"]`).forEach(el => { if (el.type === "checkbox") el.checked = el.value === v; else el.value = v; }); });
  sig();
}
appForm().addEventListener("change", e => { // checkboxes in one group act as a single choice
  const t = e.target;
  if (t.type === "checkbox" && t.checked) appForm().querySelectorAll(`input[type=checkbox][name="${t.name}"]`).forEach(o => { if (o !== t) o.checked = false; });
  updateCredits();
});
function guessName() { // from the employee's own leave card, otherwise from the Google account name
  const c = all.find(x => (x.name || "").includes(","));
  if (c) {
    const [sur, giv] = c.name.split(",").map(t => t.trim()), w = giv.split(/\s+/); let mid = "";
    if (w.length > 1 && w[w.length - 1].replace(".", "").length === 1) mid = w.pop().replace(".", "");
    return {last: sur.toUpperCase(), first: w.join(" ").toUpperCase(), middle: mid.toUpperCase(), office: c.division || ""};
  }
  const w = (user.displayName || "").split(/\s+/).filter(Boolean);
  return {last: (w.length > 1 ? w.pop() : "").toUpperCase(), first: w.join(" ").toUpperCase(), middle: "", office: ""};
}
const VLT = ["Vacation Leave", "Mandatory/Forced Leave"]; // Mandatory/Forced leave is charged against Vacation Leave
function balances() { // balance carried to the latest year, less leave already applied for (pending or approved) and not yet on the card
  const c = all[0]; if (!c) return null;
  const y = chainYears(all).pop(), d = deductions(c, curApp);
  return {vl: y.ev - d.v, sl: y.es - d.s};
}
function updateCredits() { // 7.A fills itself: Total Earned (available credits), Less this application, new Balance
  if (curApp !== null || isAdmin) return;
  const f = appForm().elements, b = balances(), set = (k, v) => { f[k].value = v; };
  set("asOf", f.filed.value ? new Date(f.filed.value + "T00:00:00").toLocaleDateString("en-PH", {year: "numeric", month: "long", day: "numeric"}) : "");
  if (!b) { ["vlEarned", "vlLess", "vlBal", "slEarned", "slLess", "slBal"].forEach(k => set(k, "")); return; }
  const type = new FormData(appForm()).get("type") || "", d = n(f.days.value), v = VLT.includes(type), sk = type === "Sick Leave";
  set("vlEarned", f3(b.vl)); set("slEarned", f3(b.sl));
  set("vlLess", v && d ? f3(d) : ""); set("slLess", sk && d ? f3(d) : "");
  set("vlBal", f3(b.vl - (v ? d : 0))); set("slBal", f3(b.sl - (sk ? d : 0)));
}
appForm().addEventListener("input", updateCredits);
function newApp() {
  curApp = null; $("appFs").disabled = isAdmin; $("submitApp").hidden = isAdmin; $("printApp").hidden = $("dlApp").hidden = true; $("appStatus").innerHTML = "";
  fillForm(isAdmin ? {} : {...guessName(), filed: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)});
  updateCredits();
}
function showStatus(a) { const st = statusOf(a); $("appStatus").innerHTML = `<span class="st ${{Approved: "ok", Pending: "pend", Denied: "den"}[st]}">${st === "Pending" ? "Pending approval" : st}</span>`; }
function openApp(a) { curApp = a.id; fillForm(a); $("appFs").disabled = true; $("submitApp").hidden = true; $("printApp").hidden = $("dlApp").hidden = false; showStatus(a); }
$("newApp").onclick = newApp;
$("printApp").onclick = () => printAs("portrait");
$("dlApp").onclick = () => downloadForm();
const typeOf = a => a.type === "Others" ? (a.typeOther || "Others") : a.type;
const statusOf = a => a.status === "Approved" ? "Approved" : a.status === "Denied" ? "Denied" : "Pending";
// Leave is deducted as soon as it is applied for; if it is denied the days come back.
// Approved leave stays deducted until HRMDO has recorded it on the leave card (the card then holds it).
const deductible = (a, cut) => { const st = statusOf(a); return st === "Pending" || (st === "Approved" && sec(a.approvedAt) > cut); };
function deductions(c, skipId) {
  const cut = sec(c.updatedAt), mine = apps.filter(a => a.id !== skipId && deductible(a, cut));
  const sum = t => mine.filter(a => t.includes(a.type)).reduce((x, a) => x + n(a.days), 0);
  return {v: sum(["Vacation Leave", "Mandatory/Forced Leave"]), s: sum(["Sick Leave"])};
}
const sec = t => (t && t.seconds) || 0;
const fmtSec = t => t && t.seconds ? new Date(t.seconds * 1000).toLocaleDateString("en-PH", {year: "numeric", month: "short", day: "numeric"}) : "";
const dateOf = a => fmtSec(a.createdAt) || (a.filed || "");
function showApp(a, act) { showView("apply"); openApp(a); if (act === "print") setTimeout(() => printAs("portrait"), 250); if (act === "pdf") setTimeout(downloadForm, 250); }

/* applications are live: employees receive their own, admins everyone's */
let unsubApps = null, appUser = null;
function startApps() {
  const q = isAdmin ? appsCol.orderBy("createdAt", "desc") : appsCol.where("ownerEmail", "==", user.email);
  unsubApps = q.onSnapshot(s => {
    apps = s.docs.map(d => ({id: d.id, ...d.data()}));
    if (!isAdmin) apps.sort((x, y) => sec(y.createdAt) - sec(x.createdAt));
    appsChanged();
  }, e => { apps = []; appFlash("Cannot load applications: " + e.message); appsChanged(); });
}
function appsChanged() {
  renderApplied(); renderApproved();
  if (!$("creditsView").hidden) renderCredits();
  if (!$("availView").hidden) renderAvail();
  if (!$("applyView").hidden) { updateCredits(); const a = apps.find(x => x.id === curApp); if (a) showStatus(a); }
}
async function deleteApp(a) { // an approved application cannot be deleted
  if (statusOf(a) === "Approved") return;
  if (!await confirmBox("Delete leave application", "This leave application will be deleted. This cannot be undone.", "Delete", true)) return;
  try { await appsCol.doc(a.id).delete(); if (curApp === a.id) newApp(); } catch (e) { alertBox("Cannot delete", e.message); }
}
async function setStatusApp(a, status) { // admin: Approved / Denied (days return) / Pending (reopen)
  const FV = firebase.firestore.FieldValue, T = FV.serverTimestamp(), X = FV.delete();
  const upd = status === "Approved" ? {status, approvedAt: T, approvedBy: user.email, deniedAt: X, deniedBy: X}
    : status === "Denied" ? {status, deniedAt: T, deniedBy: user.email, approvedAt: X, approvedBy: X}
    : {status: "Pending", approvedAt: X, approvedBy: X, deniedAt: X, deniedBy: X};
  try { await appsCol.doc(a.id).update(upd); } catch (e) { alertBox("Error", e.message); }
}
function fillTable(box, list, mode) { // mode: mine | approved | admin
  const apv = mode === "approved", adm = mode === "admin";
  if (!list.length) { box.innerHTML = `<div class="vmsg">${apv ? "No approved leave yet." : "No leave application yet."}</div>`; return; }
  const total = list.filter(a => statusOf(a) !== "Denied").reduce((t, a) => t + n(a.days), 0); // denied days are returned
  box.innerHTML = `<div class="panel scroll"><table class="lst"><thead><tr><th>${apv ? "Date approved" : "Date filed"}</th><th>Type of leave</th><th>Inclusive dates</th><th class="num">Days</th>${apv ? "" : "<th>Status</th>"}<th></th></tr></thead><tbody></tbody><tfoot><tr><td colspan="3">Total days${apv ? "" : " (denied not counted)"}</td><td class="num">${total}</td><td colspan="${apv ? 1 : 2}"></td></tr></tfoot></table></div>`;
  const tb = box.querySelector("tbody");
  list.forEach(a => {
    const st = statusOf(a), ok = st === "Approved", tr = document.createElement("tr"), cls = {Approved: "ok", Pending: "pend", Denied: "den"}[st];
    tr.innerHTML = `<td>${apv ? fmtSec(a.approvedAt) : dateOf(a)}</td><td>${typeOf(a)}</td><td>${a.dates || ""}</td><td class="num">${a.days || ""}</td>${apv ? "" : `<td><span class="st ${cls}">${st}</span></td>`}<td class="acts"></td>`;
    const btn = (txt, cls, fn, dis, tip) => { const b = document.createElement("button"); b.className = "btn " + cls; b.textContent = txt; b.disabled = !!dis; if (tip) b.title = tip; b.onclick = fn; tr.querySelector(".acts").appendChild(b); };
    btn("View", "ghost", () => showApp(a));
    if (apv) { btn("Print", "ghost", () => showApp(a, "print")); btn("Download", "", () => showApp(a, "pdf")); }
    else if (adm) {
      if (st === "Pending") { btn("Approve", "", () => setStatusApp(a, "Approved")); btn("Deny", "danger", () => setStatusApp(a, "Denied")); }
      else if (ok) btn("Revoke", "danger", () => setStatusApp(a, "Pending"));
      else { btn("Approve", "", () => setStatusApp(a, "Approved")); btn("Reopen", "ghost", () => setStatusApp(a, "Pending")); }
    }
    else btn("Delete", "danger", () => deleteApp(a), ok, ok ? "Approved leave cannot be deleted" : "Delete this application");
    tb.appendChild(tr);
  });
}
const ownerKey = a => a.ownerEmail || a.ownerName;
function renderApplied() { // employees: own applications; admins: search an employee, then see his or her applications
  $("appliedTitle").textContent = isAdmin ? "LEAVE APPLICATIONS" : "LEAVE APPLIED";
  $("appliedHint").textContent = isAdmin ? "Search an employee to open the leave applications submitted to you. Approve or deny them here; a denied application gives the days back to the employee." : "Leave you applied for is deducted from your balance right away. If an application is denied, the days are returned. A pending or denied application can be deleted; an approved one cannot.";
  $("appTop").hidden = !isAdmin;
  if (!isAdmin) return fillTable($("appliedBody"), apps, "mine");
  const a0 = apps.find(a => ownerKey(a) === appUser);
  $("appCur").textContent = a0 ? `${a0.last}, ${a0.first}` : "";
  if (!appUser) { $("appliedBody").innerHTML = '<div class="vmsg">Search for an employee above to open the leave applications.</div>'; return; }
  fillTable($("appliedBody"), apps.filter(a => ownerKey(a) === appUser), "admin");
}
function renderUserResults() {
  const q = norm($("aq").value), ul = $("ures"), m = new Map();
  apps.forEach(a => { const k = ownerKey(a); if (!m.has(k)) m.set(k, {k, name: `${a.last || ""}, ${a.first || ""}`, n: 0, p: 0}); const u = m.get(k); u.n++; if (statusOf(a) === "Pending") u.p++; });
  const list = [...m.values()].filter(u => !q || norm(u.name + " " + u.k).includes(q)).sort((x, y) => y.p - x.p || x.name.localeCompare(y.name));
  ul.innerHTML = list.length ? "" : '<li class="none">No employee found</li>';
  list.forEach(u => { const li = document.createElement("li"); li.className = u.k === appUser ? "on" : ""; li.innerHTML = `<b>${u.name}</b><small>${u.n} application${u.n === 1 ? "" : "s"}${u.p ? " \u00b7 " + u.p + " pending" : ""}</small>`; li.onclick = () => { appUser = u.k; $("aq").value = ""; ul.hidden = true; renderApplied(); }; ul.appendChild(li); });
  ul.hidden = false;
}
$("aq").oninput = $("aq").onfocus = renderUserResults;
function renderApproved() { fillTable($("approvedBody"), apps.filter(a => statusOf(a) === "Approved").sort((x, y) => sec(y.approvedAt) - sec(x.approvedAt)), "approved"); }

function annualHtml() { // yearly privileges: 5 days a year each (pending and approved applications)
  const yr = new Date().getFullYear(), mine = apps.filter(a => statusOf(a) !== "Denied" && (a.filed || "").slice(0, 4) === String(yr));
  const used = f => mine.filter(f).reduce((t, a) => t + n(a.days), 0);
  const items = [["Force Leave", 5, used(a => a.type === "Mandatory/Forced Leave")],
    ["Wellness Leave", 5, used(a => /wellness/i.test(a.typeOther || "") || a.type === "Wellness Leave")],
    ["Special Privilege Leave", 5, used(a => a.type === "Special Privilege Leave")]];
  const row = ([t, c, u]) => `<tr><td>${t}</td><td class="num">${f3(c)}</td><td class="num">${f3(u)}</td><td class="num"><b>${f3(c - u)}</b></td></tr>`;
  const tc = items.reduce((t, x) => t + x[1], 0), tu = items.reduce((t, x) => t + x[2], 0);
  return `<div class="panel scroll" style="margin-top:14px"><h4 class="sec-t">FORCE, WELLNESS AND SPECIAL PRIVILEGE LEAVE - ${yr}</h4><table class="lst"><thead><tr><th>Leave</th><th class="num">Credits per year</th><th class="num">Applied in ${yr}</th><th class="num">Remaining</th></tr></thead><tbody>${items.map(row).join("")}</tbody><tfoot><tr><td>Total</td><td class="num">${f3(tc)}</td><td class="num">${f3(tu)}</td><td class="num">${f3(tc - tu)}</td></tr></tfoot></table>
    <p class="hint">Counted from your pending and approved applications with a date of filing in ${yr}; a denied application gives the days back. Tick Wellness Leave in the Apply for Leave form.</p></div>`;
}
function renderAvail() { // balance carried from all years, less leave applied for (pending or approved) and not yet recorded on the card
  const c = all[0], body = $("availBody");
  if (!c) { body.innerHTML = `<div class="vmsg">No leave card found for the name on your account (${user.displayName || user.email}). Please inform HRMDO.</div>` + annualHtml(); $("availAsOf").textContent = ""; return; }
  const y = chainYears(all).pop(), d = deductions(c), vl = y.ev, sl = y.es, uv = d.v, us = d.s;
  const row = (t, b, u) => `<tr><td>${t}</td><td class="num">${f3(b)}</td><td class="num">${f3(u)}</td><td class="num"><b>${f3(b - u)}</b></td></tr>`;
  body.innerHTML = `<div class="bigtot"><h4>TOTAL VL + SL AVAILABLE</h4><div class="big">${f3(vl + sl - uv - us)}</div><small>days</small></div>
    <div class="panel scroll"><table class="lst"><thead><tr><th>Leave</th><th class="num">Balance on leave card</th><th class="num">Applied, not yet on card</th><th class="num">Available</th></tr></thead><tbody>${row("Vacation Leave", vl, uv)}${row("Sick Leave", sl, us)}</tbody><tfoot><tr><td>Total</td><td class="num">${f3(vl + sl)}</td><td class="num">${f3(uv + us)}</td><td class="num">${f3(vl + sl - uv - us)}</td></tr></tfoot></table>
    <p class="hint">The balance is carried from all years of your leave card. Vacation (including Mandatory/Forced) and Sick Leave are deducted as soon as you apply. If the application is denied, the days come back. Approved leave stays deducted here until HRMDO records it on your leave card; after that it is counted in the card balance instead.</p></div>` + annualHtml();
  $("availAsOf").textContent = y.month ? `Leave card balance as of ${y.month} ${y.year}` : "";
}

/* inclusive dates: pick several days on a calendar; the text and the count in 6.C fill themselves */
const MN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad2 = x => String(x).padStart(2, "0");
let calSel = new Set(), calY = 0, calM = 0;
function formatDates(list) { // ["2026-12-21", ...] -> "December 21-23, 28-29, 2026"
  const g = [];
  list.forEach(iso => {
    const [y, m, d] = iso.split("-").map(Number); let x = g[g.length - 1];
    if (!x || x.y !== y || x.m !== m) { x = {y, m, r: []}; g.push(x); }
    const l = x.r[x.r.length - 1]; if (l && l[1] === d - 1) l[1] = d; else x.r.push([d, d]);
  });
  return g.map((x, i) => `${MN[x.m - 1]} ${x.r.map(([a, b]) => a === b ? a : `${a}-${b}`).join(", ")}${!g[i + 1] || g[i + 1].y !== x.y ? ", " + x.y : ""}`).join(", ");
}
function drawCal() {
  const lead = new Date(calY, calM, 1).getDay(), dim = new Date(calY, calM + 1, 0).getDate();
  let h = `<div class="calh"><button type="button" data-a="prev">&#8249;</button><b>${MN[calM]} ${calY}</b><button type="button" data-a="next">&#8250;</button></div><div class="calg">${"SMTWTFS".split("").map(x => `<span class="dow">${x}</span>`).join("")}`;
  for (let i = 0; i < lead; i++) h += "<span></span>";
  for (let d = 1; d <= dim; d++) { const iso = `${calY}-${pad2(calM + 1)}-${pad2(d)}`, wk = (lead + d - 1) % 7; h += `<button type="button" class="d${calSel.has(iso) ? " sel" : ""}${wk === 0 || wk === 6 ? " we" : ""}" data-d="${iso}">${d}</button>`; }
  $("calPop").innerHTML = h + `</div><div class="calf"><span>${calSel.size} day${calSel.size === 1 ? "" : "s"} selected</span><span><button type="button" data-a="clear">Clear</button><button type="button" class="ok" data-a="done">Done</button></span></div>`;
}
function applyCal() {
  const list = [...calSel].sort(), f = appForm().elements;
  f.dates.value = formatDates(list); f.dateList.value = list.join(","); f.days.value = list.length || "";
  f.days.dispatchEvent(new Event("input", {bubbles: true}));
}
function openCal() {
  const f = appForm().elements, list = f.dateList.value ? f.dateList.value.split(",") : [];
  calSel = new Set(list);
  const d = new Date((list.sort()[0] || f.filed.value || new Date().toISOString().slice(0, 10)) + "T00:00:00");
  calY = d.getFullYear(); calM = d.getMonth(); drawCal(); $("calPop").hidden = false;
}
appForm().addEventListener("click", e => {
  if (!e.target.closest(".dp")) return;
  e.stopPropagation();
  const t = e.target.closest("button"), pop = $("calPop"); if (!t) return;
  if (t.id === "calBtn") { if (pop.hidden) openCal(); else pop.hidden = true; return; }
  if (!pop.contains(t)) return;
  if (t.dataset.d) { calSel.has(t.dataset.d) ? calSel.delete(t.dataset.d) : calSel.add(t.dataset.d); drawCal(); applyCal(); }
  else if (t.dataset.a === "prev") { if (--calM < 0) { calM = 11; calY--; } drawCal(); }
  else if (t.dataset.a === "next") { if (++calM > 11) { calM = 0; calY++; } drawCal(); }
  else if (t.dataset.a === "clear") { calSel.clear(); drawCal(); applyCal(); }
  else if (t.dataset.a === "done") pop.hidden = true;
});
document.addEventListener("click", () => { const p = $("calPop"); if (p) p.hidden = true; });

$("submitApp").onclick = async () => { // goes to the admins' Leave Applications
  const d = Object.fromEntries(new FormData(appForm()));
  if (!d.type && (d.typeOther || "").trim()) d.type = "Others";
  ["last", "first", "middle"].forEach(k => d[k] = (d[k] || "").toUpperCase());
  const need = {office: "Office/Department", last: "Last name", first: "First name", filed: "Date of filing", position: "Position", salary: "Salary", type: "Type of leave", days: "Number of working days", dates: "Inclusive dates",
    officerName: "7.B Authorized Officer - name", officerPos: "7.B Authorized Officer - position", officialName: "Authorized Official - name", officialPos: "Authorized Official - position"};
  const miss = Object.keys(need).filter(k => !String(d[k] || "").trim()).map(k => need[k]);
  if (miss.length) return alertBox("Missing details", `Please fill in:<ul>${miss.map(m => `<li>${m}</li>`).join("")}</ul>`);
  try {
    const ref = await appsCol.add({...d, status: "Pending", ownerEmail: user.email, ownerName: user.displayName || "", createdAt: firebase.firestore.FieldValue.serverTimestamp()});
    openApp(apps.find(x => x.id === ref.id) || {...d, id: ref.id, status: "Pending"});
    appFlash("Submitted to the admin \u2713");
  } catch (e) { alertBox("Could not submit", e.message); }
};

/* download the form as a one-page PDF: the form is drawn to an image (same look as the print layout) and placed on an A4 page */
async function downloadForm() {
  if (!window.PDFLib) return alertBox("Download unavailable", "The PDF tool could not be loaded. Use Print and choose Save as PDF.");
  appFlash("Preparing the PDF...");
  const f = appForm(), W = 920, clone = f.cloneNode(true);
  clone.removeAttribute("id"); clone.classList.add("cap");
  const o = [...f.querySelectorAll("input,select")], c = [...clone.querySelectorAll("input,select")];
  o.forEach((e, i) => { const x = c[i]; x.removeAttribute("disabled"); if (e.type === "checkbox") { if (e.checked) x.setAttribute("checked", ""); else x.removeAttribute("checked"); } else x.setAttribute("value", e.value); });
  clone.querySelector("fieldset").removeAttribute("disabled");
  clone.querySelectorAll(".calpop,.calbtn").forEach(e => e.remove());
  const imgs = [...f.querySelectorAll("img")];
  clone.querySelectorAll("img").forEach((im, i) => { const cv = document.createElement("canvas"); cv.width = imgs[i].naturalWidth; cv.height = imgs[i].naturalHeight; cv.getContext("2d").drawImage(imgs[i], 0, 0); im.src = cv.toDataURL("image/png"); });
  const box = document.createElement("div"); box.style.cssText = `position:fixed;left:-99999px;top:0;width:${W}px;background:#fff`; box.appendChild(clone); document.body.appendChild(box);
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const H = Math.ceil(clone.getBoundingClientRect().height);
  const css = [...document.styleSheets].flatMap(s => { try { return [...s.cssRules].map(r => r.cssText); } catch (e) { return []; } }).join("\n").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const xhtml = new XMLSerializer().serializeToString(clone); box.remove();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><foreignObject width="${W}" height="${H}"><div xmlns="http://www.w3.org/1999/xhtml" style="background:#fff"><style>${css}</style>${xhtml}</div></foreignObject></svg>`;
  try {
    const img = new Image(); await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error("could not draw the form")); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); });
    const sc = 2.5, cv = document.createElement("canvas"); cv.width = W * sc; cv.height = H * sc;
    const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
    const png = await new Promise(res => cv.toBlob(res, "image/png"));
    const pdf = await PDFLib.PDFDocument.create(), pg = pdf.addPage([595.28, 841.89]), im = await pdf.embedPng(await png.arrayBuffer());
    const k = Math.min((595.28 - 40) / W, (841.89 - 40) / H); // always one page
    pg.drawImage(im, {x: (595.28 - W * k) / 2, y: 841.89 - 20 - H * k, width: W * k, height: H * k});
    const bytes = await pdf.save(), fe = f.elements, a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bytes], {type: "application/pdf"}));
    a.download = `Application for Leave - ${fe.last.value} ${fe.first.value}.pdf`.replace(/[\\/:*?"<>|]/g, "");
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); appFlash("PDF downloaded \u2713");
  } catch (e) { appFlash(""); alertBox("Download failed", `Use Print and choose Save as PDF instead.<br><small>${e.message}</small>`); }
}

/* ---- all years of one employee: balances are carried from year to year ---- */
function chainYears(cards) { // oldest year first; a card without its own "balance forwarded" row continues from the year before
  let pv = 0, ps = 0; const out = [];
  [...cards].sort((a, b) => n(a.year) - n(b.year)).forEach(c => {
    const rows = c.rows || [], f = rows[0] || {};
    const fv = !f.vEarn && !f.vAbsW && f.vBal !== undefined && f.vBal !== "", fs = !f.sEarn && !f.sAbsW && f.sBal !== undefined && f.sBal !== ""; // same rule as the table
    const lastOf = k => [...rows].reverse().find(r => r[k] !== undefined && r[k] !== "") || {};
    const sum = k => rows.reduce((t, r) => t + n(r[k]), 0), lv = lastOf("vBal"), ls = lastOf("sBal"), lm = [...rows].reverse().find(r => r.month) || {};
    const y = {card: c, year: c.year, fwd: fv || fs, ov: fv ? n(f.vBal) : pv, os: fs ? n(f.sBal) : ps, vEarn: sum("vEarn"), sEarn: sum("sEarn"), vUsed: sum("vAbsW"), sUsed: sum("sAbsW"),
      ev: n(lv.vBal) + (fv ? 0 : pv), es: n(ls.sBal) + (fs ? 0 : ps), month: lm.month || ""};
    out.push(y); pv = y.ev; ps = y.es;
  });
  return out;
}
function summaryHtml(ch, title) { // one line per year: forwarded, earned, used, balance
  if (!ch.length) return "";
  const sum = k => ch.reduce((t, y) => t + y[k], 0), last = ch[ch.length - 1], N = v => `<td class="num">${f3(v)}</td>`, B = v => `<td class="num"><b>${f3(v)}</b></td>`;
  const rows = ch.map(y => `<tr><td><b>${y.year}</b></td>${N(y.ov)}${N(y.vEarn)}${N(y.vUsed)}${B(y.ev)}${N(y.os)}${N(y.sEarn)}${N(y.sUsed)}${B(y.es)}</tr>`).join("");
  return `<div class="panel scroll sumpanel"><h4 class="sec-t">${title}</h4><table class="lst yrs"><thead><tr><th rowspan="2">Year</th><th colspan="4">Vacation Leave</th><th colspan="4">Sick Leave</th></tr><tr><th class="num">Forwarded</th><th class="num">Earned</th><th class="num">Used w/p</th><th class="num">Balance</th><th class="num">Forwarded</th><th class="num">Earned</th><th class="num">Used w/p</th><th class="num">Balance</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td>Total</td><td></td>${N(sum("vEarn"))}${N(sum("vUsed"))}${B(last.ev)}<td></td>${N(sum("sEarn"))}${N(sum("sUsed"))}${B(last.es)}</tr></tfoot></table><p class="hint">The balance at the end of each year is carried forward to the next year.</p></div>`;
}

/* ---- my leave credits (employees) ---- */
function renderCredits() { // everything since the first year of the employee
  const c = all[0], box = $("credCards");
  if (!c) { box.innerHTML = `<div class="vmsg">No leave card found for the name on your account (${user.displayName || user.email}). Please inform HRMDO.</div>`; $("credYears").innerHTML = ""; $("credAsOf").textContent = ""; return; }
  const ch = chainYears(all), y = ch[ch.length - 1], first = ch[0], d = deductions(c), sum = k => ch.reduce((t, x) => t + x[k], 0);
  const span = ch.length > 1 ? `${first.year}-${y.year}` : `${first.year}`;
  const card = (t, bal, earn, used, ap, fwd) => `<div class="cr-card"><h4>${t}</h4><div class="big">${f3(bal - ap)}</div><small>days available</small><div class="mini">${first.fwd ? `<span>Balance brought forward in ${first.year}: <b>${f3(fwd)}</b></span>` : ""}<span>Earned ${span}: <b>${f3(earn)}</b></span><span>Used with pay ${span}: <b>${f3(used)}</b></span>${ap ? `<span>Applied, not yet on card: <b>-${f3(ap)}</b></span>` : ""}</div></div>`;
  box.innerHTML = card("Vacation Leave", y.ev, sum("vEarn"), sum("vUsed"), d.v, first.ov) + card("Sick Leave", y.es, sum("sEarn"), sum("sUsed"), d.s, first.os) +
    `<div class="cr-card tot"><h4>Total VL + SL</h4><div class="big">${f3(y.ev + y.es - d.v - d.s)}</div><small>days available</small></div>`;
  $("credYears").innerHTML = summaryHtml(ch, "YEARLY SUMMARY");
  $("credAsOf").textContent = y.month ? `Leave card balance as of ${y.month} ${y.year}, carried from all years, less the leave you applied for` : "";
}

/* ---- manual backup (super admin): everything in one JSON file ---- */
const encBk = v => v && typeof v.toDate === "function" ? {__timestamp: v.toDate().toISOString()} : Array.isArray(v) ? v.map(encBk) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, encBk(v[k])])) : v;
async function collectBackup() {
  const out = {exportedAt: new Date().toISOString(), exportedBy: user.email}, counts = [];
  for (const name of ["leaveCards", "leaveApplications", "admins"]) {
    const snap = await db.collection(name).get(); out[name] = {};
    snap.docs.forEach(d => { out[name][d.id] = encBk(d.data()); }); counts.push(`${snap.docs.length} ${name}`);
  }
  return {out, counts};
}
$("bkBtn").onclick = async () => {
  $("bkMsg").textContent = "Preparing the backup...";
  try {
    const {out, counts} = await collectBackup(), a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], {type: "application/json"}));
    a.download = `leave-card-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    $("bkMsg").textContent = "Backup downloaded \u2713 (" + counts.join(", ") + ")";
  } catch (e) { $("bkMsg").textContent = ""; alertBox("Backup failed", e.message); }
};
/* upload the backup to the Google Drive of the signed-in super admin (CBSUA account); only files created by this app are touched (drive.file) */
$("bkDrive").onclick = async () => {
  $("bkMsg").textContent = "Asking Google for permission...";
  try {
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.addScope("https://www.googleapis.com/auth/drive.file");
    provider.setCustomParameters({login_hint: user.email, hd: ALLOWED_DOMAIN});
    const res = await auth.currentUser.reauthenticateWithPopup(provider), token = res.credential && res.credential.accessToken;
    if (!token) throw new Error("Google did not give permission to use Drive.");
    if ((res.user.email || "").toLowerCase() !== user.email.toLowerCase()) throw new Error("Use your own " + user.email + " account.");
    $("bkMsg").textContent = "Preparing the backup...";
    const {out, counts} = await collectBackup(), H = {Authorization: "Bearer " + token};
    const call = async (url, opt) => { const r = await fetch(url, opt), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error((j.error && j.error.message) || ("Google Drive error " + r.status)); return j; };
    const FOLDER = "Leave Card Backups", q = encodeURIComponent(`name='${FOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    let folder = ((await call(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`, {headers: H})).files || [])[0];
    if (!folder) folder = await call("https://www.googleapis.com/drive/v3/files?fields=id", {method: "POST", headers: {...H, "Content-Type": "application/json"}, body: JSON.stringify({name: FOLDER, mimeType: "application/vnd.google-apps.folder"})});
    const now = new Date(), stamp = `${now.toISOString().slice(0, 10)}-${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
    const meta = {name: `leave-card-backup-${stamp}.json`, parents: [folder.id]}, bd = "bk" + Date.now();
    const body = `--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${bd}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(out, null, 2)}\r\n--${bd}--`;
    const f = await call("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink", {method: "POST", headers: {...H, "Content-Type": "multipart/related; boundary=" + bd}, body});
    $("bkMsg").innerHTML = `Uploaded to Google Drive \u2713 ${FOLDER} / ${f.name} (${counts.join(", ")}) ` + (f.webViewLink ? `<a href="${f.webViewLink}" target="_blank" rel="noopener">Open</a>` : "");
  } catch (e) {
    $("bkMsg").textContent = "";
    const m = String(e.message || e), hint = /Drive API has not been used|disabled|accessNotConfigured/i.test(m) ? "<br><br>The Google Drive API is not turned on for this Firebase project yet: Google Cloud console &rarr; APIs &amp; Services &rarr; Library &rarr; Google Drive API &rarr; Enable." : /popup/i.test(m) ? "<br><br>The Google window was closed or blocked." : "";
    alertBox("Drive upload failed", m.replace(/</g, "&lt;") + hint);
  }
};
