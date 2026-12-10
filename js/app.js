console.log("app.js підключено");

// Налаштування таймера (практика 12)

// Скільки секунд дається на відповідь (для швидкої перевірки можна тимчасово поставити 5)
const QUESTION_TIME_SECONDS = 15;
// Розмір canvas у CSS-пікселях (має збігатися зі стилем .timer__canvas у CSS)
const TIMER_SIZE = 96;

// Сховища даних (практика 11)

// Режим сховища: 'localStorage' (етап 1) або 'indexedDB' (етап 2, з міграцією)
const STORAGE_MODE = "indexedDB";

const LS_KEY = "quizResults"; // ключ localStorage з масивом результатів
const LS_MIGRATED_KEY = "quizResultsMigrated"; // прапорець: міграцію вже виконано
const DB_NAME = "QuizDB";
const DB_VERSION = 1;
const STORE_NAME = "results";

// localStorage

// Зберігає масив результатів у localStorage як JSON-рядок
function saveToLocalStorage(items) {
  localStorage.setItem(LS_KEY, JSON.stringify(items));
}

// Читає масив результатів із localStorage; пошкоджені дані не ламають застосунок,
// а дають порожній список
function loadFromLocalStorage() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error("Пошкоджені дані в localStorage:", error);
    return [];
  }
}

// IndexedDB

// Відкриває базу. onupgradeneeded спрацьовує лише при створенні бази або підвищенні версії:
// саме тут створюється object store з автоінкрементним ключем id
function openDB() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB недоступна в цьому браузері"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, {
          keyPath: "id",
          autoIncrement: true,
        });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// З'єднання з базою відкривається один раз і використовується повторно
let dbPromise = null;
function getDB() {
  if (!dbPromise) {
    dbPromise = openDB().catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

// Додає або оновлює запис (put): без id створює новий, з наявним id оновлює.
// Повертає ключ запису (id)
async function addResult(item) {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const request = tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Повертає всі записи сховища (транзакція readonly)
async function getAllResults() {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Практика 13: повертає один запис за ключем id (або null, якщо такого немає)
async function getOneResult(id) {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).get(id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

// Видаляє запис за ключем id
async function deleteResult(id) {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Одноразова міграція: якщо store порожній, а в localStorage є збережені результати,
// переносить їх в IndexedDB і ставить прапорець, щоб не дублювати при наступних запусках.
// Старі дані в localStorage лишаються як резервна копія. Повертає кількість перенесених записів
async function migrateFromLocalStorage() {
  if (localStorage.getItem(LS_MIGRATED_KEY) === "true") return 0;

  const oldItems = loadFromLocalStorage();
  if (oldItems.length === 0) return 0;

  const existing = await getAllResults();
  if (existing.length > 0) return 0;

  for (const item of oldItems) {
    await addResult(item);
  }
  localStorage.setItem(LS_MIGRATED_KEY, "true");
  return oldItems.length;
}

// Єдиний інтерфейс: застосунок не знає, яке сховище активне

// Повертає всі збережені результати
async function loadResults() {
  if (STORAGE_MODE === "localStorage") return loadFromLocalStorage();
  return getAllResults();
}

// Практика 13: повертає один результат за id (для сторінки деталей)
async function loadOneResult(id) {
  if (STORAGE_MODE === "localStorage") {
    return loadFromLocalStorage().find((r) => r.id === id) || null;
  }
  return getOneResult(id);
}

// Зберігає новий результат і повертає його id
// (для localStorage id призначаємо самі: максимальний + 1)
async function storeResult(item) {
  if (STORAGE_MODE === "localStorage") {
    const items = loadFromLocalStorage();
    const id = items.reduce((max, r) => Math.max(max, r.id), 0) + 1;
    items.push({ ...item, id });
    saveToLocalStorage(items);
    return id;
  }
  return addResult(item);
}

// Видаляє результат за id
async function eraseResult(id) {
  if (STORAGE_MODE === "localStorage") {
    saveToLocalStorage(loadFromLocalStorage().filter((r) => r.id !== id));
    return;
  }
  await deleteResult(id);
}

// Практика 13: сховище ініціалізується один раз при старті. У режимі IndexedDB спершу
// виконується міграція. Проміс повертає текст помилки (або порожній рядок, якщо все гаразд),
// а кожна «сторінка», що читає дані, чекає на нього перед запитом до сховища
const storageReady = (async () => {
  try {
    if (STORAGE_MODE === "indexedDB") {
      const moved = await migrateFromLocalStorage();
      if (moved > 0) {
        console.log(
          `Міграція: перенесено ${moved} результатів з localStorage в IndexedDB`,
        );
      }
      await getDB();
    }
    return "";
  } catch (error) {
    console.error(error);
    return "Не вдалося відкрити локальне сховище браузера. Можливо, воно вимкнене або увімкнено приватний режим. Результати не зберігатимуться між перезавантаженнями.";
  }
})();

// Відсоток правильних відповідей одного збереженого результату
const resultPercent = (r) => (r.total ? calcScorePercent(r.score, r.total) : 0);

// Форматує ISO-дату у зрозумілий вигляд
const formatDate = (iso) => new Date(iso).toLocaleString("uk-UA");

// Питання вікторини (практики 9-10)

// Категорії питань (id збігаються з Open Trivia Database; порожній id = будь-яка категорія)
const CATEGORIES = [
  { id: "", name: "Будь-яка категорія" },
  { id: "9", name: "Загальні знання" },
  { id: "17", name: "Наука і природа" },
  { id: "18", name: "Комп'ютери" },
  { id: "19", name: "Математика" },
  { id: "21", name: "Спорт" },
  { id: "22", name: "Географія" },
  { id: "23", name: "Історія" },
  { id: "27", name: "Тварини" },
];

const isKnownCategory = (id) => CATEGORIES.some((c) => c.id === id);
const getCategoryName = (id) =>
  (CATEGORIES.find((c) => c.id === id) || CATEGORIES[0]).name;

// Практика 14: адреса API. Раніше тут був зовнішній https://opentdb.com/api.php (практика 9),
// тепер запит іде на власний Node.js-сервер (server/server.js) за відносною адресою.
// Категорія додається, якщо її обрано
const API_BASE_URL = "/api/questions?amount=10";
const buildApiUrl = (category) =>
  category ? `${API_BASE_URL}&category=${category}` : API_BASE_URL;

// Будує об'єкт питання; correctIndex - індекс правильної відповіді в options
const buildQuestion = (id, question, options, answer) => ({
  id,
  question,
  options,
  answer,
  correctIndex: options.indexOf(answer),
});

// Локальні питання: запасні, показуються, якщо перший запит до API не вдався
const localQuestions = [
  buildQuestion(
    1,
    "Яка мова розмітки використовується для структури вебсторінок?",
    ["HTML", "CSS", "Python", "SQL"],
    "HTML",
  ),
  buildQuestion(
    2,
    "Яка мова відповідає за стилі сторінки?",
    ["HTML", "CSS", "JavaScript", "Java"],
    "CSS",
  ),
  buildQuestion(
    3,
    "Яка мова робить вебсторінки інтерактивними?",
    ["XML", "JavaScript", "SQL", "Markdown"],
    "JavaScript",
  ),
  buildQuestion(
    4,
    "Який тег позначає головний заголовок сторінки?",
    ["header", "title", "h1", "main"],
    "h1",
  ),
  buildQuestion(
    5,
    "Яка CSS-технологія створює двовимірну сітку?",
    ["Flexbox", "Float", "Position", "Grid"],
    "Grid",
  ),
];

// Стрілкова функція: переводить кількість правильних відповідей у відсотки
const calcScorePercent = (correctCount, total) =>
  Math.round((correctCount / total) * 100);

// Розкодовує HTML-сутності (&quot;, &#039; тощо) у звичайний текст
const decodeHtml = (text) =>
  new DOMParser().parseFromString(text, "text/html").documentElement
    .textContent;

// Перемішує масив (алгоритм Фішера-Єйтса), повертає новий масив
function shuffle(array) {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// Перетворює питання з API у формат застосунку, розкодовуючи HTML-сутності
function convertApiQuestion(item, index) {
  const answer = decodeHtml(item.correct_answer);
  const options = shuffle([...item.incorrect_answers.map(decodeHtml), answer]);
  return buildQuestion(index + 1, decodeHtml(item.question), options, answer);
}

// Canvas-таймер (практика 12)

// Компонент таймера. Props: duration (секунд на відповідь), running (чи йде відлік).
// Малює на Canvas коло-доріжку, дугу залишку часу й число секунд у центрі.
// Дуга зменшується щокадру в циклі requestAnimationFrame; коли час вийшов,
// компонент повідомляє батьківському події timeout
const CountdownTimer = {
  name: "CountdownTimer",
  props: {
    duration: { type: Number, required: true },
    running: { type: Boolean, default: true },
  },
  emits: ["timeout"],
  data() {
    // Реактивним робимо лише ціле число секунд (для aria-label),
    // а точний залишок часу зберігаємо як звичайну властивість, щоб не перемальовувати Vue щокадру
    return { secondsLeft: this.duration };
  },
  created() {
    this.remaining = this.duration; // залишок часу в секундах (дробове число)
    this.lastTime = null; // мітка часу попереднього кадру
    this.frameId = null; // id запиту requestAnimationFrame
    this.ctx = null;
  },
  mounted() {
    // Обираємо розмір canvas з урахуванням щільності пікселів екрана, щоб дуга була чіткою
    const canvas = this.$refs.canvas;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = TIMER_SIZE * ratio;
    canvas.height = TIMER_SIZE * ratio;
    this.ctx = canvas.getContext("2d");
    this.ctx.scale(ratio, ratio);

    // Canvas не вміє читати CSS-змінні напряму, тому беремо кольори з :root один раз
    const styles = getComputedStyle(document.documentElement);
    const readColor = (name, fallback) =>
      styles.getPropertyValue(name).trim() || fallback;
    this.colors = {
      track: readColor("--color-primary-track", "#e9d5ff"),
      arc: readColor("--color-primary", "#5b21b6"),
      danger: readColor("--color-wrong-border", "#991b1b"),
      text: readColor("--color-text", "#1f1a2e"),
    };

    this.draw();
    if (this.running) this.start();
  },
  // Зупиняємо цикл анімації, коли компонент зникає з екрана
  beforeUnmount() {
    this.stop();
  },
  // Практика 13: сторінку вікторини кешує <keep-alive>. Коли користувач переходить на іншу
  // «сторінку», відлік ставиться на паузу, а при поверненні продовжується
  deactivated() {
    this.stop();
  },
  activated() {
    if (this.running && this.remaining > 0) this.start();
  },
  watch: {
    // Відповідь дано (running = false) - зупиняємо відлік, дуга лишається на місці
    running(value) {
      if (value) {
        this.start();
      } else {
        this.stop();
        this.draw();
      }
    },
  },
  methods: {
    // Запускає цикл requestAnimationFrame: оновлює залишок, перемальовує кадр,
    // планує наступний. Приріст часу обмежено 100 мс, тож на прихованій вкладці
    // (коли браузер призупиняє кадри) таймер фактично стоїть
    start() {
      this.stop();
      this.lastTime = null;
      const tick = (now) => {
        if (this.lastTime !== null) {
          const delta = Math.min(now - this.lastTime, 100) / 1000;
          this.remaining = Math.max(0, this.remaining - delta);
        }
        this.lastTime = now;
        this.secondsLeft = Math.ceil(this.remaining);
        this.draw();

        if (this.remaining <= 0) {
          this.frameId = null;
          this.$emit("timeout");
          return;
        }
        this.frameId = requestAnimationFrame(tick);
      };
      this.frameId = requestAnimationFrame(tick);
    },
    // Зупиняє цикл анімації
    stop() {
      if (this.frameId !== null) {
        cancelAnimationFrame(this.frameId);
        this.frameId = null;
      }
    },
    // Малює один кадр: очищає canvas, малює доріжку, дугу залишку часу та число секунд
    draw() {
      const ctx = this.ctx;
      if (!ctx) return;

      const center = TIMER_SIZE / 2;
      const radius = center - 8;
      const fraction = this.remaining / this.duration; // частка часу, що залишилась (від 1 до 0)
      const startAngle = -Math.PI / 2; // початок угорі

      ctx.clearRect(0, 0, TIMER_SIZE, TIMER_SIZE);
      ctx.lineWidth = 8;
      ctx.lineCap = "round";

      // Доріжка: повне коло
      ctx.strokeStyle = this.colors.track;
      ctx.beginPath();
      ctx.arc(center, center, radius, 0, Math.PI * 2);
      ctx.stroke();

      // Дуга залишку часу: чим менше часу, тим коротша дуга; менше 30% - червона
      if (fraction > 0) {
        ctx.strokeStyle = fraction > 0.3 ? this.colors.arc : this.colors.danger;
        ctx.beginPath();
        ctx.arc(
          center,
          center,
          radius,
          startAngle,
          startAngle + Math.PI * 2 * fraction,
        );
        ctx.stroke();
      }

      // Число секунд у центрі
      ctx.fillStyle = this.colors.text;
      ctx.font = "800 28px Nunito, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(this.secondsLeft), center, center);
    },
  },
  template: `
    <div class="timer" role="timer" :aria-label="'Залишилось ' + secondsLeft + ' с'">
      <canvas ref="canvas" class="timer__canvas" aria-hidden="true"></canvas>
      <p class="timer__label">Час на відповідь</p>
    </div>
  `,
};

// Компонент одного питання. Props: question, options, correctIndex, timeLimit.
// Локальний реактивний стан selectedIndex; про вибір повідомляє подією answer(selectedIndex).
// Якщо час вийшов, подія answer приходить з індексом -1 (відповіді немає)
const QuizQuestion = {
  name: "QuizQuestion",
  components: { CountdownTimer },
  props: {
    question: { type: String, required: true },
    options: { type: Array, required: true },
    correctIndex: { type: Number, required: true },
    timeLimit: { type: Number, default: QUESTION_TIME_SECONDS },
  },
  emits: ["answer"],
  data() {
    return { selectedIndex: null };
  },
  computed: {
    // Похідне значення: чи вже обрано відповідь (або вийшов час)
    answered() {
      return this.selectedIndex !== null;
    },
  },
  methods: {
    // Фіксує вибір і передає його батьківському компоненту
    choose(index) {
      if (this.answered) return;
      this.selectedIndex = index;
      this.$emit("answer", index);
    },
    // Час вийшов - питання закривається без відповіді
    timeUp() {
      if (this.answered) return;
      this.selectedIndex = -1;
      this.$emit("answer", -1);
    },
    // CSS-клас кнопки залежно від стану (правильна / помилкова)
    optionClass(index) {
      if (!this.answered) return "";
      if (index === this.correctIndex) return "answer-btn--correct";
      if (index === this.selectedIndex) return "answer-btn--wrong";
      return "";
    },
  },
  template: `
    <div class="quiz-question">
      <countdown-timer :duration="timeLimit" :running="!answered" @timeout="timeUp"></countdown-timer>
      <fieldset class="quiz-fieldset">
        <legend class="question-text">{{ question }}</legend>
        <div class="answers-grid" :class="{ 'answers-grid--locked': answered }">
          <button
            v-for="(option, index) in options"
            :key="option"
            type="button"
            class="answer-btn"
            :class="optionClass(index)"
            :aria-disabled="answered"
            @click="choose(index)"
          >
            {{ option }}
            <span v-if="answered && index === correctIndex" class="answer-status"><span aria-hidden="true">✓</span> Правильно</span>
            <span v-else-if="answered && index === selectedIndex" class="answer-status"><span aria-hidden="true">✗</span> Неправильно</span>
          </button>
        </div>
      </fieldset>
    </div>
  `,
};

// Практика 13: клієнтський роутер (hash-based, без фреймворку)

const routes = [
  { path: "/", view: "HomeView", title: "Головна" },
  { path: "/quiz", view: "QuizView", title: "Вікторина" },
  { path: "/results", view: "ResultsView", title: "Результати" },
  {
    path: "/results/:id",
    view: "ResultDetailView",
    title: "Деталі результату",
  },
];

// Поточний маршрут. Це єдине місце, де роутер «зустрічається» з Vue
const route = Vue.reactive({
  path: "/",
  view: "HomeView",
  params: {},
  query: {},
});

// Зіставляє шлях із таблицею маршрутів: розбиває обидва рядки на сегменти по / і порівнює
// їх, а для сегментів виду :id запам'ятовує значення. Якщо збігу немає, повертає null
function matchRoute(path) {
  const pathParts = path.split("/").filter(Boolean);
  for (const item of routes) {
    const routeParts = item.path.split("/").filter(Boolean);
    if (routeParts.length !== pathParts.length) continue;
    const params = {};
    const isMatch = routeParts.every((part, i) => {
      if (part.startsWith(":")) {
        params[part.slice(1)] = decodeURIComponent(pathParts[i]);
        return true;
      }
      return part === pathParts[i];
    });
    if (isMatch) return { view: item.view, title: item.title, params };
  }
  return null; // маршрут не знайдено - сторінка «Не знайдено»
}

// Підсвічує в меню посилання поточного розділу (aria-current="page")
function updateNav(path) {
  document.querySelectorAll("header nav a[data-link]").forEach((link) => {
    const target = link.getAttribute("href").slice(1);
    const isActive =
      target === "/"
        ? path === "/"
        : path === target || path.startsWith(target + "/");
    if (isActive) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  });
}

// Читає адресу з location.hash, знаходить маршрут і оновлює об'єкт route.
// Викликається при старті та на кожну подію hashchange (у тому числі «назад»/«вперед»)
function renderRoute() {
  const raw = location.hash.slice(1) || "/";
  const [pathPart, queryString = ""] = raw.split("?");
  // Шлях без початкового / (наприклад, старе якірне посилання #question) вважаємо невідомим
  const match = pathPart.startsWith("/") ? matchRoute(pathPart) : null;

  route.path = "/" + pathPart.split("/").filter(Boolean).join("/");
  route.query = Object.fromEntries(new URLSearchParams(queryString));
  route.params = match ? match.params : {};
  route.view = match ? match.view : "NotFoundView";

  document.title = (match ? match.title : "Не знайдено") + " | Вікторина";
  updateNav(route.path);
  window.scrollTo(0, 0);
}

// Клієнтська навігація: змінює хеш (це породжує hashchange і перемальовує контейнер).
// Якщо адреса не змінилась, hashchange не спрацює, тому рендеримо вручну
function navigate(path) {
  const target = "#" + path;
  if (location.hash === target) {
    renderRoute();
  } else {
    location.hash = target;
  }
}

// Перехоплюємо кліки по посиланнях з атрибутом data-link: сторінка не перезавантажується.
// Клік із Ctrl/Cmd/Shift або середньою кнопкою лишаємо браузеру (відкриття в новій вкладці)
document.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-link]");
  if (!link) return;
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey)
    return;
  event.preventDefault();
  navigate(link.getAttribute("href").replace(/^#/, ""));
});

// Кнопки «назад»/«вперед» браузера змінюють хеш, тому слухаємо hashchange
window.addEventListener("hashchange", renderRoute);

// Практика 13: «сторінки» (view)

// Запит на нове проходження: головна сторінка збільшує token і запам'ятовує категорію,
// а сторінка вікторини, помітивши новий token, починає нову гру
const quizRequest = { token: 0, category: "" };

// Головна: стартовий екран із вибором категорії та кнопкою «Почати»
const HomeView = {
  name: "HomeView",
  data() {
    return {
      category: "",
      categories: CATEGORIES,
      seconds: QUESTION_TIME_SECONDS,
    };
  },
  computed: {
    // Категорія передається в адресі (#/quiz?category=18), тож її видно й після F5
    startHref() {
      return "#/quiz" + (this.category ? "?category=" + this.category : "");
    },
  },
  methods: {
    requestQuiz() {
      quizRequest.category = this.category;
      quizRequest.token++;
    },
  },
  template: `
    <section id="start">
      <h2>Ласкаво просимо до вікторини</h2>
      <div class="question-card start-card">
        <p class="question-text">Оберіть категорію та натисніть «Почати»</p>
        <label class="field-label" for="category-select">Категорія питань</label>
        <select id="category-select" class="category-select" v-model="category">
          <option v-for="item in categories" :key="item.id" :value="item.id">{{ item.name }}</option>
        </select>
        <p class="start-hint">10 питань, на кожне по {{ seconds }} секунд. Питання надходять з локального сервера Node.js.</p>
        <div class="quiz-actions">
          <a :href="startHref" data-link class="action-link" @click="requestQuiz">Почати</a>
          <a href="#/results" data-link class="action-link action-link--secondary">Історія результатів</a>
        </div>
      </div>
    </section>
  `,
};

// Вікторина: проходження питань з API. Сторінку кешує <keep-alive>, тому при поверненні
// з іншої «сторінки» вікторина продовжується з того ж місця, а таймер стоїть на паузі
const QuizView = {
  name: "QuizView",
  components: { QuizQuestion },
  data() {
    return {
      started: false,
      handledToken: 0,
      requestId: 0,
      category: "",
      questions: [],
      currentIndex: 0,
      score: 0,
      answeredIds: [],
      lastAnswerCorrect: null,
      // Чи закрилось поточне питання через вичерпаний час
      timedOut: false,
      // Скільки секунд дається на відповідь (передається в компонент через props)
      timeLimit: QUESTION_TIME_SECONDS,
      isFinished: false,
      // round входить у :key компонента, щоб після нового завантаження питань
      // компонент створювався заново і не зберігав старий вибір (і таймер стартував спочатку)
      round: 0,
      loading: false,
      status: { message: "", type: "" },
      // id щойно збереженого результату (для посилання на сторінку деталей) і помилка сховища
      savedResultId: null,
      storageError: "",
    };
  },
  computed: {
    // Питання можна малювати, лише коли вони вже завантажені
    ready() {
      return this.questions.length > 0;
    },
    categoryName() {
      return getCategoryName(this.category);
    },
    // Поточне питання
    current() {
      return this.questions[this.currentIndex];
    },
    questionNumber() {
      return this.currentIndex + 1;
    },
    isLast() {
      return this.currentIndex === this.questions.length - 1;
    },
    // Чи відповіли на поточне питання
    isAnswered() {
      return this.answeredIds.includes(this.current.id);
    },
    // Відсоток правильних відповідей перераховується сам при зміні score
    percent() {
      return calcScorePercent(this.score, this.questions.length);
    },
    feedbackText() {
      if (!this.isAnswered) return "";
      if (this.timedOut) {
        return `⏱ Час вийшов. Правильна відповідь: ${this.current.answer}`;
      }
      return this.lastAnswerCorrect
        ? "✓ Правильно!"
        : `✗ Неправильно. Правильна відповідь: ${this.current.answer}`;
    },
    nextLabel() {
      if (this.isFinished) return "Почати спочатку";
      return this.isLast ? "Показати результат" : "Наступне питання";
    },
  },
  // Викликається щоразу, коли сторінка вікторини стає активною (і при першому показі)
  activated() {
    if (quizRequest.token !== this.handledToken) {
      // Користувач натиснув «Почати» на головній: нова гра з обраною категорією
      this.handledToken = quizRequest.token;
      this.startQuiz(quizRequest.category);
    } else if (!this.started) {
      // Пряме відкриття #/quiz (або F5): категорію беремо з адреси, якщо вона відома
      const fromUrl = route.query.category || "";
      this.startQuiz(isKnownCategory(fromUrl) ? fromUrl : "");
    }
  },
  methods: {
    // Обробник події answer від дочірнього компонента: перевіряє відповідь і оновлює бали.
    // Індекс -1 означає, що час на відповідь вийшов (бал не нараховується)
    onAnswer(selectedIndex) {
      if (this.isAnswered) return;
      this.timedOut = selectedIndex === -1;
      const correct = selectedIndex === this.current.correctIndex;
      if (correct) this.score++;
      this.lastAnswerCorrect = correct;
      this.answeredIds.push(this.current.id);
    },
    // Перехід до наступного питання; після останнього показує результат і зберігає його
    nextQuestion() {
      if (this.isFinished) {
        this.restart();
        return;
      }
      if (this.isLast) {
        this.isFinished = true;
        console.log(
          `Результат: ${this.score} з ${this.questions.length} (${this.percent}%)`,
        );
        this.saveCurrentResult();
        return;
      }
      this.currentIndex++;
      this.lastAnswerCorrect = null;
      this.timedOut = false;
    },
    // Скидає прогрес вікторини (питання лишаються ті самі)
    restart() {
      this.currentIndex = 0;
      this.score = 0;
      this.answeredIds = [];
      this.lastAnswerCorrect = null;
      this.timedOut = false;
      this.isFinished = false;
      this.savedResultId = null;
      this.storageError = "";
      this.round++;
    },
    setStatus(message, type) {
      this.status = { message, type };
    },

    // Зберігає результат щойно завершеної вікторини (практика 11) і запам'ятовує його id
    async saveCurrentResult() {
      const round = this.round;
      try {
        const id = await storeResult({
          date: new Date().toISOString(),
          score: this.score,
          total: this.questions.length,
          category: this.categoryName,
        });
        if (round === this.round) this.savedResultId = id;
      } catch (error) {
        this.storageError =
          "Не вдалося зберегти результат у локальному сховищі. Після перезавантаження він зникне.";
        console.error(error);
      }
    },

    // Завантажує питання обраної категорії з локального сервера (GET /api/questions, практика 14).
    // fetch -> перевірка response.ok -> JSON -> перетворення -> запис у реактивний стан.
    // Помилки HTTP і мережі ловить catch, стан завантаження вимикається у finally
    async startQuiz(category) {
      this.started = true;
      this.category = category;
      this.loading = true;
      this.setStatus("Завантаження питань…", "loading");
      // Номер запиту: відповідь застарілого запиту (його випередив новий) ігнорується
      const requestId = ++this.requestId;

      try {
        const response = await fetch(buildApiUrl(category));

        if (!response.ok) {
          const httpError = new Error(
            `Сервер відповів кодом ${response.status}`,
          );
          if (response.status === 429) {
            httpError.userMessage =
              "Забагато запитів. Зачекайте кілька секунд і натисніть «Оновити питання».";
          }
          throw httpError;
        }

        const data = await response.json();
        console.log("Відповідь API:", data);
        if (requestId !== this.requestId) return;

        // response_code 1: у категорії замало питань для такого запиту
        if (data.response_code === 1) {
          const noResults = new Error("API: у категорії недостатньо питань");
          noResults.userMessage =
            "У цій категорії бракує питань. Оберіть іншу категорію на головній сторінці.";
          throw noResults;
        }
        // API може відповісти статусом 200, але з response_code != 0
        if (
          data.response_code !== 0 ||
          !Array.isArray(data.results) ||
          data.results.length === 0
        ) {
          throw new Error(
            `API не повернув питань (response_code: ${data.response_code})`,
          );
        }

        this.questions = data.results.map(convertApiQuestion);
        this.restart();
        this.setStatus(
          `Завантажено питань з сервера: ${this.questions.length}`,
          "success",
        );
      } catch (error) {
        if (requestId !== this.requestId) return;
        // Якщо питань ще немає зовсім, показуємо запасні локальні, щоб вікторина працювала
        if (!this.ready) {
          this.questions = localQuestions;
          this.restart();
        }
        this.setStatus(
          error.userMessage ||
            "Не вдалося завантажити питання. Переконайтеся, що сервер запущено (npm start), і натисніть «Оновити питання».",
          "error",
        );
        console.error(error);
      } finally {
        if (requestId === this.requestId) this.loading = false;
      }
    },
  },
  template: `
    <div class="view">
      <section id="question">
        <h2>Поточне питання</h2>
        <p class="category-note">Категорія: <strong>{{ categoryName }}</strong></p>

        <div class="api-bar">
          <button type="button" class="action-btn action-btn--secondary" :disabled="loading" @click="startQuiz(category)">Оновити питання</button>
          <p v-if="status.message" class="api-status" :class="'api-status--' + status.type" role="status" aria-live="polite">{{ status.message }}</p>
        </div>

        <div v-if="ready" class="question-card">
          <p class="question-counter">
            <span class="question-counter__label">Питання</span>
            <span class="question-counter__current">{{ questionNumber }}</span>
            <span class="question-counter__total">з {{ questions.length }}</span>
          </p>
          <progress class="progress-bar" :value="questionNumber" :max="questions.length" aria-label="Прогрес проходження вікторини">{{ questionNumber }} з {{ questions.length }}</progress>
          <p class="score">Рахунок: {{ score }} з {{ questions.length }}</p>

          <quiz-question
            v-if="!isFinished"
            :key="round + '-' + current.id"
            :question="current.question"
            :options="current.options"
            :correct-index="current.correctIndex"
            :time-limit="timeLimit"
            @answer="onAnswer"
          ></quiz-question>
          <p v-else class="question-text">Вікторину завершено</p>

          <p v-if="isFinished" class="feedback feedback--result" role="status">Результат: {{ score }} з {{ questions.length }} ({{ percent }}%)</p>
          <p v-else-if="feedbackText" class="feedback" :class="lastAnswerCorrect ? 'feedback--correct' : 'feedback--wrong'" role="status" aria-live="polite">{{ feedbackText }}</p>

          <p v-if="storageError" class="api-status api-status--error" role="alert">{{ storageError }}</p>

          <div class="quiz-actions">
            <button type="button" class="action-btn" :disabled="!isAnswered && !isFinished" @click="nextQuestion">{{ nextLabel }}</button>
            <a v-if="isFinished" href="#/results" data-link class="action-link action-link--secondary">Усі результати</a>
            <a v-if="isFinished && savedResultId" :href="'#/results/' + savedResultId" data-link class="action-link action-link--secondary">Деталі цієї спроби</a>
          </div>
        </div>
      </section>

      <section v-if="ready" id="questions">
        <h2>Усі питання</h2>
        <p id="questions-count" class="questions-count">Усього питань: {{ questions.length }}</p>
        <ul id="questions-list" class="questions-list">
          <li v-for="q in questions" :key="q.id" :data-answer="q.answer" :class="{ answered: answeredIds.includes(q.id) }">{{ q.question }}</li>
        </ul>
      </section>
    </div>
  `,
};

// Картка одного збереженого результату (використовується в обох списках на сторінці результатів)
const ResultCard = {
  name: "ResultCard",
  props: { result: { type: Object, required: true } },
  emits: ["delete"],
  methods: { resultPercent, formatDate },
  template: `
    <article class="history-card">
      <h3>{{ result.score }} з {{ result.total }} ({{ resultPercent(result) }}%)</h3>
      <p>{{ formatDate(result.date) }}</p>
      <p v-if="result.category" class="history-card__meta">{{ result.category }}</p>
      <div class="card-actions">
        <a :href="'#/results/' + result.id" data-link class="detail-link" :aria-label="'Деталі результату від ' + formatDate(result.date)">Деталі</a>
        <button type="button" class="delete-btn" :aria-label="'Видалити результат від ' + formatDate(result.date)" @click="$emit('delete', result.id)">Видалити</button>
      </div>
    </article>
  `,
};

// Результати: історія проходжень зі сховища (практика 11)
const ResultsView = {
  name: "ResultsView",
  components: { ResultCard },
  data() {
    return { results: [], loaded: false, storageError: "" };
  },
  computed: {
    // 5 найкращих результатів: за відсотком, при рівності новіші вище
    bestResults() {
      return [...this.results]
        .sort(
          (a, b) =>
            resultPercent(b) - resultPercent(a) ||
            new Date(b.date) - new Date(a.date),
        )
        .slice(0, 5);
    },
    // Усі спроби від нових до старих
    recentResults() {
      return [...this.results].sort(
        (a, b) => new Date(b.date) - new Date(a.date),
      );
    },
  },
  async created() {
    // Чекаємо на ініціалізацію сховища (міграцію), потім читаємо дані
    this.storageError = await storageReady;
    if (!this.storageError) await this.refresh();
    this.loaded = true;
  },
  methods: {
    async refresh() {
      try {
        this.results = await loadResults();
      } catch (error) {
        this.storageError =
          "Не вдалося прочитати результати з локального сховища.";
        console.error(error);
      }
    },
    // Видаляє результат за id і перемальовує список
    async onDelete(id) {
      try {
        await eraseResult(id);
        await this.refresh();
      } catch (error) {
        this.storageError =
          "Не вдалося видалити результат із локального сховища.";
        console.error(error);
      }
    },
  },
  template: `
    <section id="history">
      <h2>Історія спроб</h2>
      <p v-if="storageError" class="api-status api-status--error" role="alert">{{ storageError }}</p>
      <p v-if="loaded" class="questions-count">Збережено спроб: {{ results.length }}</p>
      <p v-if="loaded && !results.length && !storageError" class="history-empty">Поки що немає збережених результатів. <a href="#/quiz" data-link>Пройдіть вікторину</a> до кінця.</p>

      <template v-if="results.length">
        <p class="list-title">Найкращі результати</p>
        <div class="cards">
          <result-card v-for="r in bestResults" :key="'best-' + r.id" :result="r" @delete="onDelete"></result-card>
        </div>

        <p class="list-title">Усі спроби (від нових до старих)</p>
        <div class="cards">
          <result-card v-for="r in recentResults" :key="'all-' + r.id" :result="r" @delete="onDelete"></result-card>
        </div>
      </template>
    </section>
  `,
};

// Деталі результату: маршрут із параметром /results/:id, шукає запис за id у сховищі
const ResultDetailView = {
  name: "ResultDetailView",
  data() {
    return { result: null, loading: true, storageError: "", route };
  },
  computed: {
    // Параметр з адреси завжди рядок, ключ у сховищі - число
    id() {
      return Number(route.params.id);
    },
    percent() {
      return this.result ? resultPercent(this.result) : 0;
    },
  },
  async created() {
    this.storageError = await storageReady;
    if (!this.storageError) {
      try {
        // Некоректний id (наприклад, abc) не передаємо у сховище: такого запису просто немає
        this.result = Number.isInteger(this.id)
          ? await loadOneResult(this.id)
          : null;
      } catch (error) {
        this.storageError =
          "Не вдалося прочитати результат із локального сховища.";
        console.error(error);
      }
    }
    this.loading = false;
  },
  methods: { formatDate },
  template: `
    <section id="result-detail">
      <h2>Деталі результату</h2>
      <p v-if="storageError" class="api-status api-status--error" role="alert">{{ storageError }}</p>
      <p v-else-if="loading" class="api-status api-status--loading" role="status">Завантаження…</p>

      <div v-else-if="result" class="question-card result-detail">
        <p class="question-counter">
          <span class="question-counter__label">Результат</span>
          <span class="question-counter__current">{{ result.score }}</span>
          <span class="question-counter__total">з {{ result.total }}</span>
        </p>
        <progress class="progress-bar" :value="result.score" :max="result.total" aria-label="Частка правильних відповідей">{{ percent }}%</progress>
        <dl class="detail-list">
          <dt>Правильних відповідей</dt><dd>{{ percent }}%</dd>
          <dt>Дата</dt><dd>{{ formatDate(result.date) }}</dd>
          <dt>Категорія</dt><dd>{{ result.category || 'не вказано' }}</dd>
          <dt>Номер спроби</dt><dd>{{ result.id }}</dd>
        </dl>
        <div class="quiz-actions">
          <a href="#/results" data-link class="action-link action-link--secondary">До всіх результатів</a>
        </div>
      </div>

      <div v-else class="question-card not-found">
        <p class="question-text">Результат №{{ route.params.id }} не знайдено</p>
        <p>Можливо, його було видалено.</p>
        <div class="quiz-actions">
          <a href="#/results" data-link class="action-link">До всіх результатів</a>
        </div>
      </div>
    </section>
  `,
};

// Сторінка «Не знайдено»: показується, коли matchRoute() не знайшла маршрут
const NotFoundView = {
  name: "NotFoundView",
  data() {
    return { route };
  },
  template: `
    <section id="not-found">
      <h2>Сторінку не знайдено</h2>
      <div class="question-card not-found">
        <p class="question-text">Адреси «{{ route.path }}» не існує</p>
        <div class="quiz-actions">
          <a href="#/" data-link class="action-link">На головну</a>
        </div>
      </div>
    </section>
  `,
};

// Запуск застосунку

// Спочатку визначаємо поточний маршрут за адресою, потім монтуємо Vue в контейнер main#app.
// Vue-компонент, назва якого лежить у route.view, рендериться через <component :is>
renderRoute();

Vue.createApp({
  components: {
    HomeView,
    QuizView,
    ResultsView,
    ResultDetailView,
    NotFoundView,
  },
  data() {
    return { route };
  },
}).mount("#app");
