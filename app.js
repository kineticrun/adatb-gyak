// ============================================================
// BEÁLLÍTÁSOK
// ============================================================

const CONFIG = {
  EXAM_QUESTION_COUNT: 60,
  EXAM_DURATION_MINUTES: 30,

  GRADE_THRESHOLDS: [
    { minPercent: 90, label: "Sikeres" },
    { minPercent: 75, label: "Sikeres" },
    { minPercent: 60, label: "Sikeres" },
    { minPercent: 40, label: "Sikertelen" },
    { minPercent: 0, label: "Sikertelen" }
  ],

  PRACTICE_INSTANT_FEEDBACK: true,
  MODULES_FOLDER: "modulok",
  MODULE_FILE_COUNT: 6
};

// ============================================================
// ÁLLAPOT
// ============================================================

const state = {
  questions: [],
  sessionQuestions: [],
  answers: [],
  currentIndex: 0,
  mode: "exam",
  selectedTopic: "",
  secondsLeft: 0,
  timerId: null,
  finished: false
};

const $ = selector => document.querySelector(selector);

const homeScreen = $("#home-screen");
const quizScreen = $("#quiz-screen");
const resultScreen = $("#result-screen");

// ============================================================
// SEGÉDFÜGGVÉNYEK
// ============================================================

function shuffle(items) {
  const result = [...items];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character =>
    ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[character]
  );
}

function showScreen(screen) {
  [homeScreen, quizScreen, resultScreen].forEach(item => {
    item.classList.add("hidden");
  });

  screen.classList.remove("hidden");
  window.scrollTo(0, 0);
}

function topics() {
  return [
    ...new Set(state.questions.map(question => question.fejezet))
  ].sort((a, b) => a.localeCompare(b, "hu"));
}

// ============================================================
// KÉRDÉSEK ELLENŐRZÉSE
// ============================================================

function validateQuestions(data) {
  if (!Array.isArray(data) || !data.length) {
    throw new Error("A kérdéslista üres vagy hibás.");
  }

  return data.map((question, index) => {
    if (
      !question ||
      !question.fejezet ||
      !question.kerdes ||
      !Array.isArray(question.opciok) ||
      question.opciok.length < 2 ||
      !question.helyes_valasz ||
      !question.opciok.includes(question.helyes_valasz)
    ) {
      throw new Error(
        `Hibás kérdésadat a(z) ${index + 1}. kérdésnél.`
      );
    }

    return {
      ...question,
      id: question.id ?? index + 1,
      fejezet: String(question.fejezet),
      kerdes: String(question.kerdes),
      opciok: question.opciok.map(String),
      helyes_valasz: String(question.helyes_valasz),
      magyarazat: String(question.magyarazat ?? "")
    };
  });
}

// ============================================================
// MODULOK BETÖLTÉSE
// ============================================================

async function loadQuestions() {
  const status = $("#load-status");

  const loaded = [];
  const missing = [];
  const invalid = [];

  const requests = Array.from(
    { length: CONFIG.MODULE_FILE_COUNT },
    (_, index) => {
      const fileName = `${String(index + 1).padStart(2, "0")}.json`;

      return {
        fileName,
        url: `${CONFIG.MODULES_FOLDER}/${fileName}`
      };
    }
  );

  const results = await Promise.all(
    requests.map(async ({ fileName, url }) => {
      try {
        const response = await fetch(url);

        if (response.status === 404) {
          missing.push(fileName);
          return [];
        }

        if (!response.ok) {
          invalid.push(`${fileName} (HTTP ${response.status})`);
          return [];
        }

        const data = await response.json();
        const validated = validateQuestions(data);

        loaded.push(fileName);
        return validated;

      } catch (error) {
        if (error instanceof SyntaxError) {
          invalid.push(`${fileName} (hibás JSON)`);
        } else if (!missing.includes(fileName)) {
          invalid.push(`${fileName} (nem olvasható vagy hibás adatok)`);
        }

        return [];
      }
    })
  );

  state.questions = results.flat();

  const select = $("#topic-select");
  select.innerHTML = '<option value="">Válassz témakört…</option>';

  topics().forEach(topic => {
    const count = state.questions.filter(
      question => question.fejezet === topic
    ).length;

    const option = document.createElement("option");
    option.value = topic;
    option.textContent =
      `${topic.replace(/^\d+_/, "").replaceAll("_", " ")} (${count})`;

    select.append(option);
  });

  $("#exam-count").textContent = CONFIG.EXAM_QUESTION_COUNT;
  $("#exam-time").textContent = CONFIG.EXAM_DURATION_MINUTES;

  if (state.questions.length) {
    status.textContent =
      `${state.questions.length} kérdés betöltve ${loaded.length} modulból.`;

    if (missing.length) {
      status.textContent +=
        ` Hiányzó modulok kihagyva: ${missing.join(", ")}.`;
    }

    if (invalid.length) {
      status.textContent +=
        ` Nem sikerült betölteni: ${invalid.join(", ")}.`;
    }

    $("#start-exam").disabled = false;

  } else {
    status.textContent =
      "Nem található betölthető kérdés. Ellenőrizd a modulok mappában lévő 01.json–25.json fájlokat és azok tartalmát.";

    status.classList.add("error");
    $("#start-exam").disabled = true;
  }
}

// ============================================================
// VIZSGAKÉRDÉSEK KIVÁLASZTÁSA
// ============================================================

function createExamQuestions() {
  const total = Math.min(
    CONFIG.EXAM_QUESTION_COUNT,
    state.questions.length
  );

  const topicList = shuffle(topics());
  const base = Math.floor(total / topicList.length);
  let remainder = total % topicList.length;

  const chosen = [];

  topicList.forEach(topic => {
    const wanted = base + (remainder > 0 ? 1 : 0);
    remainder = Math.max(0, remainder - 1);

    chosen.push(
      ...shuffle(
        state.questions.filter(
          question => question.fejezet === topic
        )
      ).slice(0, wanted)
    );
  });

  if (chosen.length < total) {
    const chosenQuestions = new Set(chosen);

    chosen.push(
      ...shuffle(
        state.questions.filter(
          question => !chosenQuestions.has(question)
        )
      ).slice(0, total - chosen.length)
    );
  }

  return shuffle(chosen.slice(0, total));
}

// ============================================================
// FELADATSOR INDÍTÁSA
// ============================================================

function startSession(mode, questions, topic = "") {
  stopTimer();

  state.mode = mode;
  state.sessionQuestions = questions.map(q => ({
    ...q,
    opciok: shuffle(q.opciok)
  }));
  state.answers = Array(questions.length).fill(null);
  state.currentIndex = 0;
  state.selectedTopic = topic;
  state.finished = false;

  $("#mode-label").textContent =
    mode === "exam" ? "VIZSGA" : "GYAKORLÁS";

  $("#timer").classList.toggle("hidden", mode !== "exam");

  $("#finish-quiz").textContent =
    mode === "exam"
      ? "Vizsga befejezése"
      : "Gyakorlás befejezése";

  showScreen(quizScreen);
  renderQuestion();

  if (mode === "exam") {
    state.secondsLeft = CONFIG.EXAM_DURATION_MINUTES * 60;

    updateTimer();

    state.timerId = setInterval(() => {
      state.secondsLeft--;
      updateTimer();

      if (state.secondsLeft <= 0) {
        finishSession(true);
      }
    }, 1000);
  }
}

// ============================================================
// IDŐZÍTŐ
// ============================================================

function stopTimer() {
  if (state.timerId !== null) {
    clearInterval(state.timerId);
  }

  state.timerId = null;
}

function updateTimer() {
  $("#timer").textContent =
    `${String(Math.floor(state.secondsLeft / 60)).padStart(2, "0")}:` +
    `${String(state.secondsLeft % 60).padStart(2, "0")}`;

  $("#timer").classList.toggle(
    "warning",
    state.secondsLeft <= 60
  );
}

// ============================================================
// KÉRDÉS MEGJELENÍTÉSE
// ============================================================

function renderQuestion() {
  const question = state.sessionQuestions[state.currentIndex];
  const answer = state.answers[state.currentIndex];
  const total = state.sessionQuestions.length;

  $("#question-counter").textContent =
    `${state.currentIndex + 1} / ${total}`;

  $("#answered-counter").textContent =
    `Megválaszolva: ${state.answers.filter(a => a !== null).length}`;

  $("#progress-fill").style.width =
    `${(state.currentIndex + 1) / total * 100}%`;

  $("#question-topic").textContent =
    question.fejezet
      .replace(/^\d+_/, "")
      .replaceAll("_", " ");

  $("#question-text").textContent = question.kerdes;

  const answersContainer = $("#answers");

  answersContainer.innerHTML = question.opciok
    .map((option, index) => {
      const checked = answer === option ? "checked" : "";

      const disabled =
        state.mode === "practice" &&
        CONFIG.PRACTICE_INSTANT_FEEDBACK &&
        answer !== null
          ? "disabled"
          : "";

      return `
        <label class="answer-option" for="answer-${index}">
          <input
            type="radio"
            id="answer-${index}"
            name="question-answer"
            value="${index}"
            ${checked}
            ${disabled}
          >
          <span class="answer-option-text">
            ${escapeHtml(option)}
          </span>
        </label>
      `;
    })
    .join("");

  const feedback = $("#feedback");
  feedback.className = "feedback hidden";

  if (answer !== null) {
    const correct = answer === question.helyes_valasz;

    feedback.className =
      `feedback ${correct ? "correct" : "incorrect"}`;

    const explanation = question.magyarazat
      ? escapeHtml(question.magyarazat)
      : "";

    const explanationHtml = explanation
      ? (
          correct && state.mode === "practice"
            ? `
              <details class="feedback-explanation">
                <summary>Magyarázat megtekintése</summary>
                <p>${explanation}</p>
              </details>
            `
            : (
                !correct
                  ? `<br>${explanation}`
                  : ""
              )
        )
      : "";

    feedback.innerHTML = `
      <strong>
        ${
          correct
            ? "Helyes válasz."
            : `Helytelen válasz. A helyes válasz: ${escapeHtml(question.helyes_valasz)}.`
        }
      </strong>
      ${explanationHtml}
    `;
  }

  $("#prev-question").disabled = state.currentIndex === 0;

  $("#next-question").textContent =
    state.currentIndex === total - 1
      ? "Eredmény"
      : "Következő";
}

// ============================================================
// VÁLASZ RÖGZÍTÉSE
// ============================================================

function chooseAnswer(answer) {
  if (state.finished) return;

  if (
    state.mode === "practice" &&
    CONFIG.PRACTICE_INSTANT_FEEDBACK &&
    state.answers[state.currentIndex] !== null
  ) {
    return;
  }

  state.answers[state.currentIndex] = answer;
  renderQuestion();
}

// ============================================================
// EREDMÉNY ÉS KIÉRTÉKELÉS
// ============================================================

function finishSession(timeExpired = false) {
  if (state.finished) return;

  state.finished = true;
  stopTimer();

  const total = state.sessionQuestions.length;

  const correct = state.sessionQuestions.filter(
    (question, index) =>
      state.answers[index] === question.helyes_valasz
  ).length;

  const percent = Math.round(correct / total * 100);

  const grade = CONFIG.GRADE_THRESHOLDS.find(
    item => percent >= item.minPercent
  ) || { label: "Nincs értékelés" };

  $("#result-title").textContent =
    state.mode === "exam"
      ? "Vizsgaeredmény"
      : "Gyakorlás eredménye";

  $("#result-subtitle").textContent =
    timeExpired
      ? "Az idő lejárt, a vizsga automatikusan befejeződött."
      : "A feladatsor kiértékelése elkészült.";

  $("#score-percent").textContent = `${percent}%`;
  $("#score-fraction").textContent =
    `${correct} / ${total} helyes válasz`;

  $("#grade-label").textContent =
    `Értékelés: ${grade.label}`;

  const list = $("#review-list");
  list.innerHTML = "";

  state.sessionQuestions.forEach((question, index) => {
    const ok =
      state.answers[index] === question.helyes_valasz;

    const item = document.createElement("article");
    item.className = "review-item";

    item.innerHTML = `
      <div class="review-meta">
        <span>
          ${index + 1}. kérdés · ${escapeHtml(question.fejezet)}
        </span>
        <span class="review-status ${ok ? "good" : "bad"}">
          ${ok ? "Helyes" : "Hibás / kihagyott"}
        </span>
      </div>

      <p>${escapeHtml(question.kerdes)}</p>

      <p>
        <strong>Válaszod:</strong>
        ${escapeHtml(state.answers[index] ?? "Nem válaszoltál")}
        ·
        <strong>Helyes:</strong>
        ${escapeHtml(question.helyes_valasz)}
      </p>

      ${
        question.magyarazat
          ? `<p class="review-explanation">${escapeHtml(question.magyarazat)}</p>`
          : ""
      }
    `;

    list.append(item);
  });

  $("#retry-quiz").textContent =
    state.mode === "exam"
      ? "Új vizsga"
      : "Újrakezdés";

  showScreen(resultScreen);
}

// ============================================================
// ESEMÉNYKEZELŐK
// ============================================================

$("#start-exam").addEventListener("click", () => {
  if (state.questions.length) {
    startSession("exam", createExamQuestions());
  }
});

$("#topic-select").addEventListener("change", event => {
  $("#start-practice").disabled = !event.target.value;
});

$("#start-practice").addEventListener("click", () => {
  const topic = $("#topic-select").value;

  if (topic) {
    startSession(
      "practice",
      shuffle(
        state.questions.filter(
          question => question.fejezet === topic
        )
      ),
      topic
    );
  }
});

// Rádiógombos válaszlehetőségek kezelése
$("#answers").addEventListener("change", event => {
  if (
    event.target.type !== "radio" ||
    event.target.name !== "question-answer"
  ) {
    return;
  }

  const question = state.sessionQuestions[state.currentIndex];
  const option = question.opciok[Number(event.target.value)];

  if (option !== undefined) {
    chooseAnswer(option);
  }
});

$("#prev-question").addEventListener("click", () => {
  if (state.currentIndex > 0) {
    state.currentIndex--;
    renderQuestion();
  }
});

$("#next-question").addEventListener("click", () => {
  if (state.currentIndex < state.sessionQuestions.length - 1) {
    state.currentIndex++;
    renderQuestion();
  } else {
    finishSession();
  }
});

$("#finish-quiz").addEventListener("click", () => {
  const unanswered =
    state.answers.filter(answer => answer === null).length;

  if (
    unanswered &&
    !confirm(
      `${unanswered} megválaszolatlan kérdés van. Befejezed a feladatsort?`
    )
  ) {
    return;
  }

  finishSession();
});

$("#exit-quiz").addEventListener("click", () => {
  if (!confirm("Kilépsz? Az eddigi válaszaid elvesznek.")) {
    return;
  }

  stopTimer();
  showScreen(homeScreen);
});

$("#back-home").addEventListener("click", () => {
  showScreen(homeScreen);
});

$("#retry-quiz").addEventListener("click", () => {
  if (state.mode === "exam") {
    startSession("exam", createExamQuestions());
  } else {
    startSession(
      "practice",
      shuffle(
        state.questions.filter(
          question => question.fejezet === state.selectedTopic
        )
      ),
      state.selectedTopic
    );
  }
});

// ============================================================
// INDÍTÁS
// ============================================================

loadQuestions();
