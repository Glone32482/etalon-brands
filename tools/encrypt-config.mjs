// Шифрує private/config.json у docs/config.enc.js.
// Запуск з кореня: node tools/encrypt-config.mjs            — пароль з private/password.txt
//                  PASSWORD=... node tools/encrypt-config.mjs — інший пароль
import { readFileSync, writeFileSync } from "node:fs";
import { encryptConfig, encFile } from "./crypto.mjs";
const root = new URL("..", import.meta.url);
const conf = JSON.parse(readFileSync(new URL("private/config.json", root), "utf8"));
const password = process.env.PASSWORD || readFileSync(new URL("private/password.txt", root), "utf8").trim();
if (password.length < 12) console.warn("Увага: короткий пароль легко підібрати перебором.");
writeFileSync(new URL("docs/config.enc.js", root), encFile(await encryptConfig(conf, password)));
console.log("docs/config.enc.js оновлено");
