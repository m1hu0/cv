/* Editorul de CV — versiunea pentru telefon, cu CV-ul păstrat pe server.
   Modul ES: nu face nimic până la startApp() (apelat din main.js după PIN). */
import * as api from "./api.js";
import { platform } from "./device.js";
import { askPinAgain } from "./gate.js?v=17";
import { LANGS, designOf, isTranslated as translatedTo, pdfPersonal, pdfText, personalKey, sig, tooLong } from "./cv-model.js";
import { TARGETS, capital, inLang, labelsOf, langOf, languageName, upper, withLang } from "./cv-langs.js";
import { entryCore, reapplyEdits } from "./cv-merge.js";
import { cropHTML, startCrop } from "./crop.js";
import { fillIcons, ic } from "./icons.js";
import { ACCENTS, ACCENT_NAMES, TEMPLATES, drawFitted } from "./cv-templates.js";
import { SIZES, THEMES, VOICES, applySettings, changeTheme, moveEntries, pageIn, play, savePrefs, settings } from "./fx.js?v=19";

/* ================================================================ helpers */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const uid = () => Math.random().toString(36).slice(2, 9);
const LUNI = ["", "Ianuarie", "Februarie", "Martie", "Aprilie", "Mai", "Iunie", "Iulie", "August", "Septembrie", "Octombrie", "Noiembrie", "Decembrie"];
const THIS_YEAR = new Date().getFullYear();
const AUTO_SAVE_MS = 10000;
const RETRY_OFFLINE_MS = 30000;

const LEVELS = [["A1", "începător"], ["A2", "elementar"], ["B1", "mediu"], ["B2", "peste mediu"], ["C1", "avansat"], ["C2", "excelent"]];
const LICENCES = ["AM", "A1", "A2", "A", "B1", "B", "BE", "C1", "C1E", "C", "CE", "D1", "D1E", "D", "DE", "Tr", "Tb", "Tv"];

const EMPTY = () => ({
  version: 1, lang: "en",
  personal: { ro: { name: "", birth: "", nationality: "Română", phone: "", email: "", address: "" }, en: null, photo: null },
  work: [], education: [],
  languages: { mother: "Română", foreign: [] },
  driving: [],
  design: { template: "clar", accent: "petrol", photo: true, details: true }
});

let state = null;
const isTranslated = o => translatedTo(o, state.lang);   // în limba aleasă pentru CV
let undoStack = [];
let tab = "work";
let previewTimer = null;

/* salvare pe server */
let currentVersionId = null;  // versiunea de pe server pe care se bazează ce e pe ecran
let currentRev = null;        // și revizia ei (crește la fiecare salvare automată peste aceeași versiune)
const currentBase = () => (currentVersionId == null ? null : { id: currentVersionId, rev: currentRev });
const isOffline = err => !!err && (err.code === "offline" || err.code === "timeout");
let dirty = false;            // sunt modificări nesalvate
let editSeq = 0;              // crește la fiecare modificare
let autoTimer = null;
let inflight = null;          // salvarea în curs (Promise)
let conflictEpoch = 0;        // crește când CV-ul a fost înlocuit cu varianta de pe celălalt dispozitiv

function toast(msg, ms = 3500) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), ms);
}

/* ================================================================ dates */
const fmt = (m, y) => !y ? "" : (m ? String(m).padStart(2, "0") + "/" + y : String(y));
function dateText(e, lang) {
  const a = fmt(e.sm, e.sy);
  if (!a) return "";
  if (e.current) return a + " - " + (lang === "ro" ? "Prezent" : lang === "en" ? "Current" : TARGETS[lang].labels.present);
  const b = fmt(e.em, e.ey);
  return (!b || b === a) ? a : a + " - " + b;
}
const startKey = e => (e.sy || 0) * 100 + (e.sm || 0);
const endKey = e => e.current ? 999999 : ((e.ey || e.sy || 0) * 100 + (e.em || 0));

/* ================================================================ data */
function normalize(d) {
  const base = EMPTY();
  const design = designOf(d || {});
  d = Object.assign(base, d || {}, { design, lang: langOf(d) });
  if (!TEMPLATES.some(t => t.id === design.template)) design.template = "clar";
  if (!ACCENTS[design.accent]) design.accent = "petrol";
  d.personal = Object.assign(base.personal, d.personal || {});
  for (const list of [d.work, d.education]) for (const e of list) {
    if (!e.id) e.id = uid();
    if (e.en && e.sig === undefined) e.sig = sig(e.ro);
  }
  const ps = d.personal;
  if (ps.en && ps.sig === undefined) ps.sig = sig(ps.ro);
  if (ps.en && ps.tkey === undefined && ps.sig === sig(ps.ro)) ps.tkey = personalKey(ps.ro);   // salvat înainte de versiunea 1.7
  d.languages = d.languages || { mother: "Română", foreign: [] };
  d.driving = d.driving || [];
  return d;
}
function snapshot() {
  undoStack.push(JSON.stringify(state));
  if (undoStack.length > 40) undoStack.shift();
  $("#undoBtn").disabled = false;
}
function commit() { markDirty(); render(); schedulePreview(); }
function undo() {
  if (!undoStack.length) return;
  state = normalize(JSON.parse(undoStack.pop()));
  $("#undoBtn").disabled = !undoStack.length;
  commit(); toast("Am anulat ultima modificare.");
}

/* ================================================================ saving */
const pad2 = n => String(n).padStart(2, "0");
const hhmm = d => pad2(d.getHours()) + ":" + pad2(d.getMinutes());

function setStatus(text) { const s = $("#saveStatus"); if (s) s.textContent = text; }

function markDirty() {
  dirty = true; editSeq++;
  if (!inflight) setStatus("Nesalvat");
  clearTimeout(autoTimer);
  autoTimer = setTimeout(() => { autoTimer = null; saveNow("auto"); }, AUTO_SAVE_MS);
}

const CONFLICT_TEXT = "CV-ul a fost schimbat pe celălalt dispozitiv. Ți-am arătat ultima variantă.";
const KEPT_TEXT = "Ce scriai acum nu s-a pierdut — e deschis mai jos.";

// Ce e scris acum și nu e încă în CV: fereastra de modificare deschisă. (Formularul cu date personale
// e mereu deja în CV, prin evenimentul „input”, deci îl acoperă reapplyEdits.)
function captureDrafts() {
  const d = {};
  if (editing && editing.pending) d.entry = { kind: editing.kind, isNew: editing.index < 0, e: clone($("#f-role") ? readEditor() : editing.draft) };
  return d;
}


// Redeschide fereastra de modificare cu ce scria, peste CV-ul nou. Întoarce true dacă textul diferă de CV.
function reopenEditor(d) {
  const idx = d.isNew ? -1 : state[d.kind].findIndex(x => x.id === d.e.id);
  const changed = idx < 0 || entryCore(state[d.kind][idx]) !== entryCore(d.e);
  openEditor(d.kind, idx);
  fillEditor(d.e);
  editing.draft = d.e;
  return changed;
}

// Pune pe ecran CV-ul de pe server (salvat între timp pe celălalt dispozitiv), fără să piardă ce se scria.
// opts.base/opts.mine: CV-ul trimis la salvarea respinsă și cel de acum, ca să se refacă ce s-a schimbat după.
// opts.silent: fără mesaj (încărcare la revenirea în aplicație, când nu era nimic nesalvat).
function loadLatest(cur, opts = {}) {
  const drafts = captureDrafts();
  let latest = normalize(cur && cur.data ? clone(cur.data) : EMPTY()), kept = 0;
  if (opts.base && opts.mine) ({ cv: latest, n: kept } = reapplyEdits(opts.base, opts.mine, latest));
  state = latest;
  currentVersionId = cur && cur.id != null ? cur.id : null;
  currentRev = currentVersionId != null ? cur.rev : null;
  undoStack = []; $("#undoBtn").disabled = true;
  dirty = false; conflictEpoch++;
  clearTimeout(autoTimer); autoTimer = null;
  if (kept) { markDirty(); setStatus("Nesalvat"); } else setStatus("Salvat la " + hhmm(new Date()));
  closeModal(); render(); schedulePreview();
  const entryKept = drafts.entry ? reopenEditor(drafts.entry) : false;
  if (opts.silent) return;
  const note = `<div class="ok-box" role="alert">${CONFLICT_TEXT}${kept || entryKept ? "<br>" + KEPT_TEXT : ""}</div>`;
  if (drafts.entry) { $("#modal").insertAdjacentHTML("afterbegin", note); $("#modalBack").scrollTop = 0; return; }
  showModal(`<h2>Atenție</h2>${note}
    <div class="modal-actions one"><button class="btn btn-main btn-big" id="mOk">Am înțeles</button></div>`);
  $("#mOk").onclick = closeModal;
}

// Înainte de lucru (revenire în aplicație, după PIN, după un minut fără atingeri): dacă pe server e
// o variantă mai nouă și aici nu e nimic nesalvat, o arată direct, fără mesaj.
let refreshing = false, lastActivity = 0;
const IDLE_MS = 60000;
const modalBlocks = () => $("#modalBack").classList.contains("show") && !(editing && editing.pending && $("#f-role"));
async function refreshIfStale() {
  if (refreshing || dirty || inflight || saveBusy || modalBlocks()) return;
  refreshing = true;
  try {
    const id0 = currentVersionId, rev0 = currentRev, seq0 = editSeq;
    const r = await api.getCv();
    if (currentVersionId !== id0 || currentRev !== rev0 || editSeq !== seq0) return;   // s-a salvat sau modificat între timp
    if (!r || r.id == null || (r.id === currentVersionId && r.rev === currentRev)) return;
    if (dirty || inflight || saveBusy || modalBlocks()) return;   // a început să lucreze între timp: se ocupă salvarea
    loadLatest(r, { silent: true });
  } catch (e) { /* fără internet etc.: rămâne ce e */ }
  finally { refreshing = false; }
}
function noteActivity() {
  const now = Date.now(), idle = now - lastActivity >= IDLE_MS;
  lastActivity = now;
  if (idle) refreshIfStale();
}

// Trimite CV-ul la server. Nu rulează niciodată două salvări deodată: o salvare nouă
// așteaptă salvarea în curs, apoi trimite doar dacă mai sunt modificări.
// Întoarce true dacă ce e pe ecran e salvat ca ultimă versiune.
export async function saveNow(kind) {
  const epoch = conflictEpoch;
  clearTimeout(autoTimer); autoTimer = null;
  while (inflight) await inflight;
  clearTimeout(autoTimer); autoTimer = null;
  if (conflictEpoch !== epoch) return false;
  if (!dirty) return true;

  const seq = editSeq, data = clone(state);
  let ok = false, offline = false;
  inflight = (async () => {
    setStatus("Se salvează…");
    try {
      const r = await api.saveCv(data, currentBase(), kind);
      if (conflictEpoch !== epoch) return;            // între timp s-a încărcat altă variantă
      if (r && r.latest) {
        currentVersionId = r.id; currentRev = r.rev; ok = true;
        if (editSeq === seq) dirty = false;
        setStatus(dirty ? "Nesalvat" : "Salvat la " + hhmm(new Date()));
      } else {
        loadLatest(r && r.current, { base: data, mine: state });
      }
    } catch (err) {
      setStatus("Nesalvat");
      offline = isOffline(err);
      if (kind === "manual") {
        toast(offline ? "Nu ai internet. CV-ul nu s-a salvat încă." : "Nu am putut salva acum. Încearcă din nou.", 5000);
      }
    }
  })();
  try { await inflight; } finally { inflight = null; }
  // modificări făcute cât timp se salva, sau fără internet: încă o salvare automată mai târziu
  if (dirty && !autoTimer && conflictEpoch === epoch && (ok || offline)) {
    autoTimer = setTimeout(() => { autoTimer = null; saveNow("auto"); }, ok ? AUTO_SAVE_MS : RETRY_OFFLINE_MS);
  }
  return ok && conflictEpoch === epoch;
}

let saveBusy = false;
async function onSaveClick({ pdf = true } = {}) {
  if (saveBusy) return;
  saveBusy = true; $("#saveBtn").disabled = true;
  applyPersonalForm();
  const epoch = conflictEpoch;
  showModal(`<div class="busy"><div class="spin"></div>Se salvează și se traduce…</div>`);
  try {
    const t = await translateMissing(n => { const b = $("#modal .busy"); if (b) b.lastChild.textContent = `Se traduce… au mai rămas ${n}.`; });
    if (conflictEpoch !== epoch) return;              // fereastra „schimbat pe celălalt dispozitiv” e deja afișată
    const saved = await saveNow("manual");
    if (conflictEpoch !== epoch) return;
    if (!saved) { closeModal(); return; }             // mesajul (fără internet etc.) e deja afișat
    if (t.done) { closeModal(); play("done"); if (pdf) await savePdf(); else toast("Tradus."); return; }
    play("wrong");
    showModal(`<h2>CV-ul e salvat</h2>
      <div class="err-box">PDF-ul nu e gata, pentru că nu e tradus tot. ${t.reason && t.reason.role ? `La „${esc(t.reason.role)}”: ` : ""}${esc(errMsg(t.reason))}</div>
      <p class="hint">Poți face PDF-ul și acum, dar părțile netraduse apar în română.</p>
      <button class="btn btn-light btn-block" id="mAny">${ic("download")}Fă PDF-ul oricum</button>
      <div class="modal-actions">
        <button class="btn btn-light btn-big" id="mNo">Închide</button>
        <button class="btn btn-main btn-big" id="mRetry">${ic("retry")}Încearcă din nou</button></div>`);
    $("#mNo").onclick = closeModal;
    $("#mRetry").onclick = () => onSaveClick({ pdf });
    $("#mAny").onclick = () => { closeModal(); savePdf().catch(() => toast("Nu am putut face PDF-ul. Încearcă din nou.")); };
  } catch (e) {
    console.error(e); closeModal(); toast("Nu am putut face PDF-ul. Încearcă din nou.");
  } finally {
    saveBusy = false; $("#saveBtn").disabled = false;
  }
}

/* ================================================================ translation */
const S = v => String(v ?? "");

async function translateEntry(kind, e) {
  const r = e.ro;
  const out = await api.translate({
    to: state.lang, kind: "entry", section: kind, current: !!e.current,
    input: { role: S(r.role), employer: S(r.employer), place: S(r.place), subtitle: S(r.subtitle), lines: (r.lines || []).map(S) }
  });
  return {
    role: S(out.role).trim(), employer: S(out.employer).trim(), place: S(out.place).trim(), subtitle: S(out.subtitle).trim(),
    lines: Array.isArray(out.lines) ? out.lines.map(s => S(s).trim()).filter(Boolean) : []
  };
}

// Pleacă doar naționalitatea și adresa; restul datelor personale se copiază așa cum sunt.
async function translatePersonal(p) {
  const ps = state.personal;
  if (state.lang === "ro") return p;
  let t = { nationality: "", address: "" };
  if (ps.en && ps.tkey === personalKey(p)) t = ps.en;
  else if (p.nationality || p.address) t = await api.translate({ to: state.lang, kind: "personal", input: { nationality: S(p.nationality), address: S(p.address) } });
  return { ...p, nationality: S(t.nationality).trim(), address: S(t.address).trim() };
}
function setPersonalEn(en, ro) { if (state.lang === "ro") return; Object.assign(state.personal, { en, sig: sig(ro), tkey: personalKey(ro) }); }
const PERSONAL = ["name", "birth", "nationality", "phone", "email", "address"];

function readPersonalForm() {
  if (!$("#p-name")) return null;
  const ro = {};
  for (const k of PERSONAL) ro[k] = $("#p-" + k).value.trim();
  return ro;
}
// Pune în CV ce e scris acum în formularul de date personale (fără să redeseneze formularul).
let typingSnap = false;
function applyPersonalForm() {
  const ro = readPersonalForm();
  if (!ro || sig(ro) === sig(state.personal.ro)) return;
  if (!typingSnap) { snapshot(); typingSnap = true; }
  state.personal.ro = ro; markDirty();
  const ps = state.personal;                         // s-a schimbat doar telefonul, numele etc.: nu e nimic de tradus
  if (ps.en && ps.tkey === personalKey(ro)) setPersonalEn({ ...ro, nationality: ps.en.nationality, address: ps.en.address }, ro);
}

const personalMissing = () => !isTranslated(state.personal) && !!state.personal.ro.name;

// Traduce tot ce nu e tradus încă, câte o parte pe rând. Ce s-a tradus rămâne, chiar dacă restul nu merge.
export async function translateMissing(progress = () => {}) {
  const st = state;
  let changed = false, reason = null;
  const apply = () => { if (!changed) { snapshot(); changed = true; } };
  const todo = ["work", "education"].flatMap(kind => st[kind].filter(e => !isTranslated(e)).map(e => ({ kind, e })));
  let left = todo.length + (personalMissing() ? 1 : 0);
  for (const { kind, e } of todo) {
    progress(left--);
    const s = sig(e.ro);
    try {
      const en = await translateEntry(kind, e);
      if (state !== st) break;
      if (!st[kind].includes(e) || sig(e.ro) !== s) continue;
      apply(); e.en = en; e.sig = s; markDirty();
    } catch (err) {
      if (["bad_output", "bad_input", "too_big"].includes(err.code)) { reason ||= { code: err.code, role: e.ro.role }; continue; }  // doar partea asta nu merge
      reason = err; break;
    }
  }
  if (state === st && personalMissing() && (!reason || reason.role !== undefined)) {
    progress(1);
    const ro = st.personal.ro, s = sig(ro);
    try {
      const en = await translatePersonal(ro);
      if (state === st && sig(st.personal.ro) === s) { apply(); setPersonalEn(en, ro); }
    } catch (err) { reason = err; }
  }
  if (changed && state === st) commit();
  const done = state === st && [...st.work, ...st.education].every(isTranslated) && !personalMissing();
  return { done, reason: done ? null : reason };
}

function errMsg(err) {
  switch (err && err.code) {
    case "offline": return "Nu ai internet acum. Verifică conexiunea (Wi-Fi sau date mobile) și încearcă din nou.";
    case "timeout": return "A durat prea mult. Verifică internetul și încearcă din nou.";
    case "bad_input": case "too_big": return "Textul e prea lung ca să fie tradus. Scurtează-l puțin.";
    case "limit": return "Ai tradus foarte mult azi. Încearcă mâine.";
    default: return "Nu am putut traduce acum. Încearcă din nou peste un minut.";
  }
}

/* ================================================================ render */
let shownTab = null;
const TABS = ["personal", "work", "education", "other", "cv"];
function render() {
  typingSnap = false;
  document.querySelectorAll(".nav button").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === tab ? "true" : "false"));
  const v = $("#view");
  if (tab === "work" || tab === "education") v.innerHTML = listHTML(tab);
  else if (tab === "personal") v.innerHTML = personalHTML();
  else if (tab === "other") v.innerHTML = otherHTML();
  else { v.innerHTML = cvHTML(); renderPreview(); renderThumbs(); }
  $(".nav-pill").style.transform = `translateX(${TABS.indexOf(tab) * 100}%)`;
  if (shownTab && shownTab !== tab) pageIn(v, TABS.indexOf(tab) > TABS.indexOf(shownTab));
  shownTab = tab;
}

function listHTML(kind) {
  const list = state[kind], isWork = kind === "work";
  let h = `<h2>${isWork ? "Locuri de muncă" : "Studii și cursuri"}</h2>
    <p class="hint">${list.length > 1 ? "Așa apar și în CV. Schimbi ordinea cu săgețile." : isWork ? "Începe cu cel mai recent." : "Școli, calificări și cursuri."}</p>
    <button class="btn btn-main btn-big btn-block" data-act="add" data-kind="${kind}">${ic("plus")}${isWork ? "Adaugă loc de muncă" : "Adaugă studii sau curs"}</button>`;
  if (!list.length) return h + `<div class="empty">Încă nu e nimic aici. Apasă butonul de mai sus ca să începi.</div>`;
  h += `<div class="list">`;
  list.forEach((e, i) => {
    const at = `data-kind="${kind}" data-i="${i}"`, name = esc(e.ro.role || "intrarea");
    h += `<article class="entry${e.current ? " now" : ""}" id="entry-${esc(e.id)}">
      <div class="year">${e.current ? "Acum" : +(e.ey || e.sy) || "–"}</div>
      <div class="entry-main">
        <div class="what">${esc(e.ro.role || "(fără titlu)")}</div>
        ${e.ro.employer ? `<div class="firm">${esc(e.ro.employer)}</div>` : ""}
        <div class="when">${esc([dateText(e, "ro") || "Fără dată", e.ro.place].filter(Boolean).join(", "))}</div>
        ${isTranslated(e) ? `${state.lang === "ro" ? "" : `<div class="en" lang="${state.lang}">${esc([e.en.role, e.en.employer].filter(Boolean).join(", "))}</div>`}` : `<div class="badge">Încă netradus</div>`}
        <div class="actions">
          ${isTranslated(e) ? "" : `<button class="btn btn-mark wide" data-act="tr" ${at}>${ic("translate")}Tradu acum</button>`}
          <button class="btn btn-light grow" data-act="edit" ${at}>Modifică</button>
          ${list.length > 1 ? `<button class="btn btn-light sq" data-act="up" ${at} aria-label="Mută mai sus: ${name}" ${i === 0 ? "disabled" : ""}>${ic("up")}</button>
          <button class="btn btn-light sq" data-act="down" ${at} aria-label="Mută mai jos: ${name}" ${i === list.length - 1 ? "disabled" : ""}>${ic("down")}</button>` : ""}
          <button class="btn btn-red sq" data-act="del" ${at} aria-label="Șterge: ${name}">${ic("trash")}</button>
        </div>
      </div></article>`;
  });
  h += `</div>`;
  if (list.length > 1) h += `<button class="btn btn-light btn-block" data-act="sort" data-kind="${kind}">${ic("sort")}Pune în ordine după dată</button>`;
  return h;
}

function personalHTML() {
  const p = state.personal.ro;
  const f = (k, lbl, ex, type = "text", mode = "") => `<div class="field"><label for="p-${k}">${lbl}</label><input id="p-${k}" type="${type}" ${mode} placeholder="${ex}" value="${esc(p[k])}"></div>`;
  return `<h2>Date personale</h2>
    <p class="hint">Apar sus, în capul CV-ului.</p>
    <div class="photo-row">${state.personal.photo ? `<img src="${esc(state.personal.photo)}" alt="Poza din CV">` : `<span class="photo-none">${ic("user")}</span>`}
      <label class="btn btn-light">${ic("camera")}${state.personal.photo ? "Schimbă poza" : "Pune o poză"}<input type="file" accept="image/*" id="photoIn" class="sr"></label></div>
    ${f("name", "Numele complet", "ex: Ion Popescu")}
    ${f("birth", "Data nașterii", "ex: 01/01/1970", "text", 'inputmode="numeric"')}
    ${f("nationality", "Naționalitatea", "ex: Română")}
    ${f("phone", "Telefon", "ex: (+40) 7xx xxx xxx", "tel")}
    ${f("email", "Adresa de e-mail", "", "email")}
    ${f("address", "Adresa", "ex: România")}
    <div id="pErr"></div>
    <button class="btn btn-main btn-big btn-block" id="pSave">${ic("save")}${state.lang === "ro" ? "Salvează" : "Salvează și tradu"}</button>
    ${isTranslated(state.personal) ? "" : `<p class="badge">Încă netradus</p>`}`;
}

const levelSelect = (id, val) => `<select id="${id}">${val ? "" : `<option value="" selected>— alege —</option>`}${LEVELS.map(([v, t]) => `<option value="${v}" ${v === val ? "selected" : ""}>${v} – ${t}</option>`).join("")}</select>`;
const langSelect = (id, val) => `<select id="${id}">${LANGS[val] ? "" : `<option value="${esc(val)}" selected>${esc(val || "— alege —")}</option>`}${Object.keys(LANGS).map(k => `<option ${k === val ? "selected" : ""}>${k}</option>`).join("")}</select>`;

function otherHTML() {
  const L = state.languages;
  let h = `<h2>Limbi străine</h2>
    <div class="field"><label for="mother">Limba maternă</label>${langSelect("mother", L.mother)}</div>
    <p class="hint">Pentru fiecare limbă străină alege nivelul (A1 = începător … C2 = excelent).</p>`;
  L.foreign.forEach((f, i) => {
    h += `<div class="langrow">
      <div class="field"><label for="fl-${i}">Limba</label>${langSelect("fl-" + i, f.name)}</div>
      <div class="levels">
        <div><label for="lv-${i}-listening">Ascultare</label>${levelSelect(`lv-${i}-listening`, f.listening)}</div>
        <div><label for="lv-${i}-reading">Citire</label>${levelSelect(`lv-${i}-reading`, f.reading)}</div>
        <div><label for="lv-${i}-production">Vorbire</label>${levelSelect(`lv-${i}-production`, f.production)}</div>
        <div><label for="lv-${i}-interaction">Conversație</label>${levelSelect(`lv-${i}-interaction`, f.interaction)}</div>
        <div><label for="lv-${i}-writing">Scriere</label>${levelSelect(`lv-${i}-writing`, f.writing)}</div>
      </div>
      <button class="btn btn-red btn-block" data-act="ldel" data-i="${i}">Șterge limba</button></div>`;
  });
  h += `<button class="btn btn-main btn-block" data-act="ladd">${ic("plus")}Adaugă o limbă străină</button>
    <div class="group sect"><div class="stack tight"><h3>Permis de conducere</h3>
    <p class="hint">Apasă pe categoriile pe care le ai.</p></div>
    <div class="chips">${LICENCES.map(c => `<label class="chip"><input type="checkbox" data-lic="${c}" ${state.driving.includes(c) ? "checked" : ""}> ${c}</label>`).join("")}</div></div>`;
  return h;
}

function cvHTML() {
  const missing = [...state.work, ...state.education].filter(e => !isTranslated(e)).length + (personalMissing() ? 1 : 0);
  const d = state.design;
  const langs = Object.values(TARGETS), first = ["en", "ro"];
  return `<h2>CV-ul tău ${inLang(state.lang)}</h2>
    <div class="field"><label for="cvLang">Limba CV-ului</label><select id="cvLang">${[...langs.filter(t => first.includes(t.code)), ...langs.filter(t => !first.includes(t.code)).sort((a, b) => a.name.localeCompare(b.name, "ro"))].map(t => `<option value="${t.code}" ${t.code === state.lang ? "selected" : ""}>${t.name}</option>`).join("")}</select></div>
    ${missing ? `<div class="todo-box"><p>${missing === 1 ? "O parte nu e tradusă încă" : missing + (missing < 20 ? "" : " de") + " părți nu sunt traduse încă"} ${inLang(state.lang)}.</p>
      <button class="btn btn-light btn-block" id="trAll">${ic("translate")}Tradu acum</button></div>` : ""}
    <div class="group"><h3 id="tplH">Alege șablonul</h3>
    <div class="tpls" role="radiogroup" aria-labelledby="tplH">${TEMPLATES.map(t => `<button class="tpl" role="radio" data-tpl="${t.id}" aria-checked="${t.id === d.template}"><span class="thumb"></span>${t.name}</button>`).join("")}</div>
    <p class="tpl-text" id="tplText" aria-live="polite"></p>
    <div class="swatches" id="accents" role="radiogroup" aria-label="Culoarea CV-ului">${Object.entries(ACCENTS).map(([k, c]) => `<button class="swatch" role="radio" data-accent="${k}" aria-label="${ACCENT_NAMES[k]}" aria-checked="${k === d.accent}" style="--c:rgb(${c})"></button>`).join("")}</div>
    </div>
    <div class="stack tight">${state.personal.photo ? `<label class="switch"><span>Poza în CV</span><input type="checkbox" data-show="photo" ${d.photo ? "checked" : ""}></label>` : ""}
    <label class="switch"><span>Data nașterii și naționalitatea<small>În Marea Britanie, de exemplu, de obicei nu se pun.</small></span><input type="checkbox" data-show="details" ${d.details ? "checked" : ""}></label></div>
    <div class="pages" id="pages"><div class="msg">Se pregătește CV-ul…</div></div>
    <p class="hint pagecount" id="pageCount"></p>
    <button class="btn btn-main btn-big btn-block dl">${ic("download")}Descarcă CV-ul (PDF)</button>`;
}
// Schimbă limba CV-ului. Ce era deja tradus în limba veche se păstrează.
function setCvLang(lang) {
  if (!TARGETS[lang] || lang === state.lang) return;
  snapshot(); state = withLang(state, lang);
  const ps = state.personal;                         // adresa e tradusă, s-a schimbat între timp doar telefonul sau numele
  if (ps.en && ps.tkey === personalKey(ps.ro)) setPersonalEn({ ...ps.ro, nationality: ps.en.nationality, address: ps.en.address }, ps.ro);
  play("page"); commit();
}
function showDesign() {
  const d = state.design, t = TEMPLATES.find(x => x.id === d.template);
  $("#tplText").textContent = t.text;
  $("#accents").hidden = d.template === "europass"; $("#accents").style.display = d.template === "europass" ? "none" : "";
  document.querySelectorAll("[data-tpl]").forEach(b => b.setAttribute("aria-checked", b.dataset.tpl === d.template));
  document.querySelectorAll("[data-accent]").forEach(b => b.setAttribute("aria-checked", b.dataset.accent === d.accent));
}
function setDesign(patch) {
  snapshot(); Object.assign(state.design, patch); markDirty(); play("tap");
  showDesign(); renderPreview(); if (!patch.template) renderThumbs();
}

/* ================================================================ events */
function bindEvents() {
document.addEventListener("click", ev => {
  const t = ev.target.closest("button");
  if (!t) return;
  if (t.closest(".nav")) { if (tab !== t.dataset.tab) play("page"); tab = t.dataset.tab; render(); window.scrollTo({ top: 0 }); return; }
  if (t.classList.contains("dl")) { download(); return; }
  if (t.id === "trAll") { onSaveClick({ pdf: false }); return; }
  if (t.dataset.tpl) { if (t.dataset.tpl !== state.design.template) setDesign({ template: t.dataset.tpl }); return; }
  if (t.dataset.accent) { if (t.dataset.accent !== state.design.accent) setDesign({ accent: t.dataset.accent }); return; }
  const act = t.dataset.act; if (!act) return;
  const kind = t.dataset.kind, i = +t.dataset.i;
  if (act === "add") openEditor(kind, -1);
  else if (act === "edit") openEditor(kind, i);
  else if (act === "up" || act === "down") move(kind, i, act === "up" ? -1 : 1);
  else if (act === "del") askDelete(kind, i);
  else if (act === "tr") quickTranslate(kind, i);
  else if (act === "sort") sortByDate(kind);
  else if (act === "ladd") { snapshot(); state.languages.foreign.push({ name: "Engleză", listening: "A2", reading: "A2", production: "A2", interaction: "A2", writing: "A2" }); commit(); }
  else if (act === "ldel") { snapshot(); state.languages.foreign.splice(i, 1); commit(); }
});

document.addEventListener("change", ev => {
  const t = ev.target;
  if (t.id === "cvLang") setCvLang(t.value);
  else if (t.id === "mother") { snapshot(); state.languages.mother = t.value; commit(); }
  else if (/^fl-\d+$/.test(t.id)) { snapshot(); state.languages.foreign[+t.id.slice(3)].name = t.value; commit(); }
  else if (/^lv-\d+-/.test(t.id)) { const [, i, k] = t.id.split("-"); snapshot(); state.languages.foreign[+i][k] = t.value; commit(); }
  else if (t.dataset.show) setDesign({ [t.dataset.show]: t.checked });
  else if (t.dataset.lic) {
    play("tap");
    snapshot();
    const set = new Set(state.driving); t.checked ? set.add(t.dataset.lic) : set.delete(t.dataset.lic);
    state.driving = LICENCES.filter(c => set.has(c)); commit();
  }
  else if (t.id === "photoIn" && t.files[0]) { loadPhoto(t.files[0]); t.value = ""; }   // aceeași poză poate fi aleasă din nou
});

document.addEventListener("click", async ev => {
  if (ev.target.id !== "pSave") return;
  const btn = ev.target;
  applyPersonalForm();
  btn.disabled = true; btn.textContent = "Se traduce…"; $("#pErr").innerHTML = "";
  const st = state, ro = st.personal.ro;               // dacă între timp s-a schimbat CV-ul cu totul (limbă, alt dispozitiv), se renunță
  try {
    const en = await translatePersonal(ro);
    if (state !== st) return;
    if (sig(st.personal.ro) === sig(ro)) setPersonalEn(en, ro);
    commit(); toast(state.lang === "ro" ? "Salvat." : "Salvat și tradus.");
  } catch (err) {
    if (state !== st) return;
    commit(); if ($("#pErr")) $("#pErr").innerHTML = `<div class="err-box">${esc(errMsg(err))}</div>`;
  }
});

$("#undoBtn").addEventListener("click", undo);
$("#setBtn").addEventListener("click", openSettings);
$("#saveBtn").addEventListener("click", () => onSaveClick());


// datele personale ajung în CV pe măsură ce le scrie (fără să apese „Salvează și tradu”)
document.addEventListener("input", ev => { if (/^p-/.test(ev.target.id)) applyPersonalForm(); });

// la închiderea paginii sau când telefonul trece la altă aplicație: salvează ce nu e salvat;
// la revenire: arată varianta de pe server, dacă între timp s-a salvat pe celălalt dispozitiv
window.addEventListener("beforeunload", () => { if (dirty) saveNow("auto"); });
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { if (dirty) saveNow("auto"); }
  else { lastActivity = Date.now(); refreshIfStale(); }
});
document.addEventListener("pointerdown", noteActivity, true);
document.addEventListener("keydown", noteActivity, true);
}

function move(kind, i, d) {
  const list = state[kind], j = i + d;
  if (j < 0 || j >= list.length) return;
  snapshot(); const moved = moveEntries(); [list[i], list[j]] = [list[j], list[i]]; commit(); moved(); play("tap");
}
function flash(id) {
  const el = document.getElementById("entry-" + id);
  if (!el) return;
  el.classList.add("flash"); el.scrollIntoView({ block: "center", behavior: "smooth" });
  setTimeout(() => el.classList.remove("flash"), 900);
}
function sortByDate(kind) {
  snapshot();
  const moved = moveEntries();
  state[kind].sort((a, b) => (endKey(b) - endKey(a)) || (startKey(b) - startKey(a)));
  commit(); moved(); play("page"); toast("Am pus în ordine, de la cel mai nou la cel mai vechi.");
}

function askDelete(kind, i) {
  const e = state[kind][i];
  showModal(`<h2>Ștergi?</h2>
    <p class="sub">Sigur vrei să ștergi <b>${esc(e.ro.role || "această intrare")}</b>${e.ro.employer ? " de la <b>" + esc(e.ro.employer) + "</b>" : ""}?</p>
    <p class="hint">Dacă te răzgândești, apasă săgeata întoarsă sus.</p>
    <div class="modal-actions"><button class="btn btn-light btn-big" id="mNo">Nu</button>
    <button class="btn btn-danger btn-big" id="mYes">Da, șterge</button></div>`);
  $("#mNo").onclick = closeModal;
  $("#mYes").onclick = () => { snapshot(); const moved = moveEntries(); state[kind].splice(i, 1); closeModal(); commit(); moved(); play("trash"); toast("Am șters."); };
}

async function quickTranslate(kind, i) {
  const e = state[kind][i];
  showModal(`<div class="busy"><div class="spin"></div>Se traduce ${inLang(state.lang)}…</div>`);
  const st = state;
  try {
    const en = await translateEntry(kind, e);
    if (state !== st) return;                          // CV-ul a fost înlocuit; fereastra de avertizare e afișată
    snapshot(); e.en = en; e.sig = sig(e.ro);
    closeModal(); commit(); flash(e.id); play("mark"); toast("Tradus.");
  } catch (err) {
    if (state !== st) return;                          // CV-ul a fost înlocuit; fereastra de avertizare e afișată
    play("wrong");
    showModal(`<h2>Nu s-a putut traduce</h2><div class="err-box">${esc(errMsg(err))}</div>
      <div class="modal-actions one"><button class="btn btn-light btn-big" id="mNo">Închide</button></div>`);
    $("#mNo").onclick = closeModal;
  }
}

function loadPhoto(file) {
  const img = new Image(), url = URL.createObjectURL(file);
  img.onload = () => {
    showModal(cropHTML);
    const crop = startCrop(img), done = () => { closeModal(); URL.revokeObjectURL(url); };
    $("#mNo").onclick = done;
    $("#cropOk").onclick = () => {
      const photo = crop();
      snapshot(); state.personal.photo = photo; done(); commit(); play("mark"); toast("Am pus poza.");
    };
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast("Nu am putut deschide poza. Încearcă alta."); };
  img.src = url;
}

/* ================================================================ modal / editor */
function showModal(html) { $("#modal").className = "modal"; $("#modal").innerHTML = html; $("#modalBack").classList.add("show"); $("#modalBack").scrollTop = 0; document.body.style.overflow = "hidden"; }
function closeModal() { $("#modal").className = "modal"; $("#modalBack").classList.remove("show"); $("#modal").innerHTML = ""; document.body.style.overflow = ""; }

const monthSel = (id, v) => `<select id="${id}" aria-label="Luna">${LUNI.map((n, i) => `<option value="${i}" ${i === (v || 0) ? "selected" : ""}>${i ? n : "— luna —"}</option>`).join("")}</select>`;
function yearSel(id, v) {
  let o = `<option value="0">— anul —</option>`;
  if (v && (v < 1960 || v > THIS_YEAR + 1)) o += `<option selected>${+v}</option>`;
  for (let y = THIS_YEAR + 1; y >= 1960; y--) o += `<option ${y === v ? "selected" : ""}>${y}</option>`;
  return `<select id="${id}" aria-label="Anul">${o}</select>`;
}

let editing = null;

function openEditor(kind, index) {
  const isWork = kind === "work";
  const e = index >= 0 ? clone(state[kind][index]) :
    { id: uid(), sm: 0, sy: 0, em: 0, ey: 0, current: false, ro: { role: "", employer: "", place: "", subtitle: "", lines: [] }, en: null };
  editing = { kind, index, draft: e, pending: true };   // pending: ce scrie aici nu e încă în CV
  const r = e.ro;
  const T = isWork ? {
    head: index >= 0 ? "Modifică locul de muncă" : "Loc de muncă nou",
    role: ["Ce funcție ai avut?", "ex: Electrician"],
    emp: ["La ce firmă?", "ex: SC Exemplu SRL"],
    lines: ["Ce ai făcut acolo?", "Scrie fiecare lucru pe un rând nou (apasă Enter după fiecare). Fiecare rând devine un punct separat în CV."]
  } : {
    head: index >= 0 ? "Modifică studiile / cursul" : "Studii sau curs nou",
    role: ["Ce calificare sau diplomă ai obținut?", "ex: Electrician în instalații energetice"],
    emp: ["La ce școală?", "ex: Liceul Exemplu, sau gol"],
    lines: ["Ce ai învățat? (poți lăsa gol)", "Scrie fiecare lucru pe un rând nou."]
  };
  showModal(`
    <h2>${T.head}</h2>
    <p class="sub">Scrie în română.${state.lang === "ro" ? "" : " Se traduce singur când apeși „Salvează”."}</p>
    <div class="field"><label for="f-role">${T.role[0]}</label><input id="f-role" type="text" placeholder="${T.role[1]}" value="${esc(r.role)}"></div>
    <div class="field"><label for="f-emp">${T.emp[0]}</label><input id="f-emp" type="text" placeholder="${T.emp[1]}" value="${esc(r.employer)}"></div>
    <div class="field"><label for="f-place">În ce oraș și țară?</label><input id="f-place" type="text" placeholder="ex: Paris, Franța" value="${esc(r.place)}"></div>
    <div class="field"><span class="lbl">De când?</span><div class="row2">${monthSel("f-sm", e.sm)}${yearSel("f-sy", e.sy)}</div></div>
    <div class="field"><span class="lbl">Până când?</span><div class="row2" id="endRow">${monthSel("f-em", e.em)}${yearSel("f-ey", e.ey)}</div>
      <label class="check"><input type="checkbox" id="f-cur" ${e.current ? "checked" : ""}> ${isWork ? "Lucrez încă aici" : "Învăț încă aici"}</label>
      ${isWork ? "" : `<p class="hint">Dacă nu vrei dată în CV, lasă „— anul —”.</p>`}</div>
    ${isWork || r.subtitle ? `<div class="field"><label for="f-sub">Titlu scurt deasupra listei (opțional)</label><input id="f-sub" type="text" placeholder="De obicei se lasă gol" value="${esc(r.subtitle)}"></div>` : ""}
    <div class="field"><label for="f-lines">${T.lines[0]}</label><span class="ex">${T.lines[1]}</span><textarea id="f-lines">${esc(r.lines.join("\n"))}</textarea>
      <div class="tip">${ic("mic")}<span>Nu vrei să scrii? Apasă pe microfonul de pe tastatura telefonului și vorbește.</span></div></div>
    <div id="fErr"></div>
    <div class="modal-actions">
      <button class="btn btn-light btn-big" id="fCancel">Renunță</button>
      <button class="btn btn-main btn-big" id="fSave">${ic("save")}Salvează</button>
    </div>`);
  bindEditor();
}
function bindEditor() {
  const cur = $("#f-cur");
  const syncCur = () => { if (cur) { $("#endRow").style.opacity = cur.checked ? .35 : 1; $("#f-em").disabled = $("#f-ey").disabled = cur.checked; } };
  if (cur) { cur.onchange = syncCur; syncCur(); }
  $("#fCancel").onclick = () => { editing.pending = false; closeModal(); };
  $("#fSave").onclick = saveEditor;
}
function fillEditor(e) {
  $("#f-role").value = e.ro.role; $("#f-emp").value = e.ro.employer; $("#f-place").value = e.ro.place;
  if ($("#f-sub")) $("#f-sub").value = e.ro.subtitle;
  $("#f-lines").value = e.ro.lines.join("\n");
  $("#f-sm").value = e.sm; $("#f-sy").value = e.sy; $("#f-em").value = e.em; $("#f-ey").value = e.ey;
  if ($("#f-cur")) $("#f-cur").checked = e.current;
}

function readEditor() {
  const e = editing.draft;
  e.ro = {
    role: $("#f-role").value.trim(), employer: $("#f-emp").value.trim(), place: $("#f-place").value.trim(),
    subtitle: $("#f-sub") ? $("#f-sub").value.trim() : e.ro.subtitle,
    lines: $("#f-lines").value.split("\n").map(s => s.replace(/^\s*[-•*·]\s*/, "").trim()).filter(Boolean)
  };
  e.sm = +$("#f-sm").value; e.sy = +$("#f-sy").value;
  e.current = $("#f-cur").checked;
  e.em = e.current ? 0 : +$("#f-em").value; e.ey = e.current ? 0 : +$("#f-ey").value;
  return e;
}
function validate(e) {
  if (!e.ro.role) return "Scrie te rog funcția / calificarea (primul câmp).";
  if (tooLong(e.ro)) return tooLong(e.ro);
  if (e.current && !e.sy) return "Alege te rog anul în care ai început (la „De când?”).";
  if (editing.kind === "work" && !e.sy) return "Alege te rog anul în care ai început (la „De când?”).";
  if (e.sm && !e.sy) return "Ai ales luna, dar nu și anul de început.";
  if (e.em && !e.ey && !e.current) return "Ai ales luna de final, dar nu și anul.";
  if (e.ey && e.sy && !e.current && (e.ey * 100 + e.em) < (e.sy * 100 + e.sm)) return "Data de final e înainte de data de început. Verifică datele.";
  return "";
}

async function saveEditor() {
  const e = readEditor();
  const msg = validate(e);
  if (msg) { $("#fErr").innerHTML = `<div class="err-box">${esc(msg)}</div>`; $("#fErr").scrollIntoView({ block: "center" }); return; }
  const { kind, index } = editing;
  if (isTranslated(e)) { putEntry(kind, index, e); closeModal(); flash(e.id); play("mark"); toast("Salvat."); return; }
  showModal(`<div class="busy"><div class="spin"></div>Se traduce ${inLang(state.lang)}… câteva secunde.</div>`);
  const st = state;
  try {
    e.en = await translateEntry(kind, e); e.sig = sig(e.ro);
    if (state !== st) return;                          // CV-ul a fost înlocuit; fereastra de avertizare e afișată
    putEntry(kind, index, e); play("mark"); showReview(kind, e);
  } catch (err) {
    if (state !== st) return;                          // CV-ul a fost înlocuit; fereastra de avertizare e afișată
    const later = () => { putEntry(kind, index, e); closeModal(); toast("Salvat. Nu uita „Tradu acum”."); };
    play("wrong");
    showModal(`<h2>Nu s-a putut traduce</h2>
      <div class="err-box">${esc(errMsg(err))}</div>
      <p class="hint">Poți salva acum și traduce mai târziu cu butonul „Tradu acum”.</p>
      <div class="modal-actions">
        <button class="btn btn-light btn-big" id="rLater">Salvează fără traducere</button>
        <button class="btn btn-main btn-big" id="rRetry">${ic("retry")}Încearcă iar</button></div>`);
    $("#rLater").onclick = later;
    $("#rRetry").onclick = () => { openEditor(kind, index); fillEditor(e); editing.draft = e; saveEditor(); };
  }
}

function putEntry(kind, index, e) {
  if (editing) editing.pending = false;
  snapshot();
  if (index >= 0) state[kind][index] = e;
  else {
    const list = state[kind];
    let pos = e.sy ? list.findIndex(x => endKey(x) < endKey(e) || (endKey(x) === endKey(e) && startKey(x) < startKey(e))) : -1;
    list.splice(pos < 0 ? list.length : pos, 0, e);
  }
  commit();
}

function showReview(kind, e) {
  const en = e.en;
  const meta = [dateText(e, state.lang), en.place].filter(Boolean).join(", ");
  const title = en.role + (en.employer ? (kind === "work" ? " - " : " – ") + en.employer : "");
  showModal(`<h2>Așa apare în CV</h2>
    <p class="sub">Tradus automat ${inLang(state.lang)}.</p>
    <div class="review">
      ${meta ? `<div class="rmeta">${esc(meta)}</div>` : ""}
      <div class="rtitle">${esc(title)}</div>
      ${en.subtitle ? `<div>${esc(en.subtitle)}</div>` : ""}
      ${en.lines.length ? `<ul>${en.lines.map(l => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}
    </div>
    <div class="modal-actions">
      <button class="btn btn-light btn-big" id="rEdit">${ic("edit")}Mai schimb</button>
      <button class="btn btn-main btn-big" id="rOk">${ic("save")}E bine</button>
    </div>`);
  $("#rOk").onclick = () => { closeModal(); flash(e.id); };
  $("#rEdit").onclick = () => { const i = state[kind].findIndex(x => x.id === e.id); closeModal(); openEditor(kind, i); };
}

/* ================================================================ settings / history */
const sizeText = () => `${SIZES.find(([k]) => k === settings().size)[1]}. Se schimbă doar în aplicație, nu și în CV.`;
function setBar(id = settings().theme) { $('meta[name="theme-color"]').content = THEMES.find(t => t.id === id).bar; }
function openSettings() {
  const row = (id, icon, title, text) => `<button class="row-btn" id="${id}">${ic(icon)}<span><b>${title}</b><small>${text}</small></span>${ic("next")}</button>`;
  showModal(`<h2>Setări</h2>
    <div class="rows">${row("sHist", "history", "Versiuni anterioare", "Vezi cum arăta CV-ul înainte și revino la o variantă.")}
    ${row("sOut", "key", "Ieșire", "Data viitoare îți cere din nou PIN-ul.")}</div>
    <div class="group"><h3 id="szH">Mărimea textului</h3>
    <div class="voices" role="radiogroup" aria-labelledby="szH">${SIZES.map(([k, name]) => `<button class="voice size" role="radio" data-size="${k}" aria-label="${name}" aria-checked="${k === settings().size}" style="--a:${k}">A</button>`).join("")}</div>
    <p class="hint" id="szName" aria-live="polite">${sizeText()}</p></div>
    <div class="group sect"><h3>Culori</h3>
    <div class="themes" role="radiogroup" aria-label="Culorile aplicației">${THEMES.map(t => `<button class="theme" role="radio" data-theme-id="${t.id}" aria-checked="${t.id === settings().theme}"><i style="--a:${t.bar};--b:${t.mark}"></i>${t.name}</button>`).join("")}</div>
    </div>
    <div class="group sect"><h3 id="sndH">Sunete și animații</h3>
    <label class="switch"><span>Animații</span><input type="checkbox" id="sMotion" ${settings().motion ? "checked" : ""}></label>
    <div class="voices" role="radiogroup" aria-labelledby="sndH">${VOICES.map(([id, name]) => `<button class="voice" role="radio" data-voice="${id}" aria-checked="${id === settings().voice}">${name}</button>`).join("")}</div>
    <p class="hint">Apasă pe un stil ca să-l auzi.</p></div>
    <div class="modal-actions one"><button class="btn btn-light btn-big" id="sClose">Închide</button></div>`);
  $("#sClose").onclick = closeModal;
  $("#sHist").onclick = openHistory;
  $("#sOut").onclick = signOut;
  document.querySelectorAll("[data-theme-id]").forEach(b => { b.onclick = () => {
    document.querySelectorAll("[data-theme-id]").forEach(x => x.setAttribute("aria-checked", x === b));
    changeTheme(b.dataset.themeId, b); play("tap"); savePrefs({ theme: b.dataset.themeId }); setBar(b.dataset.themeId);
  }; });
  document.querySelectorAll("[data-size]").forEach(b => { b.onclick = () => {
    const back = $("#modalBack"), was = b.getBoundingClientRect().top;
    document.querySelectorAll("[data-size]").forEach(x => x.setAttribute("aria-checked", x === b));
    applySettings({ size: +b.dataset.size }); savePrefs({ size: +b.dataset.size }); play("tap");
    $("#szName").textContent = sizeText();
    back.scrollTop += b.getBoundingClientRect().top - was;   // butonul rămâne sub deget
  }; });
  $("#sMotion").onchange = ev => { applySettings({ motion: ev.target.checked }); savePrefs({ motion: ev.target.checked }); play("tap"); };
  document.querySelectorAll("[data-voice]").forEach(b => { b.onclick = () => {
    document.querySelectorAll("[data-voice]").forEach(x => x.setAttribute("aria-checked", x === b));
    applySettings({ voice: b.dataset.voice }); savePrefs({ voice: b.dataset.voice }); play("done");
  }; });
}

async function signOut() {
  $("#sOut").disabled = true; $("#sOut b").textContent = "Un moment…";
  applyPersonalForm();
  if (dirty || inflight) {
    const ok = await saveNow("manual");
    if (!ok) { if ($("#sOut")) openSettings(); return; }   // fără internet: rămâi în aplicație, nimic nu se pierde
  }
  await api.logout();
  location.reload();
}

const cvIsEmpty = () => !state.work.length && !state.education.length && !state.personal.ro.name;
// Primul ecran: un CV adevărat, care trece din română în engleză sub ochii omului.
function welcome() {
  const flip = (ro, en, n) => `<span class="flip" style="--n:${n}"><span>${ro}</span><span>${en}</span></span>`;
  const row = (year, ro, en, place, n) => `<div class="p-row"><span>${year}</span><div><b>${flip(ro, en, n)}</b><br>${place}</div></div>`;
  showModal(`<div class="stage" aria-hidden="true"><div class="paper">
      <div class="p-name">Ana Popescu</div>
      <div class="p-role">${flip("Asistentă medicală", "Registered Nurse", 0)}</div>
      <div class="p-sec">${flip("Experiență", "Experience", 1)}</div>
      ${row("2021", "Asistentă medicală", "Registered Nurse", "Spitalul Județean, Cluj", 2)}
      ${row("2017", "Infirmieră", "Care Assistant", "Clinica Exemplu, Iași", 3)}
      <div class="p-sec">${flip("Studii", "Education", 4)}</div>
      ${row("2016", "Școala postliceală sanitară", "Nursing diploma", "Iași", 5)}
      <div class="p-sec">${flip("Limbi", "Languages", 6)}</div>
      ${row("B2", "Engleză", "English", "", 7)}</div></div>
    <h2>CV-ul tău, în limba angajatorului</h2>
    <p class="sub">Tu scrii în română. Aplicația îl traduce, îl aranjează și îl face PDF.</p>
    <div class="choices"><button class="btn btn-main btn-big btn-block" id="wNew">Începe un CV nou</button></div>`);
  $("#modal").classList.add("hello", "play");
  $("#wNew").onclick = closeModal;
}

const longDate = ms => { const d = new Date(ms); return d.getDate() + " " + LUNI[d.getMonth() + 1].toLowerCase() + " " + d.getFullYear() + ", " + hhmm(d); };
const deviceText = v => (v.kind === "import" ? "Încărcat de pe calculator" : S(v.device)) + (v.kind === "restore" ? " · revenire la o versiune veche" : "");
const busyHTML = t => `<div class="busy"><div class="spin"></div>${esc(t)}</div>`;

function historyError(err, retry) {
  showModal(`<h2>Nu merge acum</h2>
    <div class="err-box">${isOffline(err) ? "Nu ai internet. Încearcă din nou." : "Ceva nu a mers. Încearcă din nou."}</div>
    <div class="modal-actions">
      <button class="btn btn-light btn-big" id="mNo">Închide</button>
      <button class="btn btn-main btn-big" id="mRetry">${ic("retry")}Încearcă din nou</button></div>`);
  $("#mNo").onclick = closeModal;
  $("#mRetry").onclick = retry;
}

export function openHistory() { showHistory().catch(err => { console.error(err); historyError(err, openHistory); }); }

async function showHistory() {
  showModal(busyHTML("Se încarcă versiunile…"));
  let list;
  try { list = await api.listVersions(); } catch (err) { return historyError(err, openHistory); }
  const rows = list.map((v, i) => `<button class="hist-row" data-hv="${i}">
      <span class="hist-date">${esc(longDate(v.updatedAt || v.createdAt))}${v.latest ? " <b>(acum)</b>" : ""}</span>
      <span class="hist-dev">${esc(deviceText(v))}</span></button>`).join("");
  showModal(`<h2>Versiuni anterioare</h2>
    <p class="sub">Apasă pe o versiune ca s-o vezi.</p>
    ${list.length ? `<div class="list">${rows}</div>` : `<p class="hint">Nu există încă nicio versiune salvată.</p>`}
    <div class="modal-actions one"><button class="btn btn-light btn-big" id="hClose">Închide</button></div>`);
  $("#hClose").onclick = closeModal;
  document.querySelectorAll("#modal [data-hv]").forEach(b => { b.onclick = () => openVersion(list[+b.dataset.hv]); });
}

async function openVersion(v) {
  showModal(busyHTML("Se pregătește…"));
  let ver;
  try { ver = await api.getVersion(v.id); } catch (err) { return historyError(err, () => openVersion(v)); }
  const temp = normalize(clone(ver.data || EMPTY()));
  showModal(`<h2>${esc(longDate(v.updatedAt || v.createdAt))}${v.latest ? " (acum)" : ""}</h2>
    <p class="sub">${v.latest ? "Aceasta este varianta de acum." : "Așa arăta CV-ul atunci."}</p>
    <div class="pages" id="hPages"><div class="msg">Se pregătește CV-ul…</div></div>
    <div class="modal-actions${v.latest ? " one" : ""}">
      <button class="btn btn-light btn-big" id="hBack">${ic("back")}Înapoi</button>
      ${v.latest ? "" : `<button class="btn btn-main btn-big" id="hRestore">Revino la versiunea aceasta</button>`}</div>`);
  $("#hBack").onclick = openHistory;
  if (!v.latest) $("#hRestore").onclick = () => restoreTo(v, temp);
  renderPreview($("#hPages"), temp);
}

async function restoreTo(v, data) {
  const label = "Revino la versiunea aceasta";
  const setBtn = busy => { const b = $("#hRestore"); if (b) { b.disabled = busy; b.textContent = busy ? "Un moment…" : label; } };
  setBtn(true);
  const epoch = conflictEpoch;
  // întâi se salvează ce e nesalvat, ca să rămână și acea variantă în istoric
  if (dirty || inflight) {
    if (!(await saveNow("manual"))) { if (conflictEpoch === epoch) setBtn(false); return; }
  }
  let r;
  try { r = await api.restoreVersion(v.id, currentBase()); }
  catch (err) {
    if (conflictEpoch === epoch) setBtn(false);
    toast(isOffline(err) ? "Nu ai internet. Încearcă din nou." : "Nu am putut reveni acum. Încearcă din nou.", 5000);
    return;
  }
  if (conflictEpoch !== epoch) return;
  if (!r || !r.latest) { loadLatest(r && r.current); return; }
  snapshot();                                        // săgeata întoarsă poate anula revenirea
  state = normalize(clone(data)); currentVersionId = r.id; currentRev = r.rev;
  dirty = false; clearTimeout(autoTimer); autoTimer = null;
  setStatus("Salvat la " + hhmm(new Date()));
  closeModal(); render(); schedulePreview();
  toast("Am revenit la versiunea aleasă.");
}

/* ================================================================ PDF save */
function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

const pdfName = () => "CV_" + (state.personal.ro.name || "CV").replace(/[^\p{L}\p{N}-]+/gu, "_") + `_${upper(state.lang, "en")}.pdf`;

// Face PDF-ul și îl pune pe telefon. Pe iPhone/iPad, foaia de partajare se deschide doar
// dintr-o apăsare „proaspătă”, deci aici doar arătăm butonul; share() se cheamă în click.
export async function savePdf() {
  await prepareAssets();
  const blob = buildPDF().output("blob"), name = pdfName();
  if (platform() === "ios") {
    const file = new File([blob], name, { type: "application/pdf" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { shareModal(file, blob, name); return; }
  }
  saveBlob(blob, name);
  toast("CV-ul a fost descărcat (îl găsești în Descărcări).", 5000);
}

function shareModal(file, blob, name) {
  showModal(`<h2>PDF-ul e gata</h2>
    <p class="sub">Apasă butonul verde, apoi alege „Salvează în Fișiere”.</p>
    <img class="howto" src="img/howto-ios-save.svg" alt="Lista telefonului cu opțiunea Salvează în Fișiere evidențiată">
    <div class="modal-actions">
      <button class="btn btn-light btn-big" id="mNo">Închide</button>
      <button class="btn btn-main btn-big" id="mShare">${ic("download")}Salvează PDF-ul</button></div>`);
  $("#mNo").onclick = closeModal;
  $("#mShare").onclick = () => {
    navigator.share({ files: [file] }).then(closeModal, err => {
      if (err && err.name === "AbortError") return;    // a închis lista: poate apăsa din nou
      closeModal(); saveBlob(blob, name);
    });
  };
}

/* ================================================================ PDF ENGINE */
const PAGE_W = 595.28, PAGE_H = 841.89, ML = 39, CW = PAGE_W - 78, TOP = 40, BOTTOM = PAGE_H - 36;
const C = { title: [79, 79, 79], body: [90, 89, 89], black: [0, 0, 0], link: [0, 68, 148], rule: [167, 167, 167] };
let fontsB64 = null, logoData = null;

async function fileB64(path) {
  const buf = await (await fetch(path)).arrayBuffer();
  const bytes = new Uint8Array(buf); let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
async function prepareAssets() {
  if (fontsB64) return;
  const [r, b, pr, pb, logo] = await Promise.all([...["OpenSans-Regular", "OpenSans-Bold", "PTSerif-Regular", "PTSerif-Bold"].map(f => fileB64(`fonts/${f}.ttf`)), fileB64("img/europass.png")]);
  fontsB64 = { r, b, pr, pb }; logoData = "data:image/png;base64," + logo;
}
function newDoc(serif) {
  const doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4", compress: true });
  doc.addFileToVFS("OS-R.ttf", fontsB64.r); doc.addFont("OS-R.ttf", "OS", "normal");
  doc.addFileToVFS("OS-B.ttf", fontsB64.b); doc.addFont("OS-B.ttf", "OS", "bold");
  if (serif) {
    doc.addFileToVFS("PT-R.ttf", fontsB64.pr); doc.addFont("PT-R.ttf", "PT", "normal");
    doc.addFileToVFS("PT-B.ttf", fontsB64.pb); doc.addFont("PT-B.ttf", "PT", "bold");
  }
  doc.setFont("OS", "normal");
  return doc;
}
function font(doc, bold, size, color) { doc.setFont("OS", bold ? "bold" : "normal"); doc.setFontSize(size); doc.setTextColor(...color); }
function txt(doc, s, x, y) { doc.text(s, x, y, { baseline: "top" }); }

function wrapRuns(doc, runs, width, size) {
  const lines = [[]]; let w = 0;
  for (const run of runs) {
    font(doc, run.bold, size, run.color);
    for (const p of String(run.text).split(/(\s+)/).filter(Boolean)) {
      const pw = doc.getTextWidth(p), sp = /^\s+$/.test(p);
      if (!sp && w + pw > width && lines[lines.length - 1].length) { lines.push([]); w = 0; }
      if (sp && w === 0) continue;
      lines[lines.length - 1].push({ ...run, text: p, w: pw }); w += pw;
    }
  }
  return lines;
}
function drawRunLines(doc, lines, x, y, size, lh) {
  for (const line of lines) {
    let cx = x;
    for (const seg of line) {
      font(doc, seg.bold, size, seg.color); txt(doc, seg.text, cx, y);
      if (seg.link && !/^\s+$/.test(seg.text)) {
        doc.setDrawColor(...seg.color); doc.setLineWidth(0.5);
        doc.line(cx, y + size * 1.2, cx + seg.w, y + size * 1.2);
        doc.link(cx, y, seg.w, size * 1.3, { url: seg.link });
      }
      cx += seg.w;
    }
    y += lh;
  }
  return y;
}

function drawHeader(doc, P, photo, T) {
  doc.setFillColor(244, 244, 244); doc.rect(0, 0, PAGE_W, 154, "F");
  doc.addImage(logoData, "PNG", 425, 28, 145, 34);
  const tx = photo ? 127 : 39;
  if (photo) {
    try {
      doc.saveGraphicsState();
      doc.circle(74, 98, 36, null); doc.clip(); doc.discardPath();
      doc.addImage(photo, photo.startsWith("data:image/png") ? "PNG" : "JPEG", 38, 62, 72, 72);
      doc.restoreGraphicsState();
    } catch (e) { try { doc.restoreGraphicsState(); } catch (_) {} }
    doc.setDrawColor(0, 0, 0); doc.setLineWidth(2); doc.circle(74, 98, 36, "S");
  }
  font(doc, true, 16, C.title); txt(doc, P.name || "", tx, 66);
  doc.setDrawColor(...C.title); doc.setLineWidth(0.8); doc.line(tx, 92, 556, 92);
  const runs = [];
  const add = (lbl, val, link) => {
    if (!val) return;
    if (runs.length) runs.push({ text: " | ", bold: false, color: C.title });
    runs.push({ text: lbl + " ", bold: true, color: C.black });
    runs.push({ text: val, bold: false, color: link ? C.link : C.black, link });
  };
  add(T.birth + ":", P.birth); add(T.nationality + ":", P.nationality); add(T.phone + ":", P.phone);
  add(T.email + ":", P.email, P.email ? "mailto:" + P.email : null); add(T.address + ":", P.address);
  drawRunLines(doc, wrapRuns(doc, runs, 556 - tx, 10).slice(0, 3), tx, 103, 10, 20);
}

const SECTION_H = 42;
function drawSection(doc, y, title, lang) {
  y += 20;
  doc.setFillColor(190, 190, 190); doc.circle(29, y + 7, 2.5, "F");
  font(doc, true, 11, C.black); txt(doc, upper(title, lang), ML, y);
  doc.setDrawColor(...C.rule); doc.setLineWidth(1.4); doc.line(ML, y + 17, ML + CW, y + 17);
  return y + 22;
}

function drawItem(doc, kind, e, y, draw, first, lang) {
  const en = pdfText(e, lang);
  const isWork = kind === "work";
  y += first ? 2 : 12;
  const meta = upper([dateText(e, lang), en.place].filter(Boolean).join("  ·  "), lang);
  if (meta) {
    font(doc, true, 9, C.title);
    const ml = doc.splitTextToSize(meta, CW);
    if (draw) ml.forEach((l, k) => txt(doc, l, ML, y + k * 12));
    y += ml.length * 12 + 2;
  }
  const runs = [{ text: upper(en.role || "", lang), bold: true, color: C.title }];
  if (en.employer) runs.push({ text: (isWork ? " - " : " – ") + upper(en.employer, lang), bold: isWork, color: C.title });
  const tl = wrapRuns(doc, runs, CW, 11);
  if (draw) {
    drawRunLines(doc, tl, ML, y, 11, 15);
    const maxW = Math.min(CW, Math.max(...tl.map(l => l.reduce((a, s) => a + s.w, 0))));
    doc.setDrawColor(...C.title); doc.setLineWidth(0.4); doc.line(ML, y + tl.length * 15 + 2, ML + maxW, y + tl.length * 15 + 2);
  }
  y += tl.length * 15 + 2;
  const lines = en.lines || [];
  if (en.subtitle || lines.length) y += 7;
  if (en.subtitle) {
    font(doc, false, 10, C.body);
    const sl = doc.splitTextToSize(en.subtitle, CW);
    if (draw) sl.forEach((l, k) => txt(doc, l, ML, y + k * 13));
    y += sl.length * 13 + 3;
  }
  font(doc, false, 10, C.body);
  if (!isWork || lines.length === 1) {
    lines.forEach(l => {
      const wl = doc.splitTextToSize(l, CW);
      if (draw) wl.forEach((s, k) => txt(doc, s, ML, y + k * 13));
      y += wl.length * 13 + (isWork ? 0 : 1.5);
    });
  } else {
    lines.forEach(l => {
      const wl = doc.splitTextToSize(l, CW - 25);
      if (draw) { txt(doc, "•", ML + 13, y); wl.forEach((s, k) => txt(doc, s, ML + 25, y + k * 13)); }
      y += wl.length * 13 + 2;
    });
  }
  return y;
}

function buildPDF(cv = state) {
  const d = designOf(cv), lang = langOf(cv), T = labelsOf(cv), P = pdfPersonal(cv.personal, lang), title = `CV ${P.name || ""}`.trim();
  const blank = () => { const x = newDoc(d.template === "clasic"); x.setProperties({ title }); x.setLanguage(lang); return x; };
  if (!d.details) P.birth = P.nationality = "";
  if (!d.photo) cv = { ...cv, personal: { ...cv.personal, photo: null } };
  if (d.template !== "europass") return drawFitted(blank, cv, P, d.template, d.accent);
  const doc = blank();
  drawHeader(doc, P, cv.personal.photo, T);
  let y = 154;
  const ensure = h => { if (y + h > BOTTOM) { doc.addPage(); y = TOP - 20; } };

  for (const [title, kind] of [[T.education, "education"], [T.work, "work"]]) {
    cv[kind].forEach((e, i) => {
      const first = i === 0;
      ensure(drawItem(doc, kind, e, 0, false, first, lang) + (first ? SECTION_H : 0));
      if (first) y = drawSection(doc, y, title, lang);
      y = drawItem(doc, kind, e, y, true, first, lang);
    });
  }

  const L = cv.languages, rows = L.foreign.length;
  ensure(SECTION_H + 30 + (rows ? 52 + rows * 30 : 0));
  y = drawSection(doc, y, T.languages, lang) + 6;
  font(doc, false, 10, C.body); txt(doc, T.mother + ": ", ML, y);
  const mw = doc.getTextWidth(T.mother + ": ");
  font(doc, true, 10, C.title); txt(doc, upper(languageName(L.mother, lang), lang), ML + mw, y);
  y += 22;
  if (rows) {
    const c0 = 90, cw = (CW - c0) / 5, cx = k => ML + c0 + cw * k + cw / 2;
    const center = (s, x, max = 0) => {                // un titlu lung se micșorează cât să încapă în coloana lui
      const size = doc.getFontSize(), w = doc.getTextWidth(s);
      if (max && w > max - 6) doc.setFontSize(size * (max - 6) / w);
      doc.text(s, x, y, { align: "center", baseline: "top" }); doc.setFontSize(size);
    };
    font(doc, true, 9, C.title);
    center(upper(T.understanding, lang), ML + c0 + cw); center(upper(T.speaking, lang), ML + c0 + cw * 3); center(upper(T.writing, lang), cx(4), cw);
    y += 26;
    font(doc, false, 8.5, C.title);
    ["listening", "reading", "production", "interaction"].forEach((k, i) => center(capital(T[k], lang), cx(i), cw));
    y += 18;
    doc.setDrawColor(...C.title); doc.setLineWidth(0.6); doc.line(ML, y, ML + CW, y);
    L.foreign.forEach(f => {
      y += 9;
      font(doc, true, 9, C.black); center(upper(languageName(f.name, lang), lang), ML + c0 / 2);
      font(doc, false, 9, C.black);
      [f.listening, f.reading, f.production, f.interaction, f.writing].forEach((v, k) => center(v || "", cx(k)));
      y += 21; doc.line(ML, y, ML + CW, y);
    });
  }

  if (cv.driving.length) {
    ensure(SECTION_H + 24);
    y = drawSection(doc, y, T.driving, lang) + 6;
    font(doc, true, 10, C.title); txt(doc, T.driving + ": ", ML, y);
    const dw = doc.getTextWidth(T.driving + ": ");
    font(doc, false, 10, C.body); txt(doc, cv.driving.join(", "), ML + dw, y);
  }
  return doc;
}

/* ================================================================ preview + download */
function schedulePreview() { if (tab === "cv" && $("#pages")) { clearTimeout(previewTimer); previewTimer = setTimeout(() => renderPreview(), 300); } }

// Ce e deja desenat în pagina „CV”. Cât timp CV-ul nu se schimbă, apare pe loc, fără să fie desenat din nou.
const drawn = { pages: { key: "" }, thumbs: { key: "", by: {} } };
const keep = (c) => { c.classList.add("kept"); return c; };
const still = (ms) => new Promise(r => setTimeout(r, ms));

// Desenează CV-ul (sau o versiune veche, în istoric) în `box`.
async function renderPreview(box = $("#pages"), cv = state) {
  if (!box) return;
  const run = box._run = (box._run || 0) + 1, main = box.id === "pages" && cv === state, key = main ? JSON.stringify(state) : "";
  if (main && drawn.pages.key === key) { box.replaceChildren(...drawn.pages.list.map(keep)); showPageCount(drawn.pages.list.length); return; }
  try {
    if (main) { await still(150); if (run !== box._run || !document.body.contains(box)) return; }   // doar trece prin pagină
    await prepareAssets();
    const data = buildPDF(cv).output("arraybuffer");
    const pdf = await pdfjsLib.getDocument({ data }).promise;
    const frag = document.createDocumentFragment();
    const scale = Math.min(2, (window.devicePixelRatio || 1) * Math.max(1, box.clientWidth / 595));
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n), vp = page.getViewport({ scale });
      const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
      c.setAttribute("aria-label", "Pagina " + n);
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      frag.appendChild(c);
    }
    if (run !== box._run || !document.body.contains(box)) return;
    if (main && JSON.stringify(state) === key) Object.assign(drawn.pages, { key, list: [...frag.children] });
    box.innerHTML = ""; box.appendChild(frag);
    if (box.id === "pages") showPageCount(pdf.numPages);
  } catch (e) {
    console.error(e);
    if (run !== box._run || !document.body.contains(box)) return;
    box.innerHTML = `<div class="msg">Previzualizarea nu merge aici, dar butonul „Descarcă” funcționează.</div>`;
  }
}

function showPageCount(n) {
  const p = $("#pageCount"); if (!p) return;
  p.textContent = n === 1 ? "Are o pagină." : `Are ${n} pagini.` + (n > 2 ? " Recrutorii preferă de obicei una sau două." + (state.design.template === "compact" ? " Poți scurta descrierile joburilor vechi." : " Încearcă șablonul Compact.") : "");
}

// Prima pagină a CV-ului în fiecare șablon, pe rând, ca să nu blocheze ecranul.
let thumbRun = 0;
async function renderThumbs() {
  const run = ++thumbRun; showDesign();
  $(`[data-tpl="${state.design.template}"]`).scrollIntoView({ inline: "center", block: "nearest" });
  const key = JSON.stringify({ ...state, design: { ...state.design, template: "" } });
  if (drawn.thumbs.key !== key) Object.assign(drawn.thumbs, { key, by: {} });
  const have = drawn.thumbs.by;
  for (const t of TEMPLATES) if (have[t.id]) $(`[data-tpl="${t.id}"] .thumb`)?.replaceChildren(keep(have[t.id]));
  try {
    const left = TEMPLATES.filter(t => !have[t.id]);
    if (!left.length) return;
    await still(150);
    if (run !== thumbRun || tab !== "cv") return;
    await prepareAssets();
    for (const t of left) {
      await still(30);
      const box = $(`[data-tpl="${t.id}"] .thumb`);
      if (run !== thumbRun || !box) return;
      const pdf = await pdfjsLib.getDocument({ data: buildPDF({ ...state, design: { ...state.design, template: t.id } }).output("arraybuffer") }).promise;
      const page = await pdf.getPage(1), c = document.createElement("canvas"), vp = page.getViewport({ scale: 122 * Math.min(2, window.devicePixelRatio || 1) / 595 });
      c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise; pdf.destroy();
      if (run === thumbRun) { have[t.id] = c; box.replaceChildren(c); }
    }
  } catch (e) { console.error(e); }
}

async function download() {
  if (personalMissing() || [...state.work, ...state.education].some(e => !isTranslated(e))) { onSaveClick(); return; }  // întâi traduce ce lipsește
  document.querySelectorAll(".dl").forEach(b => { b.disabled = true; b.dataset.old = b.innerHTML; b.textContent = "Se pregătește…"; });
  try {
    await savePdf();
  } catch (e) {
    console.error(e); toast("Nu am putut face PDF-ul. Încearcă din nou.");
  } finally {
    document.querySelectorAll(".dl").forEach(b => { b.disabled = false; b.innerHTML = b.dataset.old; });
  }
}

/* ================================================================ start */
let started = false;

// Pornește editorul cu CV-ul primit de la server după PIN (vezi main.js).
export function startApp({ cv = null, versionId = null, rev = null } = {}) {
  if (started) return;
  started = true;
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("lib/pdf.worker.min.js", location.href).href;
  state = normalize(cv ? clone(cv) : EMPTY());
  currentVersionId = versionId;
  currentRev = versionId != null ? rev : null;
  if (!cv) tab = "personal";                         // CV gol: începe cu datele personale
  fillIcons(); setBar();
  bindEvents();
  lastActivity = Date.now();
  // după ce cere PIN-ul din nou: verifică dacă între timp s-a salvat pe celălalt dispozitiv
  api.setAuthLostHandler(async () => { await askPinAgain(); setTimeout(refreshIfStale, 0); });
  setStatus(cv ? "Salvat" : "");
  render();
  prepareAssets().catch(() => {});
  if (cvIsEmpty()) welcome();
}
