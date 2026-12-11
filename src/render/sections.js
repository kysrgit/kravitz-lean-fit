/**
 * Dosya: src/render/sections.js
 * Açıklama: Uygulamanın Antrenman, Beslenme ve Rehber (Özet Tablo, 21'ler Core,
 * Kurallar & Kaynaklar, Hareket Ara) sekmelerini sade, bol boşluklu ve anlaşılır biçimde render eder.
 */

import {
  CARDIO_FINISHER,
  CORE_LIBRARY,
  LIFESTYLE_AND_WARMUP,
  NUTRITION_PROTOCOL,
  PROGRESSION_MODEL,
  SCIENTIFIC_SOURCES,
  SYSTEM_PILLARS,
  THREE_DAY_TEMPLATES,
  getProgramDays,
} from "../../data.js";
import {
  escapeHtml,
  findMatchingVariantIndex,
  getActiveProfileTargets,
  getDayProgressStats,
  getExerciseVariants,
  loadPrefs,
  savePrefs,
  scaleMealPlanForProfile,
  state,
} from "../state.js";
import { createCoreCardHtml, createDaySummaryTableHtml, createExerciseCardHtml } from "./cards.js";
import { lucideIcon } from "./icons.js";

const SHORT_DAY_LABELS = {
  "day-1": "Üst İtiş",
  "day-2": "Alt Vücut",
  "day-3": "Sırt & Kol",
  "day-4": "Full-Body",
  "3day-a-1": "Full-Body A",
  "3day-a-2": "Full-Body B",
  "3day-a-3": "Full-Body A2",
  "3day-b-1": "Üst Vücut",
  "3day-b-2": "Alt Vücut",
  "3day-b-3": "Full-Body",
};

const COMPACT_PROGRAM_MODES = [
  { id: "4day", label: "4 Günlük" },
  { id: "3day-aba", label: "3 Gün · A/B" },
  { id: "3day-ulf", label: "3 Gün · Ü/A/F" },
];

const GUIDE_SUBTABS = [
  { id: "summary", label: "Özet Tablo", icon: "clipboard-list" },
  { id: "core", label: "21'ler Core", icon: "flame" },
  { id: "rules", label: "Kurallar & Kaynaklar", icon: "book-open" },
  { id: "search", label: "Hareket Ara", icon: "search" },
];

const QUICK_SEARCH_CHIPS = ["Göğüs", "Sırt", "Omuz", "Bacak", "Karın", "Kol"];

// Kart ve akordeon metinlerindeki ham dergi/DOI parantezlerini temizler (kaynaklar #kaynaklar'da toplanır)
function stripInlineCitation(text) {
  return String(text || "")
    .replace(/\s*\([^)]*(?:DOI:|BMJ\s+\d{4}|Human Movement|J Strength)[^)]*\)/gi, "")
    .replace(/\s+\./g, ".")
    .trim();
}

// Bilimsel kaynaklar ve basın uyarlama notları bölümünü üretir
export function renderSourcesSectionHtml() {
  return `
    <section id="kaynaklar" class="sources-panel" aria-labelledby="sources-heading">
      <div class="sources-header">
        <h3 id="sources-heading">${lucideIcon("book-open", { size: 18 })} Bilimsel Kaynaklar &amp; Uyarlama Notu</h3>
        <p class="muted-text">
          Bu uygulama <strong>Kravitz'ten Esinlenilmiş Uyarlama</strong>dır. Basın haberlerinde
          (Men's Health AU; Fitbook, 2026) Kravitz'in haftada 5-6 gün ve 50-35-21-14-10 veya
          50-25-12-5 tekrar şemalarıyla çalıştığı, bilinçli aralıklı oruç uygulamadığı aktarılır;
          buradaki 4 günlük 30-15-10-5 şeması ve isteğe bağlı öğün penceresi sürdürülebilir bir uyarlamadır.
        </p>
      </div>
      <ul class="sources-list">
        ${SCIENTIFIC_SOURCES.map(
          (src) => `
          <li class="source-item">
            <div class="source-topic">${escapeHtml(src.topic)}</div>
            <div class="source-citation">${escapeHtml(src.citation)}</div>
            <p class="source-note">${escapeHtml(src.note)}</p>
          </li>
        `
        ).join("")}
      </ul>
    </section>
  `;
}

// Varsayılan kapalı tek satırlık ısınma protokolü akordeonunu üretir
function createWarmupBannerHtml() {
  const { warmupProtocol } = LIFESTYLE_AND_WARMUP;
  return `
    <details class="warmup-banner">
      <summary class="warmup-banner-summary">
        <span class="warmup-banner-head">
          <strong>${lucideIcon("flame", { size: 15 })} ${escapeHtml(warmupProtocol.title)}:</strong>
          <span>${escapeHtml(warmupProtocol.summary)}</span>
        </span>
        ${lucideIcon("chevron-down", { size: 15, className: "warmup-chevron" })}
      </summary>
      <ul class="warmup-steps-list">
        ${warmupProtocol.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}
      </ul>
    </details>
  `;
}

// Çift ilerleme, deload ve 3 günlük şablon panellerini üretir
function createProgressionAndTemplatesHtml() {
  const templatesHtml = THREE_DAY_TEMPLATES.templates
    .map(
      (tpl) => `
      <div class="template-subcard">
        <div class="template-subhead">
          <strong>${escapeHtml(tpl.name)}</strong>
          <span class="tag-chip">${escapeHtml(tpl.frequencyNote)}</span>
        </div>
        <ul class="table-bullets">
          ${tpl.days.map((d) => `<li>${escapeHtml(d)}</li>`).join("")}
        </ul>
      </div>
    `
    )
    .join("");

  return `
    <section class="progression-section" aria-label="İlerleme kuralı ve 3 günlük alternatif">
      <div class="two-col-grid">
        <article class="info-panel">
          <h3>${lucideIcon("trending-up", { size: 18 })} ${escapeHtml(PROGRESSION_MODEL.title)}</h3>
          <ul class="table-bullets">
            <li><strong>Çift İlerleme:</strong> ${escapeHtml(PROGRESSION_MODEL.doubleProgression)}</li>
            <li><strong>Planlı Deload:</strong> ${escapeHtml(PROGRESSION_MODEL.deloadRule)}</li>
            <li><strong>Isınma Notu:</strong> ${escapeHtml(PROGRESSION_MODEL.warmupNote)}</li>
          </ul>
        </article>

        <article class="info-panel">
          <h3>${lucideIcon("calendar", { size: 18 })} Haftada 3 Gün Antrenman Alternatifi</h3>
          <p class="muted-text progression-intro">${escapeHtml(THREE_DAY_TEMPLATES.intro)}</p>
          <div class="templates-stack">${templatesHtml}</div>
        </article>
      </div>
    </section>
  `;
}

// Bitiriş kardiyosu bölümünü (21'ler Core alt sekmesi için) üretir
function createCardioFinisherSectionHtml() {
  return `
    <section class="finisher-section" aria-label="Bitiriş Kardiyosu">
      <div class="finisher-section-header">
        <div>
          <span class="finisher-badge">${lucideIcon("zap", { size: 14 })} BİTİRİŞ KARDİYOSU · CORE DEĞİL</span>
          <h3>Antrenman Sonu İsteğe Bağlı Kondisyon Finisher</h3>
          <p class="muted-text">
            Eğimli yürüyüş bir karın (core) hareketi değildir; kavrama veya set arası dinlenmeyi etkilemeden
            yalnızca seans sonunda toplam enerji harcamasını ve kondisyonu desteklemek için ayrılmıştır.
          </p>
        </div>
      </div>
      <div class="core-grid">
        ${createCoreCardHtml(CARDIO_FINISHER, Number(loadPrefs().selectedVariants?.[CARDIO_FINISHER.id] || 0))}
      </div>
    </section>
  `;
}

// Antrenman sekmesi sonu için varsayılan kapalı tek satırlık isteğe bağlı kardiyo kartı
function createCompactCardioDetailsHtml() {
  return `
    <details class="cardio-finisher-accordion">
      <summary class="warmup-banner-summary">
        <span class="warmup-banner-head">
          <strong>${lucideIcon("zap", { size: 15 })} Seans Sonu İsteğe Bağlı Kardiyo:</strong>
          <span>${escapeHtml(CARDIO_FINISHER.turkishName)} (${escapeHtml(CARDIO_FINISHER.reps)})</span>
        </span>
        ${lucideIcon("chevron-down", { size: 15, className: "warmup-chevron" })}
      </summary>
      <div class="cardio-finisher-body">
        <p class="muted-text">${escapeHtml(CARDIO_FINISHER.formCue)} ${escapeHtml(CARDIO_FINISHER.gymTip)}</p>
        <button
          type="button"
          class="table-video-btn"
          data-open-core="${escapeHtml(CARDIO_FINISHER.id)}"
        >
          Form &amp; Alternatifler ${lucideIcon("arrow-right", { size: 14 })}
        </button>
      </div>
    </details>
  `;
}

// ============================================================================
// 1. ANTRENMAN SEKMESİ
// ============================================================================
export function renderWorkoutTab(
  containerEl,
  { onSelectDay, onSelectMode, onOpenMeasurements, onDismissOnboarding } = {}
) {
  const targetEl = containerEl || document.getElementById("content-area");
  if (!targetEl) return;

  const prefs = loadPrefs();
  const profile = getActiveProfileTargets();
  const mode = state.programMode || prefs.programMode || "4day";
  const activeDays = getProgramDays(mode);
  const currentDayId = state.activeDayId || prefs.activeDayId || activeDays[0]?.id;
  const day = activeDays.find((d) => d.id === currentDayId) || activeDays[0];
  if (!day) return;

  const progress = getDayProgressStats(day, prefs.selectedVariants);
  const isComplete = progress.totalCount > 0 && progress.doneCount === progress.totalCount;

  const onboardingHtml =
    !profile.isCustom && !prefs.onboardingDismissed
      ? `
      <aside class="onboarding-strip" aria-label="Profil kişiselleştirme önerisi">
        <button type="button" class="onboarding-action-btn" data-onboarding-open>
          ${lucideIcon("ruler", { size: 15 })}
          <span>Kendi ölçülerini girerek kalori ve hedeflerini kişiselleştir</span>
          ${lucideIcon("arrow-right", { size: 15 })}
        </button>
        <button
          type="button"
          class="onboarding-dismiss-btn"
          data-onboarding-dismiss
          aria-label="Kişiselleştirme hatırlatmasını kapat"
          title="Kapat"
        >
          ${lucideIcon("x", { size: 15 })}
        </button>
      </aside>
    `
      : "";

  const dayPillsHtml = activeDays
    .map((d) => {
      const isSelected = d.id === day.id;
      const shortSub = SHORT_DAY_LABELS[d.id] || d.shortTitle;
      return `
        <button
          type="button"
          class="day-pill-btn ${isSelected ? "active" : ""}"
          data-select-day="${escapeHtml(d.id)}"
          aria-pressed="${isSelected}"
        >
          <span class="day-pill-title">${escapeHtml(d.tabLabel)}</span>
          <span class="day-pill-sub">${escapeHtml(shortSub)}</span>
        </button>
      `;
    })
    .join("");

  const modeOptionsHtml = COMPACT_PROGRAM_MODES.map(
    (m) =>
      `<option value="${escapeHtml(m.id)}" ${m.id === mode ? "selected" : ""}>${escapeHtml(m.label)}</option>`
  ).join("");

  const progressStripHtml = `
    <div id="day-progress-strip" class="day-progress-strip ${isComplete ? "is-complete" : ""}" data-progress-day="${escapeHtml(day.id)}">
      <div class="day-progress-main">
        <div class="day-progress-head">
          <span id="day-progress-text" class="day-progress-text tabular">Bugünkü İlerleme: ${progress.doneCount} / ${progress.totalCount} Set (%${progress.pct})</span>
          <span id="day-progress-pct-pill" class="day-progress-pct-pill display-type tabular">%${progress.pct}</span>
        </div>
        <div class="day-progress-track" aria-hidden="true">
          <div id="day-progress-fill" class="day-progress-fill" style="transform: scaleX(${(progress.pct / 100).toFixed(3)})"></div>
        </div>
      </div>
      <label class="auto-timer-toggle">
        <input
          type="checkbox"
          id="auto-rest-timer-toggle"
          class="sr-only-input"
          ${prefs.autoRestTimer !== false ? "checked" : ""}
        />
        <span class="toggle-switch-track" aria-hidden="true"><span class="toggle-switch-thumb"></span></span>
        <span>Set bitince sayacı başlat</span>
      </label>
    </div>
  `;

  const cardsHtml = day.exercises
    .map((exercise) =>
      createExerciseCardHtml(
        exercise,
        `${day.tabLabel} · Hareket ${exercise.order}`,
        Number(prefs.selectedVariants?.[exercise.id] || 0)
      )
    )
    .join("");

  const cleanTitle = day.fullTitle.replace(/^\d+\.\s*GÜN(?:\s*\([^)]+\))?:\s*/i, "");

  targetEl.innerHTML = `
    <div class="workout-view">
      ${onboardingHtml}

      <div class="workout-control-bar">
        <div
          class="day-pills-group"
          role="group"
          aria-label="Antrenman günü seçimi"
          style="--day-pill-cols: ${activeDays.length}"
        >
          ${dayPillsHtml}
        </div>
        <label class="plan-mode-wrap">
          ${lucideIcon("sliders-horizontal", { size: 15 })}
          <span class="sr-only">Haftalık antrenman planı</span>
          <select id="program-mode-select" class="plan-mode-select" aria-label="Haftalık antrenman planı">
            ${modeOptionsHtml}
          </select>
        </label>
      </div>

      <header class="day-banner is-compact">
        <div class="day-compact-copy">
          <span class="day-poster-kicker">${escapeHtml(day.tabLabel)} · ${escapeHtml(SHORT_DAY_LABELS[day.id] || day.shortTitle)}</span>
          <h2>${escapeHtml(cleanTitle)}</h2>
          <p>${escapeHtml(day.targetGoal)}</p>
        </div>
        <div class="day-meta-badges is-inline">
          <span class="meta-pill">${lucideIcon("clock", { size: 15 })} <span>${escapeHtml(day.duration)}</span></span>
          <span class="meta-pill">${lucideIcon("dumbbell", { size: 15 })} <span>${day.exercises.length} Hareket</span></span>
        </div>
      </header>

      ${progressStripHtml}
      ${createWarmupBannerHtml()}

      <div class="exercises-grid">
        ${cardsHtml}
      </div>

      ${createCompactCardioDetailsHtml()}
    </div>
  `;

  // Olay dinleyicilerini bağla
  const onboardingOpenBtn = targetEl.querySelector("[data-onboarding-open]");
  if (onboardingOpenBtn) {
    onboardingOpenBtn.addEventListener("click", () => {
      onOpenMeasurements?.();
    });
  }

  const onboardingDismissBtn = targetEl.querySelector("[data-onboarding-dismiss]");
  if (onboardingDismissBtn) {
    onboardingDismissBtn.addEventListener("click", () => {
      onboardingDismissBtn.closest(".onboarding-strip")?.remove();
      if (typeof onDismissOnboarding === "function") {
        onDismissOnboarding();
      } else {
        savePrefs({ onboardingDismissed: true });
      }
    });
  }

  targetEl.querySelectorAll("[data-select-day]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextDayId = btn.dataset.selectDay;
      if (!nextDayId || nextDayId === day.id) return;
      onSelectDay?.(nextDayId);
    });
  });

  const modeSelect = targetEl.querySelector("#program-mode-select");
  if (modeSelect) {
    modeSelect.addEventListener("change", () => {
      const nextMode = modeSelect.value;
      if (nextMode && nextMode !== mode) {
        onSelectMode?.(nextMode);
      }
    });
  }
}

// ============================================================================
// 2. BESLENME SEKMESİ
// ============================================================================

// Günlük öğün toplamlarını (antrenman veya dinlenme) hesaplar
function sumMealTotals(meals, useRest = false) {
  return meals.reduce(
    (acc, meal) => {
      const t = useRest ? meal.restDayTotals || meal.totals : meal.totals;
      return {
        kcal: acc.kcal + t.kcal,
        protein: acc.protein + t.protein,
        carbs: acc.carbs + t.carbs,
        fat: acc.fat + t.fat,
      };
    },
    { kcal: 0, protein: 0, carbs: 0, fat: 0 }
  );
}

// Seçili gün tipine (training | rest) göre yalnızca o günün porsiyon satırlarını döndürür
function getMealItemsForDayType(meal, dayType) {
  const isRest = dayType === "rest";
  const ingredients = Array.isArray(meal.ingredients) ? meal.ingredients : [];

  return (meal.items || [])
    .map((line) => {
      if (line.startsWith("Antrenman günleri: ")) {
        return isRest ? null : line.slice("Antrenman günleri: ".length);
      }
      if (line.startsWith("Dinlenme günleri: ")) {
        return isRest ? line.slice("Dinlenme günleri: ".length) : null;
      }
      if (line.startsWith("Antrenman: ") && line.includes(" / Dinlenme: ")) {
        const afterTrain = line.slice("Antrenman: ".length);
        const sepIdx = afterTrain.indexOf(" / Dinlenme: ");
        const trainAmt = afterTrain.slice(0, sepIdx).trim();
        const restPart = afterTrain.slice(sepIdx + " / Dinlenme: ".length).trim();
        if (isRest) {
          return restPart;
        }
        const matchedIng = ingredients.find((ing) => ing?.label && restPart.endsWith(ing.label));
        if (matchedIng) {
          return `${trainAmt} ${matchedIng.label}`;
        }
        return trainAmt;
      }
      return line;
    })
    .filter(Boolean);
}

// Dairesel SVG makro ilerleme halkasını üretir (2 satırlı taşmasız merkez yerleşim)
function createMacroGaugeSvgHtml(ratio, mainLabel, subLabel = "", toneClass = "") {
  const circumference = 182.21;
  const clamped = Math.max(0.05, Math.min(1, Number(ratio) || 0.05));
  const dashoffset = (circumference * (1 - clamped)).toFixed(1);
  return `
    <div class="macro-gauge ${escapeHtml(toneClass)}" aria-hidden="true">
      <svg class="macro-gauge-svg" viewBox="0 0 72 72" width="64" height="64">
        <circle class="macro-gauge-track" cx="36" cy="36" r="29" />
        <circle
          class="macro-gauge-fill"
          cx="36"
          cy="36"
          r="29"
          stroke-dasharray="${circumference}"
          stroke-dashoffset="${dashoffset}"
          transform="rotate(-90 36 36)"
        />
      </svg>
      <span class="macro-gauge-center">
        <strong class="macro-gauge-val display-type tabular">${escapeHtml(mainLabel)}</strong>
        ${subLabel ? `<span class="macro-gauge-cap">${escapeHtml(subLabel)}</span>` : ""}
      </span>
    </div>
  `;
}

// Makro hedef kartını ortak HTML şablonuyla oluşturur
function createMacroCardHtml(label, value, ratio, mainLabel, subLabel, tone, subText) {
  return `
    <article class="macro-card">
      <div class="macro-card-top">
        <div class="macro-card-meta">
          <div class="macro-label">${escapeHtml(label)}</div>
          <div class="macro-val tabular">${escapeHtml(value)}</div>
        </div>
        ${createMacroGaugeSvgHtml(ratio, mainLabel, subLabel, tone)}
      </div>
      <div class="macro-sub">${subText}</div>
    </article>
  `;
}

export function renderNutritionTab(containerEl, { onSelectDayType, onOpenMeasurements } = {}) {
  const targetEl = containerEl || document.getElementById("content-area");
  if (!targetEl) return;

  const dayType = state.nutritionDayType === "rest" ? "rest" : "training";
  const isRest = dayType === "rest";
  const { summary, fastingWindows, fastedTrainingNote, morningFastRules, dailyMeals, waistRules } =
    NUTRITION_PROTOCOL;
  const { dailySteps, sleep } = LIFESTYLE_AND_WARMUP;

  const profileTargets = getActiveProfileTargets();
  const { trainingTargetKcal, restTargetKcal, proteinTargetG, scaledMeals } =
    scaleMealPlanForProfile(dailyMeals, profileTargets);

  const activeTotals = sumMealTotals(scaledMeals, isRest);
  const activeTargetKcal = isRest ? restTargetKcal : trainingTargetKcal;

  const kcalRatio =
    profileTargets.estimatedTdeeKcal > 0
      ? activeTargetKcal / profileTargets.estimatedTdeeKcal
      : 0.85;
  const totalMacroKcal = Math.max(
    1,
    activeTotals.protein * 4 + activeTotals.carbs * 4 + activeTotals.fat * 9
  );
  const proteinRatio = (activeTotals.protein * 4) / totalMacroKcal;
  const carbsRatio = (activeTotals.carbs * 4) / totalMacroKcal;
  const fatRatio = (activeTotals.fat * 9) / totalMacroKcal;
  const pShare = Math.round(proteinRatio * 100);
  const cShare = Math.round(carbsRatio * 100);
  const fShare = Math.max(0, 100 - pShare - cShare);

  const macroCardsHtml = [
    [
      isRest ? "Dinlenme Kalorisi" : "Antrenman Kalorisi",
      `${activeTargetKcal} kcal`,
      kcalRatio,
      `%${Math.round(kcalRatio * 100)}`,
      "TDEE",
      "tone-volt",
      `3 öğün toplamı: ${escapeHtml(activeTotals.kcal)} kcal · BMR ${escapeHtml(profileTargets.bmrKcal)} kcal`,
    ],
    [
      "Günlük Protein",
      `${activeTotals.protein} g`,
      proteinRatio,
      `%${pShare}`,
      "PAY",
      "tone-volt",
      `${escapeHtml(activeTotals.protein * 4)} kcal · Hedef ~${escapeHtml(proteinTargetG)} g (2 g/kg)`,
    ],
    [
      "Karbonhidrat",
      `${activeTotals.carbs} g`,
      carbsRatio,
      `%${cShare}`,
      "PAY",
      "tone-core",
      `${escapeHtml(activeTotals.carbs * 4)} kcal · ${isRest ? "Dinlenme günü dengeli" : "Antrenman enerjisi"}`,
    ],
    [
      "Sağlıklı Yağ",
      `${activeTotals.fat} g`,
      fatRatio,
      `%${fShare}`,
      "PAY",
      "tone-blaze",
      `${escapeHtml(activeTotals.fat * 9)} kcal · Zeytinyağı, yumurta, badem`,
    ],
  ]
    .map((args) => createMacroCardHtml(...args))
    .join("");

  const mealsHtml = scaledMeals
    .map((meal, idx) => {
      const t = isRest ? meal.restDayTotals : meal.totals;
      const items = getMealItemsForDayType(meal, dayType);
      return `
        <article class="info-panel meal-timeline-card ${isRest ? "is-rest-mode" : ""}">
          <div class="meal-timeline-head">
            <span class="meal-time-display display-type tabular">${escapeHtml(meal.time)}</span>
            <span class="meal-time-kicker">ÖĞÜN ${String(idx + 1).padStart(2, "0")}</span>
          </div>
          <h3>${escapeHtml(meal.title)}</h3>
          <div class="meal-macro-single tabular">
            <strong>${escapeHtml(t.kcal)} kcal</strong>
            <span>P ${escapeHtml(t.protein)} g</span>
            <span>K ${escapeHtml(t.carbs)} g</span>
            <span>Y ${escapeHtml(t.fat)} g</span>
          </div>
          <ul>
            ${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
          </ul>
        </article>
      `;
    })
    .join("");

  const profileOriginText = profileTargets.isCustom
    ? `Kayıtlı ölçülerine (${profileTargets.weightKg.toFixed(1)} kg · BMR ${profileTargets.bmrKcal} kcal) göre uyarlandı.`
    : `Örnek profile (${profileTargets.weightKg.toFixed(0)} kg · BMR ${profileTargets.bmrKcal} kcal) göre gösteriliyor.`;

  targetEl.innerHTML = `
    <div class="nutrition-layout">
      <header class="section-top-bar">
        <div class="section-top-copy">
          <span class="day-poster-kicker">BESLENME PROTOKOLÜ</span>
          <h2>Günlük Kalori &amp; Öğün Planı</h2>
          <p class="muted-text">${escapeHtml(profileOriginText)}</p>
        </div>
        <button type="button" class="section-action-btn" data-open-measurements>
          ${lucideIcon("ruler", { size: 15 })}
          <span>Ölçülerini Güncelle</span>
          ${lucideIcon("arrow-right", { size: 14 })}
        </button>
      </header>

      <div class="nutrition-switch-row">
        <div class="segmented-control" role="group" aria-label="Beslenme gün tipi seçimi">
          <button
            type="button"
            class="segmented-btn ${!isRest ? "active" : ""}"
            data-nutrition-day="training"
            aria-pressed="${!isRest}"
          >
            ${lucideIcon("dumbbell", { size: 15 })}
            <span>Antrenman Günü</span>
          </button>
          <button
            type="button"
            class="segmented-btn ${isRest ? "active" : ""}"
            data-nutrition-day="rest"
            aria-pressed="${isRest}"
          >
            ${lucideIcon("moon", { size: 15 })}
            <span>Dinlenme Günü</span>
          </button>
        </div>

        <div class="hydration-chip">
          ${lucideIcon("activity", { size: 15 })}
          <span><strong>Sıvı:</strong> ${escapeHtml(summary.water)}</span>
        </div>
      </div>

      <div class="macro-grid is-four">
        ${macroCardsHtml}
      </div>

      <div class="macro-split-panel" aria-label="Günlük Kalori Makro Dağılımı">
        <div class="macro-split-head">
          <span class="macro-split-title">MAKRO DAĞILIMI · ${isRest ? "DİNLENME GÜNÜ" : "ANTRENMAN GÜNÜ"}</span>
          <div class="macro-split-legend tabular">
            <span class="legend-item tone-volt"><i></i>Protein %${pShare} (${escapeHtml(activeTotals.protein)} g)</span>
            <span class="legend-item tone-core"><i></i>Karbonhidrat %${cShare} (${escapeHtml(activeTotals.carbs)} g)</span>
            <span class="legend-item tone-blaze"><i></i>Yağ %${fShare} (${escapeHtml(activeTotals.fat)} g)</span>
          </div>
        </div>
        <div class="macro-split-bar" aria-hidden="true">
          <span class="split-seg tone-volt" style="flex-grow: ${pShare}"></span>
          <span class="split-seg tone-core" style="flex-grow: ${cShare}"></span>
          <span class="split-seg tone-blaze" style="flex-grow: ${fShare}"></span>
        </div>
      </div>

      <section aria-label="Günlük 3 Öğün Planı">
        <div class="nutrition-timeline">
          ${mealsHtml}
        </div>
      </section>

      <section class="guide-accordions-stack" aria-label="Ek Beslenme ve Yaşam Tarzı Rehberleri">
        <details class="guide-accordion">
          <summary class="guide-accordion-summary">
            <span class="guide-accordion-title">${lucideIcon("clock", { size: 16 })} İsteğe Bağlı Öğün Zamanlaması (Aralıklı Oruç)</span>
            ${lucideIcon("chevron-down", { size: 16, className: "accordion-chevron" })}
          </summary>
          <div class="guide-accordion-body">
            <div class="two-col-grid">
              ${fastingWindows
                .map(
                  (win) => `
                <div class="fasting-window-box">
                  <strong>${escapeHtml(win.name)}</strong>
                  <div class="fasting-window-time">${escapeHtml(win.window)}</div>
                  <p>${escapeHtml(stripInlineCitation(win.description))} <a href="#kaynaklar" class="pillar-source-link" data-open-sources>Kaynak ↗</a></p>
                </div>
              `
                )
                .join("")}
            </div>
            <p class="muted-text accordion-footnote">${escapeHtml(fastedTrainingNote)}</p>
          </div>
        </details>

        <details class="guide-accordion">
          <summary class="guide-accordion-summary">
            <span class="guide-accordion-title">${lucideIcon("coffee", { size: 16 })} Sabah İçecekleri &amp; Açlık Penceresi Notları</span>
            ${lucideIcon("chevron-down", { size: 16, className: "accordion-chevron" })}
          </summary>
          <div class="guide-accordion-body">
            <ul class="table-bullets">
              ${morningFastRules.map((rule) => `<li>${escapeHtml(rule)}</li>`).join("")}
            </ul>
          </div>
        </details>

        <details class="guide-accordion">
          <summary class="guide-accordion-summary">
            <span class="guide-accordion-title">${lucideIcon("target", { size: 16 })} Vücut Kompozisyonu İçin 3 Bel Kuralı</span>
            ${lucideIcon("chevron-down", { size: 16, className: "accordion-chevron" })}
          </summary>
          <div class="guide-accordion-body">
            <div class="three-col-grid">
              ${waistRules
                .map(
                  (rule) => `
                <div class="accordion-subcard">
                  <strong>${escapeHtml(rule.title)}</strong>
                  <p class="muted-text">${escapeHtml(stripInlineCitation(rule.text))} <a href="#kaynaklar" class="pillar-source-link" data-open-sources>Kaynak ↗</a></p>
                </div>
              `
                )
                .join("")}
            </div>
          </div>
        </details>

        <details class="guide-accordion">
          <summary class="guide-accordion-summary">
            <span class="guide-accordion-title">${lucideIcon("footprints", { size: 16 })} Günlük Adım &amp; Uyku Hedefi</span>
            ${lucideIcon("chevron-down", { size: 16, className: "accordion-chevron" })}
          </summary>
          <div class="guide-accordion-body">
            <div class="two-col-grid">
              <div class="accordion-subcard">
                <span class="meal-time-badge">${lucideIcon("footprints", { size: 14 })} ${escapeHtml(dailySteps.title)}</span>
                <div class="lifestyle-target">${escapeHtml(dailySteps.target)}</div>
                <p class="muted-text">${escapeHtml(dailySteps.description)}</p>
              </div>
              <div class="accordion-subcard">
                <span class="meal-time-badge">${lucideIcon("moon", { size: 14 })} ${escapeHtml(sleep.title)}</span>
                <div class="lifestyle-target">${escapeHtml(sleep.target)}</div>
                <p class="muted-text">${escapeHtml(sleep.description)}</p>
              </div>
            </div>
          </div>
        </details>
      </section>
    </div>
  `;

  // Olay dinleyicilerini bağla
  targetEl.querySelectorAll("[data-nutrition-day]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextType = btn.dataset.nutritionDay;
      if (!nextType || nextType === dayType) return;
      onSelectDayType?.(nextType);
    });
  });

  const openMeasurementsBtn = targetEl.querySelector("[data-open-measurements]");
  if (openMeasurementsBtn) {
    openMeasurementsBtn.addEventListener("click", () => {
      onOpenMeasurements?.();
    });
  }
}

// ============================================================================
// 3. REHBER SEKMESİ (Özet Tablo · 21'ler Core · Kurallar & Kaynaklar · Hareket Ara)
// ============================================================================

// Türkçe karakter duyarlı eşleştirme yardımcısı
function findVariantIndexTr(item, kind, query) {
  const normalizedStd = query.trim().toLowerCase();
  const stdHit = findMatchingVariantIndex(item, kind, normalizedStd);
  if (stdHit !== -1) return stdHit;

  const normalizedTr = query.trim().toLocaleLowerCase("tr");
  const variants = getExerciseVariants(item, kind);
  for (const variant of variants) {
    const searchable = [
      variant.name,
      variant.turkishName,
      variant.primaryTag,
      variant.secondaryTag,
      variant.whenToUse,
    ]
      .join(" ")
      .toLocaleLowerCase("tr");
    if (searchable.includes(normalizedTr)) {
      return variant.index;
    }
  }
  return -1;
}

// Rehber -> Özet Tablo alt sekmesi HTML'ini üretir
function buildGuideSummaryHtml() {
  const activeDays = getProgramDays(state.programMode || loadPrefs().programMode || "4day");

  const weeklyScheduleRowsHtml = activeDays
    .map(
      (day) => `
      <tr>
        <td data-label="Gün"><strong>${escapeHtml(day.tabLabel)}</strong><div class="table-alt-meta">${escapeHtml(SHORT_DAY_LABELS[day.id] || day.shortTitle)}</div></td>
        <td data-label="Odak Bölgeler">${escapeHtml(day.fullTitle.replace(/^\d+\.\s*GÜN(?:\s*\([^)]+\))?:\s*/i, ""))}</td>
        <td data-label="Süre"><span class="tag-chip equipment">${escapeHtml(day.duration)}</span></td>
        <td data-label="Takvim Notu">${escapeHtml(day.scheduleNote)}</td>
        <td data-label="Hızlı Geçiş">
          <button type="button" class="table-jump-btn" data-jump-day="${escapeHtml(day.id)}">
            Güne Git ${lucideIcon("arrow-right", { size: 14 })}
          </button>
        </td>
      </tr>
    `
    )
    .join("");

  const allDaysTablesHtml = activeDays
    .map((day) => createDaySummaryTableHtml(day, { showDayHeader: true, showJumpBtn: true }))
    .join("");

  return `
    <div class="summary-layout">
      <header class="section-top-bar">
        <div class="section-top-copy">
          <span class="day-poster-kicker">HAFTALIK ÖZET TABLO · ${activeDays.length} GÜNLÜK MOD</span>
          <h2>Tüm Program Tek Bakışta</h2>
          <p class="muted-text">Tüm günleri, piramit setlerini, set arası core eşleşmelerini ve alternatifleri tek ekranda gör veya yazdır.</p>
        </div>
        <button type="button" id="print-summary-btn" class="section-action-btn btn-print-summary">
          ${lucideIcon("printer", { size: 15 })}
          <span>Yazdır / PDF Kaydet</span>
        </button>
      </header>

      <div class="summary-table-card">
        <div class="summary-table-header compact">
          <div>
            <h3>${lucideIcon("calendar", { size: 18 })} Haftalık Antrenman Şeması</h3>
          </div>
        </div>
        <div class="table-responsive">
          <table class="workout-summary-table">
            <thead>
              <tr>
                <th>Gün</th>
                <th>Odak Bölgeler</th>
                <th>Süre</th>
                <th>Takvim Notu</th>
                <th>Geçiş</th>
              </tr>
            </thead>
            <tbody>
              ${weeklyScheduleRowsHtml}
            </tbody>
          </table>
        </div>
      </div>

      <div class="summary-tables-stack">
        ${allDaysTablesHtml}
      </div>
    </div>
  `;
}

// Rehber -> 21'ler Core alt sekmesi HTML'ini üretir
function buildGuideCoreHtml() {
  const prefs = loadPrefs();
  const cardsHtml = Object.values(CORE_LIBRARY)
    .map((core) => createCoreCardHtml(core, Number(prefs.selectedVariants?.[core.id] || 0)))
    .join("");

  return `
    <div class="guide-subpanel">
      <header class="section-top-bar">
        <div class="section-top-copy">
          <span class="day-poster-kicker">AKTİF DİNLENME · SABAH VAKUMU</span>
          <h2>21'ler Aktif Core &amp; Mide Vakumu</h2>
          <p class="muted-text">
            Core çalışmaları bölgesel yağ eritmez; gövde stabilitesi, postür farkındalığı ve karın kaslarının kuvvet gelişimi için uygulanır.
            <a href="#kaynaklar" class="pillar-source-link" data-open-sources>Kaynak ↗</a>
          </p>
        </div>
      </header>

      <div class="core-grid">${cardsHtml}</div>
      ${createCardioFinisherSectionHtml()}
    </div>
  `;
}

// Rehber -> Kurallar & Kaynaklar alt sekmesi HTML'ini üretir
function buildGuideRulesHtml() {
  const pillarsHtml = SYSTEM_PILLARS.map((pillar, idx) => {
    const numLabel = String(idx + 1).padStart(2, "0");
    return `
      <article class="pillar-card">
        <div class="pillar-card-head">
          <span class="pillar-badge">${escapeHtml(pillar.badge)}</span>
          <span class="pillar-index display-type tabular" aria-hidden="true">${numLabel}</span>
        </div>
        <h3>${escapeHtml(pillar.title)}</h3>
        <p>${escapeHtml(pillar.description)} <a href="#kaynaklar" class="pillar-source-link" data-open-sources>Kaynak ↗</a></p>
      </article>
    `;
  }).join("");

  return `
    <div class="guide-subpanel">
      <header class="section-top-bar">
        <div class="section-top-copy">
          <span class="day-poster-kicker">SİSTEM PRENSİPLERİ &amp; BİLİMSEL TEMEL</span>
          <h2>Kurallar, İlerleme &amp; Kaynaklar</h2>
          <p class="muted-text">Programın 3 temel prensibi, ağırlık artırma kuralı, 3 günlük alternatif şablonlar ve kaynak listesi.</p>
        </div>
      </header>

      <section aria-label="Sistemin 3 temel kuralı">
        <div class="guide-pillars-grid">${pillarsHtml}</div>
      </section>

      ${createProgressionAndTemplatesHtml()}
      ${renderSourcesSectionHtml()}
    </div>
  `;
}

// Arama sonuçlarının iç HTML'ini üretir
function buildSearchResultsInnerHtml(query) {
  const trimmed = String(query || "").trim();
  if (!trimmed) {
    return `
      <div class="search-empty-guide">
        <p class="muted-text">Aramak istediğin hareketi yaz veya aşağıdaki kas gruplarından birine dokun:</p>
        <div class="quick-search-chips is-large" role="group" aria-label="Popüler kas grupları">
          ${QUICK_SEARCH_CHIPS.map(
            (chip) => `
            <button type="button" class="quick-chip-btn" data-quick-search="${escapeHtml(chip)}">
              ${lucideIcon("search", { size: 14 })}
              <span>${escapeHtml(chip)}</span>
            </button>
          `
          ).join("")}
        </div>
      </div>
    `;
  }

  const normalizedTr = trimmed.toLocaleLowerCase("tr");
  const prefs = loadPrefs();
  const mode = state.programMode || prefs.programMode || "4day";
  const matchedExercises = [];

  getProgramDays(mode).forEach((day) => {
    day.exercises.forEach((ex) => {
      const restText = (ex.coreRestLabel || "").toLocaleLowerCase("tr");
      let variantIdx = findVariantIndexTr(ex, "exercise", trimmed);
      if (variantIdx === -1 && restText.includes(normalizedTr)) {
        variantIdx = Number(prefs.selectedVariants?.[ex.id] || 0);
      } else if (variantIdx === 0 && prefs.selectedVariants?.[ex.id]) {
        variantIdx = Number(prefs.selectedVariants[ex.id]);
      }
      if (variantIdx !== -1) {
        matchedExercises.push({
          dayLabel: day.tabLabel,
          exercise: ex,
          initialVariantIndex: variantIdx,
        });
      }
    });
  });

  const matchedCore = [];
  [...Object.values(CORE_LIBRARY), CARDIO_FINISHER].forEach((core) => {
    const variantIdx = findVariantIndexTr(core, "core", trimmed);
    if (variantIdx !== -1) {
      matchedCore.push({ core, initialVariantIndex: variantIdx });
    }
  });

  if (matchedExercises.length === 0 && matchedCore.length === 0) {
    return `
      <div class="empty-state">
        <h3>"${escapeHtml(trimmed)}" için hareket bulunamadı</h3>
        <p>Örnek aramalar: Göğüs, Sırt, Omuz, Bacak, Karın, Kol, Dead Bug, Plank</p>
      </div>
    `;
  }

  const exercisesHtml = matchedExercises
    .map(({ dayLabel, exercise, initialVariantIndex }) =>
      createExerciseCardHtml(
        exercise,
        `${dayLabel} · Hareket ${exercise.order}`,
        initialVariantIndex
      )
    )
    .join("");

  const coreSectionHtml =
    matchedCore.length > 0
      ? `
      <div class="search-core-group">
        <h3 class="search-subhead display-type">Eşleşen Core (21'ler) Hareketleri</h3>
        <div class="core-grid">
          ${matchedCore
            .map(({ core, initialVariantIndex }) => createCoreCardHtml(core, initialVariantIndex))
            .join("")}
        </div>
      </div>
    `
      : "";

  return `
    <div class="search-results-meta">
      <strong>"${escapeHtml(trimmed)}"</strong> için ${matchedExercises.length} hareket ve ${matchedCore.length} core eşleşti.
    </div>
    ${exercisesHtml ? `<div class="exercises-grid">${exercisesHtml}</div>` : ""}
    ${coreSectionHtml}
  `;
}

// Rehber -> Hareket Ara alt sekmesi HTML'ini üretir
function buildGuideSearchHtml() {
  const currentQuery = String(state.searchQuery || "");
  const hasQuery = currentQuery.trim().length > 0;

  return `
    <div class="guide-subpanel">
      <div class="guide-search-panel">
        <label class="sr-only" for="exercise-search">Hareket, kas grubu veya ekipman ara</label>
        <div class="guide-search-box">
          ${lucideIcon("search", { size: 18, className: "guide-search-icon" })}
          <input
            type="search"
            id="exercise-search"
            class="guide-search-input"
            value="${escapeHtml(currentQuery)}"
            placeholder="Hareket, kas grubu veya ekipman ara (örn. Göğüs, RDL, Plank)..."
            autocomplete="off"
          />
          <button
            type="button"
            id="clear-search-btn"
            class="guide-search-clear"
            aria-label="Aramayı temizle"
            ${hasQuery ? "" : "hidden"}
          >
            ${lucideIcon("x", { size: 16 })}
          </button>
        </div>

        ${
          hasQuery
            ? `
          <div class="quick-search-chips" role="group" aria-label="Hızlı kas grubu filtreleri">
            ${QUICK_SEARCH_CHIPS.map(
              (chip) => `
              <button
                type="button"
                class="quick-chip-btn ${currentQuery.trim().toLocaleLowerCase("tr") === chip.toLocaleLowerCase("tr") ? "active" : ""}"
                data-quick-search="${escapeHtml(chip)}"
              >
                ${escapeHtml(chip)}
              </button>
            `
            ).join("")}
          </div>
        `
            : ""
        }
      </div>

      <div id="guide-search-results" class="guide-search-results">
        ${buildSearchResultsInnerHtml(currentQuery)}
      </div>
    </div>
  `;
}

export function renderGuideTab(
  containerEl,
  { onSelectSubTab, onSearchInput, onClearSearch, onJumpToDay } = {}
) {
  const targetEl = containerEl || document.getElementById("content-area");
  if (!targetEl) return;

  const activeEl = document.activeElement;
  const wasSearchFocused = activeEl && activeEl.id === "exercise-search";
  const prevSelStart = wasSearchFocused ? activeEl.selectionStart : null;
  const prevSelEnd = wasSearchFocused ? activeEl.selectionEnd : null;

  const activeSubTab = ["summary", "core", "rules", "search"].includes(state.guideSubTab)
    ? state.guideSubTab
    : "summary";

  const subTabsHtml = GUIDE_SUBTABS.map((tab) => {
    const isActive = tab.id === activeSubTab;
    return `
      <button
        type="button"
        role="tab"
        class="guide-subtab-btn ${isActive ? "active" : ""}"
        data-guide-subtab="${escapeHtml(tab.id)}"
        aria-selected="${isActive}"
      >
        ${lucideIcon(tab.icon, { size: 15 })}
        <span>${escapeHtml(tab.label)}</span>
      </button>
    `;
  }).join("");

  let panelHtml = "";
  if (activeSubTab === "core") {
    panelHtml = buildGuideCoreHtml();
  } else if (activeSubTab === "rules") {
    panelHtml = buildGuideRulesHtml();
  } else if (activeSubTab === "search") {
    panelHtml = buildGuideSearchHtml();
  } else {
    panelHtml = buildGuideSummaryHtml();
  }

  targetEl.innerHTML = `
    <div class="guide-layout">
      <nav class="guide-subtabs" role="tablist" aria-label="Rehber alt sekmeleri">
        ${subTabsHtml}
      </nav>
      <div class="guide-panel-body">
        ${panelHtml}
      </div>
    </div>
  `;

  // Alt sekme geçişleri
  targetEl.querySelectorAll("[data-guide-subtab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextSub = btn.dataset.guideSubtab;
      if (!nextSub || nextSub === activeSubTab) return;
      onSelectSubTab?.(nextSub);
    });
  });

  // Özet tablosundaki "Güne Git →" butonları
  if (typeof onJumpToDay === "function") {
    targetEl.querySelectorAll("[data-jump-day]").forEach((btn) => {
      btn.addEventListener("click", (event) => {
        event.stopImmediatePropagation();
        onJumpToDay(btn.dataset.jumpDay);
      });
    });
  }

  // Yazdır / PDF Kaydet butonu
  const printBtn = targetEl.querySelector("#print-summary-btn");
  if (printBtn) {
    printBtn.addEventListener("click", (event) => {
      event.stopImmediatePropagation();
      window.print();
    });
  }

  // Hareket Ara etkileşimleri
  if (activeSubTab === "search") {
    const searchInput = targetEl.querySelector("#exercise-search");
    const clearBtn = targetEl.querySelector("#clear-search-btn");
    const resultsEl = targetEl.querySelector("#guide-search-results");

    if (searchInput) {
      if (wasSearchFocused) {
        searchInput.focus({ preventScroll: true });
        if (typeof prevSelStart === "number" && typeof prevSelEnd === "number") {
          try {
            searchInput.setSelectionRange(prevSelStart, prevSelEnd);
          } catch {
            // Tarayıcı search input seçimini desteklemiyorsa yoksay
          }
        }
      }

      searchInput.addEventListener("input", () => {
        const val = searchInput.value;
        if (clearBtn) clearBtn.hidden = val.length === 0;
        if (typeof onSearchInput === "function") {
          onSearchInput(val);
        } else {
          state.searchQuery = val;
          if (resultsEl) resultsEl.innerHTML = buildSearchResultsInnerHtml(val);
        }
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        if (searchInput) searchInput.value = "";
        clearBtn.hidden = true;
        if (typeof onClearSearch === "function") {
          onClearSearch();
        } else {
          state.searchQuery = "";
          if (resultsEl) resultsEl.innerHTML = buildSearchResultsInnerHtml("");
        }
        targetEl.querySelector("#exercise-search")?.focus();
      });
    }

    targetEl.querySelectorAll("[data-quick-search]").forEach((chipBtn) => {
      chipBtn.addEventListener("click", () => {
        const term = chipBtn.dataset.quickSearch || "";
        if (searchInput) searchInput.value = term;
        if (clearBtn) clearBtn.hidden = term.length === 0;
        if (typeof onSearchInput === "function") {
          onSearchInput(term);
        } else {
          state.searchQuery = term;
          if (resultsEl) resultsEl.innerHTML = buildSearchResultsInnerHtml(term);
        }
      });
    });
  }
}
