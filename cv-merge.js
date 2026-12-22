/* CV-ul a fost salvat între timp pe celălalt dispozitiv: pune ce s-a schimbat aici peste varianta de acolo. */
import { langOf, withLang } from "./cv-langs.js";
import { sig } from "./cv-model.js";

const clone = (o) => JSON.parse(JSON.stringify(o));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Ce a scris omul într-o intrare, fără traduceri.
export const entryCore = (x) => JSON.stringify([x.ro, x.sm || 0, x.sy || 0, x.em || 0, x.ey || 0, !!x.current]);

// Modificările din `mine` față de `base` (pe intrări, limbi, permis, date personale, aspect) puse peste `target`.
// Ordinea mutată cu săgețile nu se reface. Întoarce { cv, n }: CV-ul rezultat și câte schimbări a pus.
export function reapplyEdits(base, mine, target) {
  let n = 0;
  // Toate trei în aceeași limbă de CV: cea aleasă aici, dacă s-a schimbat aici; altfel cea de acolo.
  const lang = langOf(mine) !== langOf(base) ? langOf(mine) : langOf(target);
  if (langOf(mine) !== langOf(base) && langOf(target) !== lang) n++;
  [base, mine, target] = [base, mine, target].map((cv) => clone(withLang(cv, lang)));

  for (const kind of ["work", "education"]) {
    const baseById = new Map(base[kind].map((e) => [e.id, e])), mineIds = new Set(mine[kind].map((e) => e.id));
    for (const e of mine[kind]) {
      const b = baseById.get(e.id);
      if (b && same(b, e)) continue;
      const i = target[kind].findIndex((x) => x.id === e.id);
      // aici s-a schimbat doar traducerea, dar acolo s-a schimbat textul: rămâne textul de acolo
      if (b && entryCore(b) === entryCore(e) && (i < 0 || entryCore(target[kind][i]) !== entryCore(e))) continue;
      if (i >= 0) target[kind][i] = e; else target[kind].push(e);
      n++;
    }
    for (const b of base[kind]) {
      if (mineIds.has(b.id)) continue;
      const i = target[kind].findIndex((x) => x.id === b.id);
      if (i >= 0) { target[kind].splice(i, 1); n++; }
    }
  }
  const onlyTranslated = sig(base.personal.ro) === sig(mine.personal.ro) && same(base.personal.photo, mine.personal.photo);
  if (!same(base.personal, mine.personal)
    && !(onlyTranslated && (sig(target.personal.ro) !== sig(mine.personal.ro) || !same(target.personal.photo, mine.personal.photo)))) { target.personal = mine.personal; n++; }
  for (const k of ["languages", "driving", "design"]) if (!same(base[k], mine[k])) { target[k] = mine[k]; n++; }
  return { cv: target, n };
}
