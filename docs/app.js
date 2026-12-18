// Інструмент перевірки брендів еталонних аптек. Завантажується після розблокування (docs/unlock.js): CONF уже є.
// check:start — уся логіка перевірки; без DOM, перевіряється tests/check.test.mjs
const FIELDS = {
  srcId:     ["ID аптеки источника", "ID аптеки джерела", "ID аптеки в источнике", "ID"],
  source:    ["Источник", "Джерело"],
  corp:      [`Партнер ${CONF.main.short}`, `Партнер ${CONF.main.short} (Корпорація)`, "Корпорация", "Корпорація", "Партнер"],
  corpId:    [`ID партнера ${CONF.main.short}`, `ID партнера ${CONF.main.short} (ID корпорації)`, "ID корпорации в базе источника", "ID корпорації в базі джерела", "ID корпорации", "ID корпорації", "ID партнера"],
  extId:     [`ID аптеки ${CONF.main.short}`, `ID аптеки ${CONF.main.short} (ID аптеки в базі джерела)`, "ID аптеки в базе источника", "ID в базе источника", "ID аптеки в базі джерела", "Код аптеки", "Внешний ID"],
  code1c:    ["Код аптеки партнера", "Код аптеки партнера (Код 1С)", "Код 1С", "Код 1C"],
  name:      ["Название из источника (Бренд)", "Назва з джерела (Бренд)", "Название из источника", "Назва з джерела", "Название", "Назва"],
  etalonId:  ["ID эталонной аптеки", "ID еталонної аптеки", "ID эталона"],
  etalonBrand:["Бренд эталонной аптеки", "Бренд еталонної аптеки", "Бренд эталона"],
  active:    ["Активна", "Активная", "Активность", "Активність", "Статус активности", "Статус"],
  address:   ["Адрес из источника", "Адреса з джерела", "Адрес", "Адреса"],
  // готова зведена таблиця: бренди інших джерел уже в колонках
  ...Object.fromEntries(CONF.sources.map(s => ["b_" + s.role, ["Бренд " + s.title, ...(s.cols || [])]])),
};
const FIELD_LABELS = {srcId:"ID аптеки джерела", source:"Джерело", corp:"Партнер (Корпорація)", corpId:"ID партнера", extId:"ID аптеки в базі джерела",
  code1c:"Код 1С", name:"Назва з джерела", etalonId:"ID еталонної аптеки", etalonBrand:"Бренд еталонної аптеки", active:"Активна", address:"Адреса", ...Object.fromEntries(CONF.sources.map(s => ["b_" + s.role, "Бренд " + s.title]))};
const REQUIRED = ["source", "name"];
const ET_FIELDS = {etalonId: ["ID эталонной аптеки", "ID еталонної аптеки", "ID"], brand: ["Бренд"], links: ["Аптеки источников", "Аптеки джерел"]};

// Назви джерел, їхні значення в адмінці й адреса адмінки — у CONF (зашифрований docs/config.enc.js, див. README).
// main — основне джерело, аптеки якого перевіряємо; sources — інші джерела, що підтверджують бренд.
const MAIN = CONF.main, SRC = CONF.sources;
const ROLES = ["main", ...SRC.map(s => s.role)];
const ROLE_LABELS = {main: MAIN.title, ...Object.fromEntries(SRC.map(s => [s.role, s.title])), "": "не використовувати"};
const ROLE_GUESS = [["main", new RegExp(MAIN.guess, "i")], ...SRC.map(s => [s.role, new RegExp(s.guess, "i")])];
const IGNORE_RE = CONF.ignore ? new RegExp(CONF.ignore, "i") : null;
// Бренд для назв джерела без бренду («Аптека №8642»). За замовчуванням порожньо: у мережах є аптеки інших брендів
// («Не брендовані аптеки»), тому номер аптеки не підтверджує бренд мережі.
const CHAIN_BRANDS = Object.fromEntries(SRC.map(s => [s.role, s.chainBrand || ""]));

const normHead = s => String(s ?? "").toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-яіїєґ0-9]+/g, " ").trim();
function detectColumns(headers, fields) {
  const h = headers.map(normHead), out = {};
  for (const [k, names] of Object.entries(fields)) {
    let idx = -1;
    for (const n of names) { idx = h.indexOf(normHead(n)); if (idx >= 0) break; }
    out[k] = idx;
  }
  return out;
}
function guessRole(source) {
  if (IGNORE_RE && IGNORE_RE.test(source)) return "";   // дубль джерела з парсера: не змішувати
  for (const [r, re] of ROLE_GUESS) if (re.test(source)) return r;
  return "";
}
function isActive(v) {
  if (v === true || v === 1) return true;
  const s = String(v ?? "").trim().toLowerCase();
  return ["true", "1", "да", "так", "yes", "активна", "активная", "активний", "active", "+"].includes(s);
}
const str = v => { const s = (v === null || v === undefined) ? "" : String(v).trim(); return /^#?(N\/A|Н\/Д|NA|REF!|VALUE!)$/i.test(s) ? "" : s; };
const idStr = v => { const s = str(v); return /^\d+\.0+$/.test(s) ? s.replace(/\.0+$/, "") : s; };

// Нормалізація бренду: регістр, латиниця-двійники в кириличних словах, ru/uk варіанти букв, лапки, «№ 12», загальні слова.
const LAT = {A:"А",B:"В",C:"С",E:"Е",H:"Н",I:"І",K:"К",M:"М",O:"О",P:"Р",T:"Т",X:"Х",Y:"У"};
// решта латиниці — транслітом, щоб «K.M» = «К.М.», «Лист@к» = «ЛИСТК»
const TR = {A:"А",B:"Б",C:"С",D:"Д",E:"Е",F:"Ф",G:"Г",H:"Х",I:"И",J:"Ж",K:"К",L:"Л",M:"М",N:"Н",O:"О",P:"П",Q:"К",R:"Р",S:"С",T:"Т",U:"У",V:"В",W:"В",X:"КС",Y:"И",Z:"З"};
const STOP = new Set(["АПТЕКА","АПТЕКИ","АПТЕЧНИИ","АПТЕЧНАЯ","АПТЕЧНА","ПУНКТ","КИОСК","МЕРЕЖА","МЕРЕЖИ","СЕТЬ","СЕТИ","ТОВ","ООО","ФОП","ПП","ЧП","ТМ",
  "ПАТ","ПАО","АТ","ПРАТ","КП","КНП","МАГАЗИН","АП","ФИЛИЯ","ФИЛИАЛ","ОТДЕЛЕНИЕ","ВИДДИЛЕННЯ","СТРУКТУРНИИ","ПИДРОЗДИЛ",
  "АПТЕЧНЫЙ","АПТЕЧНИЙ","АПТЕЧНОЙ","МЕРЕЖА","СЕТЬ","АПТЕК"].map(w => fold(w)));
function fold(s) {
  let t = str(s).toUpperCase();
  t = t.replace(/[A-ZА-ЯЁЇІЄҐ]+/g, w => (/[А-ЯЁЇІЄҐ]/.test(w) && /[A-Z]/.test(w)) ? w.replace(/[A-Z]/g, c => LAT[c] || c) : w);
  t = t.replace(/(№|#|(?<![A-ZА-Я0-9])(N|НОМЕР))\s*\d+[А-ЯA-Z]?/g, " ");
  t = t.replace(/[A-Z]/g, c => TR[c]);
  t = t.replace(/[ЁЄЭ]/g, "Е").replace(/[ІЇЫЙ]/g, "И").replace(/Ґ/g, "Г").replace(/[ЬЪ'’ʼ`"«»„“”]/g, "");
  t = t.replace(/НЕ\s*БРЕНД[А-Я]*(\s+АПТЕК[А-Я]*)?/g, " ");   // «Не брендовані аптеки» — заглушка, не бренд
  return t.replace(/[^А-Я0-9]+/g, " ").trim();
}
// Українські слова брендів → російські (еталон переважно російською); решту різниці ловить схожість
const UK_RU = Object.fromEntries([["ЖИТТЯ","ЖИЗНИ"],["ПЕРША","ПЕРВАЯ"],["ПЕРШИЙ","ПЕРВЫЙ"],["МІСЬКА","ГОРОДСКАЯ"],["МІСЬКИЙ","ГОРОДСКОЙ"],
  ["МІСТА","ГОРОДА"],["ЦІН","ЦЕН"],["ЦІНИ","ЦЕНЫ"],["ДОВІРИ","ДОВЕРИЯ"],["ДОВІРА","ДОВЕРИЕ"],["НОВА","НОВАЯ"],["ДИТЯЧА","ДЕТСКАЯ"],
  ["ЛІКАРНІ","БОЛЬНИЦЫ"],["ТВОГО","ТВОЕГО"],["ЗДОРОВІ","ЗДОРОВЫ"],["СОЦІАЛЬНИХ","СОЦИАЛЬНЫХ"],["НАРОДНА","НАРОДНАЯ"],["ЕКОНОМНА","ЭКОНОМНАЯ"]]
  .map(([u, r]) => [fold(u), fold(r)]));
function core(s) { return fold(s).split(" ").filter(w => w && !STOP.has(w)).map(w => UK_RU[w] || w).join(" "); }
function initials(s) { return fold(s).split(" ").filter(Boolean).map(w => w[0]).join(""); }
function lev(a, b) {
  if (a === b) return 0;
  let prev = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
const ratio = (a, b) => 1 - lev(a, b) / Math.max(a.length, b.length, 1);
const pairKey = (a, b) => core(a) + "|" + core(b);
// same — однакові після нормалізації; similar — схожі (ru/uk, скорочення, бренд всередині назви); generic — одна з назв без бренду; diff — різні.
function brandMatch(a, b, pairs) {
  const ca = core(a), cb = core(b);
  if (ca === cb) return "same";
  if (pairs && (pairs[ca + "|" + cb] || pairs[cb + "|" + ca])) return "similar";
  if (!ca || !cb) return "generic";
  const na0 = ca.replace(/ /g, ""), nb0 = cb.replace(/ /g, ""), cut = x => /(\.{2,}|…)(\s*(№|#)\s*\d+\S*)?\s*$/.test(str(x));
  if ((cut(a) && na0.length >= 4 && nb0.startsWith(na0)) || (cut(b) && nb0.length >= 4 && na0.startsWith(nb0))) return "similar";  // «Аптека зелених ц...»
  const pad = s => " " + s + " ";
  if (pad(ca).includes(pad(cb)) || pad(cb).includes(pad(ca))) return "similar";
  if ((na0.length >= 3 && /\d/.test(na0) && nb0.includes(na0)) || (nb0.length >= 3 && /\d/.test(nb0) && na0.includes(nb0))) return "similar";  // «365» у «…АПТЕКА 3-6-5»
  const na = ca.replace(/ /g, ""), nb = cb.replace(/ /g, "");
  if (na === nb || ratio(na, nb) >= 0.85) return "similar";
  const ia = initials(a), ib = initials(b);
  if ((ia.length >= 3 && ia === nb) || (ib.length >= 3 && ib === na)) return "similar";
  const ta = ca.split(" "), tb = cb.split(" ");
  if (ta.length === tb.length && ta.every((w, i) => w === tb[i] || (Math.min(w.length, tb[i].length) >= 4 && ratio(w, tb[i]) >= 0.7))) return "similar";
  return "diff";
}
const ok = m => m === "same" || m === "similar";

// Рядки файлів → зведена таблиця по активних аптеках основного джерела
function buildIndex(files, roleOf, chainBrands, etalon) {
  const others = new Map();   // etalonId → {role: [{name, brand}]}
  const mains = [], warn = {inactive: 0, noEtalon: 0, noActiveCol: false, linkedByEtalonFile: 0, noEtalonRows: []};
  const link = etalon?.links || new Map();
  for (const f of files) {
    const c = f.map, col = k => c[k] >= 0;
    if (!col("active")) warn.noActiveCol = true;
    for (const r of f.rows) {
      const g = k => col(k) ? r[c[k]] : "";
      const source = str(g("source")), role = source ? roleOf[source] || "" : f.role || "";   // f.role — картка джерела, якщо колонки «Источник» немає
      if (!role) continue;
      const srcId = idStr(g("srcId")), extId = idStr(g("extId"));
      let etalonId = idStr(g("etalonId"));
      if (!etalonId) etalonId = link.get(source + ":" + srcId) || link.get(source + ":" + extId) || "";
      if (etalonId && !idStr(g("etalonId"))) warn.linkedByEtalonFile++;
      const name = str(g("name"));
      if (role === "main") {
        if (col("active") && !isActive(g("active"))) { warn.inactive++; continue; }
        if (!etalonId) { warn.noEtalon++; warn.noEtalonRows.push({srcId: srcId || extId, corp: str(g("corp")), corpId: idStr(g("corpId")), extId, code1c: str(g("code1c")), name}); continue; }
        mains.push({srcId: srcId || extId, source, corp: str(g("corp")), corpId: idStr(g("corpId")), extId, code1c: str(g("code1c")),
          name, etalonId, etalonBrand: str(g("etalonBrand")), address: str(g("address")), given: {}});
        for (const role of ROLES.slice(1)) {          // готова зведена таблиця
          const v = str(g("b_" + role));
          if (v) mains.at(-1).given[role] = [{name: v, brand: core(v) || !chainBrands[role] ? v : chainBrands[role], source: ROLE_LABELS[role]}];
        }
      } else if (etalonId) {
        const brand = core(name) || !chainBrands[role] ? name : chainBrands[role];
        if (!others.has(etalonId)) others.set(etalonId, {});
        const o = others.get(etalonId); (o[role] ||= []);
        if (!o[role].some(x => x.name === name && x.brand === brand)) o[role].push({name, brand, source});
      }
    }
  }
  for (const r of mains) {
    if (!r.etalonBrand && etalon?.brands.has(r.etalonId)) r.etalonBrand = etalon.brands.get(r.etalonId);
    r.others = {...(others.get(r.etalonId) || {}), ...r.given}; delete r.given;
  }
  return {rows: mains, warn};
}
// known — бренди еталону за частотою: правильний бренд пропонуємо з довідника, а не з обрізаної назви джерела
function knownBrands(rows, etalon) {
  const n = new Map();
  for (const b of etalon ? etalon.brands.values() : []) if (core(b)) n.set(b, (n.get(b) || 0) + 1);
  for (const r of rows) if (core(r.etalonBrand)) n.set(r.etalonBrand, (n.get(r.etalonBrand) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
}
function classify(r, pairs, known = []) {
  const E = r.etalonBrand, L = r.name, ev = [];
  for (const role of ROLES.slice(1)) for (const o of r.others[role] || []) ev.push({role, brand: o.brand, e: brandMatch(o.brand, E, pairs), l: brandMatch(o.brand, L, pairs)});
  const spec = ev.filter(x => core(x.brand));
  const forE = spec.filter(x => ok(x.e)), forL = spec.filter(x => ok(x.l));
  const names = xs => [...new Set(xs.map(x => ROLE_LABELS[x.role] + " «" + x.brand + "»"))].join(", ");
  const disagree = E ? spec.filter(x => !ok(x.e)) : [];
  const out = (status, reason, proposed = "") => ({status, reason, proposed, match: brandMatch(L, E, pairs),
    disagree: disagree.length ? "Інший бренд у: " + names(disagree) : ""});
  const propose = (cands = [L, ...forL.map(x => x.brand)]) => {
    for (const lvl of ["same", "similar"]) for (const c of cands) { const k = known.find(b => b !== E && brandMatch(c, b, pairs) === lvl); if (k) return k; }
    const c = cands.find(x => core(x) && !/(\.{2,}|…)/.test(x)) || cands[0];
    return c.toUpperCase().replace(/\s*(№|#)\s*\d+\S*/g, "").trim();
  };
  if (!E) return spec.length ? out("etalon", "Порожній бренд еталону; бренд є в " + names(spec), propose(spec.map(x => x.brand))) : out("manual", "Порожній бренд еталону");
  const m = brandMatch(L, E, pairs);
  if (ok(m)) return out("ok", m === "same" ? "Збігається" : "Збігається (з поправкою на мову/написання)");
  if (m === "generic" && !core(L)) {
    return forE.length ? out("partner", `У ${MAIN.short} назва без бренду; бренд еталону підтверджують ` + names(forE))
                       : out("manual", spec.length ? `У ${MAIN.short} назва без бренду; інші джерела дають інший бренд: ` + names(spec) : `У ${MAIN.short} назва без бренду, інших джерел для підтвердження немає`);
  }
  if (m === "generic" && !core(E)) {
    return forL.length && !spec.some(x => !ok(x.l)) ? out("etalon", `В еталоні загальний бренд; бренд ${MAIN.short} підтверджують ` + names(forL), propose())
                       : out("manual", "В еталоні загальний бренд «" + E + `», у ${MAIN.short} — «` + L + "»");
  }
  if (forE.length && !forL.length) return out("partner", "Бренд еталону підтверджують " + names(forE));
  if (forL.length && !forE.length) return out("etalon", `Бренд ${MAIN.short} підтверджують ` + names(forL), propose());
  if (!spec.length) return out("manual", "Бренди різні, інших джерел немає");
  if (!forE.length && !forL.length) return out("manual", "Бренди різні, інші джерела дають третій бренд: " + names(spec));
  return out("manual", "Джерела розходяться: за еталон — " + (names(forE) || "ніхто") + `; за ${MAIN.short} — ` + (names(forL) || "ніхто"));
}
// check:end
const $ = id => document.getElementById(id);
const STATUS = {partner: `Помилка ${MAIN.short}`, etalon: "Помилка в еталоні", ok: "Не помилка", manual: "Ручна перевірка"};
const ACTS = [["partner", `Помилка ${MAIN.short}`, "партнер уточнить бренд", "1"], ["etalon", "Помилка в еталоні", "виправити бренд еталону", "2"],
  ["ok", "Не помилка", "це один бренд", "3"], ["manual", "Відкласти", "з'ясувати пізніше", "4"]];
const ORDER = {partner: 0, etalon: 1, manual: 2, ok: 3};
const OTHER = SRC.map(s => s.role);
const LS = CONF.storage + ":v1";   // рішення перевіряльника
// Картки джерел: що вивантажувати й які колонки потрібні
const NEED_OTHER = ["srcId", "active", "source", "name", "etalonId", "etalonBrand"];
const SLOTS = [
  {role: "main", title: MAIN.title, admin: MAIN.admin, status: "тільки активні", req: true,
    need: ["srcId", "extId", "active", "source", "name", "code1c", "corp", "corpId", "etalonId", "etalonBrand"]},
  ...SRC.map(s => ({role: s.role, title: s.title, admin: s.admin, status: "усі, разом із закритими", need: NEED_OTHER})),
];
const ADMIN_COLS = [["srcId", "ID аптеки источника"], ["extId", "ID аптеки в базе источника"], ["active", "Статус"], ["source", "Источник"],
  ["name", "Название из источника (Бренд)"], ["code1c", "Код 1С"], ["corp", "Корпорация"], ["corpId", "ID корпорации в базе источника"],
  ["etalonId", "ID эталонной аптеки"], ["etalonBrand", "Бренд эталонной аптеки"]];
const OPTIONAL = new Set(["active", "srcId", "etalonBrand"]);   // без них можна, але з попередженням
let slots = {}, data = null, groups = [], byKey = new Map(), cur = null, sec = "build", tab = "review";
let qf = {st: "all", partner: "", q: "", todo: false}, af = {st: "all", q: "", partner: "", shown: 200}, hideFixed = false;
let store = Object.assign({rows: {}, pairs: {}, fixed: {}}, JSON.parse(localStorage.getItem(LS) || "{}"));
for (const v of Object.values(store.rows)) if (CONF.legacyStatus && v.status === CONF.legacyStatus) v.status = "partner";
const save = () => localStorage.setItem(LS, JSON.stringify(store));
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
const tick = () => new Promise(r => setTimeout(r, 0));
const today = () => new Date().toISOString().slice(0, 10);
const setStatus = (t, err) => { $("status").textContent = t; $("status").style.color = err ? "#b42318" : ""; };
let toastT; function toast(t) { $("toast").textContent = t; $("toast").hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $("toast").hidden = true, 3800); }
// Посилання на еталонну аптеку в адмінці
const ETALON_URL = id => CONF.etalonUrl + encodeURIComponent(id);
const elink = (id, text) => id ? `<a class="elink" href="${ETALON_URL(id)}" target="_blank" rel="noopener" title="Відкрити еталонну аптеку ${esc(id)} в адмінці">${text ?? esc(id) + " ↗"}</a>` : "";
const fmtDate = t => t ? new Date(t).toLocaleString("uk-UA", {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"}) : "";

// --- збереження таблиці між відкриттями (IndexedDB) ---
function idb(mode, fn) {
  return new Promise((ok, fail) => {
    const q = indexedDB.open(CONF.storage + ":data", 1);
    q.onupgradeneeded = () => q.result.createObjectStore("kv");
    q.onerror = () => fail(q.error);
    q.onsuccess = () => { const tx = q.result.transaction("kv", mode), r = fn(tx.objectStore("kv")); tx.oncomplete = () => ok(r?.result); tx.onerror = () => fail(tx.error); };
  });
}
const saveData = () => idb("readwrite", s => s.put({fileName: data.fileName, rows: data.rows, warn: data.warn, known: data.known, mode: data.mode, files: data.files, at: data.at}, "data")).catch(() => {});

// --- читання файлів ---
async function readSheet(file) {
  const wb = XLSX.read(await file.arrayBuffer(), {type: "array", dense: true, cellDates: false});
  const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {header: 1, raw: true, defval: null, blankrows: false});
  const f = {name: file.name, headers: (aoa[0] || []).map(str), rows: aoa.slice(1)};
  f.map = detectColumns(f.headers, FIELDS);
  return f;
}
const srcValues = f => { const c = {}; if (f.map.source >= 0) for (const r of f.rows) { const s = str(r[f.map.source]); c[s] = (c[s] || 0) + 1; } return c; };
function bindDrop(el, onFiles) {
  el.addEventListener("dragover", e => { e.preventDefault(); el.classList.add("over"); });
  el.addEventListener("dragleave", () => el.classList.remove("over"));
  el.addEventListener("drop", e => { e.preventDefault(); el.classList.remove("over"); onFiles([...e.dataTransfer.files]); });
}

// --- розділ 1: формування таблиці ---
$("colsTable").innerHTML = ADMIN_COLS.map(([k, n]) => `<tr><td><code>${esc(n)}</code></td><td class="y">✓</td><td class="${SLOTS[1].need.includes(k) ? "y" : "n"}">${SLOTS[1].need.includes(k) ? "✓" : "—"}</td></tr>`).join("");
function slotCheck(s) {
  const f = slots[s.role]; if (!f) return {state: s.req ? "" : "", msgs: []};
  const msgs = [], miss = s.need.filter(k => f.map[k] < 0);
  for (const k of miss) msgs.push([OPTIONAL.has(k) ? "w" : "e", k]);
  const vals = Object.entries(srcValues(f)).sort((a, b) => b[1] - a[1]).map(x => x[0]).filter(Boolean), main = vals[0];
  const roleIn = v => guessRole(v) || (v === main ? s.role : "");
  if (main && guessRole(main) && guessRole(main) !== s.role) msgs.push(["w", null, `Схоже, це файл джерела «${main}», а не ${s.title}`]);
  const also = vals.filter(v => v !== main && roleIn(v) && roleIn(v) !== s.role), skip = vals.filter(v => !roleIn(v));
  if (also.length) msgs.push(["i", null, `Також містить: ${also.join(", ")} — буде враховано за колонкою «Источник»`]);
  if (skip.length) msgs.push(["i", null, `Рядки джерел ${skip.slice(0, 3).join(", ")} буде пропущено`]);
  if (f.map.active >= 0) {
    const act = f.rows.filter(r => isActive(r[f.map.active])).length;
    if (s.role === "main" && act < f.rows.length) msgs.push(["i", null, `${f.rows.length - act} неактивних аптек буде пропущено`]);
    if (s.role !== "main" && act === f.rows.length) msgs.push(["w", null, "Лише активні аптеки — вивантажте й закриті, вони теж показують бренд"]);
  }
  if (f.map.etalonId >= 0) { const no = f.rows.filter(r => !idStr(r[f.map.etalonId])).length; if (no) msgs.push(["i", null, `${no} рядків без ID еталону`]); }
  const state = msgs.some(m => m[0] === "e") ? "bad" : msgs.some(m => m[0] === "w") ? "warn" : "ok";
  return {state, msgs};
}
function renderSlots() {
  $("slots").innerHTML = SLOTS.map(s => {
    const f = slots[s.role], {state, msgs} = slotCheck(s);
    const colSel = k => `<select data-col="${k}" data-slot="${s.role}"><option value="-1">обрати колонку…</option>${f.headers.map((h, i) => `<option value="${i}">${esc(h)}</option>`).join("")}</select>`;
    const items = f ? (msgs.length ? msgs : [["k", null, `Усі ${s.need.length} колонок знайдено`]]).map(([t, k, txt]) =>
      `<li class="${t}">${t === "e" ? "✗" : t === "w" ? "⚠︎" : t === "k" ? "✓" : "ℹ︎"} ${k ? `Немає колонки «${esc(ADMIN_COLS.find(c => c[0] === k)[1])}»${colSel(k)}` : esc(txt)}</li>`).join("") : "";
    return `<div class="slot ${state}" data-role="${s.role}">
      <div class="sh"><b>${s.title}</b><span class="tag${s.req ? "" : " opt"}">${s.req ? "обов'язково" : "бажано"}</span><span class="st">${f ? {ok: "✅", warn: "⚠️", bad: "❌"}[state] : ""}</span></div>
      <div class="sf"><span>Источник: <b>${esc(s.admin)}</b></span><span>Статус: <b>${s.status}</b></span></div>
      <label class="sdrop${f ? " has" : ""}" data-drop="${s.role}">${f ? `📄 <span class="fn">${esc(f.name)} <small>· ${f.rows.length} рядків</small></span><button data-clear="${s.role}" title="Прибрати">×</button>`
        : `<span class="fn">Перетягніть файл або натисніть</span>`}<input type="file" accept=".xlsx,.xls,.csv" hidden data-file="${s.role}"></label>
      ${items ? `<ul>${items}</ul>` : ""}</div>`;
  }).join("");
  for (const el of $("slots").querySelectorAll("[data-drop]")) bindDrop(el, fs => putFiles(fs, el.dataset.drop));
  const bad = SLOTS.filter(s => slots[s.role] && slotCheck(s).state === "bad"), missing = SLOTS.filter(s => !slots[s.role]);
  const ready = slots.main && !bad.length;
  $("bForm").disabled = !ready;
  $("formTxt").className = "txt" + (ready ? "" : " err");
  $("formTxt").innerHTML = !slots.main ? `<b>Завантажте щонайменше файл ${MAIN.title}.</b> Інші джерела дають бренди для порівняння.`
    : bad.length ? `<b>Виправте картки: ${bad.map(s => s.title).join(", ")}</b> — оберіть відсутні колонки або завантажте інший файл.`
    : `<b>Готово до формування.</b> ${SLOTS.filter(s => slots[s.role]).length} з ${SLOTS.length} файлів` + (missing.length ? ` · без ${missing.map(s => s.title).join(", ")} — бренди цих джерел будуть порожні` : "");
}
async function putFiles(files, role) {
  for (const file of files) {
    setStatus("Читаю " + file.name + "…"); await tick();
    let f; try { f = await readSheet(file); } catch (e) { setStatus("Не вдалося прочитати " + file.name + ": " + e.message, true); return; }
    let r = role;
    if (!r) { const vals = Object.entries(srcValues(f)).sort((a, b) => b[1] - a[1]); r = vals.length ? guessRole(vals[0][0]) : ""; }
    if (!r) { setStatus(`Не вдалося визначити джерело файлу «${file.name}» — перетягніть його у потрібну картку.`, true); continue; }
    slots[r] = f;
  }
  if (!$("status").style.color) setStatus("");
  renderSlots();
}
bindDrop($("dAll"), fs => putFiles(fs));
$("fAll").onchange = e => { putFiles([...e.target.files]); e.target.value = ""; };
$("slots").addEventListener("change", e => {
  const t = e.target;
  if (t.dataset.file) { putFiles([...t.files], t.dataset.file); t.value = ""; }
  if (t.dataset.col) { slots[t.dataset.slot].map[t.dataset.col] = +t.value; renderSlots(); }
});
$("slots").addEventListener("click", e => { const r = e.target.dataset.clear; if (r) { e.preventDefault(); delete slots[r]; renderSlots(); } });

function fileStats(f, role) {
  const by = {};
  for (const r of f.rows) { const s = f.map.source >= 0 ? str(r[f.map.source]) : ""; const b = by[s] ||= {n: 0, active: 0, linked: 0};
    b.n++; if (f.map.active < 0 || isActive(r[f.map.active])) b.active++; if (f.map.etalonId >= 0 && idStr(r[f.map.etalonId])) b.linked++; }
  return {name: f.name, sources: Object.entries(by).map(([s, b]) => ({source: s, role: guessRole(s) || role || "", ...b}))};
}
function useData(d) {
  data = d; data.known ||= knownBrands(data.rows, null); cur = null;
  const partners = [...new Set(data.rows.map(r => r.corp))].sort((a, b) => a.localeCompare(b, "uk"));
  $("qPartner").innerHTML = '<option value="">Усі партнери</option>' + partners.map(p => `<option>${esc(p)}</option>`).join("");
  qf.partner = ""; regroup();
}
$("bForm").onclick = async () => {
  setStatus("Формую таблицю…"); await tick();
  const files = SLOTS.filter(s => slots[s.role]).map(s => ({...slots[s.role], role: s.role})), roleOf = {};
  for (const f of files) { const vals = Object.entries(srcValues(f)).sort((a, b) => b[1] - a[1]);
    for (const [v] of vals) roleOf[v] ??= guessRole(v) || (v === vals[0][0] ? f.role : ""); }
  const d = buildIndex(files, roleOf, CHAIN_BRANDS, null);
  Object.assign(d, {mode: "raw", at: Date.now(), files: files.map(f => fileStats(f, f.role)),
    fileName: `Сформовано з ${files.length} вигрузок`});
  useData(d); await saveData(); setStatus("");
  renderBuildRes(); renderSide(); $("buildRes").scrollIntoView({behavior: "smooth", block: "start"});
};

const TZ_HEAD = ["ID аптеки джерела", "Джерело", `Партнер ${MAIN.short} (Корпорація)`, `ID партнера ${MAIN.short} (ID корпорації)`, `ID аптеки ${MAIN.short} (ID аптеки в базі джерела)`,
  "Код аптеки партнера (Код 1С)", "Назва з джерела (Бренд)", "ID еталонної аптеки", "Бренд еталонної аптеки", ...SRC.map(s => "Бренд " + s.title)];
const num = v => /^\d+$/.test(String(v)) ? +v : v;
const namesOf = (r, role) => [...new Set((r.others[role] || []).map(x => x.name))].join(" | ");
const tzRow = r => [num(r.srcId), MAIN.tz, r.corp, num(r.corpId), num(r.extId), num(r.code1c), r.name, num(r.etalonId), r.etalonBrand, ...OTHER.map(k => namesOf(r, k))];
function renderBuildRes() {
  const el = $("buildRes"); el.hidden = !data; if (!data) return;
  const R = data.rows, w = data.warn, n = R.length + (w.noEtalon || 0);
  const cov = OTHER.map(k => [k, R.filter(r => r.others[k]?.length).length]);
  const fsrc = (data.files || []).flatMap(f => f.sources.map(s => ({...s, file: f.name})));
  el.innerHTML = `<div class="reshead"><h2>${data.mode === "raw" ? "Таблицю сформовано" : "Завантажено готову таблицю"}</h2><span class="help">${esc(fmtDate(data.at))}</span><span class="sp"></span>
      <button class="btn ghost" id="bTz">⬇ Скачати зведену таблицю (.xlsx)</button><button class="btn" data-go="check">Перейти до перевірки →</button></div>
    <div class="flow">
      <div class="st"><b>${n}</b><small>активних аптек ${MAIN.short}</small></div><div class="arr">→</div>
      <div class="st"><b>${R.length}</b><small>зіставлені з еталоном — у таблиці</small></div><div class="arr">→</div>
      <div class="st"><b>${R.filter(r => OTHER.some(k => r.others[k]?.length)).length}</b><small>мають бренд хоча б в одному іншому джерелі</small></div>
      ${w.noEtalon ? `<div class="st" style="border-color:#f0d2a6"><b style="color:#b54708">${w.noEtalon}</b><small>без ID еталону — не перевіряються</small></div>` : ""}
    </div>
    <div class="cols2">
      <div class="panel"><h3>Бренди з інших джерел</h3><div class="cov">
        ${cov.map(([k, c]) => `<span>${ROLE_LABELS[k]}</span><div class="mini"><i class="st-ok" style="width:${R.length ? c / R.length * 100 : 0}%"></i></div><span class="help">${c} · ${R.length ? Math.round(c / R.length * 100) : 0}%</span>`).join("")}
      </div><p class="help" style="margin-top:10px">Скільки аптек ${MAIN.short} отримали бренд із джерела через «ID еталонної аптеки». Мережі покривають лише свої аптеки — низький відсоток для них нормальний.</p></div>
      <div class="panel"><h3>Використані файли</h3>${fsrc.length ? `<table class="t"><thead><tr><th>Файл</th><th>Джерело</th><th>Рядків</th><th>Активних</th><th>З ID еталону</th></tr></thead><tbody>
        ${fsrc.map(s => `<tr><td>${esc(s.file)}</td><td>${s.role ? ROLE_LABELS[s.role] : esc(s.source)}</td><td class="num">${s.n}</td><td class="num">${s.active}</td><td class="num">${s.linked}</td></tr>`).join("")}</tbody></table>`
        : `<p class="help">${esc(data.fileName)}</p>`}</div>
    </div>
    ${w.noEtalonRows?.length ? `<details class="panel" style="margin-bottom:18px"><summary style="cursor:pointer;font-weight:600">Аптеки ${MAIN.short} без ID еталону (${w.noEtalonRows.length}) — їх треба зіставити в адмінці</summary>
      <table class="t" style="margin-top:10px"><thead><tr><th>ID аптеки джерела</th><th>Партнер</th><th>ID аптеки ${MAIN.short}</th><th>Код 1С</th><th>Назва</th></tr></thead><tbody>
      ${w.noEtalonRows.map(r => `<tr><td>${esc(r.srcId)}</td><td>${esc(r.corp)}</td><td>${esc(r.extId)}</td><td>${esc(r.code1c)}</td><td>${esc(r.name)}</td></tr>`).join("")}</tbody></table></details>` : ""}
    <h2 class="sec">Перші 30 рядків</h2>
    <div class="box" style="max-height:50vh"><table class="t all"><thead><tr>${TZ_HEAD.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>
      ${R.slice(0, 30).map(r => `<tr>${tzRow(r).map((v, i) => `<td>${i === 7 ? elink(r.etalonId) : esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
$("buildRes").addEventListener("click", e => {
  if (e.target.id !== "bTz") return;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet(TZ_HEAD, data.rows.map(tzRow), [12, 10, 28, 12, 14, 12, 32, 12, 26, 26, 16, 22, 18, 20], 7), today().split("-").reverse().join("."));
  const ne = data.warn.noEtalonRows || [];
  if (ne.length) XLSX.utils.book_append_sheet(wb, sheet(["ID аптеки джерела", `Партнер ${MAIN.short}`, `ID партнера ${MAIN.short}`, `ID аптеки ${MAIN.short}`, "Код 1С", "Назва з джерела"],
    ne.map(r => [num(r.srcId), r.corp, num(r.corpId), num(r.extId), num(r.code1c), r.name])), "Без еталону");
  XLSX.writeFile(wb, `Зведена таблиця брендів аптек (${MAIN.title}) - ${today()}.xlsx`, {compression: true});
});

// --- розділ 2: готова таблиця, якщо формувати не треба ---
async function loadReady(file) {
  if (!file) return;
  let f; try { f = await readSheet(file); } catch (e) { return toast("Не вдалося прочитати файл: " + e.message); }
  const roleOf = {}; for (const s of Object.keys(srcValues(f))) roleOf[s] = guessRole(s);
  const miss = ["name", "etalonId"].filter(k => f.map[k] < 0);
  if (miss.length || !Object.values(roleOf).includes("main")) return toast(`Це не схоже на зведену таблицю: немає колонок «Назва з джерела» / «ID еталонної аптеки» або джерела ${MAIN.short}.`);
  const d = buildIndex([f], roleOf, CHAIN_BRANDS, null);
  Object.assign(d, {mode: "summary", at: Date.now(), fileName: f.name, files: [fileStats(f)]});
  useData(d); await saveData(); renderBuildRes(); goSec("check");
}
bindDrop($("dReady"), fs => loadReady(fs[0]));
$("fReady").onchange = e => { loadReady(e.target.files[0]); e.target.value = ""; };

// --- навігація між розділами ---
function renderSide() {
  for (const b of $("sideNav").querySelectorAll("button")) b.setAttribute("aria-current", b.dataset.sec === sec);
  $("nBuild").className = "num" + (data ? " ok" : ""); $("nBuild").textContent = data ? "✓" : "1";
  $("sBuild").textContent = data ? `${data.mode === "raw" ? "сформовано" : "завантажено"} ${fmtDate(data.at)} · ${data.rows.length} аптек` : "вигрузки з адмінки → зведена таблиця";
  $("fileName").textContent = data ? data.fileName : "";
  if (data) {
    const done = groups.filter(gDone).length;
    $("sCheck").textContent = `перевірено ${done} з ${groups.length} груп`;
    $("sBar").hidden = false; $("sBarI").style.width = (groups.length ? done / groups.length * 100 : 100) + "%";
  } else { $("sCheck").textContent = "спершу сформуйте таблицю"; $("sBar").hidden = true; }
}
function goSec(s) {
  sec = s; window.scrollTo(0, 0);
  $("secBuild").hidden = sec !== "build"; $("secCheck").hidden = sec !== "check";
  $("checkEmpty").hidden = !!data; $("checkApp").hidden = !data;
  if (sec === "check" && data) showCheck();
  renderSide();
}
$("sideNav").onclick = e => { const b = e.target.closest("[data-sec]"); if (b) goSec(b.dataset.sec); };
document.addEventListener("click", e => { const b = e.target.closest("[data-go]"); if (b) goSec(b.dataset.go); });

// --- стан і групи ---
const statusOf = r => store.rows[r.srcId]?.status || r.auto.status;
const decided = r => !!store.rows[r.srcId]?.status;
const brandOf = r => store.rows[r.srcId]?.brand ?? r.auto.proposed;
const brandsOf = (r, role) => [...new Set((r.others[role] || []).map(x => x.brand))].join(" | ");
const gStatus = g => { const s = new Set(g.rows.map(statusOf)); return s.size === 1 ? [...s][0] : "mixed"; };
const gDone = g => g.rows.every(r => decided(r) && statusOf(r) !== "manual");
function regroup() {
  for (const r of data.rows) r.auto = classify(r, store.pairs, data.known);
  const m = new Map();
  for (const r of data.rows) {
    if (r.auto.status === "ok" && !decided(r)) continue;
    const key = [r.corp, r.name, r.etalonBrand, ...OTHER.map(k => brandsOf(r, k))].join("‖");
    if (!m.has(key)) m.set(key, {key, rows: []});
    m.get(key).rows.push(r);
  }
  groups = [...m.values()].map(g => (g.r0 = g.rows[0], g))
    .sort((a, b) => ORDER[a.r0.auto.status] - ORDER[b.r0.auto.status] || b.rows.length - a.rows.length || a.r0.corp.localeCompare(b.r0.corp, "uk"));
  byKey = new Map(groups.map(g => [g.key, g]));
}
function showCheck() {
  const w = data.warn, msgs = [];
  if (w.noEtalon) msgs.push(`${w.noEtalon} аптек ${MAIN.short} без ID еталону не перевіряються`);
  if (w.inactive) msgs.push(`${w.inactive} неактивних аптек ${MAIN.short} пропущено`);
  const noBrand = data.rows.filter(r => !r.etalonBrand).length;
  if (noBrand) msgs.push(`${noBrand} рядків без бренду еталону`);
  $("warn").textContent = msgs.length ? "ℹ︎ " + msgs.join(" · ") : ""; $("warn").hidden = !msgs.length;
  render();
}
function renderHeader() {
  const done = groups.filter(gDone).length, rows = groups.reduce((a, g) => a + g.rows.length, 0), rdone = groups.filter(gDone).reduce((a, g) => a + g.rows.length, 0);
  $("progBar").style.width = (groups.length ? done / groups.length * 100 : 100) + "%";
  $("progTxt").textContent = `Перевірено ${done} з ${groups.length} груп · ${rdone} з ${rows} аптек`;
  $("tcReview").textContent = groups.length - done || "✓";
  $("tcPartners").textContent = new Set(data.rows.filter(r => statusOf(r) === "partner").map(r => r.corp)).size;
  $("tcFixes").textContent = new Set(data.rows.filter(r => statusOf(r) === "etalon").map(r => r.etalonId)).size;
  $("tcAll").textContent = data.rows.length;
  renderSide();
}
function render() {
  renderHeader();
  for (const b of $("tabs").querySelectorAll("button")) b.setAttribute("aria-selected", b.dataset.tab === tab);
  $("vReview").hidden = tab !== "review"; $("vPartners").hidden = tab !== "partners"; $("vFixes").hidden = tab !== "fixes"; $("vAll").hidden = tab !== "all";
  ({review: renderReview, partners: renderPartners, fixes: renderFixes, all: renderAll})[tab]();
}
$("tabs").onclick = e => { const b = e.target.closest("[data-tab]"); if (b) { tab = b.dataset.tab; render(); window.scrollTo(0, 0); } };

// --- вкладка «Розбіжності» ---
const match = (g, f) => {
  const r = g.r0, st = gStatus(g);
  if (f.st !== "all" && (f.st === "done" ? !gDone(g) : st !== f.st)) return false;
  if (f.partner && r.corp !== f.partner) return false;
  if (f.todo && gDone(g)) return false;
  if (f.q) { const q = f.q.toLowerCase(); if (![r.corp, r.name, r.etalonBrand, ...OTHER.map(k => brandsOf(r, k)), ...g.rows.flatMap(x => [x.srcId, x.extId, x.code1c, x.etalonId])].some(v => String(v).toLowerCase().includes(q))) return false; }
  return true;
};
const visible = () => groups.filter(g => match(g, qf));
function renderReview() {
  const base = groups.filter(g => match(g, {...qf, st: "all"})), c = {all: base.length, partner: 0, etalon: 0, manual: 0, ok: 0};
  for (const g of base) { const s = gStatus(g); if (s in c) c[s]++; }
  $("qChips").innerHTML = [["all", "Усі"], ["partner", `Помилка ${MAIN.short}`], ["etalon", "Помилка еталону"], ["manual", "Ручна"], ["ok", "Не помилка"]]
    .map(([k, l]) => `<button data-st="${k}" aria-pressed="${qf.st === k}">${l}<span>${c[k]}</span></button>`).join("");
  const list = visible();
  if (!cur || !byKey.has(cur) || !list.some(g => g.key === cur)) cur = (list.find(g => !gDone(g)) || list[0])?.key || null;
  $("qList").innerHTML = list.map(g => {
    const r = g.r0, st = gStatus(g);
    return `<button class="qitem st-${st === "mixed" ? r.auto.status : st}${gDone(g) ? " done" : ""}" data-g="${esc(g.key)}" aria-current="${g.key === cur}">
      <span class="dot"></span><span class="t">${esc(r.name || "(порожньо)")}<i>≠</i>${esc(r.etalonBrand || "(порожньо)")}</span><span class="n">${g.rows.length} апт.</span>
      <span class="s">${esc(r.corp)}</span><span class="d">${gDone(g) ? "✓ " + (STATUS[st] || "різні") : decided(r) ? "відкладено" : ""}</span></button>`;
  }).join("") || '<div class="qempty">Нічого не знайдено</div>';
  renderCard();
  $("qList").querySelector('[aria-current="true"]')?.scrollIntoView({block: "nearest"});
}
function tagFor(brand, r) {
  if (!core(brand)) return '<span class="tagm g">без бренду</span>';
  const e = ok(brandMatch(brand, r.etalonBrand, store.pairs)), l = ok(brandMatch(brand, r.name, store.pairs));
  return e && l ? '<span class="tagm both">= обом</span>' : e ? '<span class="tagm e">= еталон</span>' : l ? `<span class="tagm l">= ${MAIN.short}</span>` : '<span class="tagm x">інший бренд</span>';
}
function renderCard() {
  const g = byKey.get(cur), el = $("card");
  if (!g) { el.innerHTML = `<div class="qempty" style="padding:80px 20px"><b style="font-size:18px;color:#0f7b5f">Усе перевірено 🎉</b><br><br>Скачайте «Звіт Excel» або перейдіть на вкладки «Партнери» й «Виправлення еталону».</div>`; return; }
  const r = g.r0, st = gStatus(g), list = visible(), idx = list.findIndex(x => x.key === g.key);
  const chosen = decided(r) ? st : null, fixShown = (chosen || r.auto.status) === "etalon";
  const srcRow = role => {
    const xs = r.others[role] || [];
    if (!xs.length) return "";
    const b = [...new Set(xs.map(x => x.brand))], names = xs.map(x => x.name).filter(n => !b.includes(n));
    return `<div class="r"><div class="src">${ROLE_LABELS[role]}</div><div class="val">${esc(b.join(" | "))}${names.length ? `<small>${esc(names.join("; "))}</small>` : ""}</div>${tagFor(b[0], r)}</div>`;
  };
  el.innerHTML = `
    <div class="cmeta"><span>Група ${idx + 1} з ${list.length}</span>·<span>${esc(r.corp)} <span class="help">(ID ${esc(r.corpId)})</span></span>·<span><b>${g.rows.length}</b> ${g.rows.length === 1 ? "аптека" : "аптек"}</span>
      ${gDone(g) ? `<span class="pill st-${st}">✓ ${STATUS[st] || "різні рішення"}</span>` : ""}</div>
    <h1>${esc(r.name || "(порожньо)")}<span class="ne">≠</span>${esc(r.etalonBrand || "(порожньо)")}</h1>
    <div class="cmp">
      <div class="r key"><div class="src"><b>${MAIN.title}</b>назва партнера</div><div class="val">${esc(r.name || "—")}</div>${core(r.name) ? "" : '<span class="tagm g">без бренду</span>'}</div>
      <div class="r key"><div class="src"><b>Еталон</b>бренд</div><div class="val">${esc(r.etalonBrand || "—")}</div>
        <div style="justify-self:end">${g.rows.length === 1 ? elink(r.etalonId, `Відкрити в адмінці ↗`) : `<span class="help" style="white-space:nowrap">${g.rows.length} еталонів · посилання ↓</span>`}</div></div>
      ${OTHER.map(srcRow).join("")}
      ${OTHER.some(k => !r.others[k]?.length) ? `<div class="r none"><div class="src">Немає в джерелах</div><div class="val">${OTHER.filter(k => !r.others[k]?.length).map(k => ROLE_LABELS[k]).join(", ")}</div><div></div></div>` : ""}
    </div>
    <div class="sug st-${r.auto.status}"><span class="pill">${STATUS[r.auto.status]}</span><span><b>Пропозиція інструмента.</b> ${esc(r.auto.reason)}</span></div>
    <div class="acts">${ACTS.map(([k, l, d, key]) => `<button class="act st-${k}${r.auto.status === k ? " sugg" : ""}" data-act="${k}" aria-pressed="${chosen === k}"><b>${l}</b><small>${d}</small><kbd>${key}</kbd></button>`).join("")}</div>
    <div class="fixbox" ${fixShown ? "" : "hidden"} id="fixbox"><label for="fixIn">Правильний бренд для еталону</label>
      <input id="fixIn" list="knownList" value="${esc(brandOf(r))}" placeholder="почніть вводити — підкажу з довідника"><datalist id="knownList">${data.known.slice(0, 2000).map(b => `<option value="${esc(b)}">`).join("")}</datalist>
      <span class="help">Enter — зберегти</span></div>
    <div class="navrow"><button class="btn quiet sm" data-nav="-1" ${idx <= 0 ? "disabled" : ""}>↑ Попередня</button><button class="btn quiet sm" data-nav="1" ${idx >= list.length - 1 ? "disabled" : ""}>Наступна ↓</button>
      <span class="sp"></span><span><kbd>Enter</kbd> погодитись з пропозицією · <kbd>1</kbd>–<kbd>4</kbd> рішення · <kbd>↑</kbd><kbd>↓</kbd> між групами · <kbd>E</kbd> відкрити еталон</span></div>
    <h2 class="sec">Аптеки в групі</h2>
    <div class="box"><table class="t"><thead><tr><th>ID аптеки джерела</th><th>ID аптеки ${MAIN.short}</th><th>Код 1С</th><th>ID еталону</th>${g.rows.some(x => x.address) ? "<th>Адреса</th>" : ""}<th>Рішення для аптеки</th></tr></thead><tbody>
      ${g.rows.slice(0, 300).map(x => `<tr><td>${esc(x.srcId)}</td><td>${esc(x.extId)}</td><td>${esc(x.code1c)}</td><td>${elink(x.etalonId)}</td>${g.rows.some(y => y.address) ? `<td class="mut">${esc(x.address)}</td>` : ""}
        <td><select class="in" data-row="${esc(x.srcId)}">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${statusOf(x) === k ? " selected" : ""}>${v}${!decided(x) && x.auto.status === k ? " (пропозиція)" : ""}</option>`).join("")}</select></td></tr>`).join("")}
      ${g.rows.length > 300 ? `<tr><td colspan="6" class="mut">…ще ${g.rows.length - 300}</td></tr>` : ""}</tbody></table></div>`;
}
function decide(status) {
  const g = byKey.get(cur); if (!g) return;
  const brand = status === "etalon" ? ($("fixIn")?.value.trim() || g.r0.auto.proposed) : undefined;
  if (status === "etalon" && !brand) { $("fixbox").hidden = false; $("fixIn").focus(); toast("Вкажіть правильний бренд для еталону"); return; }
  for (const r of g.rows) store.rows[r.srcId] = brand ? {status, brand} : {status};
  let extra = 0;
  if (status === "ok" && core(g.r0.name) && core(g.r0.etalonBrand) && !store.pairs[pairKey(g.r0.name, g.r0.etalonBrand)]) {
    store.pairs[pairKey(g.r0.name, g.r0.etalonBrand)] = true;
    const before = groups.length; regroup(); extra = before - groups.length;
  }
  save();
  const list = visible(), i = list.findIndex(x => x.key === g.key);
  const next = list.slice(i + 1).find(x => !gDone(x)) || list.find(x => !gDone(x) && x.key !== g.key);
  if (next) cur = next.key;
  toast(`${STATUS[status] === "Ручна перевірка" ? "Відкладено" : STATUS[status]}: ${g.rows.length} апт.` + (extra ? ` · ще ${extra} груп з такою ж парою назв знято як «Не помилка»` : ""));
  render();
}
function go(d) { const list = visible(), i = list.findIndex(x => x.key === cur), n = list[i + d]; if (n) { cur = n.key; renderReview(); } }
$("qList").onclick = e => { const b = e.target.closest("[data-g]"); if (b) { cur = b.dataset.g; renderReview(); } };
$("qChips").onclick = e => { const b = e.target.closest("[data-st]"); if (b) { qf.st = b.dataset.st; cur = null; renderReview(); } };
$("qPartner").onchange = e => { qf.partner = e.target.value; cur = null; renderReview(); };
$("qTodo").onchange = e => { qf.todo = e.target.checked; cur = null; renderReview(); };
$("qSearch").oninput = e => { qf.q = e.target.value.trim(); cur = null; renderReview(); };
$("card").addEventListener("click", e => {
  const a = e.target.closest("[data-act]"); if (a) return decide(a.dataset.act);
  const n = e.target.closest("[data-nav]"); if (n) go(+n.dataset.nav);
});
$("card").addEventListener("change", e => {
  const id = e.target.dataset.row; if (!id) return;
  const r = data.rows.find(x => x.srcId === id);
  store.rows[id] = e.target.value === "etalon" ? {status: "etalon", brand: brandOf(r)} : {status: e.target.value};
  save(); render();
});
$("card").addEventListener("keydown", e => { if (e.target.id === "fixIn" && e.key === "Enter") { e.preventDefault(); decide("etalon"); } });
document.addEventListener("keydown", e => {
  if (!data || sec !== "check" || tab !== "review" || e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target.tagName;
  if (t === "INPUT" || t === "SELECT" || t === "TEXTAREA") { if (e.key === "Escape") e.target.blur(); return; }
  const a = ACTS.find(x => x[3] === e.key);
  if (a) { e.preventDefault(); if (a[0] === "etalon" && $("fixbox")?.hidden) { $("fixbox").hidden = false; $("fixIn").focus(); $("fixIn").select(); } else decide(a[0]); }
  else if (e.key === "Enter") { e.preventDefault(); const g = byKey.get(cur); if (g) decide(g.r0.auto.status); }
  else if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); go(1); }
  else if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); go(-1); }
  else if (e.key === "/") { e.preventDefault(); $("qSearch").focus(); }
  else if (e.key === "e" || e.key === "у") { const g = byKey.get(cur); if (g?.r0.etalonId) window.open(ETALON_URL(g.r0.etalonId), "_blank", "noopener"); }
});


// --- вкладка «Партнери» ---
function renderPartners() {
  const m = new Map();
  for (const r of data.rows) {
    if (!m.has(r.corp)) m.set(r.corp, {corp: r.corp, id: r.corpId, n: 0, ok: 0, partner: 0, etalon: 0, manual: 0, todo: 0});
    const p = m.get(r.corp); p.n++; p[statusOf(r)]++; if (r.auto.status !== "ok" && !(decided(r) && statusOf(r) !== "manual")) p.todo++;
  }
  const ps = [...m.values()].sort((a, b) => b.partner - a.partner || b.n - a.n);
  const tot = k => ps.reduce((a, p) => a + p[k], 0);
  const bar = p => `<div class="mini">${["ok", "partner", "etalon", "manual"].map(k => p[k] ? `<i class="st-${k}" style="width:${p[k] / p.n * 100}%"></i>` : "").join("")}</div>`;
  $("vPartners").innerHTML = `<div class="head"><h2>Партнери ${MAIN.short}</h2><span class="cnt">${ps.length} партнерів · файл для партнера містить лише аптеки з рішенням «Помилка ${MAIN.short}»</span></div>
    <div class="kpis"><div class="kpi st-partner"><b>${tot("partner")}</b><small>аптек на уточнення</small></div><div class="kpi st-partner"><b>${ps.filter(p => p.partner).length}</b><small>партнерів отримають файл</small></div>
      <div class="kpi st-manual"><b>${tot("todo")}</b><small>ще не перевірено</small></div></div>
    <div class="box"><table class="t"><thead><tr><th>Партнер</th><th>ID</th><th>Аптек</th><th>Розподіл</th><th>Помилка ${MAIN.short}</th><th>Помилка в еталоні</th><th>Ручна</th><th>Не перевірено</th><th></th></tr></thead><tbody>
    ${ps.map(p => `<tr><td><a href="#" data-p="${esc(p.corp)}">${esc(p.corp || "(без партнера)")}</a></td><td class="mut">${esc(p.id)}</td><td class="num">${p.n}</td><td>${bar(p)}</td>
      <td class="num"><b>${p.partner || ""}</b></td><td class="num">${p.etalon || ""}</td><td class="num">${p.manual || ""}</td><td class="num">${p.todo ? `<span style="color:#b54708">${p.todo}</span>` : "✓"}</td>
      <td>${p.partner ? `<button class="btn ghost sm" data-pf="${esc(p.corp)}">Файл для партнера (${p.partner})</button>` : ""}</td></tr>`).join("")}</tbody></table></div>`;
}
$("vPartners").addEventListener("click", e => {
  const a = e.target.closest("[data-p]"); if (a) { e.preventDefault(); qf = {...qf, partner: a.dataset.p, st: "all"}; $("qPartner").value = a.dataset.p; tab = "review"; cur = null; render(); }
  const f = e.target.closest("[data-pf]"); if (f) partnerFile(f.dataset.pf);
});

// --- вкладка «Виправлення еталону» ---
function fixList() {
  const m = new Map();
  for (const r of data.rows) if (statusOf(r) === "etalon") {
    if (!m.has(r.etalonId)) m.set(r.etalonId, {id: r.etalonId, r, rows: [], brands: new Set()});
    const f = m.get(r.etalonId); f.rows.push(r); f.brands.add(brandOf(r));
  }
  return [...m.values()];
}
function renderFixes() {
  const fx = fixList(), done = fx.filter(f => store.fixed[f.id]).length, list = fx.filter(f => !hideFixed || !store.fixed[f.id]);
  $("vFixes").innerHTML = `<div class="head"><h2>Виправлення еталону</h2><span class="cnt">${done} з ${fx.length} виправлено</span><span class="sp"></span>
      <label class="help"><input type="checkbox" id="hideFixed" ${hideFixed ? "checked" : ""}> сховати виправлені</label>
      <button class="btn quiet sm" id="copyIds">Скопіювати ID невиправлених</button></div>
    <p class="help" style="margin-bottom:10px">Бренд можна змінити тут — він застосується до всіх аптек ${MAIN.short} цієї еталонної аптеки. Відмітка «Виправлено» потрапляє у звіт.</p>
    <div class="box"><table class="t"><thead><tr><th>Виправлено</th><th>ID еталону</th><th>Зараз в еталоні</th><th>Правильний бренд</th><th>Назва в ${MAIN.short}</th><th>Партнер</th><th>Підстава</th><th></th></tr></thead><tbody>
    ${list.map(f => `<tr class="${store.fixed[f.id] ? "done" : ""}"><td><input type="checkbox" data-fixed="${esc(f.id)}" ${store.fixed[f.id] ? "checked" : ""}></td><td>${elink(f.id)}</td>
      <td class="b">${esc(f.r.etalonBrand || "—")}</td><td><input class="in" list="knownList2" data-fb="${esc(f.id)}" value="${esc([...f.brands].join(" | "))}"></td>
      <td>${esc(f.r.name)}</td><td class="mut">${esc(f.r.corp)}</td><td class="mut">${esc(f.r.auto.reason)}</td><td class="mut">${f.rows.some(decided) ? "перевірено" : "пропозиція"}</td></tr>`).join("") ||
      '<tr><td colspan="8" class="mut" style="padding:30px;text-align:center">Немає виправлень</td></tr>'}</tbody></table></div>
    <datalist id="knownList2">${data.known.slice(0, 2000).map(b => `<option value="${esc(b)}">`).join("")}</datalist>`;
}
$("vFixes").addEventListener("change", e => {
  const t = e.target;
  if (t.id === "hideFixed") { hideFixed = t.checked; return renderFixes(); }
  if (t.dataset.fixed) { t.checked ? store.fixed[t.dataset.fixed] = true : delete store.fixed[t.dataset.fixed]; save(); return renderFixes(); }
  if (t.dataset.fb !== undefined) { for (const r of data.rows) if (r.etalonId === t.dataset.fb && statusOf(r) === "etalon") store.rows[r.srcId] = {status: "etalon", brand: t.value.trim()}; save(); renderHeader(); }
});
$("vFixes").addEventListener("click", async e => {
  if (e.target.id !== "copyIds") return;
  const ids = fixList().filter(f => !store.fixed[f.id]).map(f => f.id).join("\n");
  try { await navigator.clipboard.writeText(ids); toast("Скопійовано ID: " + ids.split("\n").filter(Boolean).length); } catch { toast("Не вдалося скопіювати"); }
});

// --- вкладка «Уся таблиця» ---
function cellCls(brand, r) { if (!brand) return ""; const m = brandMatch(brand, r.etalonBrand, store.pairs); return m === "same" ? "hit" : m === "similar" ? "near" : "diff"; }
function renderAll() {
  const q = af.q.toLowerCase();
  const list = data.rows.filter(r => (af.st === "all" || statusOf(r) === af.st) && (!af.partner || r.corp === af.partner) &&
    (!q || [r.srcId, r.extId, r.code1c, r.name, r.corp, r.etalonId, r.etalonBrand, ...OTHER.map(k => brandsOf(r, k))].some(v => String(v).toLowerCase().includes(q))));
  const c = {all: data.rows.length, ok: 0, partner: 0, etalon: 0, manual: 0}; for (const r of data.rows) c[statusOf(r)]++;
  const used = OTHER.filter(k => data.rows.some(r => r.others[k]?.length));
  const partners = [...new Set(data.rows.map(r => r.corp))].sort((a, b) => a.localeCompare(b, "uk"));
  $("vAll").innerHTML = `<div class="head"><h2>Уся таблиця</h2>
      <div class="chips" id="aChips">${[["all", "Усі"], ["ok", "Збігається / не помилка"], ["partner", `Помилка ${MAIN.short}`], ["etalon", "Помилка в еталоні"], ["manual", "Ручна"]]
        .map(([k, l]) => `<button data-st="${k}" aria-pressed="${af.st === k}">${l}<span>${c[k]}</span></button>`).join("")}</div>
      <span class="sp"></span><select class="in" id="aPartner"><option value="">Усі партнери</option>${partners.map(p => `<option${p === af.partner ? " selected" : ""}>${esc(p)}</option>`).join("")}</select>
      <input type="search" id="aSearch" placeholder="Пошук" value="${esc(af.q)}"><span class="cnt">${list.length} рядків</span></div>
    <div class="box" style="max-height:calc(100vh - 200px)"><table class="t all"><thead><tr><th>ID аптеки джерела</th><th>Партнер</th><th>ID ${MAIN.short} · Код 1С</th><th>Назва з джерела</th><th>ID еталону</th><th>Бренд еталону</th>
      ${used.map(k => `<th>${ROLE_LABELS[k]}</th>`).join("")}<th>Висновок</th></tr></thead><tbody>
    ${list.slice(0, af.shown).map(r => `<tr class="st-${statusOf(r)}"><td>${esc(r.srcId)}</td><td>${esc(r.corp)}</td><td>${esc(r.extId)}<br><span class="help">${esc(r.code1c)}</span></td>
      <td class="${cellCls(r.name, r)}">${esc(r.name)}</td><td>${elink(r.etalonId)}</td><td><b>${esc(r.etalonBrand)}</b></td>
      ${used.map(k => `<td class="${cellCls((r.others[k] || [])[0]?.brand, r)}">${esc(brandsOf(r, k))}</td>`).join("")}
      <td><select class="in" data-row="${esc(r.srcId)}" title="${esc(r.auto.reason)}">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${statusOf(r) === k ? " selected" : ""}>${k === "ok" && !decided(r) ? "Збігається" : v}</option>`).join("")}</select></td></tr>`).join("")}
    </tbody></table>${list.length > af.shown ? `<div class="more"><button class="btn quiet" id="aMore">Показати ще 500</button></div>` : ""}</div>`;
}
$("vAll").addEventListener("click", e => {
  const b = e.target.closest("#aChips [data-st]"); if (b) { af.st = b.dataset.st; af.shown = 200; renderAll(); }
  if (e.target.id === "aMore") { af.shown += 500; renderAll(); }
});
$("vAll").addEventListener("change", e => {
  const t = e.target;
  if (t.id === "aPartner") { af.partner = t.value; af.shown = 200; return renderAll(); }
  if (t.dataset.row) { const r = data.rows.find(x => x.srcId === t.dataset.row); store.rows[r.srcId] = t.value === "etalon" ? {status: "etalon", brand: brandOf(r)} : {status: t.value}; save(); regroup(); renderHeader(); renderAll(); }
});
let aT; $("vAll").addEventListener("input", e => { if (e.target.id === "aSearch") { clearTimeout(aT); aT = setTimeout(() => { af.q = e.target.value.trim(); af.shown = 200; renderAll(); $("aSearch").focus(); const v = $("aSearch").value; $("aSearch").setSelectionRange(v.length, v.length); }, 250); } });


// --- рішення у файл, довідка ---
function download(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
$("bSaveDec").onclick = () => download(new Blob([JSON.stringify(store, null, 1)], {type: "application/json"}), `рішення-бренди-аптек-${today()}.json`);
$("fDec").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { const s = JSON.parse(await f.text()); store = {rows: {...store.rows, ...s.rows}, pairs: {...store.pairs, ...s.pairs}, fixed: {...store.fixed, ...(s.fixed || {})}}; save(); if (data) { regroup(); if (sec === "check") render(); renderSide(); } toast("Рішення відновлено"); }
  catch { toast("Це не файл рішень"); }
  e.target.value = "";
};
$("bLock").onclick = () => { localStorage.removeItem("etalon-brands:key"); location.reload(); };
$("bHelp").onclick = () => toast(`Перевірка: 1 — Помилка ${MAIN.short} · 2 — Помилка в еталоні · 3 — Не помилка · 4 — Відкласти · Enter — погодитись · ↑/↓ — між групами · E — відкрити еталон в адмінці · / — пошук`);

// --- Excel ---
function sheet(head, rows, widths, linkCol = -1) {
  const ws = XLSX.utils.aoa_to_sheet([head, ...rows]);
  if (linkCol >= 0) rows.forEach((row, i) => {   // ID еталону — гіперпосилання на аптеку в адмінці
    const c = ws[XLSX.utils.encode_cell({r: i + 1, c: linkCol})];
    if (c && row[linkCol] !== "" && row[linkCol] != null) c.l = {Target: ETALON_URL(row[linkCol]), Tooltip: "Відкрити еталонну аптеку"};
  });
  ws["!cols"] = head.map((h, i) => ({wch: widths?.[i] || Math.min(40, Math.max(10, h.length + 2))}));
  ws["!autofilter"] = {ref: XLSX.utils.encode_range({s: {r: 0, c: 0}, e: {r: rows.length, c: head.length - 1}})};
  return ws;
}
const PH = [`Партнер ${MAIN.short} (Корпорація)`, `ID партнера ${MAIN.short}`, `ID аптеки ${MAIN.short} (ID в базі джерела)`, "Код аптеки партнера (Код 1С)", "ID аптеки джерела",
  "Адреса", "Назва з джерела (поточна)", "Бренд за еталоном", "Бренди в інших джерелах", "Правильна назва бренду (заповнює партнер)"];
const PW = [28, 12, 16, 14, 12, 36, 32, 26, 40, 30];
const prow = r => [r.corp, r.corpId, r.extId, r.code1c, r.srcId, r.address, r.name, r.etalonBrand,
  OTHER.filter(k => brandsOf(r, k)).map(k => ROLE_LABELS[k] + ": " + brandsOf(r, k)).join("; "), ""];
const partnerRows = () => data.rows.filter(r => statusOf(r) === "partner").sort((a, b) => a.corp.localeCompare(b.corp, "uk") || a.name.localeCompare(b.name, "uk"));
const safeName = s => (s || "Без партнера").replace(/[\\\/\?\*\[\]:"']/g, " ").replace(/\s+/g, " ").trim();
function partnerFile(p) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet(PH, partnerRows().filter(r => r.corp === p).map(prow), PW), "Уточнення бренду");
  XLSX.writeFile(wb, `Уточнення бренду аптек - ${safeName(p)} - ${today()}.xlsx`, {compression: true});
}
$("bExport").onclick = () => {
  const wb = XLSX.utils.book_new(), R = data.rows;
  const H = ["ID аптеки джерела", "Джерело", `Партнер ${MAIN.short} (Корпорація)`, `ID партнера ${MAIN.short} (ID корпорації)`, `ID аптеки ${MAIN.short} (ID аптеки в базі джерела)`,
    "Код аптеки партнера (Код 1С)", "Назва з джерела (Бренд)", "ID еталонної аптеки", "Бренд еталонної аптеки", ...SRC.map(s => "Бренд " + s.title), "Результат перевірки", "Пояснення", "Правильний бренд (для еталону)", "Перевірено людиною"];
  const res = r => statusOf(r) === "ok" && !decided(r) ? "Збігається" : STATUS[statusOf(r)];
  XLSX.utils.book_append_sheet(wb, sheet(H, R.map(r => [r.srcId, r.source, r.corp, r.corpId, r.extId, r.code1c, r.name, r.etalonId, r.etalonBrand,
    ...OTHER.map(k => brandsOf(r, k)), res(r), r.auto.reason, statusOf(r) === "etalon" ? brandOf(r) : "", decided(r) ? "так" : ""]),
    [12, 10, 28, 12, 14, 12, 32, 12, 26, 26, 20, 16, 20, 20, 18, 50, 26, 10], 7), "Зведена таблиця");
  XLSX.utils.book_append_sheet(wb, sheet(["ID еталонної аптеки", "Поточний бренд еталону", "Правильний бренд", `Назва в ${MAIN.short}`, `ID аптек ${MAIN.short}`, "Підстава", "Виправлено"],
    fixList().map(f => [f.id, f.r.etalonBrand, [...f.brands].join(" | "), f.r.name, f.rows.map(r => r.srcId).join(", "), f.r.auto.reason, store.fixed[f.id] ? "так" : ""]),
    [14, 28, 28, 32, 18, 50, 12], 0), "Виправити в еталоні");
  const lk = partnerRows();
  XLSX.utils.book_append_sheet(wb, sheet(PH, lk.map(prow), PW), "Уточнення в партнерів");
  const byP = new Map(); for (const r of lk) { if (!byP.has(r.corp)) byP.set(r.corp, []); byP.get(r.corp).push(r); }
  const used = new Set(wb.SheetNames.map(s => s.toLowerCase()));
  for (const [p, rs] of byP) {
    let n = safeName(p).slice(0, 28), k = n, i = 2;
    while (used.has(k.toLowerCase())) k = n.slice(0, 26) + " " + i++;
    used.add(k.toLowerCase());
    XLSX.utils.book_append_sheet(wb, sheet(PH, rs.map(prow), PW), k);
  }
  XLSX.writeFile(wb, `Перевірка брендів еталонних аптек - ${MAIN.title} - ${today()}.xlsx`, {compression: true});
};


// --- старт: відкрити сформовану раніше таблицю ---
renderSlots(); goSec("build");
idb("readonly", s => s.get("data")).then(d => { if (d?.rows?.length && !data) { useData(d); renderBuildRes(); goSec("check"); toast("Відкрито таблицю від " + fmtDate(d.at)); } }).catch(() => {});
