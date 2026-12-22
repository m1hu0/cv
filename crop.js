/* Încadrarea pozei de profil: omul mută și mărește poza, iar cercul arată exact ce apare în CV. */
export const MAX_ZOOM = 4, SIZE = 400;

// Partea aleasă din poză: un pătrat cu centrul în (cx, cy), în pixelii pozei. Nu iese niciodată din poză.
export function clampView(w, h, { zoom, cx, cy }) {
  zoom = Math.min(MAX_ZOOM, Math.max(1, zoom));
  const side = Math.min(w, h) / zoom, half = side / 2;
  return { zoom, side, cx: Math.min(w - half, Math.max(half, cx)), cy: Math.min(h - half, Math.max(half, cy)) };
}
// Mărește fără să miște punctul (px, py) de sub deget; px și py sunt fracții din cadru, de la 0 la 1.
export function zoomAt(w, h, view, zoom, px = .5, py = .5) {
  const next = Math.min(w, h) / Math.min(MAX_ZOOM, Math.max(1, zoom)), d = view.side - next;
  return clampView(w, h, { zoom, cx: view.cx + d * (px - .5), cy: view.cy + d * (py - .5) });
}

export const cropHTML = `<h2>Încadrează poza</h2>
  <p class="sub">Trage de poză ca s-o muți. În CV apare ce e în cerc.</p>
  <div class="crop" id="cropBox" tabindex="0" role="group" aria-label="Poza. O muți cu degetul sau cu săgețile."><img id="cropImg" alt="" draggable="false"></div>
  <div class="field"><label for="cropZoom">Mărire</label><input type="range" id="cropZoom" min="1" max="${MAX_ZOOM}" step="0.01" value="1"></div>
  <div class="modal-actions"><button class="btn btn-light btn-big" id="mNo">Renunță</button>
  <button class="btn btn-main btn-big" id="cropOk">Pune poza</button></div>`;

// Leagă ecranul de mai sus (deja afișat) de poza `img`, încărcată. Întoarce funcția care dă poza decupată.
export function startCrop(img, root = document) {
  const box = root.querySelector("#cropBox"), el = root.querySelector("#cropImg"), range = root.querySelector("#cropZoom");
  const w = img.naturalWidth, h = img.naturalHeight, fingers = new Map();
  let view = clampView(w, h, { zoom: 1, cx: w / 2, cy: h / 2 });
  el.src = img.src;

  // În procente, ca să rămână corect și când se rotește telefonul.
  function show(next) {
    view = next;
    el.style.width = w / view.side * 100 + "%"; el.style.height = h / view.side * 100 + "%";
    el.style.left = (.5 - view.cx / view.side) * 100 + "%"; el.style.top = (.5 - view.cy / view.side) * 100 + "%";
    range.value = view.zoom;
  }
  const move = (dx, dy) => show(clampView(w, h, { zoom: view.zoom, cx: view.cx - dx * view.side, cy: view.cy - dy * view.side }));
  // Mijlocul degetelor și distanța dintre ele, ca fracții din cadru.
  function grip() {
    const r = box.getBoundingClientRect(), p = [...fingers.values()].map((f) => [(f.x - r.left) / r.width, (f.y - r.top) / r.height]);
    const [a, b = a] = p;
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]) };
  }

  box.addEventListener("pointerdown", (ev) => {
    if (fingers.size === 2) return;
    fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    try { box.setPointerCapture(ev.pointerId); } catch { /* degetul s-a ridicat deja */ }
  });
  box.addEventListener("pointermove", (ev) => {
    if (!fingers.has(ev.pointerId)) return;
    const was = grip(); fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); const now = grip();
    move(now.x - was.x, now.y - was.y);
    if (fingers.size === 2 && was.d > .02) show(zoomAt(w, h, view, view.zoom * now.d / was.d, now.x, now.y));
  });
  for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) box.addEventListener(t, (ev) => fingers.delete(ev.pointerId));
  box.addEventListener("wheel", (ev) => {
    ev.preventDefault();
    const r = box.getBoundingClientRect();
    show(zoomAt(w, h, view, view.zoom * Math.exp(-ev.deltaY / 500), (ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height));
  }, { passive: false });
  box.addEventListener("keydown", (ev) => {
    const d = { ArrowLeft: [.04, 0], ArrowRight: [-.04, 0], ArrowUp: [0, .04], ArrowDown: [0, -.04] }[ev.key];
    if (d) { ev.preventDefault(); move(...d); }
  });
  range.addEventListener("input", () => show(zoomAt(w, h, view, +range.value)));
  show(view);

  return () => {
    const c = document.createElement("canvas"); c.width = c.height = SIZE;
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, SIZE, SIZE);  // o poză PNG transparentă nu iese neagră
    g.imageSmoothingQuality = "high";
    g.drawImage(img, view.cx - view.side / 2, view.cy - view.side / 2, view.side, view.side, 0, 0, SIZE, SIZE);
    return c.toDataURL("image/jpeg", .85);
  };
}
