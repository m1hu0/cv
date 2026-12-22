/* Șabloanele de CV, în afară de Europass (care e în app.js).
   Reguli din documentare: o singură coloană, titluri clare, funcția, firma și anii ușor de găsit, fără tabele,
   iconițe sau grafice de nivel. „Două coloane” e excepția, pentru CV-uri date în mână sau trimise pe e-mail.
   Textul se scrie în ordinea citirii, ca programele care citesc CV-uri să-l ia corect. */
import { pdfText } from "./cv-model.js";
import { TARGETS, labelsOf, langOf, languageName, monthYear } from "./cv-langs.js";

const W = 595.28, H = 841.89;
export const ACCENTS = {
  petrol: [15, 90, 80], bleumarin: [27, 52, 99], visiniu: [128, 27, 52], cupru: [150, 72, 22], grafit: [45, 52, 58],
};
export const ACCENT_NAMES = { petrol: "Petrol", bleumarin: "Bleumarin", visiniu: "Vișiniu", cupru: "Cupru", grafit: "Grafit" };

export const TEMPLATES = [
  { id: "clar", name: "Clar", text: "O coloană, titluri clare. Potrivit pentru aproape orice job și pentru site-uri de recrutare." },
  { id: "europass", name: "Europass", text: "Formatul european standard. Bun pentru instituții sau când se cere anume Europass." },
  { id: "clasic", name: "Clasic", text: "Literă de carte, nume pe centru. Pentru domenii mai formale." },
  { id: "aerisit", name: "Aerisit", text: "Anii separat, în stânga. Parcursul se vede dintr-o privire." },
  { id: "accent", name: "Accent", text: "Numele pe o bandă de culoare. Iese în evidență și rămâne ușor de citit." },
  { id: "compact", name: "Compact", text: "Literă mai mică și rânduri strânse. Pentru multă experiență în puține pagini." },
  { id: "coloane", name: "Două coloane", text: "Arată bine tipărit sau trimis pe e-mail. Pentru site-uri de joburi alege altul." },
];

const BODY = [52, 56, 60], SOFT = [98, 104, 110], INK = [22, 26, 30];
export function datesOf(e, lang = "en") {
  const present = TARGETS[lang].labels.present, a = monthYear(e.sm, e.sy, lang), b = e.current ? present : monthYear(e.em, e.ey, lang);
  return !a ? e.current ? "" : b : !b || a === b ? a : `${a} – ${b}`;
}
export function languageText(f, lang = "en") {
  const name = languageName(f.name, lang), T = TARGETS[lang].labels;
  const parts = ["listening", "reading", "production", "interaction", "writing"].map((k) => [T[k], f[k]]).filter(([, v]) => v);
  if (!parts.length) return name;
  if (parts.length === 5 && new Set(parts.map(([, v]) => v)).size === 1) return `${name}: ${parts[0][1]}`;
  if (f.production && f.production === f.interaction) parts.splice(parts.findIndex(([k]) => k === T.production), 2, [T.speaking, f.production]);
  return `${name}: ${parts.map(([k, v]) => `${k} ${v}`).join(", ")}`;
}
// Funcția de sub nume: jobul de acum sau ultimul, primul lucru căutat de un recrutor.
export function headline(cv) {
  const end = (e) => (e.current ? 999999 : (e.ey || e.sy || 0) * 100 + (e.em || 0));
  const last = [...cv.work].sort((a, b) => end(b) - end(a))[0];
  return last ? pdfText(last, langOf(cv)).role : "";
}

const NO_SERIF = ["el", "vi"];                        // litera de carte nu are alfabetele astea
const STYLES = {
  clar: { font: "OS", margin: 48, size: 10, lead: 14, name: 25, gap: 13, dates: "right", section: "rule" },
  clasic: { font: "PT", margin: 58, size: 10.5, lead: 14.5, name: 25, gap: 13, dates: "right", section: "center" },
  aerisit: { font: "OS", margin: 48, gutter: 112, size: 10, lead: 15, name: 28, gap: 18, dates: "gutter", section: "plain" },
  accent: { font: "OS", margin: 48, size: 10, lead: 14, name: 25, gap: 13, dates: "right", section: "rule", band: true },
  compact: { font: "OS", margin: 38, size: 8.8, lead: 11.6, name: 19, gap: 7, dates: "right", section: "rule", tight: true },
  coloane: { font: "OS", margin: 34, side: 182, size: 9.6, lead: 13.4, name: 23, gap: 12, dates: "under", section: "rule" },
};

// Dacă pe ultima pagină rămân doar câteva rânduri, strânge puțin textul ca să încapă pe una mai puțin.
export function drawFitted(newDoc, cv, P, id, accentId) {
  const first = newDoc(), used = drawTemplate(first, cv, P, id, accentId);
  if (first.getNumberOfPages() === 1 || used > .3) return first;
  for (const k of [.96, .92]) {
    const doc = newDoc(); drawTemplate(doc, cv, P, id, accentId, k);
    if (doc.getNumberOfPages() < first.getNumberOfPages()) return doc;
  }
  return first;
}

// Întoarce cât din ultima pagină e folosit (0–1).
export function drawTemplate(doc, cv, P, id, accentId, fit = 1) {
  const lang = langOf(cv), T = labelsOf(cv), base = STYLES[id];
  const S = { ...base, ...(NO_SERIF.includes(lang) ? { font: "OS" } : {}), size: base.size * fit, lead: base.lead * fit, gap: base.gap * (fit < 1 ? fit * .8 : 1) }, accent = ACCENTS[accentId] || ACCENTS.petrol;
  const side = S.side || 0;
  const left = side ? side + 28 : S.margin, right = W - S.margin, width = right - left;
  const textX = left + (S.gutter || 0), textW = right - textX;
  const topNext = S.tight ? 36 : 50, bottom = H - (S.tight ? 32 : 46);
  let y = 0;

  const font = (size, bold, color) => { doc.setFont(S.font, bold ? "bold" : "normal"); doc.setFontSize(size); doc.setTextColor(...color); };
  const wrap = (s, w) => doc.splitTextToSize(String(s), w);
  const put = (s, x, yy, opt = {}) => doc.text(s, x, yy, { baseline: "top", ...opt });
  const tint = () => { if (side) { doc.setFillColor(241, 244, 245); doc.rect(0, 0, side, H, "F"); doc.setFillColor(...accent); doc.rect(0, 0, 5, H, "F"); } };
  const need = (h) => { if (y + h > bottom) { doc.addPage(); tint(); y = topNext; } };
  const roundPhoto = (x, yy, d) => {
    try {
      doc.saveGraphicsState(); doc.circle(x + d / 2, yy + d / 2, d / 2, null); doc.clip(); doc.discardPath();
      doc.addImage(cv.personal.photo, cv.personal.photo.startsWith("data:image/png") ? "PNG" : "JPEG", x, yy, d, d);
    } catch (e) { /* poza nu poate opri CV-ul */ } finally { doc.restoreGraphicsState(); }
  };
  const photo = !!cv.personal.photo;
  const contact = [P.phone, P.email, P.address].filter(Boolean);
  const details = [P.birth && `${T.birth}: ${P.birth}`, P.nationality && `${T.nationality}: ${P.nationality}`].filter(Boolean);
  const role = headline(cv);

  // Bucățile se rup pe rânduri între ele, niciodată în mijlocul unui e-mail sau telefon.
  function pieces(list, x, w, size, color, lead, align = "left") {
    font(size, false, color);
    const rows = [];
    for (const p of list) {
      const last = rows.at(-1), joined = last ? last + "   |   " + p : p;
      if (last && doc.getTextWidth(joined) <= w) rows[rows.length - 1] = joined;
      else rows.push(...wrap(p, w));
    }
    for (const r of rows) { put(r, align === "center" ? x + w / 2 : x, y, { align }); y += lead; }
  }

  /* ---------- antet ---------- */
  tint();
  const D = S.tight ? 54 : 74;
  if (S.band) {
    const w = width - (photo ? D + 18 : 0);
    font(S.name, true, INK); const names = wrap(P.name || "", w);
    font(12, false, INK); const roles = role ? wrap(role, w) : [];
    const h = Math.max(photo ? D + 44 : 0, 34 + names.length * 31 + roles.length * 17 + 24);
    doc.setFillColor(...accent); doc.rect(0, 0, W, h, "F");
    y = (h - names.length * 31 - roles.length * 17) / 2;
    font(S.name, true, [255, 255, 255]); names.forEach((l) => { put(l, left, y); y += 31; });
    font(12, false, [255, 255, 255]); roles.forEach((l) => { put(l, left, y); y += 17; });
    if (photo) roundPhoto(right - D, (h - D) / 2, D);
    y = h + 18;
    for (const l of [contact, details]) pieces(l, left, width, 9.5, BODY, 14);
  } else {
    y = S.tight ? 34 : 48;
    const center = id === "clasic";
    if (center && photo) { roundPhoto(W / 2 - D / 2, y, D); y += D + 12; }
    const beside = photo && !center && !side, w = width - (beside ? D + 18 : 0), top = y;
    font(S.name, true, id === "clasic" ? INK : accent);
    wrap(P.name || "", w).forEach((l) => { put(l, center ? W / 2 : left, y, { align: center ? "center" : "left" }); y += S.name * 1.24; });
    if (role) { font(S.tight ? 10.5 : 12.5, false, SOFT); wrap(role, w).forEach((l) => { put(l, center ? W / 2 : left, y, { align: center ? "center" : "left" }); y += S.tight ? 14 : 17; }); }
    y += S.tight ? 3 : 6;
    if (!side) for (const l of [contact, details]) pieces(l, left, w, S.tight ? 8.8 : 9.5, BODY, S.tight ? 12 : 14, center ? "center" : "left");
    if (beside) { roundPhoto(right - D, top, D); y = Math.max(y, top + D + 4); }
  }

  /* ---------- secțiuni ---------- */
  function section(title, nextHeight) {
    const before = S.tight ? 11 : fit < 1 ? 14 : 21, size = S.tight ? 10.2 : 12;
    need(before + size + 14 + nextHeight);
    if (y > topNext) y += before;
    font(size, true, accent);
    if (S.section === "center") {
      put(title, W / 2, y, { align: "center" }); y += size * 1.35 + 3;
      doc.setDrawColor(...accent); doc.setLineWidth(.7); doc.line(left, y, right, y); y += 11;
    } else {
      put(title, left, y); y += size * 1.35 + (S.tight ? 1 : 2);
      if (S.section === "rule") { doc.setDrawColor(...accent); doc.setLineWidth(S.tight ? .6 : .9); doc.line(left, y, right, y); y += S.tight ? 6 : 10; }
      else y += 6;
    }
  }

  // Anii din stânga: pe un rând dacă încap, altfel rupți la liniuță.
  const gutter = (d) => { font(S.size, false, SOFT); return doc.getTextWidth(d) <= S.gutter - 12 ? [d] : d.split(/(?<=–) /); };

  // Desenează (sau doar măsoară) capul unei intrări: funcția, firma, anii.
  function head(e, draw) {
    const en = pdfText(e, lang), dates = datesOf(e, lang), y0 = y;
    font(S.size, false, SOFT); const dw = S.dates === "right" && dates ? doc.getTextWidth(dates) + 14 : 0;
    if (draw && dates && S.dates === "right") put(dates, right, y + 1, { align: "right" });
    if (draw && dates && S.dates === "gutter") gutter(dates).forEach((l, k) => put(l, left, y + 1 + k * S.lead));
    font(S.size + 1.2, true, INK);
    wrap(en.role || en.employer || "", textW - dw).forEach((l) => { if (draw) put(l, textX, y); y += (S.size + 1.2) * 1.36; });
    const place = [en.role ? en.employer : "", en.place].filter(Boolean).join(", ");
    if (place) { font(S.size, false, SOFT); wrap(place, textW).forEach((l) => { if (draw) put(l, textX, y); y += S.lead; }); }
    if (dates && S.dates === "under") { font(S.size - .4, false, SOFT); if (draw) put(dates, textX, y); y += S.lead; }
    if (dates && S.dates === "gutter") { font(S.size, false, SOFT); y = Math.max(y, y0 + 1 + gutter(dates).length * S.lead); }
    const h = y - y0; if (!draw) y = y0;
    return h;
  }
  const firstLines = (e) => { const en = pdfText(e, lang); font(S.size, false, BODY); return en.lines.length ? Math.min(3, wrap(en.lines[0], textW - 13).length) * S.lead + 4 : 0; };

  function entry(e, bullets) {
    const en = pdfText(e, lang);
    need(head(e, false) + firstLines(e)); // capul nu rămâne singur la capăt de pagină
    head(e, true);
    if (en.subtitle) { y += 3; font(S.size, true, BODY); for (const l of wrap(en.subtitle, textW)) { need(S.lead); font(S.size, true, BODY); put(l, textX, y); y += S.lead; } }
    if (en.lines.length) y += S.tight ? 1 : 3;
    const list = bullets && en.lines.length > 1, x = textX + (list ? 12 : 0);
    for (const line of en.lines) {
      font(S.size, false, BODY);
      const rows = wrap(line, right - x);
      rows.forEach((r, k) => {
        need(k === 0 && rows.length > 1 ? S.lead * 2 : S.lead); font(S.size, false, BODY);
        if (list && k === 0) { doc.setFillColor(...accent); doc.circle(textX + 3, y + S.size * .56, S.tight ? 1.1 : 1.35, "F"); }
        put(r, x, y); y += S.lead;
      });
      y += S.tight ? .6 : 1.8;
    }
  }
  function block(title, list) {
    if (!list.length) return;
    section(title, head(list[0], false) + firstLines(list[0]));
    list.forEach((e, i) => { if (i) y += S.gap; entry(e, true); });
  }
  block(T.work, cv.work);
  block(T.education, cv.education);

  const L = cv.languages;
  const langs = [L.mother && `${languageName(L.mother, lang)}: ${T.native}`, ...L.foreign.map((f) => languageText(f, lang))].filter(Boolean);
  const extra = [[T.languages, langs], [T.driving, cv.driving.length ? [cv.driving.join(", ")] : []]].filter(([, l]) => l.length);
  if (!side) {
    for (const [title, list] of extra) {
      section(title, S.lead * Math.min(5, list.length));
      for (const s of list) { font(S.size, false, BODY); for (const r of wrap(s, textW)) { need(S.lead); font(S.size, false, BODY); put(r, textX, y); y += S.lead; } }
    }
    return y / H;
  }
  const used = y / H;

  /* ---------- coloana din stânga, pe prima pagină ---------- */
  doc.setPage(1); y = 48;
  const sx = 24, sw = side - 24 - 18;
  if (photo) { roundPhoto(sx, y, 96); y += 118; }
  for (const [title, list] of [[T.contact, contact], [T.details, details], ...extra]) {
    if (!list.length) continue;
    font(11, true, accent); put(title, sx, y); y += 19;
    for (const s of list) { font(9.2, false, BODY); for (const r of wrap(s, sw)) { if (y < H - 30) put(r, sx, y); y += 12.6; } y += 4; }
    y += 14;
  }
  return used;
}
