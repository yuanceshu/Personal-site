const report = JSON.parse(document.querySelector("#snapshot").textContent);
const temporary = document.querySelector("#snapshot").dataset.temporary === "1";
const stores = report.stores.map(key => report.metrics[key]).filter(store => store.delta && store.delta.amount != null);
const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

function hexToRgba(hex, alpha) {
  const clean = hex.trim().replace("#", "");
  if (clean.length !== 6) return `rgba(0, 113, 227, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getPalette() {
  const styles = getComputedStyle(document.documentElement);
  const accent = styles.getPropertyValue("--at-accent").trim() || "#0071E3";
  const accentDeep = styles.getPropertyValue("--at-accent-deep").trim() || "#0058B8";
  const alert = styles.getPropertyValue("--accent").trim() || "#EA5413";
  return {
    brand: accent,
    brandDeep: accentDeep,
    brandMist: hexToRgba(accent, 0.22),
    brandMistHover: hexToRgba(accent, 0.34),
    brandAreaTop: hexToRgba(accent, 0.22),
    brandAreaBottom: hexToRgba(accent, 0.01),
    slate: "#9AA5B4",
    accent: alert,
    grid: "rgba(29, 29, 31, 0.06)",
    tick: "#6E6E73",
    ink: "#1D1D1F",
  };
}

function draw(canvas, forceRedraw = false) {
  const existing = Chart.getChart(canvas);
  if (existing) {
    if (!forceRedraw) return;
    existing.destroy();
  }
  const PALETTE = getPalette();
  const trend = canvas.dataset.chart === "trend";
  const focus = report.metrics[canvas.dataset.ref || report.focus];
  const currentLabel = temporary ? "本期" : "本周";
  const previousLabel = temporary ? "对比期" : "上周";

  const labels = trend
    ? focus.current.daily.map(day => temporary ? day.date.slice(5) : weekdays[new Date(day.date).getUTCDay()])
    : stores.map(store => store.name);

  let datasets;
  let dailyDeltas = [];
  let minDelta = 0;
  if (trend) {
    dailyDeltas = focus.current.daily.map((day, idx) => {
      const prev = focus.previous.daily[idx];
      if (day.quantity == null || prev.quantity == null) return 0;
      return day.quantity - prev.quantity;
    });
    minDelta = Math.min(0, ...dailyDeltas);
    const pointColors = dailyDeltas.map(d =>
      minDelta < 0 && d === minDelta ? PALETTE.accent : d < 0 ? "#E06D3E" : PALETTE.brand
    );
    const pointRadii = dailyDeltas.map(d =>
      minDelta < 0 && d === minDelta ? 6.5 : d < 0 ? 4.5 : 3.5
    );
    datasets = [
      {
        label: previousLabel,
        data: focus.previous.daily.map(day => day.quantity),
        borderColor: PALETTE.slate,
        backgroundColor: PALETTE.slate,
        borderWidth: 2,
        borderDash: [5, 5],
        tension: 0.32,
        cubicInterpolationMode: "monotone",
        fill: false,
        pointRadius: 3,
        pointHoverRadius: 5,
        pointBackgroundColor: PALETTE.slate,
        pointBorderColor: "#FFFFFF",
        pointBorderWidth: 1.5,
      },
      {
        label: currentLabel,
        data: focus.current.daily.map(day => day.quantity),
        borderColor: PALETTE.brand,
        backgroundColor: context => {
          const { ctx, chartArea } = context.chart;
          if (!chartArea) return PALETTE.brandAreaTop;
          const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
          gradient.addColorStop(0, PALETTE.brandAreaTop);
          gradient.addColorStop(1, PALETTE.brandAreaBottom);
          return gradient;
        },
        borderWidth: 3,
        tension: 0.32,
        cubicInterpolationMode: "monotone",
        fill: true,
        pointRadius: pointRadii,
        pointHoverRadius: 7.5,
        pointBackgroundColor: pointColors,
        pointBorderColor: "#FFFFFF",
        pointBorderWidth: 2.2,
      },
    ];
  } else {
    datasets = [
      {
        label: previousLabel,
        data: stores.map(store => store.previous.amount),
        backgroundColor: PALETTE.brandMist,
        hoverBackgroundColor: PALETTE.brandMistHover,
        borderRadius: 9,
        borderSkipped: false,
        barPercentage: 0.7,
        categoryPercentage: 0.66,
        maxBarThickness: 18,
      },
      {
        label: currentLabel,
        data: stores.map(store => store.current.amount),
        backgroundColor: PALETTE.brand,
        hoverBackgroundColor: PALETTE.brandDeep,
        borderRadius: 9,
        borderSkipped: false,
        barPercentage: 0.7,
        categoryPercentage: 0.66,
        maxBarThickness: 18,
      },
    ];
  }

  new Chart(canvas, {
    type: trend ? "line" : "bar",
    data: { labels, datasets },
    options: {
      maintainAspectRatio: false,
      indexAxis: trend ? "x" : "y",
      layout: { padding: { top: 4, right: 12, bottom: 2, left: 2 } },
      animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: {
          display: true,
          align: "end",
          labels: {
            usePointStyle: true,
            pointStyle: "circle",
            boxWidth: 7,
            boxHeight: 7,
            padding: 16,
            color: PALETTE.tick,
            font: { size: 12, weight: "500" },
          },
        },
        tooltip: {
          backgroundColor: "rgba(24, 24, 29, 0.90)",
          borderColor: "rgba(255, 255, 255, 0.14)",
          borderWidth: 1,
          titleColor: "#FFFFFF",
          bodyColor: "#E5E7EB",
          footerColor: "#FDBA94",
          padding: 12,
          cornerRadius: 12,
          boxPadding: 5,
          titleFont: { size: 12.5, weight: "600" },
          bodyFont: { size: 12.5 },
          footerFont: { size: 12, weight: "600" },
          callbacks: {
            label: context => {
              const index = context.dataIndex;
              if (!trend) {
                return ` ${context.dataset.label}：¥${context.formattedValue}`;
              }
              const period = context.datasetIndex ? "current" : "previous";
              const day = focus[period].daily[index];
              return ` ${context.dataset.label}（${day.date.slice(5)}）：${context.formattedValue} ${focus.unit}`;
            },
            footer: items => {
              const i = items[0].dataIndex;
              if (!trend) {
                const store = stores[i];
                const diff = store.delta.amount;
                const sign = diff > 0 ? "+" : "";
                const rate = store.rate != null ? `（${store.rate > 0 ? "+" : ""}${store.rate}%）` : "";
                return `两期差额：${sign}${diff.toLocaleString("zh-CN")} 元${rate}`;
              }
              const delta = focus.current.daily[i].quantity - focus.previous.daily[i].quantity;
              const sign = delta > 0 ? "+" : "";
              const peakTag = minDelta < 0 && delta === minDelta ? " · 最大降幅日" : "";
              return `单日差额：${sign}${delta} ${focus.unit}${peakTag}`;
            },
          },
        },
      },
      scales: trend ? {
        x: {
          border: { display: false },
          grid: { display: false },
          ticks: {
            color: PALETTE.tick,
            font: { size: 12 },
            maxRotation: 0,
            autoSkip: temporary,
            maxTicksLimit: temporary ? 6 : 7,
          },
        },
        y: {
          beginAtZero: true,
          border: { display: false },
          grid: { color: PALETTE.grid },
          ticks: {
            color: PALETTE.tick,
            font: { size: 12 },
            maxTicksLimit: 5,
            precision: 0,
            padding: 8,
          },
        },
      } : {
        x: {
          beginAtZero: true,
          border: { display: false },
          grid: { color: PALETTE.grid },
          ticks: {
            color: PALETTE.tick,
            font: { size: 11.5 },
            maxTicksLimit: 4,
            callback: value => Number(value).toLocaleString("zh-CN"),
          },
        },
        y: {
          border: { display: false },
          grid: { display: false },
          ticks: {
            color: PALETTE.ink,
            font: { size: 13, weight: "600" },
            padding: 8,
          },
        },
      },
    },
  });
}

const activeWeek = document.querySelector('.week-switch [aria-current="page"]');
if (activeWeek) {
  const strip = activeWeek.parentElement;
  const offset = activeWeek.getBoundingClientRect().left - strip.getBoundingClientRect().left;
  strip.scrollLeft = offset - (strip.clientWidth - activeWeek.offsetWidth) / 2;
}

const versions = document.querySelector(".versions");
if (versions) {
  document.addEventListener("click", event => {
    if (!versions.contains(event.target)) versions.open = false;
  });
  versions.addEventListener("keydown", event => {
    if (event.key === "Escape" && versions.open) {
      versions.open = false;
      versions.querySelector("summary").focus();
    }
  });
  versions.addEventListener("focusout", event => {
    if (event.relatedTarget && !versions.contains(event.relatedTarget)) versions.open = false;
  });
}

document.querySelectorAll(".chart canvas").forEach(canvas => draw(canvas));
document.querySelectorAll(".evidence").forEach(evidence => {
  evidence.addEventListener("toggle", () => {
    if (evidence.open) evidence.querySelectorAll("canvas").forEach(canvas => draw(canvas));
  });
});
window.addEventListener("atelier:themechange", () => {
  document.querySelectorAll("canvas").forEach(canvas => {
    if (Chart.getChart(canvas)) draw(canvas, true);
  });
});

document.querySelectorAll(".evidence-link").forEach(link => {
  link.addEventListener("click", event => {
    const target = document.getElementById(link.hash.slice(1));
    if (!target) return;
    event.preventDefault();
    target.open = true;
    target.querySelector("summary").focus({ preventScroll: true });
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "start" });
  });
});
