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
  const st = document.createElement("style"); st.textContent = `@page{size:${o};margin:${o === "portrait" ? "8mm" : "10mm"}}`;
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
  user = u; isAdmin = isSuper = false;
  if (u) {
    const em = u.email.toLowerCase();
    isSuper = em === SUPER_ADMIN;
    try { isAdmin = isSuper || (await admins.doc(em).get()).exists; } catch (e) {}
  }
  $("login").hidden = !!u; $("app").hidden = !u; $("out").hidden = !u;
  $("who").textContent = u ? u.email : "";
  if (u) { const av = $("avatar"); av.style.backgroundImage = u.photoURL ? `url("${u.photoURL}")` : ""; av.textContent = u.photoURL ? "" : (u.displayName || u.email)[0].toUpperCase(); }
  if (u) { $("role").textContent = isAdmin ? (isSuper ? "SUPER ADMIN" : "ADMIN") : ""; applyRole(); appInit = false; curApp = null; showView("cards");
    if (!isAdmin) $("name").value = u.displayName || u.email;   // show the signed-in name right away
    await loadList();
    if (!isAdmin && all.length) { curId = all[0].id; fill(all[0]); render(); }
    else { newCard(); if (!isAdmin) $("name").value = u.displayName || u.email; } }
});
function applyRole() {
  document.body.classList.toggle("viewer", !isAdmin);
  $("main").classList.toggle("wide", !isAdmin || $("cardView").hidden);
  document.querySelectorAll("#app .card input, #app .card select").forEach(e => e.disabled = !isAdmin);
  $("new").hidden = !isAdmin;
  $("navadm").hidden = !isSuper;
  const lbl = (id, t) => { $(id).querySelector(".lbl").textContent = t; $(id).querySelector(".tip").textContent = t; };
  lbl("navcards", isAdmin ? "Leave Cards" : "My Leave Card"); lbl("navapplied", isAdmin ? "Leave Applications" : "Leave Applied");
  $("newApp").hidden = isAdmin; $("navcred").hidden = $("navavail").hidden = $("navapply").hidden = isAdmin;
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
  if (mi >= 0 && a === 1 && b >= days(mi, y)) return "1.250";
  const d = Math.min(b, 30) - a + 1; // day 31 earns nothing
  return f3(Math.max(d, 0) * 1.25 / 30);
};
const setEarned = (tr, r) => { const e = earnedFor(r, MONTHS.indexOf(tr.querySelector('[data-k="month"]').value)); if (e) ["vEarn", "sEarn"].forEach(k => tr.querySelector(`[data-k="${k}"]`).value = e); };
const rangeFor = m => { // the first month of a new employee starts on the 1st day of service
  const y = n($("yr").value) || new Date().getFullYear(), [sy, sm, sd] = ($("first").value || "").split("-").map(Number);
  return sy === y && sm - 1 === m ? `${sd}-${days(m, y)}` : `1-${days(m, y)}`;
};
const LEAVES = [["T", "Tardiness / Undertime"], ["A", "Absent"], ["VL", "Vacation Leave"], ["FL", "Mandatory/Forced Leave"], ["SL", "Sick Leave"], ["ML", "Maternity Leave"], ["PL", "Paternity Leave"], ["SPL", "Special Privilege Leave"], ["SOLO", "Solo Parent Leave"], ["STUDY", "Study Leave"], ["VAWC", "10-Day VAWC Leave"], ["RP", "Rehabilitation Privilege"], ["SLBW", "Special Leave Benefits for Women"], ["CL", "Special Emergency (Calamity) Leave"], ["AL", "Adoption Leave"], ["WL", "Wellness Leave"]];
const phOf = c => !c ? "" : c === "T" ? "0-0-0" : "0"; // T = days-hours-minutes, the others = days
function addRow(d = {}) {
  const tr = document.createElement("tr"), esc = v => (v ?? "").toString().replace(/"/g, "&quot;");
  const opts = '<option value="">--</option>' + MONTHS.map(m => `<option${d.month === m ? " selected" : ""}>${m}</option>`).join("");
  const lopts = '<option value=""></option>' + LEAVES.map(([c, nm]) => `<option value="${c}" data-n="${nm}"${d.partCode === c ? " selected" : ""}>${c}</option>`).join("");
  const cell = k => /Earn$/.test(k) // Earned: "+" until credit is added
    ? `<td class="ea${d[k] ? "" : " empty"}"><button type="button" class="plus" title="Add earned credit">+</button><input data-k="${k}" value="${esc(d[k])}"></td>`
    : `<td><input data-k="${k}" value="${esc(d[k])}" ${/Bal$/.test(k) ? 'class="bal"' : ""}></td>`;
  tr.innerHTML = `<td><div class="per2"><select data-k="month">${opts}</select><input data-k="range" value="${esc(d.range)}" placeholder="1-31"></div></td>` +
    `<td><div class="pc${d.partCode ? " on" : ""}"><select data-k="partCode">${lopts}</select><span class="br">[</span><input data-k="part" value="${esc(d.part)}" placeholder="${phOf(d.partCode)}"><span class="br">]</span></div></td>` +
    F.slice(4).map(cell).join("") +
    `<td class="np"><button type="button" class="x" title="Delete row">&times;</button></td>`;
  const sel = tr.querySelector('[data-k="partCode"]'); // closed: short code, open: code and leave name
  const shorten = () => [...sel.options].forEach(o => o.textContent = o.value);
  const expand = () => [...sel.options].forEach(o => o.textContent = o.value ? `${o.value} - ${o.dataset.n}` : "");
  sel.addEventListener("focus", expand); sel.addEventListener("blur", shorten); sel.addEventListener("change", () => setTimeout(shorten, 0));
  tr.querySelector(".x").onclick = () => { tr.remove(); calc(); scheduleSave(); };
  tr.querySelectorAll(".plus").forEach(b => b.onclick = () => { // add the earned credit (partial in the 1st month of service)
    const inp = b.parentElement.querySelector("input"), r = tr.querySelector('[data-k="range"]').value;
    inp.value = (r && earnedFor(r, MONTHS.indexOf(tr.querySelector('[data-k="month"]').value))) || "1.250";
    calc(); scheduleSave();
  });
  tr.querySelector('[data-k="month"]').onchange = e => { const i = MONTHS.indexOf(e.target.value), r = i < 0 ? "" : rangeFor(i); tr.querySelector('[data-k="range"]').value = r; calc(); };
  tr.addEventListener("input", e => { const k = e.target.dataset.k;
    if (k === "partCode") { tr.querySelector(".pc").classList.toggle("on", !!e.target.value); tr.querySelector('[data-k="part"]').placeholder = phOf(e.target.value); }
    if (k === "part" || k === "partCode") autoAbs(tr);
    if (!/Bal$/.test(k)) calc(); });
  $("rows").appendChild(tr);
}
/* Particulars -> ABS. UND. W/P: T[0-0-29] = tardy/undertime (days-hours-minutes), A(2) = absent days, FL(5)/VL(n) = leave days, SL(n) = sick leave */
const minDay = m => { // CSC conversion: minutes / 480 (8-hour day) rounded to 3 decimals, exact halves to the even digit
  let q = Math.floor(m * 1000 / 480); const r = m * 1000 - q * 480;
  if (2 * r > 480 || (2 * r === 480 && q % 2 === 1)) q++;
  return q / 1000;
};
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
function newCard() { curId = null; fill({}); if (isAdmin) { addRow(); applyRole(); } render(); }
$("new").onclick = async () => { await flushSave(); newCard(); };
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
$("cardView").addEventListener("input", scheduleSave); $("cardView").addEventListener("change", scheduleSave);
window.addEventListener("pagehide", () => { if (saveTimer) autoSave(); });
window.addEventListener("beforeprint", () => { // Ctrl+P on the card prints it landscape
  if ($("app").hidden || $("cardView").hidden) return;
  const st = document.createElement("style"); st.id = "pgland"; st.textContent = "@page{size:landscape;margin:10mm}"; document.head.appendChild(st);
});
window.addEventListener("afterprint", () => { const st = $("pgland"); if (st) st.remove(); });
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
  $("years").hidden = true;
  const q = $("q").value.toLowerCase();
  $("cards").innerHTML = "";
  all.filter(c => (c.name + c.division).toLowerCase().includes(q)).forEach(c => {
    const li = document.createElement("li");
    li.className = c.id === curId ? "on" : "";
    li.innerHTML = `${c.name}<small>${c.division || ""}${c.year ? " · " + c.year : ""}</small>`;
    li.onclick = async () => { await flushSave(); curId = c.id; fill(c); setStatus(""); render(); };
    $("cards").appendChild(li);
  });
}
$("q").oninput = render;

/* ---- admin management (super admin only) ---- */
let appInit = false;
function showView(v) { // sidebar views: cards / apply / admins
  if (!$("cardView").hidden && v !== "cards") flushSave();
  if (v === "admins" && !isSuper) v = "cards";
  $("cardView").hidden = $("cardsPane").hidden = v !== "cards";
  $("adminView").hidden = v !== "admins"; $("applyView").hidden = v !== "apply"; $("creditsView").hidden = v !== "credits"; $("availView").hidden = v !== "avail"; $("appliedView").hidden = v !== "applied";
  $("main").classList.toggle("wide", v !== "cards" || !isAdmin);
  [["navcards", "cards"], ["navcred", "credits"], ["navavail", "avail"], ["navapply", "apply"], ["navapplied", "applied"], ["navadm", "admins"]].forEach(([id, k]) => $(id).classList.toggle("on", v === k));
  if (v === "admins") loadAdmins();
  if (v === "credits") renderCredits();
  if (v === "avail") { renderAvail(); loadApps().then(renderAvail); }
  if (v === "applied") loadApps();
  if (v === "apply") { if (!appInit) { appInit = true; newApp(); } loadApps().then(updateCredits); }
}
$("navcards").onclick = () => showView("cards");
$("navadm").onclick = () => showView("admins");
$("navapply").onclick = () => showView("apply");
$("navcred").onclick = () => showView("credits");
$("navavail").onclick = () => showView("avail");
$("navapplied").onclick = () => showView("applied");
async function loadAdmins() {
  const s = await admins.get();
  $("alist").innerHTML = `<li><span>${SUPER_ADMIN} <small>(super admin)</small></span></li>`;
  s.docs.forEach(d => {
    const li = document.createElement("li");
    li.innerHTML = `<span>${d.id}</span><button>Remove</button>`;
    li.querySelector("button").onclick = async () => { if (confirm("Remove " + d.id + " as admin?")) { await admins.doc(d.id).delete(); loadAdmins(); } };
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
const TYPES = [["Vacation Leave","Sec. 51, Rule XVI, Omnibus Rules Implementing E.O. No. 292"],["Mandatory/Forced Leave","Sec. 25, Rule XVI, Omnibus Rules Implementing E.O. No. 292"],["Sick Leave","Sec. 43, Rule XVI, Omnibus Rules Implementing E.O. No. 292"],["Maternity Leave","R.A. No. 11210 / IRR issued by CSC, DOLE and SSS"],["Paternity Leave","R.A. No. 8187 / CSC MC No. 71, s. 1998, as amended"],["Special Privilege Leave","Sec. 21, Rule XVI, Omnibus Rules Implementing E.O. No. 292"],["Solo Parent Leave","RA No. 8972 / CSC MC No. 8, s. 2004"],["Study Leave","Sec. 68, Rule XVI, Omnibus Rules Implementing E.O. No. 292"],["10-Day VAWC Leave","RA No. 9262 / CSC MC No. 15, s. 2005"],["Rehabilitation Privilege","Sec. 55, Rule XVI, Omnibus Rules Implementing E.O. No. 292"],["Special Leave Benefits for Women","RA No. 9710 / CSC MC No. 25, s. 2010"],["Special Emergency (Calamity) Leave","CSC MC No. 2, s. 2012, as amended"],["Adoption Leave","R.A. No. 8552"]];
const tx = (name, ph = "") => `<input type="text" name="${name}" placeholder="${ph}">`;
const cb = (name, val, label, cite = "") => `<label class="cb"><input type="checkbox" name="${name}" value="${val}"><span>${label}${cite ? ` <small>(${cite})</small>` : ""}</span></label>`;
const cbl = (name, val, label, line, ph = "") => `<label class="cb"><input type="checkbox" name="${name}" value="${val}"><span>${label}</span>${tx(line, ph)}</label>`;
const sign = (n, p, label, ph1, ph2) => `<span class="u full"></span><input type="text" class="bn" name="${n}" placeholder="${ph1}"><input type="text" class="bp" name="${p}" placeholder="${ph2}"><div>${label}</div>`;
const ro = n => `<input type="text" class="cc" name="${n}" readonly tabindex="-1">`;
const U = (c = "") => `<span class="u ${c}"></span>`;
function buildForm() { // copy of CS Form No. 6, Revised 2020 (CBSUA)
  $("appFs").innerHTML = `
  <div class="rev">Civil Service Form No. 6<br>Revised 2020</div>
  <div class="hd">
    <div class="l"><img src="logo.png" alt=""><img src="bagong.png" alt=""></div>
    <div class="c"><div class="t1">Republic of the Philippines</div><div class="t2">CENTRAL BICOL STATE UNIVERSITY OF AGRICULTURE</div><div class="t3">San Jose, Pili, Camarines Sur</div><h1>APPLICATION FOR LEAVE</h1></div>
    <div class="r"><img src="tuv.png" alt=""></div>
  </div>
  <div class="rw one"><div class="p"><div class="hl">1.&nbsp; OFFICE/DEPARTMENT</div>${tx("office")}</div>
    <div class="p"><div class="nm"><span class="hl">2.&nbsp; NAME :</span><span class="hl c">(Last)</span><span class="hl c">(First)</span><span class="hl c">(Middle)</span><span></span>${tx("last")}${tx("first")}${tx("middle")}</div></div></div>
  <div class="rw three"><div class="ln"><span class="hl">3.&nbsp; DATE OF FILING</span><input type="date" name="filed"></div><div class="ln"><span class="hl">4.&nbsp; POSITION</span>${tx("position", "e.g. Instructor I")}</div><div class="ln"><span class="hl">5.&nbsp; SALARY</span>${tx("salary", "e.g. 33,947.00")}</div></div>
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
    <div><div class="hl">6.C&nbsp; NUMBER OF WORKING DAYS APPLIED FOR</div><div class="ln lg"><input type="number" step="0.5" min="0" name="days" placeholder="e.g. 5"></div><div class="hl ind">INCLUSIVE DATES</div><div class="ln">${tx("dates", "e.g. December 21-23, 28-29, 2026")}</div></div>
    <div><div class="hl">6.D&nbsp; COMMUTATION</div>${cb("comm", "Not Requested", "Not Requested")}${cb("comm", "Requested", "Requested")}<div class="off"><div class="sg" id="sigName"></div><div>(Signature of Applicant)</div></div></div>
  </div>
  <div class="sbar">7.&nbsp; DETAILS OF ACTION ON APPLICATION</div>
  <div class="two">
    <div><div class="hl">7.A&nbsp; CERTIFICATION OF LEAVE CREDITS</div><div class="ln mid">As of <input type="text" class="asof" name="asOf" readonly tabindex="-1"></div>
      <table class="crt"><tr><td class="nb"></td><td>Vacation Leave</td><td>Sick Leave</td></tr><tr><td><i>Total Earned</i></td><td>${ro("vlEarned")}</td><td>${ro("slEarned")}</td></tr><tr><td><i>Less this application</i></td><td>${ro("vlLess")}</td><td>${ro("slLess")}</td></tr><tr><td><i>Balance</i></td><td>${ro("vlBal")}</td><td>${ro("slBal")}</td></tr></table>
      <div class="off"><span class="u full"></span><div>(Authorized Officer)</div></div></div>
    <div><div class="hl">7.B&nbsp; RECOMMENDATION</div><label class="cb"><input type="checkbox" disabled><span>For approval</span></label>
      <label class="cb"><input type="checkbox" disabled><span>For disapproval due to</span>${U("grow")}</label>${U("full ml")}${U("full ml")}${U("full ml")}
      <div class="off">${sign("officerName", "officerPos", "(Authorized Officer)", "e.g. Juan D. Dela Cruz", "e.g. Program Chairperson")}</div></div>
  </div>
  <div class="two">
    <div><div class="hl">7.C&nbsp; APPROVED FOR:</div><div class="ap">${U("s")} days with pay</div><div class="ap">${U("s")} days without pay</div><div class="ap">${U("s")} others (Specify)</div></div>
    <div><div class="hl">7.D&nbsp; DISAPPROVED DUE TO:</div>${U("full ml")}${U("full ml")}${U("full ml")}</div>
  </div>
  <div class="fin"><div class="w">${sign("officialName", "officialPos", "<b>(Authorized Official)</b>", "e.g. Maria S. Santos, PhD", "e.g. Vice President for Academic Affairs")}</div></div>`;
}
buildForm();
const appForm = () => $("appForm");
const appFlash = t => { $("appMsg").textContent = t; setTimeout(() => $("appMsg").textContent = "", 5000); };
const sig = () => { const f = appForm().elements, m = (f.middle.value || "").trim(); $("sigName").textContent = [f.first.value.trim(), m ? m[0].toUpperCase() + "." : "", f.last.value.trim()].filter(Boolean).join(" ").toUpperCase(); };
appForm().addEventListener("input", sig);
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
    return {last: sur, first: w.join(" "), middle: mid, office: c.division || ""};
  }
  const w = (user.displayName || "").split(/\s+/).filter(Boolean);
  return {last: w.length > 1 ? w.pop() : "", first: w.join(" "), middle: "", office: ""};
}
const VLT = ["Vacation Leave", "Mandatory/Forced Leave"]; // Mandatory/Forced leave is charged against Vacation Leave
function balances() { // latest card balance less leave applied since HRMDO last updated the card
  const c = all[0]; if (!c) return null;
  const rows = (c.rows || []).filter(r => r.month);
  const last = [...rows].reverse().find(r => r.vBal !== "" || r.sBal !== "") || {};
  const cut = (c.updatedAt && c.updatedAt.seconds) || 0;
  const newer = apps.filter(a => ((a.createdAt && a.createdAt.seconds) || 0) > cut && a.id !== curApp);
  const used = t => newer.filter(a => t.includes(a.type)).reduce((s, a) => s + n(a.days), 0);
  return {vl: n(last.vBal) - used(VLT), sl: n(last.sBal) - used(["Sick Leave"])};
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
  curApp = null; $("appFs").disabled = isAdmin; $("submitApp").hidden = isAdmin; $("printApp").hidden = true;
  fillForm(isAdmin ? {} : {...guessName(), filed: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)});
  updateCredits();
}
function openApp(a) { curApp = a.id; fillForm(a); $("appFs").disabled = true; $("submitApp").hidden = true; $("printApp").hidden = false; }
$("newApp").onclick = newApp;
$("printApp").onclick = () => printAs("portrait");
const typeOf = a => a.type === "Others" ? (a.typeOther || "Others") : a.type;
const dateOf = a => a.createdAt && a.createdAt.seconds ? new Date(a.createdAt.seconds * 1000).toLocaleDateString("en-PH", {year: "numeric", month: "short", day: "numeric"}) : (a.filed || "");
function showApp(a, print) { showView("apply"); openApp(a); if (print) setTimeout(() => printAs("portrait"), 250); }
function renderApplied() { // saved copies of leave applications (employees: own; admins: everyone)
  $("appliedTitle").textContent = isAdmin ? "LEAVE APPLICATIONS" : "LEAVE APPLIED";
  $("appliedHint").textContent = isAdmin ? "Applications saved by employees. Open one to view or print it." : "Your saved copies of the leave you applied for. Open one to view it, or print it again.";
  const total = apps.reduce((t, a) => t + n(a.days), 0);
  if (!apps.length) { $("appliedBody").innerHTML = `<div class="vmsg">No leave application saved yet.</div>`; return; }
  $("appliedBody").innerHTML = `<div class="panel scroll"><table class="lst"><thead><tr><th>Date filed</th>${isAdmin ? "<th>Employee</th>" : ""}<th>Type of leave</th><th>Inclusive dates</th><th class="num">Days</th><th></th></tr></thead><tbody></tbody><tfoot><tr><td colspan="${isAdmin ? 4 : 3}">Total days applied</td><td class="num">${total}</td><td></td></tr></tfoot></table></div>`;
  const tb = $("appliedBody").querySelector("tbody");
  apps.forEach(a => {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${dateOf(a)}</td>${isAdmin ? `<td>${a.last}, ${a.first}</td>` : ""}<td>${typeOf(a)}</td><td>${a.dates || ""}</td><td class="num">${a.days || ""}</td><td><button class="btn ghost v">View</button><button class="btn p">Print</button></td>`;
    tr.querySelector(".v").onclick = () => showApp(a, false); tr.querySelector(".p").onclick = () => showApp(a, true);
    tb.appendChild(tr);
  });
}
function annualHtml() { // yearly privileges: 5 days a year each
  const yr = new Date().getFullYear(), mine = apps.filter(a => (a.filed || "").slice(0, 4) === String(yr));
  const used = f => mine.filter(f).reduce((t, a) => t + n(a.days), 0);
  const items = [["Force Leave", 5, used(a => a.type === "Mandatory/Forced Leave")],
    ["Wellness Leave", 5, used(a => /wellness/i.test(a.typeOther || "") || a.type === "Wellness Leave")],
    ["Special Privilege Leave", 5, used(a => a.type === "Special Privilege Leave")]];
  const row = ([t, c, u]) => `<tr><td>${t}</td><td class="num">${f3(c)}</td><td class="num">${f3(u)}</td><td class="num"><b>${f3(c - u)}</b></td></tr>`;
  const tc = items.reduce((t, x) => t + x[1], 0), tu = items.reduce((t, x) => t + x[2], 0);
  return `<div class="panel scroll" style="margin-top:14px"><h4 class="sec-t">FORCE, WELLNESS AND SPECIAL PRIVILEGE LEAVE - ${yr}</h4><table class="lst"><thead><tr><th>Leave</th><th class="num">Credits per year</th><th class="num">Applied in ${yr}</th><th class="num">Remaining</th></tr></thead><tbody>${items.map(row).join("")}</tbody><tfoot><tr><td>Total</td><td class="num">${f3(tc)}</td><td class="num">${f3(tu)}</td><td class="num">${f3(tc - tu)}</td></tr></tfoot></table>
    <p class="hint">Counted from the applications you saved with a date of filing in ${yr}. File Wellness Leave under "Others" in the Apply for Leave form and write "Wellness Leave".</p></div>`;
}
function renderAvail() { // card balance less leave applied since the card was last updated by HRMDO
  const c = all[0], body = $("availBody");
  if (!c) { body.innerHTML = `<div class="vmsg">No leave card found for the name on your account (${user.displayName || user.email}). Please inform HRMDO.</div>` + annualHtml(); $("availAsOf").textContent = ""; return; }
  const rows = (c.rows || []).filter(r => r.month);
  const last = [...rows].reverse().find(r => r.vBal !== "" || r.sBal !== "") || {};
  const cut = (c.updatedAt && c.updatedAt.seconds) || 0;
  const newer = apps.filter(a => ((a.createdAt && a.createdAt.seconds) || 0) > cut);
  const used = types => newer.filter(a => types.includes(a.type)).reduce((t, a) => t + n(a.days), 0);
  const vl = n(last.vBal), sl = n(last.sBal), uv = used(["Vacation Leave", "Mandatory/Forced Leave"]), us = used(["Sick Leave"]);
  const row = (t, b, u) => `<tr><td>${t}</td><td class="num">${f3(b)}</td><td class="num">${f3(u)}</td><td class="num"><b>${f3(b - u)}</b></td></tr>`;
  body.innerHTML = `<div class="bigtot"><h4>TOTAL VL + SL AVAILABLE</h4><div class="big">${f3(vl + sl - uv - us)}</div><small>days</small></div>
    <div class="panel scroll"><table class="lst"><thead><tr><th>Leave</th><th class="num">Balance on leave card</th><th class="num">Applied, not yet on card</th><th class="num">Available</th></tr></thead><tbody>${row("Vacation Leave", vl, uv)}${row("Sick Leave", sl, us)}</tbody><tfoot><tr><td>Total</td><td class="num">${f3(vl + sl)}</td><td class="num">${f3(uv + us)}</td><td class="num">${f3(vl + sl - uv - us)}</td></tr></tfoot></table>
    <p class="hint">Vacation (including Mandatory/Forced) and Sick Leave applications saved after HRMDO last updated your leave card are deducted here. Once HRMDO records them on your card, they are counted in the card balance instead.</p></div>` + annualHtml();
  $("availAsOf").textContent = last.month ? `Leave card balance as of ${last.month} ${c.year || ""}` : "";
}
async function loadApps() {
  try {
    const s = isAdmin ? await appsCol.orderBy("createdAt", "desc").get() : await appsCol.where("ownerEmail", "==", user.email).get();
    apps = s.docs.map(d => ({id: d.id, ...d.data()}));
    if (!isAdmin) apps.sort((a, b) => ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0));
  } catch (e) { apps = []; appFlash("Cannot load applications: " + e.message); }
  renderApplied();
}
$("submitApp").onclick = async () => {
  const d = Object.fromEntries(new FormData(appForm()));
  if (!d.type && (d.typeOther || "").trim()) d.type = "Others";
  const need = {office: "Office/Department", last: "Last name", first: "First name", filed: "Date of filing", position: "Position", salary: "Salary", type: "Type of leave", days: "Number of working days", dates: "Inclusive dates"};
  const miss = Object.keys(need).filter(k => !String(d[k] || "").trim()).map(k => need[k]);
  if (miss.length) return appFlash("Please complete: " + miss.join(", "));
  try {
    const ref = await appsCol.add({...d, ownerEmail: user.email, ownerName: user.displayName || "", createdAt: firebase.firestore.FieldValue.serverTimestamp()});
    await loadApps(); const a = apps.find(x => x.id === ref.id); if (a) openApp(a);
    appFlash("Saved. A copy is under Leave Applied.");
    setTimeout(() => printAs("portrait"), 300);
  } catch (e) { appFlash("Error: " + e.message); }
};

/* ---- my leave credits (employees) ---- */
function renderCredits() {
  const c = all[0], box = $("credCards");
  if (!c) { box.innerHTML = `<div class="vmsg">No leave card found for the name on your account (${user.displayName || user.email}). Please inform HRMDO.</div>`; $("credAsOf").textContent = ""; return; }
  const rows = (c.rows || []).filter(r => r.month);
  const last = [...rows].reverse().find(r => r.vBal !== "" || r.sBal !== "") || {};
  const sum = k => rows.reduce((t, r) => t + n(r[k]), 0);
  const card = (t, bal, earn, used, cls = "") => `<div class="cr-card ${cls}"><h4>${t}</h4><div class="big">${f3(n(bal))}</div><small>days available</small><div class="mini"><span>Earned in ${c.year || "the year"}: <b>${f3(earn)}</b></span><span>Used with pay: <b>${f3(used)}</b></span></div></div>`;
  box.innerHTML = card("Vacation Leave", last.vBal, sum("vEarn"), sum("vAbsW")) + card("Sick Leave", last.sBal, sum("sEarn"), sum("sAbsW")) +
    `<div class="cr-card tot"><h4>Total VL + SL</h4><div class="big">${f3(n(last.vBal) + n(last.sBal))}</div><small>days available</small></div>`;
  $("credAsOf").textContent = last.month ? `Balance as of ${last.month} ${c.year || ""} (latest entry on your leave card)` : "";
}
