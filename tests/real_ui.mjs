// Прогін сторінки на реальних вигрузках: node tests/real_ui.mjs <xlsx…> <png>. Звіт — у data/output.
// Пароль береться з private/password.txt (локально, не в git).
import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const FIX = join(ROOT, "tests/fixtures");
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PY = process.env.PY || "python3";
const tmp = mkdtempSync(join(tmpdir(), "etalon-brands-ui-")), downloads = join(tmp, "dl");
const sleep = ms => new Promise(r => setTimeout(r, ms));

const server = createServer((req, res) => {
  const path = join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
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

const ARGS = process.argv.slice(2), SHOT = ARGS.pop(), SRCS = ARGS.map(f => resolve(f));
try {
  await send("Runtime.enable"); await send("Page.enable"); await send("DOM.enable");
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  await send("Page.navigate", { url: base + "/docs/index.html" });
  await waitFor(`document.readyState === "complete" && typeof XLSX === "object"`, "сторінка");
  const conf = JSON.parse(readFileSync(join(ROOT, "private/config.json"), "utf8"));
  await ev(`localStorage.clear(); indexedDB.deleteDatabase(${JSON.stringify(conf.storage + ":data")})`);
  await send("Page.reload"); await waitFor(`document.readyState === "complete" && !document.getElementById("lock").hidden`, "екран пароля");
  const pw = readFileSync(join(ROOT, "private/password.txt"), "utf8").trim();
  await ev(`(() => { document.getElementById("lockPw").value = ${JSON.stringify(pw)}; document.getElementById("lockBtn").click(); })()`);
  await waitFor(`document.querySelectorAll(".slot").length === 6`, "картки");
  await setFiles("#fAll", SRCS);
  await waitFor(`document.querySelectorAll(".sdrop.has").length === ${SRCS.length}`, "файли", 60000);
  const shotNow = async path => { const { data } = (await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false })).result; (await import("node:fs")).writeFileSync(path, Buffer.from(data, "base64")); };
  if (process.env.START) { await sleep(300); await shotNow(process.env.START); }
  await ev(`document.getElementById("bForm").click()`);
  await waitFor(`!document.getElementById("buildRes").hidden`, "сформовано", 60000);
  await sleep(600); await shotNow(SHOT.replace(".png", "-build.png"));
  await ev(`document.querySelector('#buildRes [data-go="check"]').click()`);
  await waitFor(`!document.getElementById("checkApp").hidden`, "перевірка");
  const shot = async (tab, path) => { await ev(`document.querySelector('[data-tab="${tab}"]').click()`); await sleep(300); await shotNow(path); };
  await ev(`document.querySelectorAll("#qList [data-g]")[1].click()`); await sleep(200);
  await shot("review", SHOT.replace(".png", "-review.png"));
  await shot("partners", SHOT.replace(".png", "-partners.png"));
  await shot("fixes", SHOT.replace(".png", "-fixes.png"));
  await ev(`document.getElementById("bExport").click()`);
  let file;
  for (let i = 0; i < 200 && !file; i++, await sleep(100)) file = (existsSync(downloads) ? readdirSync(downloads) : []).find(n => n.startsWith("Перевірка") && n.endsWith(".xlsx"));
  (await import("node:fs")).copyFileSync(join(downloads, file), join(ROOT, "data/output", file));
  console.log("звіт:", join(ROOT, "data/output", file), "помилки JS:", JSON.stringify(errors));
} catch (e) { console.error(e); }
finally { ws.close(); chrome.kill(); server.close(); }
