/* Limbile în care poate ieși CV-ul: alfabet latin, chirilic sau grecesc, cât știu fonturile din PDF.
   Coloanele, în ordinea din KEYS. Aceleași coduri sunt și în server/src/ai.js (TARGETS). */
import { LANGS } from "./cv-model.js";

const KEYS = ["work", "education", "languages", "driving", "native", "contact", "details", "birth", "nationality", "phone", "email", "address", "present",
  "listening", "reading", "production", "interaction", "writing", "speaking", "mother", "understanding"];
const TABLE = `
en|Engleză|Work experience|Education and training|Languages|Driving licence|native|Contact|Details|Date of birth|Nationality|Phone|Email address|Address|Present|listening|reading|spoken production|spoken interaction|writing|speaking|Mother tongue(s)|understanding
ro|Română|Experiență profesională|Educație și formare|Limbi străine|Permis de conducere|limba maternă|Contact|Detalii|Data nașterii|Cetățenia|Telefon|E-mail|Adresa|Prezent|ascultare|citire|exprimare orală|conversație|scriere|vorbire|Limba maternă|înțelegere
sq|Albaneză|Përvoja e punës|Arsimi dhe trajnimi|Gjuhët|Leja e drejtimit|gjuha amtare|Kontakt|Të dhëna|Datëlindja|Kombësia|Telefoni|E-mail|Adresa|Tani|dëgjim|lexim|prodhim gojor|ndërveprim gojor|shkrim|të folur|Gjuha amtare|të kuptuarit
bg|Bulgară|Трудов стаж|Образование и обучение|Езици|Свидетелство за управление|майчин език|Контакти|Лични данни|Дата на раждане|Националност|Телефон|Имейл|Адрес|до момента|слушане|четене|самостоятелно устно изложение|участие в разговор|писане|говорене|Майчин език|разбиране
ca|Catalană|Experiència laboral|Educació i formació|Idiomes|Permís de conduir|llengua materna|Contacte|Dades|Data de naixement|Nacionalitat|Telèfon|Correu electrònic|Adreça|Actualitat|comprensió auditiva|comprensió lectora|expressió oral|interacció oral|expressió escrita|parla|Llengua materna|comprensió
cs|Cehă|Pracovní zkušenosti|Vzdělání a odborná příprava|Jazyky|Řidičský průkaz|rodilý mluvčí|Kontakt|Údaje|Datum narození|Státní příslušnost|Telefon|E-mail|Adresa|dosud|poslech|čtení|samostatný ústní projev|ústní interakce|psaní|mluvení|Mateřský jazyk|porozumění
hr|Croată|Radno iskustvo|Obrazovanje i osposobljavanje|Jezici|Vozačka dozvola|materinski jezik|Kontakt|Podaci|Datum rođenja|Državljanstvo|Telefon|E-adresa|Adresa|danas|slušanje|čitanje|govorna produkcija|govorna interakcija|pisanje|govor|Materinski jezik|razumijevanje
da|Daneză|Erhvervserfaring|Uddannelse|Sprog|Kørekort|modersmål|Kontakt|Oplysninger|Fødselsdato|Nationalitet|Telefon|E-mail|Adresse|nu|lytning|læsning|mundtlig produktion|samtale|skrivning|tale|Modersmål|forståelse
et|Estonă|Töökogemus|Haridus ja koolitus|Keeled|Juhiluba|emakeel|Kontakt|Andmed|Sünniaeg|Kodakondsus|Telefon|E-post|Aadress|praeguseni|kuulamine|lugemine|suuline esitus|suuline suhtlus|kirjutamine|rääkimine|Emakeel|mõistmine
fi|Finlandeză|Työkokemus|Koulutus|Kielet|Ajokortti|äidinkieli|Yhteystiedot|Tiedot|Syntymäaika|Kansalaisuus|Puhelin|Sähköposti|Osoite|nykyhetki|kuullun ymmärtäminen|luetun ymmärtäminen|suullinen tuottaminen|suullinen vuorovaikutus|kirjoittaminen|puhuminen|Äidinkieli|ymmärtäminen
fr|Franceză|Expérience professionnelle|Éducation et formation|Langues|Permis de conduire|langue maternelle|Contact|Informations|Date de naissance|Nationalité|Téléphone|E-mail|Adresse|aujourd’hui|écoute|lecture|expression orale|conversation|écriture|oral|Langue maternelle|compréhension
de|Germană|Berufserfahrung|Ausbildung und Weiterbildung|Sprachen|Führerschein|Muttersprache|Kontakt|Angaben|Geburtsdatum|Staatsangehörigkeit|Telefon|E-Mail|Adresse|heute|Hören|Lesen|zusammenhängendes Sprechen|an Gesprächen teilnehmen|Schreiben|Sprechen|Muttersprache|Verstehen
el|Greacă|Επαγγελματική εμπειρία|Εκπαίδευση και κατάρτιση|Γλώσσες|Άδεια οδήγησης|μητρική γλώσσα|Επικοινωνία|Στοιχεία|Ημερομηνία γέννησης|Ιθαγένεια|Τηλέφωνο|Email|Διεύθυνση|σήμερα|ακρόαση|ανάγνωση|προφορική έκφραση|συνομιλία|γραφή|ομιλία|Μητρική γλώσσα|κατανόηση
it|Italiană|Esperienza lavorativa|Istruzione e formazione|Lingue|Patente di guida|madrelingua|Contatti|Dati|Data di nascita|Nazionalità|Telefono|E-mail|Indirizzo|presente|ascolto|lettura|produzione orale|interazione orale|scrittura|parlato|Lingua madre|comprensione
lv|Letonă|Darba pieredze|Izglītība un mācības|Valodas|Vadītāja apliecība|dzimtā valoda|Kontaktinformācija|Dati|Dzimšanas datums|Valstspiederība|Tālrunis|E-pasts|Adrese|pašlaik|klausīšanās|lasīšana|runāšana|sarunas|rakstīšana|runātprasme|Dzimtā valoda|sapratne
lt|Lituaniană|Darbo patirtis|Išsilavinimas ir mokymai|Kalbos|Vairuotojo pažymėjimas|gimtoji kalba|Kontaktai|Duomenys|Gimimo data|Pilietybė|Telefonas|El. paštas|Adresas|dabar|klausymas|skaitymas|informacijos pateikimas žodžiu|bendravimas žodžiu|rašymas|kalbėjimas|Gimtoji kalba|supratimas
mk|Macedoneană|Работно искуство|Образование и обука|Јазици|Возачка дозвола|мајчин јазик|Контакт|Податоци|Датум на раѓање|Државјанство|Телефон|Е-пошта|Адреса|до денес|слушање|читање|усно изразување|разговор|пишување|говорење|Мајчин јазик|разбирање
hu|Maghiară|Szakmai tapasztalat|Tanulmányok és képzések|Nyelvtudás|Vezetői engedély|anyanyelv|Elérhetőség|Adatok|Születési idő|Állampolgárság|Telefon|E-mail|Cím|jelenleg|hallás utáni értés|olvasás|összefüggő beszéd|társalgás|írás|beszéd|Anyanyelv|szövegértés
no|Norvegiană|Arbeidserfaring|Utdanning og kurs|Språk|Førerkort|morsmål|Kontakt|Opplysninger|Fødselsdato|Nasjonalitet|Telefon|E-post|Adresse|nå|lytting|lesing|muntlig produksjon|samtale|skriving|muntlig|Morsmål|forståelse
nl|Olandeză|Werkervaring|Onderwijs en opleiding|Talen|Rijbewijs|moedertaal|Contact|Gegevens|Geboortedatum|Nationaliteit|Telefoon|E-mail|Adres|heden|luisteren|lezen|spreken|gesprekken voeren|schrijven|spreekvaardigheid|Moedertaal|begrijpen
pl|Polonă|Doświadczenie zawodowe|Wykształcenie i szkolenia|Języki|Prawo jazdy|język ojczysty|Kontakt|Dane|Data urodzenia|Obywatelstwo|Telefon|E-mail|Adres|obecnie|słuchanie|czytanie|mówienie|rozmowa|pisanie|mowa|Język ojczysty|rozumienie
pt|Portugheză|Experiência profissional|Educação e formação|Línguas|Carta de condução|língua materna|Contacto|Dados|Data de nascimento|Nacionalidade|Telefone|E-mail|Morada|presente|compreensão oral|leitura|produção oral|interação oral|escrita|fala|Língua materna|compreensão
ru|Rusă|Опыт работы|Образование и обучение|Языки|Водительские права|родной язык|Контакты|Данные|Дата рождения|Гражданство|Телефон|Эл. почта|Адрес|настоящее время|аудирование|чтение|монологическая речь|диалог|письмо|устная речь|Родной язык|понимание
sr|Sârbă|Radno iskustvo|Obrazovanje i obuka|Jezici|Vozačka dozvola|maternji jezik|Kontakt|Podaci|Datum rođenja|Državljanstvo|Telefon|E-pošta|Adresa|danas|slušanje|čitanje|govorna produkcija|govorna interakcija|pisanje|govor|Maternji jezik|razumevanje
sk|Slovacă|Pracovné skúsenosti|Vzdelanie a odborná príprava|Jazyky|Vodičský preukaz|materinský jazyk|Kontakt|Údaje|Dátum narodenia|Štátna príslušnosť|Telefón|E-mail|Adresa|súčasnosť|počúvanie|čítanie|samostatný ústny prejav|ústna interakcia|písanie|hovorenie|Materinský jazyk|porozumenie
sl|Slovenă|Delovne izkušnje|Izobraževanje in usposabljanje|Jeziki|Vozniško dovoljenje|materni jezik|Kontakt|Podatki|Datum rojstva|Državljanstvo|Telefon|E-pošta|Naslov|danes|slušanje|branje|govorno sporočanje|govorno sporazumevanje|pisanje|govor|Materni jezik|razumevanje
es|Spaniolă|Experiencia laboral|Educación y formación|Idiomas|Permiso de conducir|lengua materna|Contacto|Datos|Fecha de nacimiento|Nacionalidad|Teléfono|Correo electrónico|Dirección|actualidad|comprensión auditiva|comprensión lectora|expresión oral|interacción oral|expresión escrita|habla|Lengua materna|comprensión
sv|Suedeză|Arbetslivserfarenhet|Utbildning|Språk|Körkort|modersmål|Kontakt|Uppgifter|Födelsedatum|Nationalitet|Telefon|E-post|Adress|nu|lyssna|läsa|muntlig produktion|samtal|skriva|tala|Modersmål|förståelse
tr|Turcă|İş deneyimi|Eğitim ve öğretim|Diller|Sürücü belgesi|ana dil|İletişim|Bilgiler|Doğum tarihi|Uyruk|Telefon|E-posta|Adres|devam ediyor|dinleme|okuma|sözlü anlatım|karşılıklı konuşma|yazma|konuşma|Ana dil|anlama
uk|Ucraineană|Досвід роботи|Освіта та навчання|Мови|Посвідчення водія|рідна мова|Контакти|Дані|Дата народження|Громадянство|Телефон|Ел. пошта|Адреса|дотепер|слухання|читання|усне мовлення|діалог|письмо|мовлення|Рідна мова|розуміння
vi|Vietnameză|Kinh nghiệm làm việc|Học vấn và đào tạo|Ngôn ngữ|Giấy phép lái xe|tiếng mẹ đẻ|Liên hệ|Thông tin|Ngày sinh|Quốc tịch|Điện thoại|Email|Địa chỉ|hiện tại|nghe|đọc|trình bày|hội thoại|viết|nói|Tiếng mẹ đẻ|hiểu`;

export const TARGETS = Object.fromEntries(TABLE.trim().split("\n").map((row) => {
  const [code, name, ...labels] = row.split("|");
  return [code, { code, name, labels: Object.fromEntries(KEYS.map((k, i) => [k, labels[i]])) }];
}));
export const DEFAULT_LANG = "en";
export const langOf = (cv) => (Object.hasOwn(TARGETS, cv?.lang ?? "") ? cv.lang : DEFAULT_LANG);
export const labelsOf = (cv) => TARGETS[langOf(cv)].labels;
export const inLang = (lang) => "în " + TARGETS[lang].name.toLowerCase();       // „în engleză”

const LOCALE = { sr: "sr-Latn", no: "nb" }, locale = (lang) => LOCALE[lang] || lang;
export const upper = (s, lang) => String(s).toLocaleUpperCase(locale(lang));
export const capital = (s, lang) => upper(s.slice(0, 1), lang) + s.slice(1);

// Numele unei limbi străine, scris în limba CV-ului: „Engleză” → „Englisch”.
const ISO = { ...Object.fromEntries(Object.values(TARGETS).map((t) => [t.name, t.code])), "Arabă": "ar", "Chineză": "zh", "Coreeană": "ko", "Ebraică": "he",
  "Hindi": "hi", "Irlandeză": "ga", "Japoneză": "ja", "Persană": "fa", "Urdu": "ur", "Romani": "rom" };
export function languageName(name, lang) {
  if (lang === "ro" || !Object.hasOwn(LANGS, name)) return name;
  if (lang !== "en") try {
    const s = new Intl.DisplayNames([locale(lang)], { type: "language", fallback: "none" }).of(ISO[name] === "no" ? "nb" : ISO[name]);
    if (s && ISO[name] !== "no") return capital(s, lang);
    if (s) return capital(new Intl.DisplayNames([locale(lang)], { type: "language" }).of("no"), lang);
  } catch { /* telefonul nu știe numele: rămâne cel englezesc */ }
  return LANGS[name];
}

const EN_MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const NUMERIC = ["bg", "lt", "vi"];                                             // aici luna se scrie cu cifre
export function monthYear(m, y, lang) {
  if (!y) return "";
  if (!m) return String(y);
  if (lang === "en") return `${EN_MONTHS[m]} ${y}`;
  if (NUMERIC.includes(lang)) return `${String(m).padStart(2, "0")}/${y}`;
  const name = new Intl.DateTimeFormat(locale(lang), { month: "short" }).format(new Date(2020, m - 1, 5));
  return lang === "hu" ? `${y}. ${name}` : `${name} ${y}`;
}

/* `en` ține traducerea în limba aleasă acum (numele a rămas de când era doar engleza).
   Traducerile în celelalte limbi stau în `tr`, ca să nu se facă de două ori. */
function swap(o, from, to) {
  const tr = { ...o.tr };
  if (o.en) tr[from] = { en: o.en, sig: o.sig, tkey: o.tkey };
  const now = tr[to]; delete tr[to];
  const out = { ...o, tr, en: now?.en ?? null };
  for (const k of ["sig", "tkey"]) if (now?.[k] !== undefined) out[k] = now[k]; else delete out[k];
  return out;
}
export function withLang(cv, lang) {
  const from = langOf(cv);
  if (from === lang) return { ...cv, lang };
  const each = (e) => swap(e, from, lang);
  return { ...cv, lang, work: cv.work.map(each), education: cv.education.map(each), personal: each(cv.personal) };
}
