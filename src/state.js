/**
 * Dosya: src/state.js
 * Açıklama: Uygulama durumu, 4 ana sekme tanımları, DOM referansları, güvenli HTML kaçış yardımcısı
 * ve localStorage tabanlı profil / set günlüğü / vücut ölçümü kalıcılık ve profil senkronizasyon yardımcıları.
 */

import {
  CARDIO_FINISHER,
  CORE_LIBRARY,
  DEFAULT_PROFILE,
  PROGRAM_MODES,
  calculateProfileTargets,
  getExerciseMedia,
  getProgramDays,
} from "../data.js";
import { calculateMifflinBmr, scaleMealPlanForProfile } from "./nutrition.js";

export { scaleMealPlanForProfile };

export const PROFILE_STORAGE_KEY = "klf:v1:profile";
export const DISCLAIMER_ACK_KEY = "klf:v1:disclaimer_ack";
export const WORKOUT_LOGS_STORAGE_KEY = "klf:v1:workout_logs";
export const TIMER_STORAGE_KEY = "klf:v1:timer";
export const BODY_LOGS_STORAGE_KEY = "klf:v1:body_logs";
export const PREFS_STORAGE_KEY = "klf:v1:prefs";

// Uygulamanın 4 sade ana sekmesi
export const PRIMARY_TABS = [
  { id: "workout", label: "Antrenman", icon: "dumbbell" },
  { id: "nutrition", label: "Beslenme", icon: "utensils" },
  { id: "measurements", label: "Ölçülerim", icon: "ruler" },
  { id: "guide", label: "Rehber", icon: "book-open" },
];

const PRIMARY_TAB_IDS = new Set(PRIMARY_TABS.map((t) => t.id));
const VALID_PROGRAM_MODES = new Set(PROGRAM_MODES.map((m) => m.id));
const VALID_NUTRITION_DAY_TYPES = new Set(["training", "rest"]);
const VALID_GUIDE_SUB_TABS = new Set(["summary", "core", "rules", "search"]);

export const DEFAULT_PREFS = {
  activeTab: "workout",
  activeDayId: "day-1",
  programMode: "4day",
  nutritionDayType: "training",
  guideSubTab: "summary",
  selectedVariants: {},
  autoRestTimer: true,
  onboardingDismissed: false,
};

// Uygulama durumu
export const state = {
  activeTab: "workout",
  activeDayId: "day-1",
  programMode: "4day", // "4day" | "3day-aba" | "3day-ulf"
  nutritionDayType: "training", // "training" | "rest"
  guideSubTab: "summary", // "summary" | "core" | "rules" | "search"
  searchQuery: "",
  photoTimers: [],
};

// Eski sekme tercihlerini yeni 4 sekmeli yapıya kayıpsız taşır
function migrateLegacyPrefs(parsed) {
  const next = { ...parsed };
  const rawTab = typeof next.activeTab === "string" ? next.activeTab : "";

  if (rawTab && !PRIMARY_TAB_IDS.has(rawTab)) {
    if (rawTab === "core-guide") {
      next.activeTab = "guide";
      if (!next.guideSubTab) next.guideSubTab = "core";
    } else if (rawTab === "summary") {
      next.activeTab = "guide";
      if (!next.guideSubTab) next.guideSubTab = "summary";
    } else {
      const resolved = findModeForTabId(rawTab);
      if (resolved.valid && resolved.mode) {
        next.activeTab = "workout";
        if (!next.activeDayId) next.activeDayId = rawTab;
        if (!next.programMode) next.programMode = resolved.mode;
      } else {
        next.activeTab = DEFAULT_PREFS.activeTab;
      }
    }
  }

  return next;
}

// Kullanıcı tercihlerini (aktif sekme, aktif gün, beslenme günü, rehber alt sekmesi, alternatifler) localStorage'dan okur
export function loadPrefs() {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS, selectedVariants: {} };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return { ...DEFAULT_PREFS, selectedVariants: {} };
    }
    const migrated = migrateLegacyPrefs(parsed);
    return {
      ...DEFAULT_PREFS,
      ...migrated,
      activeTab: PRIMARY_TAB_IDS.has(migrated.activeTab)
        ? migrated.activeTab
        : DEFAULT_PREFS.activeTab,
      programMode: VALID_PROGRAM_MODES.has(migrated.programMode)
        ? migrated.programMode
        : DEFAULT_PREFS.programMode,
      nutritionDayType: VALID_NUTRITION_DAY_TYPES.has(migrated.nutritionDayType)
        ? migrated.nutritionDayType
        : DEFAULT_PREFS.nutritionDayType,
      guideSubTab: VALID_GUIDE_SUB_TABS.has(migrated.guideSubTab)
        ? migrated.guideSubTab
        : DEFAULT_PREFS.guideSubTab,
      onboardingDismissed: Boolean(migrated.onboardingDismissed),
      selectedVariants:
        migrated.selectedVariants && typeof migrated.selectedVariants === "object"
          ? { ...migrated.selectedVariants }
          : {},
    };
  } catch {
    return { ...DEFAULT_PREFS, selectedVariants: {} };
  }
}

// Kullanıcı tercihlerini güvenli biçimde birleştirip localStorage'a kaydeder
export function savePrefs(patch) {
  if (!patch || typeof patch !== "object") return loadPrefs();
  const current = loadPrefs();
  const next = {
    ...current,
    ...patch,
    selectedVariants: patch.selectedVariants
      ? { ...current.selectedVariants, ...patch.selectedVariants }
      : current.selectedVariants,
  };
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Depolama erişilemiyorsa sessizce atla
  }
  return next;
}

export const DAY_MOBILE_CODES = ["01", "02", "03", "04"];

const FIXED_TABS = [
  {
    id: "core-guide",
    top: "Aktif Dinlenme",
    sub: "21'ler Core & Vakum",
    mobileCode: null,
    mobileIconName: "flame",
    mobileLabel: "21'ler",
  },
  {
    id: "nutrition",
    top: "Protokol",
    sub: "Beslenme & Enerji Açığı",
    mobileCode: null,
    mobileIconName: "utensils",
    mobileLabel: "Besin",
  },
  {
    id: "summary",
    top: "Hızlı Bakış",
    sub: "Yazılı & Tablo Özet",
    topIconName: "clipboard-list",
    mobileCode: null,
    mobileIconName: "clipboard-list",
    mobileLabel: "Özet",
  },
];

// Aktif program moduna göre geriye uyumlu sekme listesini üretir
export function getActiveTabs(programMode = state.programMode) {
  const days = getProgramDays(programMode);
  return [
    ...days.map((day, idx) => ({
      id: day.id,
      top: day.tabLabel,
      sub: day.shortTitle,
      mobileCode: DAY_MOBILE_CODES[idx] || "00",
      mobileIconName: null,
      mobileLabel: day.tabLabel,
    })),
    ...FIXED_TABS,
  ];
}

// Geriye uyumlu sabit sekme listesi
export const TABS = getActiveTabs("4day");

// Sekme veya gün ID'lerini tema renk anahtarlarına eşler
export function getDayThemeForTab(tabId) {
  if (tabId === "workout") {
    return getDayThemeForTab(state.activeDayId || "day-1");
  }
  if (
    tabId === "core-guide" ||
    tabId === "nutrition" ||
    tabId === "summary" ||
    tabId === "measurements" ||
    tabId === "guide"
  ) {
    return tabId;
  }
  const suffixMatch = String(tabId || "").match(/-(1|2|3|4)$/);
  if (suffixMatch) {
    return `day-${suffixMatch[1]}`;
  }
  return "day-1";
}

// Verilen sekme veya gün ID'sinin geçerliliğini ve ait olduğu program modunu çözer
export function findModeForTabId(tabId) {
  if (!tabId) return { valid: false, mode: null };
  if (PRIMARY_TAB_IDS.has(tabId) || FIXED_TABS.some((t) => t.id === tabId)) {
    return { valid: true, mode: null };
  }
  for (const modeInfo of PROGRAM_MODES) {
    if (getProgramDays(modeInfo.id).some((d) => d.id === tabId)) {
      return { valid: true, mode: modeInfo.id };
    }
  }
  return { valid: false, mode: null };
}

function getEl(id) {
  return typeof document !== "undefined" ? document.getElementById(id) : null;
}

// DOM referansları (yeni 4 sekmeli iskelet + geriye uyumlu alanlar)
export const elements = {
  primaryNav: getEl("primary-nav"),
  pillarsGrid: getEl("pillars-grid"),
  openSummaryBtn: getEl("open-summary-btn"),
  tanitaToggleBtn: getEl("toggle-tanita-btn"),
  tanitaDrawer: getEl("tanita-drawer"),
  tanitaMeta: getEl("tanita-meta"),
  tanitaGrid: getEl("tanita-grid"),
  profileTargetChip: getEl("profile-target-chip"),
  profileForm: getEl("profile-form"),
  resetProfileBtn: getEl("reset-profile-btn"),
  profileSaveStatus: getEl("profile-save-status"),
  tabsNav: getEl("tabs-nav"),
  mobileBottomNav: getEl("mobile-bottom-nav"),
  searchInput: getEl("exercise-search"),
  clearSearchBtn: getEl("clear-search-btn"),
  contentArea: getEl("content-area"),
  modal: getEl("media-modal"),
  modalCloseBtn: getEl("modal-close-btn"),
  modalBadge: getEl("modal-badge"),
  modalTitle: getEl("modal-title"),
  modalSubtitle: getEl("modal-subtitle"),
  modalVariantsBar: getEl("modal-variants-bar"),
  modalVideoContainer: getEl("modal-video-container"),
  modalTipsList: getEl("modal-tips-list"),
};

// HTML özel karakterlerini güvenli metne dönüştürür
export function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Hareketin ana ve alternatif varyant listesini standart biçimde döndürür
export function getExerciseVariants(item, kind) {
  if (!item) return [];

  if (kind === "core") {
    const primary = {
      index: 0,
      variantId: item.id,
      pillLabel: "Ana Core Hareketi",
      isAlternative: false,
      name: item.name,
      turkishName: item.turkishName,
      primaryTag: item.target,
      secondaryTag: item.reps,
      modalBadge: `Aktif Dinlenme Core · ${item.reps}`,
      whenToUse: null,
      videoKey: item.videoKey,
      sourceUrl: item.sourceUrl || getExerciseMedia(item.videoKey).sourceUrl,
      tips: [item.formCue, `Salon İpucu: ${item.gymTip}`],
    };

    const alts = (item.alternatives || []).map((alt, i) => ({
      index: i + 1,
      variantId: alt.id,
      pillLabel: `Alt ${i + 1}: ${alt.name}`,
      isAlternative: true,
      name: alt.name,
      turkishName: alt.turkishName,
      primaryTag: item.target,
      secondaryTag: alt.reps || item.reps,
      modalBadge: `Alternatif Core · ${alt.reps || item.reps}`,
      whenToUse: alt.whenToUse,
      videoKey: alt.videoKey,
      sourceUrl: alt.sourceUrl || getExerciseMedia(alt.videoKey).sourceUrl,
      tips: [alt.formCue, `Salon İpucu: ${alt.gymTip}`],
    }));

    return [primary, ...alts];
  }

  const primary = {
    index: 0,
    variantId: item.id,
    pillLabel: "Ana Hareket",
    isAlternative: false,
    name: item.name,
    turkishName: item.turkishName,
    primaryTag: item.muscleGroup,
    secondaryTag: item.equipment,
    modalBadge: `${item.muscleGroup} · ${item.equipment}`,
    whenToUse: null,
    videoKey: item.videoKey,
    sourceUrl: item.sourceUrl || getExerciseMedia(item.videoKey).sourceUrl,
    tips: item.tips || [],
  };

  const alts = (item.alternatives || []).map((alt, i) => {
    const secondaryTag = alt.equipment
      ? `${alt.equipment}${alt.reps ? ` · ${alt.reps}` : ""}`
      : item.equipment;
    return {
      index: i + 1,
      variantId: alt.id,
      pillLabel: `Alt ${i + 1}: ${alt.name}`,
      isAlternative: true,
      name: alt.name,
      turkishName: alt.turkishName,
      primaryTag: item.muscleGroup,
      secondaryTag,
      modalBadge: `Alternatif · ${secondaryTag}`,
      whenToUse: alt.whenToUse,
      videoKey: alt.videoKey,
      sourceUrl: alt.sourceUrl || getExerciseMedia(alt.videoKey).sourceUrl,
      tips: alt.tips || [],
    };
  });

  return [primary, ...alts];
}

// Ana hareket ile seçili alternatifin ağırlık günlüklerini ayırmak için kararlı kayıt anahtarı döndürür
export function getExerciseLogKey(exerciseId, variantIndex = 0, variants = []) {
  const variant = variants[variantIndex] || variants[0];
  if (!variant || variant.index === 0 || !variant.variantId) {
    return exerciseId;
  }
  return `${exerciseId}__${variant.variantId}`;
}

// Yerel saat dilimine göre YYYY-MM-DD tarih dizesini döndürür (gece UTC kaymasını önler)
export function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// localStorage'dan set günlüklerini okur
export function loadWorkoutLogs() {
  try {
    const raw = window.localStorage.getItem(WORKOUT_LOGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

// Belirli hareket/varyant anahtarı ve set için ağırlık/tekrar/tamamlandı kaydını localStorage'a kaydeder
export function saveSetLogEntry(logKey, setNum, kgVal, repsVal, done = undefined) {
  const logs = loadWorkoutLogs();
  const today = getTodayIsoDate();
  const entry = logs[logKey] || { sessions: [] };
  const sessions = Array.isArray(entry.sessions) ? [...entry.sessions] : [];

  let todaySession = sessions.find((s) => s.date === today);
  if (!todaySession) {
    todaySession = { date: today, sets: {} };
    sessions.push(todaySession);
    sessions.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    // En fazla son 52 seansı sakla
    if (sessions.length > 52) {
      sessions.splice(0, sessions.length - 52);
    }
  }

  todaySession.sets = todaySession.sets || {};
  const existingSet = todaySession.sets[String(setNum)] || {};
  todaySession.sets[String(setNum)] = {
    kg: kgVal === "" ? "" : Number(kgVal),
    reps: repsVal === "" ? "" : Number(repsVal),
    done: done === undefined ? Boolean(existingSet.done) : Boolean(done),
  };

  logs[logKey] = { sessions };
  try {
    window.localStorage.setItem(WORKOUT_LOGS_STORAGE_KEY, JSON.stringify(logs));
  } catch {
    // Depolama kotası veya gizli sekme engelinde sessizce devam et
  }
}

// Hareketin/varyantın bugünkü ve bir önceki seanstaki set değerlerini döndürür
export function getExerciseSetHistory(logKey) {
  const logs = loadWorkoutLogs();
  const entry = logs[logKey];
  const sessions = Array.isArray(entry?.sessions) ? entry.sessions : [];
  const today = getTodayIsoDate();
  const todaySession = sessions.find((s) => s.date === today) || null;
  const previousSessions = sessions.filter((s) => s.date !== today);
  const previousSession =
    previousSessions.length > 0 ? previousSessions[previousSessions.length - 1] : null;
  return { todaySession, previousSession };
}

// Seçilen antrenman günündeki bugünkü set tamamlanma istatistiklerini hesaplar
export function getDayProgressStats(day, selectedVariants = {}) {
  let totalCount = 0;
  let doneCount = 0;
  for (const ex of day?.exercises || []) {
    const variants = getExerciseVariants(ex, "exercise");
    const vIdx = Number(selectedVariants?.[ex.id] || 0);
    const logKey = getExerciseLogKey(ex.id, vIdx, variants);
    const { todaySession } = getExerciseSetHistory(logKey);
    for (const step of ex.pyramidSets || []) {
      totalCount += 1;
      if (todaySession?.sets?.[String(step.set)]?.done) {
        doneCount += 1;
      }
    }
  }
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
  return { doneCount, totalCount, pct };
}

// İsteğe bağlı sayısal ölçüm alanlarını (yağ oranı, çevre ölçüleri) güvenli biçimde ayrıştırır
function parseOptionalMetric(value, min, max) {
  if (value === null || value === undefined || String(value).trim() === "") {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  const clamped = Math.max(min, Math.min(max, num));
  return Number(clamped.toFixed(1));
}

// Ölçüm kaydını geriye uyumlu standart şemaya normalleştirir
function normalizeBodyLogEntry(item, usedIds = null) {
  if (!item || typeof item !== "object") return null;
  const date = String(item.date || "").trim();
  const weightRaw = Number(item.weightKg);
  const waistRaw = Number(item.waistCm);

  if (
    !date ||
    !Number.isFinite(weightRaw) ||
    weightRaw <= 0 ||
    !Number.isFinite(waistRaw) ||
    waistRaw <= 0
  ) {
    return null;
  }

  const weightKg = Number(Math.max(30, Math.min(250, weightRaw)).toFixed(1));
  const waistCm = Number(Math.max(45, Math.min(200, waistRaw)).toFixed(1));

  const rawId = typeof item.id === "string" ? item.id.trim() : "";
  let id = rawId || `log-${date}`;
  if (usedIds) {
    let suffix = 2;
    const baseId = id;
    while (usedIds.has(id)) {
      id = `${baseId}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);
  }

  return {
    id,
    date,
    weightKg,
    waistCm,
    bodyFatPct: parseOptionalMetric(item.bodyFatPct, 3, 60),
    chestCm: parseOptionalMetric(item.chestCm, 50, 200),
    armCm: parseOptionalMetric(item.armCm, 15, 75),
    hipCm: parseOptionalMetric(item.hipCm, 60, 200),
    thighCm: parseOptionalMetric(item.thighCm, 30, 120),
    note: typeof item.note === "string" ? item.note.trim().slice(0, 240) : "",
  };
}

// Ölçüm kayıtlarını tarihe göre artan sıralar
function sortBodyLogsAsc(logs) {
  return [...logs].sort((a, b) => {
    const byDate = String(a.date).localeCompare(String(b.date));
    return byDate !== 0 ? byDate : String(a.id).localeCompare(String(b.id));
  });
}

// Vücut ölçüm kayıtlarını okur, eski kayıtlara kararlı id atar ve tarihe göre artan sıralar
export function loadBodyLogs() {
  try {
    const raw = window.localStorage.getItem(BODY_LOGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const usedIds = new Set();
    const normalized = parsed.map((item) => normalizeBodyLogEntry(item, usedIds)).filter(Boolean);
    return sortBodyLogsAsc(normalized);
  } catch {
    return [];
  }
}

// Vücut ölçüm kayıtlarını localStorage'a kaydeder
export function saveBodyLogs(logs) {
  try {
    const usedIds = new Set();
    const clean = Array.isArray(logs)
      ? sortBodyLogsAsc(logs.map((item) => normalizeBodyLogEntry(item, usedIds)).filter(Boolean))
      : [];
    window.localStorage.setItem(BODY_LOGS_STORAGE_KEY, JSON.stringify(clean));
    return true;
  } catch {
    // Depolama erişilemiyorsa sessizce atla
    return false;
  }
}

// En son tarihli ölçüm kaydını saklanan profile (ve otomatik BMR'a) senkronlar
function syncProfileFromLatestLog(logs) {
  if (!Array.isArray(logs) || logs.length === 0) return null;
  const latest = logs[logs.length - 1];
  const current = loadStoredProfile();
  const nextProfile = {
    ...current,
    isCustom: true,
    weightKg: latest.weightKg,
    waistCm: latest.waistCm,
    ...(latest.bodyFatPct !== null ? { bodyFatPct: latest.bodyFatPct } : {}),
  };

  if (!nextProfile.useCustomBmr) {
    nextProfile.bmrKcal = calculateMifflinBmr({
      sex: nextProfile.sex,
      weightKg: nextProfile.weightKg,
      heightCm: nextProfile.heightCm,
      age: nextProfile.age,
    });
  }

  saveStoredProfile(nextProfile);
  return nextProfile;
}

// Yeni ölçüm ekler veya mevcut kaydı (id veya tarih eşleşmesine göre) günceller ve profili en son ölçüme senkronlar
export function upsertBodyLog(entry) {
  const normalized = normalizeBodyLogEntry({
    ...entry,
    date: String(entry?.date || getTodayIsoDate()).trim(),
  });
  if (!normalized) {
    return { ok: false, entry: null, logs: loadBodyLogs(), isUpdate: false };
  }

  const logs = loadBodyLogs();
  const explicitId = typeof entry?.id === "string" ? entry.id.trim() : "";
  let targetIdx = explicitId ? logs.findIndex((item) => item.id === explicitId) : -1;
  let isUpdate = false;

  if (targetIdx >= 0) {
    normalized.id = explicitId;
    logs[targetIdx] = normalized;
    isUpdate = true;
  } else {
    targetIdx = logs.findIndex((item) => item.date === normalized.date);
    if (targetIdx >= 0) {
      normalized.id = logs[targetIdx].id;
      logs[targetIdx] = normalized;
      isUpdate = true;
    } else {
      const usedIds = new Set(logs.map((item) => item.id));
      let nextId = explicitId || `log-${normalized.date}`;
      let suffix = 2;
      const baseId = nextId;
      while (usedIds.has(nextId)) {
        nextId = `${baseId}-${suffix}`;
        suffix += 1;
      }
      normalized.id = nextId;
      logs.push(normalized);
    }
  }

  const sorted = sortBodyLogsAsc(logs);
  const saved = saveBodyLogs(sorted);
  const syncedProfile = syncProfileFromLatestLog(sorted);

  return {
    ok: saved,
    entry: normalized,
    logs: sorted,
    isUpdate,
    profile: syncedProfile,
  };
}

// ID veya tarihe göre ölçüm kaydını siler; kalan en güncel ölçüm varsa profili yeniden senkronlar
export function deleteBodyLog(idOrDate) {
  const key = String(idOrDate || "").trim();
  const logs = loadBodyLogs();
  if (!key) {
    return { ok: false, removed: false, logs, profile: null };
  }

  const hasIdMatch = logs.some((item) => item.id === key);
  const nextLogs = hasIdMatch
    ? logs.filter((item) => item.id !== key)
    : logs.filter((item) => item.date !== key);

  const removed = nextLogs.length !== logs.length;
  const saved = saveBodyLogs(nextLogs);
  const syncedProfile = nextLogs.length > 0 ? syncProfileFromLatestLog(nextLogs) : null;

  return {
    ok: saved,
    removed,
    logs: nextLogs,
    profile: syncedProfile,
  };
}

// Kayıtlı profili localStorage'dan okur
export function loadStoredProfile() {
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? { ...DEFAULT_PROFILE, ...parsed, isCustom: true }
      : DEFAULT_PROFILE;
  } catch {
    return DEFAULT_PROFILE;
  }
}

// Kullanıcı profilini yalnızca localStorage'a güvenli biçimde kaydeder
export function saveStoredProfile(profile) {
  try {
    window.localStorage.setItem(
      PROFILE_STORAGE_KEY,
      JSON.stringify({ ...profile, isCustom: true })
    );
    return true;
  } catch {
    return false;
  }
}

// Temel profil alanlarını günceller; özel BMR kapalıysa Mifflin-St Jeor ile BMR'ı otomatik hesaplar
export function saveBaseProfile(patch = {}) {
  const current = loadStoredProfile();
  const safePatch = patch && typeof patch === "object" ? patch : {};

  const sex =
    safePatch.sex !== undefined
      ? safePatch.sex === "female"
        ? "female"
        : "male"
      : current.sex === "female"
        ? "female"
        : "male";

  const pickNum = (val, fallback, min, max, decimals = 0) => {
    if (val === undefined || val === null || String(val).trim() === "") return fallback;
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    const clamped = Math.max(min, Math.min(max, num));
    return decimals > 0 ? Number(clamped.toFixed(decimals)) : Math.round(clamped);
  };

  const age = pickNum(safePatch.age, current.age, 16, 85, 0);
  const heightCm = pickNum(safePatch.heightCm, current.heightCm, 140, 220, 0);
  const weightKg = pickNum(safePatch.weightKg, current.weightKg, 40, 200, 1);
  const waistCm = pickNum(safePatch.waistCm, current.waistCm, 55, 160, 1);
  const bodyFatPct = pickNum(safePatch.bodyFatPct, current.bodyFatPct, 5, 55, 1);
  const activityMultiplier = pickNum(
    safePatch.activityMultiplier,
    current.activityMultiplier,
    1.2,
    2.0,
    2
  );
  const targetBodyFatPct = pickNum(safePatch.targetBodyFatPct, current.targetBodyFatPct, 8, 30, 1);

  let muscleMassKg = current.muscleMassKg ?? null;
  if (Object.prototype.hasOwnProperty.call(safePatch, "muscleMassKg")) {
    muscleMassKg = parseOptionalMetric(safePatch.muscleMassKg, 20, 120);
  }

  const useCustomBmr =
    safePatch.useCustomBmr !== undefined
      ? Boolean(safePatch.useCustomBmr)
      : Boolean(current.useCustomBmr);

  const autoBmr = calculateMifflinBmr({ sex, weightKg, heightCm, age });
  const bmrKcal = useCustomBmr
    ? pickNum(safePatch.bmrKcal, current.bmrKcal || autoBmr, 950, 3500, 0)
    : autoBmr;

  const nextProfile = {
    ...current,
    isCustom: true,
    sex,
    age,
    heightCm,
    weightKg,
    waistCm,
    bodyFatPct,
    activityMultiplier,
    targetBodyFatPct,
    muscleMassKg,
    useCustomBmr,
    bmrKcal,
  };

  const saved = saveStoredProfile(nextProfile);
  return {
    ok: saved,
    profile: nextProfile,
    targets: calculateProfileTargets(nextProfile),
  };
}

// Kişisel profil verisini sıfırlar
export function clearStoredProfile() {
  try {
    window.localStorage.removeItem(PROFILE_STORAGE_KEY);
  } catch {
    // localStorage kullanılamıyorsa sessizce atla
  }
}

// Aktif profil hedeflerini hesaplayıp döndürür
export function getActiveProfileTargets() {
  return calculateProfileTargets(loadStoredProfile());
}

// Profil formunu mevcut veya örnek değerlerle doldurur (geriye uyumlu yardımcı)
export function syncProfileForm(profileTargets) {
  if (!elements.profileForm) return;
  const fieldNames = [
    "sex",
    "age",
    "heightCm",
    "weightKg",
    "bodyFatPct",
    "bmrKcal",
    "waistCm",
    "activityMultiplier",
    "targetBodyFatPct",
  ];
  fieldNames.forEach((name) => {
    const input = elements.profileForm.elements.namedItem(name);
    if (input) {
      input.value = String(profileTargets[name]);
    }
  });
  const muscleInput = elements.profileForm.elements.namedItem("muscleMassKg");
  if (muscleInput) {
    muscleInput.value = profileTargets.hasCustomMuscle ? String(profileTargets.muscleMassKg) : "";
  }
}

// Core veya bitiriş kardiyosu öğesini ID ile döndürür
export function getCoreOrCardioItem(itemId) {
  return CORE_LIBRARY[itemId] || (CARDIO_FINISHER.id === itemId ? CARDIO_FINISHER : null);
}

// Arama sorgusuyla eşleşen ilk varyant indeksini bulur
export function findMatchingVariantIndex(item, kind, normalizedQuery) {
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
      .toLowerCase();

    if (searchable.includes(normalizedQuery)) {
      return variant.index;
    }
  }
  return -1;
}

// ID üzerinden egzersiz kaydını tüm program modları arasında bulur
export function findExerciseById(exerciseId) {
  const modePriority = [
    state.programMode,
    ...PROGRAM_MODES.map((m) => m.id).filter((id) => id !== state.programMode),
  ];
  for (const modeId of modePriority) {
    for (const day of getProgramDays(modeId)) {
      const found = day.exercises.find((ex) => ex.id === exerciseId);
      if (found) return found;
    }
  }
  return null;
}

// Tüm kullanıcı verilerini (profil, set günlükleri, vücut kayıtları, tercihler) JSON yedeği olarak döndürür
export function exportAllUserData() {
  let storedProfile = null;
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) storedProfile = JSON.parse(raw);
  } catch {
    storedProfile = null;
  }
  return {
    app: "kravitz-lean-fit",
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    profile: storedProfile,
    workoutLogs: loadWorkoutLogs(),
    bodyLogs: loadBodyLogs(),
    prefs: loadPrefs(),
  };
}

// JSON yedeğini şema ve tip kontrolünden geçirerek localStorage'a geri yükler
export function importUserData(payload) {
  if (!payload || typeof payload !== "object" || payload.schemaVersion !== 1) {
    return { ok: false, message: "Geçersiz veya uyumsuz yedek dosyası biçimi." };
  }
  if (payload.app && payload.app !== "kravitz-lean-fit") {
    return { ok: false, message: "Bu dosya Kravitz Lean & Fit yedeği değil." };
  }

  try {
    if (payload.profile && typeof payload.profile === "object" && !Array.isArray(payload.profile)) {
      saveStoredProfile(payload.profile);
    } else if (payload.profile === null) {
      clearStoredProfile();
    }

    if (
      payload.workoutLogs &&
      typeof payload.workoutLogs === "object" &&
      !Array.isArray(payload.workoutLogs)
    ) {
      window.localStorage.setItem(WORKOUT_LOGS_STORAGE_KEY, JSON.stringify(payload.workoutLogs));
    }

    if (Array.isArray(payload.bodyLogs)) {
      const usedIds = new Set();
      const cleanLogs = sortBodyLogsAsc(
        payload.bodyLogs.map((item) => normalizeBodyLogEntry(item, usedIds)).filter(Boolean)
      );
      saveBodyLogs(cleanLogs);
    }

    if (payload.prefs && typeof payload.prefs === "object" && !Array.isArray(payload.prefs)) {
      savePrefs(payload.prefs);
    }
    return { ok: true, message: "Yedek başarıyla yüklendi ve tüm görünümler güncellendi." };
  } catch {
    return { ok: false, message: "Tarayıcı depolamasına yazılırken bir hata oluştu." };
  }
}
