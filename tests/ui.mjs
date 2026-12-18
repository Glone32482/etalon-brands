// Автотест сторінки docs/index.html у Chrome без вікна (протокол DevTools, без бібліотек).
// Сторінка отримує вигадані налаштування tests/fixtures/config.json, зашифровані тестовим паролем.
// Перед запуском: python3 tests/make_fixtures.py. Запуск з кореня: node tests/ui.mjs
import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { encryptConfig, encFile } from "../tools/crypto.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const FIX = join(ROOT, "tests/fixtures");
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PY = process.env.PY || "python3";
const tmp = mkdtempSync(join(tmpdir(), "etalon-brands-ui-")), downloads = join(tmp, "dl");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PASSWORD = "test-password-123", TCONF = JSON.parse(readFileSync(join(FIX, "config.json"), "utf8"));
const ENC = encFile(await encryptConfig(TCONF, PASSWORD));

const server = createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, "http://x").pathname), path = join(ROOT, url);
  if (url === "/docs/config.enc.js") { res.writeHead(200, { "content-type": "text/javascript" }).end(ENC); return; }
  if (!path.startsWith(ROOT) || !existsSync(path)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": { ".html": "text/html; charset=utf-8", ".js": "text/javascript" }[extname(path)] || "application/octet-stream" }).end(readFileSync(path));
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${join(tmp, "profile")}`,
  "--no-first-run", "--window-size=1440,1000", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const wsUrl = await new Promise((ok, fail) => {
  let err = "";
  chrome.stderr.on("data", d => { err += d; const m = err.match(/DevTools listening on (ws:\S+)/); if (m) ok(m[1]); });
  chrome.on("exit", () => fail(new Error("Chrome не запустився: " + err.slice(0, 300))));
});
const port = new URL(wsUrl).port;
const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(p => p.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0;
const pending = new Map(), errors = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? "помилка JS");
};
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
async function ev(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) throw new Error(`${expr}\n→ ${r.result.exceptionDetails.exception?.description}`);
  return r.result.result.value;
}
async function setFiles(sel, files) {
  const { root } = (await send("DOM.getDocument")).result;
  const { nodeId } = (await send("DOM.querySelector", { nodeId: root.nodeId, selector: sel })).result;
  await send("DOM.setFileInputFiles", { nodeId, files });
}
async function waitFor(expr, what, ms = 15000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) if (await ev(expr)) return;
  throw new Error("Не дочекався: " + what);
}
let failed = 0;
function check(name, actual, want) {
  const ok = JSON.stringify(actual) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n     очікував ${JSON.stringify(want)}, отримав ${JSON.stringify(actual)}`}`);
}

try {
  await send("Runtime.enable"); await send("Page.enable"); await send("DOM.enable");
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  await send("Page.navigate", { url: base + "/docs/index.html" });
  await waitFor(`document.readyState === "complete" && typeof XLSX === "object"`, "сторінка");
  await ev(`localStorage.clear(); indexedDB.deleteDatabase("test-etalon:data")`);
  await send("Page.reload"); await waitFor(`document.readyState === "complete" && !document.getElementById("lock").hidden`, "екран пароля");
  check("до пароля назв джерел немає", await ev(`document.body.innerText.includes("Головне") || document.title.includes("Головне")`), false);
  const login = pw => ev(`(() => { document.getElementById("lockPw").value = ${JSON.stringify(pw)}; document.getElementById("lockBtn").click(); })()`);
  await login("wrong-password");
  await waitFor(`document.getElementById("lockErr").textContent === "Невірний пароль"`, "невірний пароль");
  await login(PASSWORD);
  await waitFor(`document.querySelectorAll(".slot").length === 6`, "розблокування");
  check("назви з налаштувань", await ev(`[document.title, document.querySelector(".brand span").textContent, document.querySelector('.slot[data-role="s4"] .sf b').textContent]`),
    ["Бренди еталонних аптек · Головне.ua", "Головне.ua", "Здравиця Плюс"]);
  check("старт: розділ формування, кнопка неактивна", await ev(`!document.getElementById("secBuild").hidden && document.getElementById("bForm").disabled`), true);
  check("інструкція: 10 колонок", await ev(`document.querySelectorAll("#colsTable tr").length`), 10);
  await setFiles("#fAll", ["main", "s1", "s2", "s3"].map(n => join(FIX, n + ".xlsx")));
  await waitFor(`document.querySelectorAll(".sdrop.has").length === 4`, "файли розкладено по картках");
  check("стан карток", await ev(`[...document.querySelectorAll(".slot")].map(s => s.dataset.role + ":" + (s.className.split(" ")[1] || "-"))`),
    ["main:ok", "s1:warn", "s2:ok", "s3:ok", "s4:-", "s5:-"]);
  check("попередження агрегатора", await ev(`document.querySelector('.slot[data-role="s1"] li.w').textContent.includes("Лише активні")`), true);
  await ev(`document.getElementById("bForm").click()`);
  await waitFor(`!document.getElementById("buildRes").hidden`, "таблицю сформовано");
  check("формування: активних основного джерела", await ev(`document.querySelector("#buildRes .flow .st b").textContent`), "6");
  check("формування: без еталону", await ev(`document.querySelectorAll("#buildRes details tbody tr").length`), 1);
  check("бокова панель", await ev(`document.getElementById("nBuild").textContent`), "✓");
  await ev(`document.getElementById("bTz").click()`);
  let tz;
  for (let i = 0; i < 100 && !tz; i++, await sleep(100)) tz = (existsSync(downloads) ? readdirSync(downloads) : []).find(n => n.startsWith("Зведена") && n.endsWith(".xlsx"));
  if (!tz) throw new Error("Зведена таблиця не завантажилась");
  const tzOut = spawnSync(PY, ["-c", `import json, sys, openpyxl
wb = openpyxl.load_workbook(sys.argv[1], read_only=True)
print(json.dumps({ws.title: [list(r) for r in ws.iter_rows(values_only=True)] for ws in wb.worksheets}, ensure_ascii=False, default=str))`, join(downloads, tz)], { encoding: "utf8" });
  const tzBook = JSON.parse(tzOut.stdout), tzSheets = Object.keys(tzBook);
  check("зведена: аркуші", tzSheets.length === 2 && tzSheets[1], "Без еталону");
  check("зведена: рядок 3", tzBook[tzSheets[0]][3], [3, "Головне.юа", "ПАРТНЕР В", 9, "c1", 3, "Аптека дешевих цін", 300, "ВЕСНА", "Аптека дешевих цін", "Аптека №15", null, null, null]);
  await ev(`document.querySelector('#buildRes [data-go="check"]').click()`);
  await waitFor(`!document.getElementById("checkApp").hidden`, "розділ перевірки");
  const prog = () => ev(`document.getElementById("progTxt").textContent`);
  const curTitle = () => ev(`document.querySelector("#card h1").textContent`);
  const key = k => ev(`document.dispatchEvent(new KeyboardEvent("keydown", {key: ${JSON.stringify(k)}, bubbles: true}))`);
  check("прогрес на старті", await prog(), "Перевірено 0 з 4 груп · 0 з 4 аптек");
  check("перша група — помилка партнера", await curTitle(), "Аптека Біла лілія≠ЛИСТОК");
  await key("Enter");
  check("Enter — погодитись", await prog(), "Перевірено 1 з 4 груп · 1 з 4 аптек");
  check("друга група — помилка еталону", await curTitle(), "Аптека дешевих цін≠ВЕСНА");
  await key("2");
  check("правильний бренд", await ev(`JSON.parse(localStorage.getItem("test-etalon:v1")).rows["3"]`), { status: "etalon", brand: "АПТЕКА ДЕШЕВИХ ЦІН" });
  check("третя група", await curTitle(), "Аптека Затишок≠РИТМ");
  await ev(`document.querySelector('[data-act="partner"]').click()`);
  await key("4");
  check("відкладена не рахується", await prog(), "Перевірено 3 з 4 груп · 3 з 4 аптек");
  await ev(`document.querySelector('[data-tab="partners"]').click()`);
  check("партнери: файли", await ev(`[...document.querySelectorAll("[data-pf]")].map(b => b.textContent)`), ["Файл для партнера (1)", "Файл для партнера (1)"]);
  await ev(`document.querySelector('[data-tab="fixes"]').click()`);
  await ev(`(() => { const c = document.querySelector('[data-fixed="300"]'); c.checked = true; c.dispatchEvent(new Event("change", {bubbles: true})); })()`);
  check("виправлено", await ev(`document.querySelector("#vFixes .cnt").textContent`), "1 з 1 виправлено");
  await ev(`document.querySelector('[data-tab="all"]').click()`);
  check("уся таблиця: рядків", await ev(`document.querySelectorAll("#vAll tbody tr").length`), 5);
  await ev(`document.getElementById("bExport").click()`);
  let file;
  for (let i = 0; i < 100 && !file; i++, await sleep(100)) file = (existsSync(downloads) ? readdirSync(downloads) : []).find(n => n.startsWith("Перевірка") && n.endsWith(".xlsx"));
  if (!file) throw new Error("Звіт не завантажився");
  const out = spawnSync(PY, ["-c", `import json, sys, openpyxl
wb = openpyxl.load_workbook(sys.argv[1], read_only=True)
print(json.dumps({ws.title: [list(r) for r in ws.iter_rows(values_only=True)] for ws in wb.worksheets}, ensure_ascii=False, default=str))`, join(downloads, file)], { encoding: "utf8" });
  if (out.status) throw new Error(out.stderr);
  const book = JSON.parse(out.stdout);
  check("аркуші", Object.keys(book), ["Зведена таблиця", "Виправити в еталоні", "Уточнення в партнерів", "ПАРТНЕР Б", "ПАРТНЕР Г"]);
  check("зведена: заголовок", book["Зведена таблиця"][0].slice(0, 14), ["ID аптеки джерела", "Джерело", "Партнер Головне (Корпорація)",
    "ID партнера Головне (ID корпорації)", "ID аптеки Головне (ID аптеки в базі джерела)", "Код аптеки партнера (Код 1С)", "Назва з джерела (Бренд)",
    "ID еталонної аптеки", "Бренд еталонної аптеки", "Бренд Агрегатор", "Бренд МБ", "Бренд Листок", "Бренд Здравиця", "Бренд АСР"]);
  check("зведена: результати", book["Зведена таблиця"].slice(1).map(r => r[14]), ["Збігається", "Помилка Головне", "Помилка в еталоні", "Помилка Головне", "Ручна перевірка"]);
  const link = spawnSync(PY, ["-c", `import sys, openpyxl
wb = openpyxl.load_workbook(sys.argv[1]); c = wb["Виправити в еталоні"]["A2"]; d = wb["Зведена таблиця"]["H2"]
print(c.hyperlink.target if c.hyperlink else "", d.hyperlink.target if d.hyperlink else "")`, join(downloads, file)], { encoding: "utf8" }).stdout.trim();
  check("гіперпосилання в Excel", link, "https://admin.example/store/300 https://admin.example/store/100");
  check("еталон: виправлення", book["Виправити в еталоні"].slice(1).map(r => [r[0], r[1], r[2], r[6]]), [["300", "ВЕСНА", "АПТЕКА ДЕШЕВИХ ЦІН", "так"]]);
  check("партнери: рядки", book["Уточнення в партнерів"].slice(1).map(r => [r[0], r[6], r[7]]),
    [["ПАРТНЕР Б", "Аптека Біла лілія", "ЛИСТОК"], ["ПАРТНЕР Г", "Аптека Затишок", "РИТМ"]]);
  if (process.env.SHOT) {
    await ev(`document.querySelector('[data-tab="review"]').click()`);
    await ev(`document.querySelector('#qList [data-g]').click()`);
    const { data } = (await send("Page.captureScreenshot", { format: "png" })).result; (await import("node:fs")).writeFileSync(process.env.SHOT, Buffer.from(data, "base64"));
  }
  await send("Page.reload");
  await waitFor(`document.readyState === "complete" && !document.getElementById("checkApp").hidden`, "відновлення після перезавантаження");
  check("після перезавантаження", await prog(), "Перевірено 3 з 4 груп · 3 з 4 аптек");
  check("посилання на еталон", await ev(`document.querySelector('[data-tab="fixes"]').click(), document.querySelector("#vFixes a.elink").href`), "https://admin.example/store/300");
  await ev(`document.getElementById("bLock").click()`);
  await waitFor(`document.readyState === "complete" && !document.getElementById("lock").hidden`, "заблоковано");
  check("заблокувати: ключ стерто", await ev(`localStorage.getItem("etalon-brands:key")`), null);
  check("помилки JS", errors, []);
} catch (e) { failed++; console.error(e); }
finally { ws.close(); chrome.kill(); server.close(); }
console.log(failed ? `\n${failed} перевірок не пройшли` : "\nУсе гаразд");
process.exit(failed ? 1 : 0);
