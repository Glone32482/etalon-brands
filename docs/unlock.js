// Розблокування: пароль → ключ (PBKDF2-SHA256) → розшифровані налаштування (AES-256-GCM) → запуск app.js.
// Ключ (не пароль) зберігається в браузері, тож пароль вводять один раз. Кнопка «Заблокувати» його стирає.
(() => {
  const E = window.CONF_ENC, KEY = "etalon-brands:key";
  const u8 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)), b64 = u => btoa(String.fromCharCode(...u));
  const $ = id => document.getElementById(id);
  async function derive(pw) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
    return new Uint8Array(await crypto.subtle.deriveBits({name: "PBKDF2", salt: u8(E.salt), iterations: E.iter, hash: "SHA-256"}, base, 256));
  }
  async function decrypt(raw) {
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name: "AES-GCM", iv: u8(E.iv)}, key, u8(E.ct))));
  }
  function start(conf) {
    window.CONF = conf;
    for (const el of document.querySelectorAll("[data-c]")) el.textContent = el.dataset.c.split(".").reduce((o, k) => o?.[k], conf) ?? "";
    document.title = "Бренди еталонних аптек · " + conf.main.title;
    $("lock").hidden = true; document.body.classList.remove("locked");
    const s = document.createElement("script"); s.src = "app.js"; document.body.append(s);
  }
  async function tryStored() {
    const [k, salt] = (localStorage.getItem(KEY) || "").split("|");
    if (!k || salt !== E.salt) return false;
    try { start(await decrypt(u8(k))); return true; } catch { localStorage.removeItem(KEY); return false; }
  }
  $("lockForm").onsubmit = async e => {
    e.preventDefault();
    const pw = $("lockPw").value, btn = $("lockBtn"); if (!pw) return;
    btn.disabled = true; $("lockErr").textContent = "Перевіряю…";
    try {
      const raw = await derive(pw), conf = await decrypt(raw);
      localStorage.setItem(KEY, b64(raw) + "|" + E.salt);
      $("lockErr").textContent = ""; start(conf);
    } catch { $("lockErr").textContent = "Невірний пароль"; $("lockPw").select(); }
    btn.disabled = false;
  };
  if (!E) { $("lockErr").textContent = "Немає файлу налаштувань config.enc.js"; return; }
  if (!crypto.subtle) { $("lockErr").textContent = "Браузер не дає шифрування на цій адресі: відкрийте сторінку через https або localhost"; return; }
  tryStored().then(ok => { if (!ok) { $("lock").hidden = false; $("lockPw").focus(); } });
})();
