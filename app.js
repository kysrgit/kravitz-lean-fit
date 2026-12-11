/**
 * Dosya: app.js
 * Açıklama: Kravitz Lean & Fit 4 sekmeli uygulamasının ana giriş modülü.
 * Başlangıç durumunu yükler, 4'lü navigasyonu, kaynak bağlantısını, modal odak tuzağını,
 * kaydırma ilerleme çubuğunu ve Service Worker güncelleme akışını yönetir.
 */

import { getProgramDays } from "./data.js";
import { initArenaMotion } from "./js/motion.js";
import { initRestTimerControls } from "./src/media.js";
import { closeMediaModal, getModalFocusableElements } from "./src/modal.js";
import {
  applyHashNavigation,
  renderMainContent,
  renderPrimaryNav,
  resolveHashTarget,
  selectPrimaryTab,
} from "./src/render/index.js";
import { DISCLAIMER_ACK_KEY, elements, findModeForTabId, loadPrefs, state } from "./src/state.js";

const PRIMARY_TAB_IDS = new Set(["workout", "nutrition", "measurements", "guide"]);

// Kayıtlı tercihleri ve URL hash'ini okuyarak başlangıç navigasyon durumunu kurar
function restoreInitialNavigationState() {
  const prefs = loadPrefs();
  state.programMode = ["4day", "3day-aba", "3day-ulf"].includes(prefs.programMode)
    ? prefs.programMode
    : "4day";
  state.nutritionDayType = prefs.nutritionDayType === "rest" ? "rest" : "training";
  state.guideSubTab = ["summary", "core", "rules", "search"].includes(prefs.guideSubTab)
    ? prefs.guideSubTab
    : "summary";

  const modeDays = getProgramDays(state.programMode);
  state.activeDayId = modeDays.some((d) => d.id === prefs.activeDayId)
    ? prefs.activeDayId
    : modeDays[0]?.id || "day-1";

  // Eski sürümden kalan activeTab değerlerini yeni 4 sekmeli yapıya uyarla
  if (PRIMARY_TAB_IDS.has(prefs.activeTab)) {
    state.activeTab = prefs.activeTab;
  } else if (prefs.activeTab === "core-guide") {
    state.activeTab = "guide";
    state.guideSubTab = "core";
  } else if (prefs.activeTab === "summary") {
    state.activeTab = "guide";
    state.guideSubTab = "summary";
  } else if (prefs.activeTab) {
    const legacy = findModeForTabId(prefs.activeTab);
    if (legacy?.valid && legacy.mode) {
      state.programMode = legacy.mode;
      state.activeDayId = prefs.activeTab;
    }
    state.activeTab = "workout";
  } else {
    state.activeTab = "workout";
  }

  // URL hash varsa başlangıç durumunu ona göre güncelle
  const rawHash = decodeURIComponent(window.location.hash.replace(/^#/, ""));
  const hashTarget = resolveHashTarget(rawHash);
  if (hashTarget) {
    if (hashTarget.programMode) state.programMode = hashTarget.programMode;
    if (hashTarget.activeDayId) state.activeDayId = hashTarget.activeDayId;
    if (hashTarget.guideSubTab) state.guideSubTab = hashTarget.guideSubTab;
    state.activeTab = hashTarget.primaryTab;
    return hashTarget.scrollToId || null;
  }
  return null;
}

function initEventListeners() {
  // Marka bağlantısına tıklayınca Antrenman sekmesine dön
  const brandLink = document.querySelector(".brand");
  if (brandLink) {
    brandLink.addEventListener("click", (event) => {
      event.preventDefault();
      selectPrimaryTab("workout", { scrollToTop: true });
    });
  }

  // Üst bar okuma/kaydırma ilerleme çubuğu (GPU scaleX)
  const scrollBar = document.getElementById("scroll-progress-bar");
  if (scrollBar) {
    let scrollTicking = false;
    const syncScrollProgress = () => {
      scrollTicking = false;
      const doc = document.documentElement;
      const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
      const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));
      scrollBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    };
    window.addEventListener(
      "scroll",
      () => {
        if (!scrollTicking) {
          scrollTicking = true;
          window.requestAnimationFrame(syncScrollProgress);
        }
      },
      { passive: true }
    );
    syncScrollProgress();
  }

  // Tüm #kaynaklar bağlantılarını Rehber > Kurallar & Kaynaklar altına yönlendirir
  document.addEventListener("click", (event) => {
    const link = event.target.closest('a[href="#kaynaklar"], [data-open-sources]');
    if (!link) return;
    event.preventDefault();
    applyHashNavigation("kaynaklar", { syncHash: false });
  });

  // Tarayıcı geri/ileri hash navigasyonu
  window.addEventListener("hashchange", () => {
    const rawHash = decodeURIComponent(window.location.hash.replace(/^#/, ""));
    if (!rawHash) return;
    applyHashNavigation(rawHash, { syncHash: false });
  });

  // Modal kapatma (<dialog> ESC cancel olayı + backdrop tıklaması + odak tuzağı)
  if (elements.modalCloseBtn) {
    elements.modalCloseBtn.addEventListener("click", closeMediaModal);
  }
  if (elements.modal) {
    elements.modal.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeMediaModal();
    });
    elements.modal.addEventListener("click", (event) => {
      if (event.target === elements.modal) {
        closeMediaModal();
      }
    });
  }

  document.addEventListener("keydown", (event) => {
    if (!elements.modal?.open) return;

    if (event.key === "Escape") {
      event.preventDefault();
      closeMediaModal();
      return;
    }

    if (event.key === "Tab") {
      const focusables = getModalFocusableElements();
      if (focusables.length === 0) {
        event.preventDefault();
        elements.modalCloseBtn?.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const dialog = elements.modal.querySelector(".modal-dialog");
      const activeInside = dialog ? dialog.contains(document.activeElement) : false;

      if (event.shiftKey) {
        if (!activeInside || document.activeElement === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (!activeInside || document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
}

// İlk açılış sağlık uyarısını localStorage durumuna göre gösterir/gizler
function initDisclaimerBanner() {
  const banner = document.getElementById("medical-disclaimer-banner");
  const acceptBtn = document.getElementById("medical-disclaimer-accept");
  if (!banner) return;

  let acknowledged = false;
  try {
    acknowledged = window.localStorage.getItem(DISCLAIMER_ACK_KEY) === "1";
  } catch {
    acknowledged = false;
  }

  banner.hidden = acknowledged;

  if (acceptBtn) {
    acceptBtn.addEventListener("click", () => {
      try {
        window.localStorage.setItem(DISCLAIMER_ACK_KEY, "1");
      } catch {
        // Depolama erişimi kısıtlıysa sessizce kapat
      }
      banner.hidden = true;
    });
  }
}

// Bekleyen yeni Service Worker için yenileme bildirimi gösterir
function showSwUpdateBanner(waitingWorker) {
  if (!waitingWorker || document.getElementById("sw-update-banner")) return;
  const bar = document.createElement("aside");
  bar.id = "sw-update-banner";
  bar.className = "disclaimer-banner";
  bar.setAttribute("role", "status");
  bar.innerHTML = `<div class="disclaimer-copy"><strong>Yeni sürüm hazır</strong> — Güncel içeriği görmek için yenileyin.</div><button type="button" class="disclaimer-btn">Yenile</button>`;
  bar.querySelector("button")?.addEventListener("click", (e) => {
    e.currentTarget.disabled = true;
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
  });
  document.querySelector("main")?.prepend(bar);
}

// Çevrimdışı PWA desteği için Service Worker kaydını yapar
function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  try {
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!refreshing) {
        refreshing = true;
        window.location.reload();
      }
    });

    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("./sw.js")
        .then((reg) => {
          if (reg.waiting) showSwUpdateBanner(reg.waiting);
          reg.addEventListener("updatefound", () => {
            const nw = reg.installing;
            nw?.addEventListener("statechange", () => {
              if (nw.state === "installed" && navigator.serviceWorker.controller) {
                showSwUpdateBanner(nw);
              }
            });
          });
        })
        .catch(() => {});
    });
  } catch {
    // Ortam desteklemiyorsa sessizce atla
  }
}

// Uygulama başlangıcı
function bootstrap() {
  const initialScrollToId = restoreInitialNavigationState();
  registerServiceWorker();
  initDisclaimerBanner();
  initRestTimerControls();
  renderPrimaryNav();
  renderMainContent();

  if (initialScrollToId) {
    const targetEl = document.getElementById(initialScrollToId);
    targetEl?.scrollIntoView({ behavior: "auto", block: "start" });
  }

  // Hareket sistemini ilk boyamadan sonra boşta başlat
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(() => initArenaMotion(), { timeout: 250 });
  } else {
    window.setTimeout(() => initArenaMotion(), 0);
  }
  initEventListeners();
}

bootstrap();
