/* Teme, animații și sunete. Toate se aleg din Setări și se țin minte pe dispozitivul acesta. */
export const THEMES = [
  { id: "verde", name: "Verde", bar: "#083d2d", mark: "#ffdc45" },
  { id: "bleumarin", name: "Bleumarin", bar: "#14284f", mark: "#ff9b42" },
  { id: "rosu", name: "Roșu", bar: "#8f0c1d", mark: "#ffb7c0" },
  { id: "pruna", name: "Prună", bar: "#461437", mark: "#ffad94" },
  { id: "ocean", name: "Ocean", bar: "#083d4c", mark: "#ff8a75" },
  { id: "noapte", name: "Noapte", bar: "#0a0b0c", mark: "#5cdcff", dark: true },
];
export const VOICES = [["catifea", "Catifea"], ["sticla", "Sticlă"], ["ceas", "Ceas"], ["", "Fără"]];
// Mărimea textului din aplicație, față de cea obișnuită (17 px). Se înmulțește cu cea aleasă în telefon.
export const SIZES = [[.9, "Mic"], [1, "Normal"], [1.15, "Mare"], [1.3, "Foarte mare"]];
const root = document.documentElement;
const state = { theme: "verde", motion: true, voice: "catifea", size: 1.15 };   // „Mare”: cât era textul site-ului și înainte
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
export const settings = () => ({ ...state });
export const themeIsDark = () => !!THEMES.find((t) => t.id === state.theme)?.dark;
export const moving = () => state.motion && !reduced.matches && typeof Element.prototype.animate === "function";

export function applySettings(p) {
  if (typeof p.motion === "boolean") state.motion = p.motion;
  if (VOICES.some(([id]) => id === p.voice)) state.voice = p.voice;
  if (THEMES.some((t) => t.id === p.theme)) state.theme = p.theme;
  if (SIZES.some(([k]) => k === p.size)) state.size = p.size;
  root.dataset.theme = state.theme;
  root.style.fontSize = state.size * 100 + "%";
  root.classList.toggle("still", !state.motion);
}

// Doar aspectul se ține în browser; CV-ul nu.
const PREFS = "cv-prefs";
export function loadPrefs() { try { return JSON.parse(localStorage.getItem(PREFS)) || {}; } catch { return {}; } }
export function savePrefs(p) { try { localStorage.setItem(PREFS, JSON.stringify({ ...loadPrefs(), ...p })); } catch { /* rămâne până la închidere */ } }

// Schimbă tema cu un cerc care se deschide din locul apăsat.
export function changeTheme(id, at) {
  const set = () => applySettings({ theme: id });
  if (!moving() || !document.startViewTransition || !at) return set();
  const b = at.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2, r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.startViewTransition(set).ready.then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
    { duration: 480, easing: "cubic-bezier(.4,0,.2,1)", pseudoElement: "::view-transition-new(root)" })).catch(() => {});
}

// Pagina nouă vine puțin din lateral, mereu întreagă: fără transparență și fără să iasă din ecran (marginea are 16 px).
// La schimbări rapide apare direct, altfel mișcările se calcă una pe alta și pagina clipește.
let pageMove = null, pageAt = -1000;
export function pageIn(el, forward) {
  const now = performance.now(), quick = now - pageAt < 400;
  pageAt = now;
  pageMove?.cancel(); pageMove = null;
  if (quick || !moving()) return;
  pageMove = el.animate({ transform: [`translateX(${forward ? 16 : -16}px)`, "none"] }, { duration: 200, easing: "cubic-bezier(.2,.8,.25,1)" });
}
export function slideIn(el, dx, dy = 0) {
  if (moving()) el.animate({ transform: [`translate(${dx}px,${dy}px)`, "none"], opacity: [.25, 1] }, { duration: 240, easing: "cubic-bezier(.2,.8,.25,1)" });
}
// Intrările alunecă la noul loc, ca să se vadă ce s-a mutat. Se cheamă înainte de schimbare; întoarce ce se cheamă după.
export function moveEntries() {
  if (!moving()) return () => {};
  const from = new Map([...document.querySelectorAll(".entry")].map((e) => [e.id, e.getBoundingClientRect().top]));
  return () => document.querySelectorAll(".entry").forEach((e) => {
    const dy = from.has(e.id) ? from.get(e.id) - e.getBoundingClientRect().top : null;
    if (dy === null) slideIn(e, 0, 18);
    else if (dy) e.animate({ transform: [`translateY(${dy}px)`, "none"] }, { duration: 340, easing: "cubic-bezier(.3,.9,.3,1)" });
  });
}

/* Sunete foarte încete, doar pentru ce face omul. Nu opresc muzica. */
const LEVEL = .3;                                    // diferențele dintre sunete sunt deja în fișiere
let ctx = null;
const buffers = {};
export async function play(name) {
  const file = `${state.voice}/${name}`;
  if (!state.voice || document.visibilityState === "hidden") return;
  try {
    ctx ||= new AudioContext({ latencyHint: "interactive" });
    if (ctx.state === "suspended") ctx.resume();
    buffers[file] ||= fetch(`snd/${file}.mp3`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b));
    const buffer = await buffers[file];
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buffer; g.gain.value = LEVEL;
    s.connect(g).connect(ctx.destination); s.start();
  } catch (e) { delete buffers[file]; }
}
