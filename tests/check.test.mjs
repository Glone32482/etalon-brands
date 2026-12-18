// Тест блоку check з docs/app.js на вигаданих назвах (tests/fixtures/config.json). Запуск з кореня проєкту: node --test tests
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../docs/app.js", import.meta.url), "utf8");
const CONF = JSON.parse(readFileSync(new URL("fixtures/config.json", import.meta.url), "utf8"));
const code = html.slice(html.indexOf("// check:start"), html.indexOf("// check:end"));
const C = new Function("CONF", code + "; return {fold, core, knownBrands, brandMatch, buildIndex, classify, detectColumns, guessRole, isActive, FIELDS, CHAIN_BRANDS};")(CONF);

test("нормалізація: регістр, ru/uk, номер, загальні слова", () => {
  assert.equal(C.core("Аптека №85"), "");
  assert.equal(C.core("АПТЕКА"), "");
  assert.equal(C.core("Сяємо здоров'ям"), C.core("СЯЕМО ЗДОРОВЬЯМ"));
  assert.equal(C.core("Аптека 3-6-5"), "3 6 5");
  assert.equal(C.core("ТОВ «Листок» № 2523"), "ЛИСТОК");
  assert.equal(C.core("AПТЕКА СОНЯЧНОГО РАНКУ"), "СОНЯЧНОГО РАНКУ");   // латинська A
});

test("порівняння брендів", () => {
  assert.equal(C.brandMatch("Аптека дешевих цін", "АПТЕКА ДЕШЕВЫХ ЦЕН"), "same");
  assert.equal(C.brandMatch("Аптека зелених ц...", "АПТЕКА ЗЕЛЕНИХ ЦЕН"), "similar");
  assert.equal(C.brandMatch("Аптека добрые ц... №1", "АПТЕКА ДОБРЫЕ ЦЕНЫ №1"), "similar");
  assert.equal(C.brandMatch("Аптечная сеть 365", "АПТЕКА 3-6-5"), "similar");
  assert.equal(C.brandMatch("Аптека K.M", "К.М."), "same");
  assert.equal(C.brandMatch("Міська весела аптека", "ГОРОДСКАЯ ВЕСЕЛАЯ АПТЕКА"), "similar");
  assert.equal(C.brandMatch("Не брендовані аптеки", "ЛИСТОК"), "generic");
  assert.equal(C.brandMatch("Аптечная сеть 365", "НАЙКРАЩА АПТЕКА КВАРТАЛУ АПТЕКА 3-6-5"), "similar");
  assert.equal(C.brandMatch("Весела аптека", "ВЕСЕЛАЯ АПТЕКА"), "similar");
  assert.equal(C.brandMatch("АДЦ", "АПТЕКА ДЕШЕВЫХ ЦЕН"), "similar");
  assert.equal(C.brandMatch("Листок №12, Київ", "ЛИСТОК"), "similar");
  assert.equal(C.brandMatch("Аптека Сонячного Ранку", "АПТЕКА СОНЯЧНОГО РАНКУ"), "same");
  assert.equal(C.brandMatch("Аптека №5", "ЛИСТОК"), "generic");
  assert.equal(C.brandMatch("Біла лілія", "ЛИСТОК"), "diff");
  assert.equal(C.brandMatch("Весна", "ВЕСНА"), "same");
  assert.equal(C.brandMatch("Х", "У", {"Х|У": true}), "similar");
});

test("визначення ролей джерел", () => {
  assert.equal(C.guessRole("Головне24"), "main");
  assert.equal(C.guessRole("Агрегатор"), "s1");
  assert.equal(C.guessRole("Агрегатор (парсер)"), "");
  assert.equal(C.guessRole("еАгрегатор.юа"), "s1");   // перевіряльник може зняти роль у налаштуваннях
  assert.equal(C.guessRole("Здравиця Плюс"), "s4");
  assert.equal(C.guessRole("МБ"), "s2");
  assert.equal(C.guessRole("АСР"), "s5");
  assert.equal(C.guessRole("Інше"), "");
});

const H = ["ID аптеки источника", "Источник", "Корпорация", "ID корпорации", "ID аптеки в базе источника", "Код 1С", "Название из источника",
  "ID эталонной аптеки", "Бренд эталонной аптеки", "Активна"];
const rows = [
  [1, "Головне24", "ПАРТНЕР А", 7, "a1", "001", "Аптека Сонячного Ранку", 100, "АПТЕКА СОНЯЧНОГО РАНКУ", "true"],   // ok
  [2, "Головне24", "ПАРТНЕР Б", 8, "b1", "002", "Аптека Біла лілія", 200, "ЛИСТОК", "true"],       // помилка основного джерела: Листок підтверджує еталон
  [3, "Головне24", "ПАРТНЕР В", 9, "c1", "003", "Аптека дешевих цін", 300, "ВЕСНА", "true"],          // помилка еталону: МБ підтверджує основне джерело
  [4, "Головне24", "ПАРТНЕР Г", 10, "d1", "", "Аптека Затишок", 400, "РИТМ", "true"],                    // ручна: інших джерел немає
  [5, "Головне24", "ПАРТНЕР Г", 10, "d2", "", "Аптека №7", 500, "РИТМ", "true"],                        // ручна: назва без бренду
  [6, "Головне24", "ПАРТНЕР Г", 10, "d3", "", "Ритм", 600, "РИТМ", "false"],                           // неактивна
  [7, "Головне24", "ПАРТНЕР Г", 10, "d4", "", "Ритм", null, "", "true"],                                // не зіставлена
  [20, "Листок", "", "", "", "", "Листок №2523", 200, "ЛИСТОК", "true"],
  [21, "Листок", "", "", "", "", "Аптека №8642", 500, "РИТМ", "true"],   // номер без бренду — не доказ
  [30, "МБ", "", "", "", "", "Аптека №15", 300, "ВЕСНА", "true"],
  [31, "Агрегатор", "", "", "", "", "Аптека дешевих цін", 300, "ВЕСНА", "true"],
  [40, "Інше", "", "", "", "", "Щось", 400, "РИТМ", "true"],
];

test("зведена таблиця й висновки", () => {
  const map = C.detectColumns(H, C.FIELDS);
  assert.equal(map.extId, 4); assert.equal(map.active, 9);
  const roleOf = {}; for (const r of rows) roleOf[r[1]] = C.guessRole(r[1]);
  const {rows: out, warn} = C.buildIndex([{map, rows}], roleOf, C.CHAIN_BRANDS, null);
  assert.equal(out.length, 5); assert.equal(warn.inactive, 1); assert.equal(warn.noEtalon, 1);
  const st = Object.fromEntries(out.map(r => [r.srcId, C.classify(r, {}, ["АПТЕКА ДЕШЕВЫХ ЦЕН"])]));
  assert.equal(st[1].status, "ok");
  assert.equal(st[2].status, "partner");
  assert.equal(st[3].status, "etalon"); assert.equal(st[3].proposed, "АПТЕКА ДЕШЕВЫХ ЦЕН");
  assert.equal(st[4].status, "manual");
  assert.equal(st[5].status, "manual");
  assert.deepEqual(out.find(r => r.srcId === "2").others.s3, [{name: "Листок №2523", brand: "Листок №2523", source: "Листок"}]);
});

test("ID еталону через «Аптеки источников» і бренд з еталонного файлу", () => {
  const h = ["ID аптеки источника", "Источник", "Название из источника", "Активна"];
  const map = C.detectColumns(h, C.FIELDS);
  const etalon = {brands: new Map([["100", "АПТЕКА СОНЯЧНОГО РАНКУ"]]), links: new Map([["Головне24:15474", "100"]])};
  const {rows: out, warn} = C.buildIndex([{map, rows: [[15474, "Головне24", "Аптека Сонячного Ранку", true]]}], {"Головне24": "main"}, C.CHAIN_BRANDS, etalon);
  assert.equal(out[0].etalonId, "100"); assert.equal(out[0].etalonBrand, "АПТЕКА СОНЯЧНОГО РАНКУ"); assert.equal(warn.linkedByEtalonFile, 1);
  assert.equal(C.isActive("Активна"), true); assert.equal(C.isActive("false"), false);
});

test("готова зведена таблиця: #N/A і колонки брендів", () => {
  const h = ["ID аптеки источника", "Источник", "Партнер Головне", "ID партнера Головне", "ID аптеки Головне", "Код аптеки партнера", "Название из источника (Бренд)",
    "ID эталонной аптеки", "Бренд эталонной аптеки", "Бренд Агрегатор", "Бренд МБ", "Бренд Листок", "Бренд Здравиця", "Бренд АСР"];
  const map = C.detectColumns(h, C.FIELDS);
  assert.deepEqual([map.corp, map.corpId, map.extId, map.code1c, map.name, map.b_s5], [2, 3, 4, 5, 6, 13]);
  const rows = [[1, "Головне.юа", "Мережа Альфа", 373, 9, 5, "АПТЕКА 7І", 100, "КВАРЦ", "Аптека Кварц", "#N/A", "#N/A", "#N/A", "#N/A"],
                [2, "Головне.юа", "Аптека 365", 4, 8, 6, "Аптека зелених ц...", 200, "АПТЕКА 3-6-5", "Аптека зелених ц..", "#N/A", "#N/A", "#N/A", "#N/A"]];
  const {rows: out} = C.buildIndex([{map, rows}], {"Головне.юа": C.guessRole("Головне.юа")}, C.CHAIN_BRANDS, null);
  assert.deepEqual(Object.keys(out[0].others), ["s1"]);
  assert.equal(C.classify(out[0], {}, []).status, "partner");
  const r2 = C.classify(out[1], {}, ["АПТЕКА 3-6-5", "АПТЕКА ЗЕЛЕНИХ ЦЕН"]);
  assert.deepEqual([r2.status, r2.proposed], ["etalon", "АПТЕКА ЗЕЛЕНИХ ЦЕН"]);
});
