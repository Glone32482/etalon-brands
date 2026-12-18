// Прогін блоку check на реальному файлі: node tests/run_real.mjs <xlsx> [json-вихід]
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const XLSX = createRequire(import.meta.url)("../docs/vendor/xlsx.full.min.js");
const html = readFileSync(new URL("../docs/app.js", import.meta.url), "utf8");
const CONF = JSON.parse(readFileSync(new URL("../private/config.json", import.meta.url), "utf8"));   // справжні налаштування, локально
const code = html.slice(html.indexOf("// check:start"), html.indexOf("// check:end"));
const C = new Function("CONF", code + "; return {buildIndex, classify, detectColumns, guessRole, FIELDS, CHAIN_BRANDS, brandMatch, core, knownBrands};")(CONF);
const wb = XLSX.read(readFileSync(process.argv[2]), {dense: true});
const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {header: 1, raw: true, defval: null, blankrows: false});
const f = {headers: aoa[0].map(String), rows: aoa.slice(1)}; f.map = C.detectColumns(f.headers, C.FIELDS);
const roleOf = {}; for (const r of f.rows) roleOf[String(r[f.map.source] ?? "").trim()] ??= C.guessRole(String(r[f.map.source] ?? "").trim());
const {rows, warn} = C.buildIndex([f], roleOf, C.CHAIN_BRANDS, null);
const known = C.knownBrands(rows, null); for (const r of rows) r.auto = C.classify(r, {}, known);
const cnt = {}; for (const r of rows) cnt[r.auto.status] = (cnt[r.auto.status] || 0) + 1;
console.log("map", JSON.stringify(f.map), "roles", JSON.stringify(roleOf)); console.log("warn", JSON.stringify(warn)); console.log("rows", rows.length, JSON.stringify(cnt));
const pairs = {};
for (const r of rows) if (r.auto.status !== "ok") {
  const k = [r.auto.status, r.corp, r.name, r.etalonBrand].join(" ‖ ");
  (pairs[k] ||= {n: 0, reason: r.auto.reason, ex: r, other: Object.entries(r.others).map(([k, v]) => k + ":" + v.map(x => x.name).join("/")).join("; ")}).n++;
}
const out = Object.entries(pairs).sort((a, b) => b[1].n - a[1].n);
for (const [k, v] of out) console.log(String(v.n).padStart(5), k, "|", v.reason, "|", v.other);
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(rows));
