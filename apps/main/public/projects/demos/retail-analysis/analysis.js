const form = document.querySelector("#analysis-form");
const preview = form.querySelector("[role=status]");
const submit = form.querySelector("button");
const mode = form.elements.mode;
const unavailable = form.querySelector("#unavailable-mode");
const engineLabel = document.querySelector("#engine-label");
const startInput = form.elements.start;
const endInput = form.elements.end;
let datesValid = form.dataset.datesValid === "true";
let latestRequest = 0;
let submitting = false;

function updateSubmit() {
  submit.disabled = submitting || !datesValid || !mode.value;
}

async function updateDates() {
  const sequence = ++latestRequest;
  const start = startInput.value;
  const end = endInput.value;
  datesValid = false;
  updateSubmit();
  preview.className = "";
  preview.textContent = "正在核对日期区间…";
  try {
    const response = await fetch(location.pathname.replace(/\/$/, "") + "/comparison?" + new URLSearchParams({start, end}));
    const result = await response.json();
    if (sequence !== latestRequest) return;
    preview.textContent = result.message;
    preview.className = !result.valid ? "is-error" : result.brief ? "is-warning" : "";
    datesValid = result.valid;
    submit.textContent = result.brief ? "生成本期简报" : "生成复盘报告";
    updateSubmit();
  } catch {
    if (sequence === latestRequest) {
      preview.className = "is-error";
      preview.textContent = "日期校验失败，请刷新页面后重试。";
    }
  }
}

function updateMode() {
  if (unavailable) unavailable.hidden = !!mode.value;
  if (mode.value && engineLabel) {
    engineLabel.textContent = mode.selectedOptions[0].textContent;
  }
  updateSubmit();
}

function updateNavigation() {
  const active = form.action.replace(/tasks$/, "") + (location.hash === "#analysis" ? "#analysis" : "");
  for (const link of document.querySelectorAll(".navigation a")) {
    if (link.href === active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

for (const input of [startInput, endInput]) input.addEventListener("change", updateDates);
mode.addEventListener("change", updateMode);
window.addEventListener("hashchange", updateNavigation);
updateNavigation();
form.addEventListener("submit", event => {
  if (submit.disabled) {
    event.preventDefault();
    return;
  }
  submitting = true;
  updateSubmit();
});
window.addEventListener("pageshow", event => {
  if (event.persisted) {
    location.reload();
    return;
  }
  // 浏览器可能在 pageshow 之后恢复历史记录中的表单值。
  setTimeout(() => {
    if (startInput.value !== startInput.defaultValue || endInput.value !== endInput.defaultValue) {
      updateDates();
    }
    updateMode();
  }, 0);
});
