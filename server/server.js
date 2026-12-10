const path = require("path");
const express = require("express");
const questions = require("./questions.json"); // локальні дані: 10 питань

const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, ".."); // корінь проєкту quiz-app

// Максимум питань за один запит (захист від надто великих значень amount)
const MAX_AMOUNT = 50;

const app = express();

// Безпека (практика 15)

// Не розкриваємо, що сервер працює на Express (заголовок X-Powered-By)
app.disable("x-powered-by");

// Content-Security-Policy: браузер виконує лише скрипти з дозволених джерел і блокує
// вбудовані обробники на кшталт <img onerror="...">. Це другий рубіж захисту від XSS.
// 'unsafe-eval' потрібен Vue у збірці з CDN: вона компілює шаблони з рядків під час роботи.
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://unpkg.com 'unsafe-eval'", // свої скрипти + Vue з CDN
  "style-src 'self' https://fonts.googleapis.com", // свій CSS + CSS шрифтів Google
  "font-src https://fonts.gstatic.com", // самі файли шрифтів
  "img-src 'self' data:",
  "connect-src 'self'", // fetch лише на наш сервер
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'", // сторінку не можна вбудувати в чужий iframe
].join("; ");

app.use((req, res, next) => {
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("X-Content-Type-Options", "nosniff"); // браузер не вгадує тип файлу
  res.setHeader("Referrer-Policy", "no-referrer"); // не передаємо адресу сторінки далі
  next();
});

// Журнал запитів у терміналі: видно, що браузер справді звертається до localhost
app.use((req, res, next) => {
  console.log(`${req.method} ${req.url}`);
  next();
});

// ===== Статичні файли =====
// Роздаємо лише потрібне, а не весь проєкт: тека server/ і node_modules лишаються закритими.
// Якщо в проєкті є інші теки (наприклад, img/), додайте для них рядок app.use(...)
app.use("/css", express.static(path.join(ROOT, "css")));
app.use("/js", express.static(path.join(ROOT, "js")));
app.get(["/", "/index.html"], (req, res) => {
  res.sendFile(path.join(ROOT, "index.html"));
});

// ===== API =====

// Перемішує масив (алгоритм Фішера-Єйтса), повертає новий масив
function shuffle(array) {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// GET /api/questions?amount=10&category=18
// Повертає об'єкт у тому самому форматі, що й Open Trivia DB: { response_code, results },
// тому клієнтський код обробки відповіді лишається без змін.
//   amount   - скільки питань повернути (за замовчуванням 10);
//   category - фільтр за id категорії (необов'язковий);
//   response_code 0 - успіх, 1 - для такої категорії немає питань (як в Open Trivia DB).
app.get("/api/questions", (req, res) => {
  const amount = req.query.amount === undefined ? 10 : Number(req.query.amount);
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_AMOUNT) {
    return res.status(400).json({
      error: `Параметр amount має бути цілим числом від 1 до ${MAX_AMOUNT}`,
    });
  }

  const { category } = req.query;
  const filtered = category
    ? questions.filter((q) => q.category === String(category))
    : questions;
  const results = shuffle(filtered).slice(0, amount);

  res.json({ response_code: results.length > 0 ? 0 : 1, results });
});

// GET /api/questions/:id - одне питання за id або 404
app.get("/api/questions/:id", (req, res) => {
  const question = questions.find((q) => String(q.id) === req.params.id);
  if (!question) {
    return res.status(404).json({ error: "Питання не знайдено" });
  }
  res.json(question);
});

// ===== Усе інше: 404 у форматі JSON (а не порожня відповідь чи "зависання") =====
app.use((req, res) => {
  res.status(404).json({ error: "Не знайдено" });
});

const server = app.listen(PORT, () => {
  console.log(`Сервер запущено на http://localhost:${PORT}`);
});

// Зрозуміле повідомлення, якщо порт уже зайнятий (наприклад, сервер запущено вдруге)
server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(
      `Порт ${PORT} уже зайнятий. Зупиніть попередній сервер (Ctrl+C) або задайте інший порт: PORT=3001 npm start`,
    );
  } else {
    console.error(error);
  }
  process.exit(1);
});
