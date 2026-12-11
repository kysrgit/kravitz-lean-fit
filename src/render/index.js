/**
 * Dosya: src/render/index.js
 * Açıklama: 4 sekmeli (Antrenman · Beslenme · Ölçülerim · Rehber) ana navigasyon yönlendiricisi,
 * klavye ok tuşları desteği, URL hash çözümleme ve render sonrası kart/set/sayaç etkileşim bağlayıcıları.
 */

import { PROGRAM_MODES, getProgramDays } from "../../data.js";
import {
  animateTabChange,
  animateVariantChange,
  refreshMotionForContent,
} from "../../js/motion.js";
import {
  PRIMARY_TABS,
  elements,
  escapeHtml,
  findExerciseById,
  findModeForTabId,
  getCoreOrCardioItem,
  getDayProgressStats,
  getDayThemeForTab,
  getExerciseVariants,
  loadPrefs,
  savePrefs,
  saveSetLogEntry,
  state,
} from "../state.js";
import { clearPhotoTimers, observeVisibleStages, startRestTimer } from "../media.js";
import { openMediaModal } from "../modal.js";
import { applyVariantToCard, syncCardNextActiveStep } from "./cards.js";
import { lucideIcon } from "./icons.js";
import { renderMeasurementsTab } from "./measurements.js";
import { renderGuideTab, renderNutritionTab, renderWorkoutTab } from "./sections.js";

const PRIMARY_TAB_IDS = new Set(["workout", "nutrition", "measurements", "guide"]);

// Aktif sekmeye ve güne göre body tema vurgusunu senkronize eder
export function syncBodyTheme() {
  let theme = "day-1";
  if (state.activeTab === "workout") {
    theme = getDayThemeForTab(state.activeDayId);
  } else if (state.activeTab === "nutrition") {
    theme = "nutrition";
  } else if (state.activeTab === "measurements") {
    theme = "measurements";
  } else if (state.activeTab === "guide") {
    theme = state.guideSubTab === "core" ? "core-guide" : "guide";
  }
  document.body.dataset.dayTheme = theme;
}

// URL hash'ini yeni 4 sekmeli yapıya ve geriye dönük eski bağlantılara göre çözer
export function resolveHashTarget(rawHash) {
  const hash = String(rawHash || "").trim();
  if (!hash) return null;

  if (PRIMARY_TAB_IDS.has(hash)) {
    return { primaryTab: hash };
  }
  if (hash === "core-guide") {
    return { primaryTab: "guide", guideSubTab: "core" };
  }
  if (hash === "summary") {
    return { primaryTab: "guide", guideSubTab: "summary" };
  }
  if (hash === "kaynaklar") {
    return { primaryTab: "guide", guideSubTab: "rules", scrollToId: "kaynaklar" };
  }

  // Eski gün linkleri (#day-1..#day-4, #3day-aba-1, #3day-ulf-1 vb.)
  const resolved = findModeForTabId(hash);
  if (resolved?.valid && resolved.mode) {
    return {
      primaryTab: "workout",
      programMode: resolved.mode,
      activeDayId: hash,
    };
  }
  for (const modeInfo of PROGRAM_MODES) {
    if (getProgramDays(modeInfo.id).some((day) => day.id === hash)) {
      return {
        primaryTab: "workout",
        programMode: modeInfo.id,
        activeDayId: hash,
      };
    }
  }
  return null;
}

// URL hash çubuğunu güvenli biçimde günceller
function syncUrlHash(tabId) {
  if (!window.history || typeof window.history.replaceState !== "function") return;
  try {
    window.history.replaceState(null, "", `#${encodeURIComponent(tabId)}`);
  } catch {
    // Ortam geçmiş erişimini engellerse sessizce yoksay
  }
}

// Ana sekmeler (workout | nutrition | measurements | guide) arasında geçiş yapar
export function selectPrimaryTab(
  tabId,
  { scrollToTop = false, syncHash = true, useViewTransition = true } = {}
) {
  if (!PRIMARY_TAB_IDS.has(tabId)) return;
  state.activeTab = tabId;
  syncBodyTheme();
  savePrefs({
    activeTab: state.activeTab,
    activeDayId: state.activeDayId,
    programMode: state.programMode,
    nutritionDayType: state.nutritionDayType,
    guideSubTab: state.guideSubTab,
  });
  if (syncHash) {
    syncUrlHash(tabId);
  }
  animateTabChange(renderPrimaryNav, renderMainContent, { useViewTransition });
  if (scrollToTop) {
    const prefersReducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: prefersReducedMotion ? "auto" : "smooth" });
  }
}

// Hash navigasyonunu uygular ve gerekirse hedef elemana (örn. #kaynaklar) kaydırır
export function applyHashNavigation(rawHash, { syncHash = false } = {}) {
  const target = resolveHashTarget(rawHash);
  if (!target) return false;

  if (target.programMode) {
    state.programMode = target.programMode;
  }
  if (target.activeDayId) {
    state.activeDayId = target.activeDayId;
  }
  if (target.guideSubTab) {
    state.guideSubTab = target.guideSubTab;
  }

  selectPrimaryTab(target.primaryTab, {
    scrollToTop: !target.scrollToId,
    syncHash,
    useViewTransition: !target.scrollToId,
  });

  if (target.scrollToId) {
    const targetEl = document.getElementById(target.scrollToId);
    if (targetEl) {
      const prefersReducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      targetEl.scrollIntoView({
        behavior: prefersReducedMotion ? "auto" : "smooth",
        block: "start",
      });
    }
  }
  return true;
}

// Masaüstü (#primary-nav) ve mobil (#mobile-bottom-nav) 4'lü navigasyonu senkronize render eder
export function renderPrimaryNav() {
  syncBodyTheme();
  const primaryNav = elements.primaryNav || document.getElementById("primary-nav");
  const mobileNav = elements.mobileBottomNav || document.getElementById("mobile-bottom-nav");

  if (primaryNav) {
    primaryNav.innerHTML = PRIMARY_TABS.map((tab) => {
      const isActive = state.activeTab === tab.id;
      return `
        <button
          type="button"
          role="tab"
          class="primary-nav-btn ${isActive ? "active" : ""}"
          data-primary-tab="${escapeHtml(tab.id)}"
          aria-selected="${isActive}"
          tabindex="${isActive ? "0" : "-1"}"
        >
          ${lucideIcon(tab.icon, { size: 16 })}
          <span>${escapeHtml(tab.label)}</span>
          ${isActive ? '<span class="primary-nav-indicator" data-flip-id="tab-indicator" aria-hidden="true"></span>' : ""}
        </button>
      `;
    }).join("");

    const navButtons = Array.from(primaryNav.querySelectorAll('[role="tab"]'));
    navButtons.forEach((btn, idx) => {
      btn.addEventListener("click", () => {
        selectPrimaryTab(btn.dataset.primaryTab, { scrollToTop: true });
      });

      btn.addEventListener("keydown", (event) => {
        let nextIdx = null;
        if (event.key === "ArrowRight") {
          nextIdx = (idx + 1) % navButtons.length;
        } else if (event.key === "ArrowLeft") {
          nextIdx = (idx - 1 + navButtons.length) % navButtons.length;
        } else if (event.key === "Home") {
          nextIdx = 0;
        } else if (event.key === "End") {
          nextIdx = navButtons.length - 1;
        }
        if (nextIdx === null) return;
        event.preventDefault();
        const nextTabId = navButtons[nextIdx].dataset.primaryTab;
        selectPrimaryTab(nextTabId, { scrollToTop: false, useViewTransition: false });
        const focused = primaryNav.querySelector(`[data-primary-tab="${nextTabId}"]`);
        focused?.focus();
      });
    });
  }

  if (mobileNav) {
    mobileNav.innerHTML = PRIMARY_TABS.map((tab) => {
      const isActive = state.activeTab === tab.id;
      return `
        <button
          type="button"
          class="mobile-nav-btn ${isActive ? "active" : ""}"
          data-mobile-tab="${escapeHtml(tab.id)}"
          aria-current="${isActive ? "page" : "false"}"
        >
          ${isActive ? '<span class="mobile-nav-indicator" data-flip-id="mobile-tab-indicator" aria-hidden="true"></span>' : ""}
          <span class="mobile-nav-icon" aria-hidden="true">${lucideIcon(tab.icon, { size: 20 })}</span>
          <span class="mobile-nav-label">${escapeHtml(tab.label)}</span>
        </button>
      `;
    }).join("");

    mobileNav.querySelectorAll(".mobile-nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectPrimaryTab(btn.dataset.mobileTab, { scrollToTop: true });
      });
    });
  }
}

// Aktif gün sayfasındaki bugünkü set tamamlanma çubuğunu günceller
function updateActiveDayProgressUi() {
  const strip = document.getElementById("day-progress-strip");
  if (!strip) return;
  const dayId = strip.dataset.progressDay;
  const day = getProgramDays(state.programMode).find((d) => d.id === dayId);
  if (!day) return;
  const prefs = loadPrefs();
  const { doneCount, totalCount, pct } = getDayProgressStats(day, prefs.selectedVariants);
  const textEl = document.getElementById("day-progress-text");
  const fillEl = document.getElementById("day-progress-fill");
  const pillEl = document.getElementById("day-progress-pct-pill");
  if (textEl) {
    textEl.textContent = `Bugünkü İlerleme: ${doneCount} / ${totalCount} Set (%${pct})`;
  }
  if (pillEl) {
    pillEl.textContent = `%${pct}`;
  }
  if (fillEl) {
    fillEl.style.transform = `scaleX(${(pct / 100).toFixed(3)})`;
  }
  strip.classList.toggle("is-complete", totalCount > 0 && doneCount === totalCount);
}

// Render edilen kart, tablo, set günlüğü, varyant seçici, modal ve sayaç olaylarını bağlar
export function bindCardInteractions() {
  clearPhotoTimers();
  observeVisibleStages();

  // Kart içi Alternatif Hareketler seçicisi
  document.querySelectorAll("[data-variant-kind]").forEach((cardEl) => {
    const kind = cardEl.dataset.variantKind;
    const itemId = cardEl.dataset.itemId;
    const item = kind === "core" ? getCoreOrCardioItem(itemId) : findExerciseById(itemId);
    const variants = getExerciseVariants(item, kind);

    cardEl.querySelectorAll(".alt-pill-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.variantIndex);
        animateVariantChange(cardEl, () => {
          applyVariantToCard(cardEl, variants, idx);
          updateActiveDayProgressUi();
        });
      });
    });
  });

  // Ana egzersiz detaylı modal butonları
  document.querySelectorAll("[data-open-exercise]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const exercise = findExerciseById(btn.dataset.openExercise);
      if (!exercise) return;
      const cardEl = btn.closest("[data-variant-kind]");
      const activeIdx =
        btn.dataset.openVariant !== undefined
          ? Number(btn.dataset.openVariant)
          : cardEl
            ? Number(cardEl.dataset.activeVariantIndex || 0)
            : 0;
      const variants = getExerciseVariants(exercise, "exercise");
      openMediaModal({ variants, initialVariantIndex: activeIdx });
    });
  });

  // Core / Aktif dinlenme detaylı modal butonları
  document.querySelectorAll("[data-open-core]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const core = getCoreOrCardioItem(btn.dataset.openCore);
      if (!core) return;
      const parentCoreCard = btn.closest('.core-card[data-variant-kind="core"]');
      const activeIdx =
        btn.dataset.openVariant !== undefined
          ? Number(btn.dataset.openVariant)
          : parentCoreCard
            ? Number(parentCoreCard.dataset.activeVariantIndex || 0)
            : 0;
      const variants = getExerciseVariants(core, "core");
      openMediaModal({ variants, initialVariantIndex: activeIdx });
    });
  });

  // Set günlüğü (kg / tekrar / tamamlandı) canlı kayıt ve otomatik dinlenme sayacı
  document.querySelectorAll("[data-set-log-row]").forEach((rowEl) => {
    const exId = rowEl.dataset.logEx;
    const setNum = rowEl.dataset.logSet;
    const kgInput = rowEl.querySelector('[data-log-field="kg"]');
    const repsInput = rowEl.querySelector('[data-log-field="reps"]');
    const doneBtn = rowEl.querySelector("[data-set-done-btn]");
    const badgeEl = rowEl.querySelector("[data-set-prev]");

    const persistRow = (explicitDone = undefined) => {
      const logKey = rowEl.dataset.logKey || exId;
      const kgVal = kgInput ? kgInput.value.trim() : "";
      const repsVal = repsInput ? repsInput.value.trim() : "";
      const doneState =
        explicitDone === undefined
          ? doneBtn?.getAttribute("aria-pressed") === "true"
          : explicitDone;
      saveSetLogEntry(logKey, setNum, kgVal, repsVal, doneState);
      if (badgeEl && (kgVal !== "" || repsVal !== "")) {
        badgeEl.textContent = `Kaydedildi: ${kgVal || "-"} kg × ${repsVal || "-"} tek.`;
      }
    };

    if (kgInput) {
      kgInput.addEventListener("input", () => persistRow());
      kgInput.addEventListener("change", () => persistRow());
    }
    if (repsInput) {
      repsInput.addEventListener("input", () => persistRow());
      repsInput.addEventListener("change", () => persistRow());
    }

    // Hızlı -/+ ağırlık ve tekrar adımlayıcıları
    rowEl.querySelectorAll("[data-step-field]").forEach((stepBtn) => {
      stepBtn.addEventListener("click", () => {
        const field = stepBtn.dataset.stepField;
        const delta = Number(stepBtn.dataset.stepDelta || 0);
        const targetInput = field === "kg" ? kgInput : repsInput;
        if (!targetInput || !Number.isFinite(delta)) return;

        const rawVal = targetInput.value.trim();
        const prevRaw = targetInput.dataset.prevVal ?? "";
        const hasPrev = prevRaw !== "" && Number.isFinite(Number(prevRaw));
        const base = rawVal !== "" ? Number(rawVal) : hasPrev ? Number(prevRaw) : 0;
        const clamped = Math.max(0, base + delta);
        const formatted =
          field === "kg"
            ? String(Math.min(500, Math.round(clamped * 2) / 2))
            : String(Math.min(100, Math.round(clamped)));
        targetInput.value = formatted;
        persistRow();
      });
    });

    if (doneBtn) {
      doneBtn.addEventListener("click", () => {
        const nextDone = doneBtn.getAttribute("aria-pressed") !== "true";
        doneBtn.setAttribute("aria-pressed", String(nextDone));
        rowEl.closest(".pyramid-step")?.classList.toggle("is-done", nextDone);
        persistRow(nextDone);
        syncCardNextActiveStep(rowEl.closest(".exercise-card"));
        updateActiveDayProgressUi();
        if (nextDone && loadPrefs().autoRestTimer !== false) {
          const secs = Number(rowEl.dataset.restSeconds) || 90;
          const cardTitle =
            rowEl
              .closest(".exercise-card")
              ?.querySelector(".exercise-title")
              ?.textContent?.trim() || "Set";
          startRestTimer(secs, `${cardTitle} · ${setNum}. Set Dinlenme`);
        }
      });
    }
  });

  const autoTimerToggle = document.getElementById("auto-rest-timer-toggle");
  if (autoTimerToggle) {
    autoTimerToggle.addEventListener("change", () => {
      savePrefs({ autoRestTimer: autoTimerToggle.checked });
    });
  }

  // Kart üzerindeki dinlenme geri sayım butonları
  document.querySelectorAll("[data-start-timer]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const secs = Number(btn.dataset.startTimer) || 90;
      const label = btn.dataset.timerLabel || "Set Arası Dinlenme";
      startRestTimer(secs, label);
    });
  });

  // Özet tablosundan ilgili antrenman gününe hızlı geçiş
  document.querySelectorAll("[data-jump-day]").forEach((btn) => {
    btn.addEventListener("click", () => {
      jumpToWorkoutDay(btn.dataset.jumpDay);
    });
  });

  // Bölüm içi hızlı kaydırma butonları
  document.querySelectorAll("[data-scroll-target]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetEl = document.getElementById(btn.dataset.scrollTarget);
      if (targetEl) {
        const prefersReducedMotion = window.matchMedia?.(
          "(prefers-reduced-motion: reduce)"
        ).matches;
        targetEl.scrollIntoView({
          behavior: prefersReducedMotion ? "auto" : "smooth",
          block: "start",
        });
      }
    });
  });

  // Yazdır / PDF Kaydet butonu
  const printBtn = document.getElementById("print-summary-btn");
  if (printBtn) {
    printBtn.addEventListener("click", () => {
      window.print();
    });
  }
}

// Antrenman sekmesindeki belirli bir güne geçiş yapar
function jumpToWorkoutDay(dayId) {
  if (!dayId) return;
  const resolved = findModeForTabId(dayId);
  if (resolved?.valid && resolved.mode && resolved.mode !== state.programMode) {
    state.programMode = resolved.mode;
  }
  state.activeDayId = dayId;
  savePrefs({
    activeTab: "workout",
    activeDayId: state.activeDayId,
    programMode: state.programMode,
  });
  selectPrimaryTab("workout", { scrollToTop: true });
}

// Aktif sekmeye göre ana içerik alanını render eder
export function renderMainContent() {
  const contentArea = elements.contentArea || document.getElementById("content-area");
  if (!contentArea) return;

  clearPhotoTimers();
  syncBodyTheme();

  if (state.activeTab === "nutrition") {
    renderNutritionTab(contentArea, {
      onSelectDayType: (dayType) => {
        if (dayType !== "training" && dayType !== "rest") return;
        if (dayType === state.nutritionDayType) return;
        state.nutritionDayType = dayType;
        savePrefs({ nutritionDayType: dayType });
        renderMainContent();
      },
      onOpenMeasurements: () => {
        selectPrimaryTab("measurements", { scrollToTop: true });
      },
    });
    refreshMotionForContent();
    return;
  }

  if (state.activeTab === "measurements") {
    renderMeasurementsTab(contentArea, {
      onDataChange: () => {
        const nextPrefs = loadPrefs();
        state.programMode = nextPrefs.programMode;
        state.activeDayId = nextPrefs.activeDayId;
        state.nutritionDayType = nextPrefs.nutritionDayType;
        state.guideSubTab = nextPrefs.guideSubTab;
        refreshMotionForContent();
      },
    });
    refreshMotionForContent();
    return;
  }

  if (state.activeTab === "guide") {
    renderGuideTab(contentArea, {
      onSelectSubTab: (subTab) => {
        if (!["summary", "core", "rules", "search"].includes(subTab)) return;
        if (subTab === state.guideSubTab) return;
        state.guideSubTab = subTab;
        savePrefs({ guideSubTab: subTab });
        renderMainContent();
      },
      onSearchInput: (query) => {
        const nextQuery = String(query ?? "");
        const prevInput = document.getElementById("exercise-search");
        const hadFocus = document.activeElement === prevInput;
        const selStart = prevInput?.selectionStart ?? nextQuery.length;
        const selEnd = prevInput?.selectionEnd ?? nextQuery.length;
        state.searchQuery = nextQuery;
        renderMainContent();
        if (hadFocus) {
          const nextInput = document.getElementById("exercise-search");
          if (nextInput) {
            nextInput.focus();
            try {
              nextInput.setSelectionRange(selStart, selEnd);
            } catch {
              // Arama input türü seçim aralığını desteklemiyorsa yoksay
            }
          }
        }
      },
      onClearSearch: () => {
        state.searchQuery = "";
        renderMainContent();
        document.getElementById("exercise-search")?.focus();
      },
      onJumpToDay: (dayId) => {
        jumpToWorkoutDay(dayId);
      },
    });
    bindCardInteractions();
    refreshMotionForContent();
    return;
  }

  // Varsayılan: Antrenman sekmesi
  renderWorkoutTab(contentArea, {
    onSelectDay: (dayId) => {
      if (!dayId || dayId === state.activeDayId) return;
      state.activeDayId = dayId;
      savePrefs({ activeDayId: dayId });
      renderMainContent();
    },
    onSelectMode: (nextMode) => {
      if (!nextMode || nextMode === state.programMode) return;
      state.programMode = nextMode;
      const days = getProgramDays(nextMode);
      if (!days.some((d) => d.id === state.activeDayId)) {
        state.activeDayId = days[0]?.id || "day-1";
      }
      savePrefs({ programMode: state.programMode, activeDayId: state.activeDayId });
      renderMainContent();
    },
    onOpenMeasurements: () => {
      selectPrimaryTab("measurements", { scrollToTop: true });
    },
    onDismissOnboarding: () => {
      savePrefs({ onboardingDismissed: true });
      renderMainContent();
    },
  });
  bindCardInteractions();
  refreshMotionForContent();
}
