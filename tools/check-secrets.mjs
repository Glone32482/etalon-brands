// Перевіряє, що у файлах для git немає назв із private/secrets.txt (по одній на рядок).
// Запуск: node tools/check-secrets.mjs [файли…]; без аргументів — усі файли, які git бере в коміт.
// Короткі слова (до 4 літер) шукаються як окреме слово, довші — як частина тексту; регістр не важливий.
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
const root = new URL("..", import.meta.url);
const list = new URL("private/secrets.txt", root);
if (!existsSync(list)) { console.error("Немає private/secrets.txt — перевірку пропущено."); process.exit(0); }
const words = readFileSync(list, "utf8").split("\n").map(s => s.trim()).filter(s => s && !s.startsWith("#"));
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const res = words.map(w => [w, new RegExp(w.length <= 4 ? `(?<![\\p{L}\\p{N}])${esc(w)}(?![\\p{L}\\p{N}])` : esc(w), "iu")]);
const files = process.argv.length > 2 ? process.argv.slice(2)
  : execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {cwd: root, encoding: "utf8"}).split("\n").filter(Boolean);
let bad = 0;
for (const f of files) {
  if (/\.(woff2|png|jpg|xlsx)$/i.test(f) || f.endsWith("xlsx.full.min.js")) continue;
  const path = new URL(f, root); if (!existsSync(path)) continue;
  readFileSync(path, "utf8").split("\n").forEach((line, i) => {
    for (const [w, re] of res) if (re.test(line)) { bad++; console.log(`${f}:${i + 1}: «${w}»`); }
  });
}
if (bad) { console.error(`Знайдено ${bad} збігів — прибери назви перед комітом.`); process.exit(1); }
console.log(`ok: ${files.length} файлів без назв зі списку (${words.length} слів)`);
