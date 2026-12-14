// Проверка статических данных без запуска сервера и без подключения к БД.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const data = path.join(__dirname, "..", "IronLanguage.Web", "Data");
const read = file => fs.readFileSync(path.join(data, file), "utf8");
const { levels } = JSON.parse(read("word-connect/levels.json"));

// Как в scripts/generate-crosswords.cjs: внутри кавычек возможны запятые и переносы.
const rows = read("ossetian-russian-dictionary.csv")
  .match(/(?:[^\r\n"]|"(?:[^"]|"")*")+/g)
  .map(line => line.match(/(?:"(?:[^"]|"")*"|[^,]*)(?:,|$)/g)
    .filter(Boolean)
    .map(field => field.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"')));
const normalize = text => text.replace(/[\u0301\uFEFF]/g, "").replace(/æ/gi, "ӕ").trim();

const rings = new Set(), answers = new Set(), meanings = new Set();
const stages = [
  // Последний уровень, буквы круга, слова на поле
  [2, 3, 2], [8, 4, 2], [10, 4, 3], [20, 5, 3],
  [33, 6, 4], [35, 6, 5], [47, 7, 5], [50, 7, 6]
];

assert.equal(levels.length, 50);
for (const [index, { id, letters, words }] of levels.entries()) {
  const title = "Уровень " + id;
  assert.equal(id, index + 1, title);
  const [, tiles, count] = stages.find(([last]) => id <= last);
  assert.match(letters, /^[А-ЯӔ]+$/, title);
  assert.equal(letters.length, tiles, title);
  assert.equal(words.length, count, title);
  const ring = [...letters].sort().join("");
  assert(!rings.has(ring), title + ": повтор набора букв");
  rings.add(ring);
  assert(words.some(w => w.word.length === tiles), title + ": нет слова из всех букв");

  const board = new Map();
  const cellAt = (r, c) => board.get(r + "," + c);
  for (const { word, translation, sourceRow, sourceColumn, row, col, direction } of words) {
    const label = title + ": " + word;
    assert.match(word, /^[А-ЯӔ]{3,7}$/, label);
    assert.match(translation, /^[а-яё-]{2,19}$/, label);
    assert(!answers.has(word) && !meanings.has(translation), label + ": повтор слова или перевода");
    answers.add(word);
    meanings.add(translation);

    assert(Number.isInteger(sourceRow) && sourceRow >= 3 && sourceRow <= rows.length, label);
    assert.equal(sourceColumn, 4, label);
    const record = rows[sourceRow - 1];
    assert.equal(word, normalize(record[sourceColumn]).toUpperCase(), label);
    assert.equal(translation, normalize(record[0].split(",")[0]).toLowerCase(), label);

    assert(Number.isInteger(row) && row >= 0 && Number.isInteger(col) && col >= 0, label);
    assert(["across", "down"].includes(direction), label);
    let remaining = letters;
    for (const [i, letter] of [...word].entries()) {
      assert(remaining.includes(letter), label + ": не хватает букв в круге");
      remaining = remaining.replace(letter, "");
      const r = row + (direction === "down" ? i : 0);
      const c = col + (direction === "across" ? i : 0);
      assert(r < 7 && c < 7, label + ": за границей поля");
      const cell = cellAt(r, c) ?? { r, c, letter };
      assert.equal(cell.letter, letter, label + ": буква на пересечении");
      assert(!cell[direction], label + ": наложение слов");
      cell[direction] = word;
      board.set(r + "," + c, cell);
    }
  }

  // У соседних клеток должно быть общее слово по соответствующей оси.
  const neighbors = new Map(words.map(w => [w.word, []]));
  for (const { r, c, across, down } of board.values()) {
    const right = cellAt(r, c + 1), below = cellAt(r + 1, c);
    if (right) assert(across && right.across === across, title + ": касание по горизонтали");
    if (below) assert(down && below.down === down, title + ": касание по вертикали");
    if (across && down) {
      neighbors.get(across).push(down);
      neighbors.get(down).push(across);
    }
  }
  const reached = new Set([words[0].word]);
  for (const word of reached) {
    for (const other of neighbors.get(word)) reached.add(other);
  }
  assert.equal(reached.size, count, title + ": несвязная сетка");
}

console.log("Уровней: " + rings.size + ". Проверено словарных пар: " + answers.size + ".");
