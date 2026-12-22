/* Ce au în comun editorul și încărcarea unui CV. */
export const LANGS = {
  "Română": "Romanian", "Engleză": "English", "Franceză": "French", "Germană": "German", "Italiană": "Italian",
  "Spaniolă": "Spanish", "Portugheză": "Portuguese", "Norvegiană": "Norwegian", "Daneză": "Danish", "Suedeză": "Swedish",
  "Olandeză": "Dutch", "Rusă": "Russian", "Ucraineană": "Ukrainian", "Maghiară": "Hungarian", "Bulgară": "Bulgarian",
  "Sârbă": "Serbian", "Turcă": "Turkish", "Greacă": "Greek", "Polonă": "Polish", "Cehă": "Czech", "Arabă": "Arabic",
  "Albaneză": "Albanian", "Catalană": "Catalan", "Chineză": "Chinese", "Coreeană": "Korean", "Croată": "Croatian",
  "Ebraică": "Hebrew", "Estonă": "Estonian", "Finlandeză": "Finnish", "Hindi": "Hindi", "Irlandeză": "Irish",
  "Japoneză": "Japanese", "Letonă": "Latvian", "Lituaniană": "Lithuanian", "Macedoneană": "Macedonian", "Persană": "Persian",
  "Romani": "Romani", "Slovacă": "Slovak", "Slovenă": "Slovenian", "Urdu": "Urdu", "Vietnameză": "Vietnamese"
};
export const sig = (ro) => JSON.stringify(ro);
export const personalKey = (p) => JSON.stringify([p.nationality, p.address]);

// Datele personale pentru PDF: mereu cele de acum. Din traducere se iau doar naționalitatea și adresa,
// și doar dacă sunt traduse din textul de acum.
export function pdfPersonal({ ro, en, tkey }, lang = "en") {
  return lang !== "ro" && en && tkey === personalKey(ro) ? { ...ro, nationality: en.nationality, address: en.address } : { ...ro };
}
export const isTranslated = (e, lang = "en") => lang === "ro" || !!(e.en && e.sig === sig(e.ro));
// Pentru PDF, o intrare modificată și netradusă apare cu textul de acum, nu cu traducerea veche.
export const pdfText = (e, lang = "en") => (lang !== "ro" && isTranslated(e) ? e.en : e.ro);

// Limitele serverului pentru o singură intrare. Întoarce ce e prea lung sau "".
export const MAX_LINES = 50, MAX_BYTES = 8000;
export function tooLong(ro) {
  if (ro.lines.length > MAX_LINES) return `Sunt ${ro.lines.length} rânduri. Lasă cel mult ${MAX_LINES}, ca să se poată traduce.`;
  return new TextEncoder().encode(sig(ro)).length > MAX_BYTES ? "Textul e prea lung ca să fie tradus. Scurtează-l puțin." : "";
}

// Cum arată PDF-ul. Un CV salvat înainte să existe șabloane rămâne Europass.
export const designOf = (cv) => ({ template: "europass", accent: "petrol", photo: true, details: true, ...(cv.design || {}) });
