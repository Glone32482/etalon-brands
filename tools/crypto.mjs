// Шифрування налаштувань: PBKDF2-SHA256 (600 000 ітерацій) → ключ AES-256-GCM. Той самий алгоритм у docs/unlock.js.
const ITER = 600000, b64 = u => Buffer.from(u).toString("base64");
export async function encryptConfig(conf, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({name: "PBKDF2", salt, iterations: ITER, hash: "SHA-256"}, base, {name: "AES-GCM", length: 256}, false, ["encrypt"]);
  const ct = await crypto.subtle.encrypt({name: "AES-GCM", iv}, key, new TextEncoder().encode(JSON.stringify(conf)));
  return {v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct))};
}
export const encFile = blob => "// Зашифровані налаштування інструмента (назви джерел, адреса адмінки). Створено tools/encrypt-config.mjs.\nwindow.CONF_ENC = " + JSON.stringify(blob) + ";\n";
