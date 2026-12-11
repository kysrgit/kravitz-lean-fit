/**
 * Dosya: src/render/measurements.js
 * Açıklama: "Ölçülerim" ana sekmesini render eder; güncel durum özet kartları, yeni ölçüm ekleme
 * ve geçmiş ölçüm düzenleme/silme akışı, bel-kilo SVG trend grafiği, sade 5 alanlı temel profil
 * formu (otomatik Mifflin-St Jeor BMR) ve JSON veri yedeği araçlarını yönetir.
 */

import { calculateProfileTargets } from "../../data.js";
import { calculateMifflinBmr } from "../nutrition.js";
import {
  clearStoredProfile,
  deleteBodyLog,
  escapeHtml,
  exportAllUserData,
  getActiveProfileTargets,
  getTodayIsoDate,
  importUserData,
  loadBodyLogs,
  loadStoredProfile,
  saveBaseProfile,
  upsertBodyLog,
} from "../state.js";
import { lucideIcon } from "./icons.js";

// Aktivite çarpanı seçenekleri
const ACTIVITY_OPTIONS = [
  { value: 1.2, label: "Masa Başı · Az Hareketli (1.20)" },
  { value: 1.35, label: "Hafif Aktif · 1-2 Gün (1.35)" },
  { value: 1.45, label: "Orta Aktif · 3-4 Gün (1.45)" },
  { value: 1.55, label: "Aktif · 4-5 Gün (1.55)" },
  { value: 1.7, label: "Çok Aktif · 6+ Gün (1.70)" },
];

// Sekme içi geçici etkileşim durumu (düzenlenen kayıt ve işlem geri bildirimleri)
const uiState = {
  editingId: null,
  logStatus: "",
  logStatusTone: "ok",
  profileStatus: "",
  backupStatus: "",
};

// Sayıyı tek ondalıkla okunaklı biçimlendirir
function fmtOne(value) {
  return Number(value).toFixed(1);
}

// İlk ve son ölçüm arasındaki değişim rozetini üretir
function createDeltaBadgeHtml(delta, unit) {
  if (delta === null || !Number.isFinite(delta)) return "";
  const rounded = Number(delta.toFixed(1));
  if (rounded === 0) {
    return `<span class="meas-delta is-neutral tabular">0.0 ${escapeHtml(unit)}</span>`;
  }
  const isDown = rounded < 0;
  const sign = rounded > 0 ? "+" : "";
  const iconName = isDown ? "trending-down" : "trending-up";
  const toneClass = isDown ? "is-down" : "is-up";
  return `
    <span class="meas-delta ${toneClass} tabular">
      ${lucideIcon(iconName, { size: 13 })}
      <span>${sign}${rounded.toFixed(1)} ${escapeHtml(unit)}</span>
    </span>
  `;
}

// İlk → son ölçüm farklarını hesaplar
function computeLogDeltas(logs) {
  if (!Array.isArray(logs) || logs.length < 2) {
    return { weightDelta: null, waistDelta: null, bodyFatDelta: null };
  }
  const first = logs[0];
  const last = logs[logs.length - 1];

  const fatLogs = logs.filter((entry) => entry.bodyFatPct !== null);
  const bodyFatDelta =
    fatLogs.length >= 2 ? fatLogs[fatLogs.length - 1].bodyFatPct - fatLogs[0].bodyFatPct : null;

  return {
    weightDelta: last.weightKg - first.weightKg,
    waistDelta: last.waistCm - first.waistCm,
    bodyFatDelta,
  };
}

// Üstteki 4 sade durum özet kartını oluşturur
function createSummaryCardsHtml(profile, logs) {
  const { weightDelta, waistDelta, bodyFatDelta } = computeLogDeltas(logs);
  const latestLog = logs.length > 0 ? logs[logs.length - 1] : null;
  const syncLabel = latestLog ? `Son kayıt: ${latestLog.date}` : "Temel profile göre";

  return `
    <div class="meas-kpi-grid" aria-label="Güncel vücut ölçümü özeti">
      <article class="meas-kpi-card">
        <div class="meas-kpi-head">
          <span class="meas-kpi-label">Kilo</span>
          ${createDeltaBadgeHtml(weightDelta, "kg")}
        </div>
        <div class="meas-kpi-value display-type tabular">${fmtOne(profile.weightKg)} <span>kg</span></div>
        <div class="meas-kpi-sub">Hedef ~${fmtOne(profile.targetWeightKg)} kg</div>
      </article>

      <article class="meas-kpi-card is-primary">
        <div class="meas-kpi-head">
          <span class="meas-kpi-label">Bel Çevresi</span>
          ${createDeltaBadgeHtml(waistDelta, "cm")}
        </div>
        <div class="meas-kpi-value display-type tabular">${fmtOne(profile.waistCm)} <span>cm</span></div>
        <div class="meas-kpi-sub">Birincil ilerleme ölçütü</div>
      </article>

      <article class="meas-kpi-card">
        <div class="meas-kpi-head">
          <span class="meas-kpi-label">Yağ Oranı</span>
          ${createDeltaBadgeHtml(bodyFatDelta, "%")}
        </div>
        <div class="meas-kpi-value display-type tabular">%${fmtOne(profile.bodyFatPct)}</div>
        <div class="meas-kpi-sub">Hedef %${escapeHtml(profile.targetBodyFatPct)} · Yağsız ${fmtOne(profile.leanMassKg)} kg</div>
      </article>

      <article class="meas-kpi-card">
        <div class="meas-kpi-head">
          <span class="meas-kpi-label">Günlük Hedef</span>
          <span class="meas-kpi-tag">${lucideIcon("target", { size: 13 })}</span>
        </div>
        <div class="meas-kpi-value display-type tabular">${escapeHtml(profile.targetCalories)} <span>kcal</span></div>
        <div class="meas-kpi-sub">${escapeHtml(profile.proteinTargetG)} g protein · ${escapeHtml(syncLabel)}</div>
      </article>
    </div>
  `;
}

// Yeni ölçüm ekleme veya seçili kaydı düzenleme formunu oluşturur
function createMeasurementFormHtml(profile, editingLog) {
  const isEdit = Boolean(editingLog);
  const dateVal = isEdit ? editingLog.date : getTodayIsoDate();
  const weightVal = isEdit ? String(editingLog.weightKg) : "";
  const waistVal = isEdit ? String(editingLog.waistCm) : "";
  const bodyFatVal = isEdit && editingLog.bodyFatPct !== null ? String(editingLog.bodyFatPct) : "";
  const chestVal = isEdit && editingLog.chestCm !== null ? String(editingLog.chestCm) : "";
  const armVal = isEdit && editingLog.armCm !== null ? String(editingLog.armCm) : "";
  const hipVal = isEdit && editingLog.hipCm !== null ? String(editingLog.hipCm) : "";
  const thighVal = isEdit && editingLog.thighCm !== null ? String(editingLog.thighCm) : "";
  const noteVal = isEdit ? editingLog.note || "" : "";

  const hasOptionalData = Boolean(chestVal || armVal || hipVal || thighVal || noteVal);
  const statusHtml = uiState.logStatus
    ? `<p id="measurement-form-status" class="meas-status ${uiState.logStatusTone === "error" ? "is-error" : "is-ok"}" role="status" aria-live="polite">${escapeHtml(uiState.logStatus)}</p>`
    : `<p id="measurement-form-status" class="meas-status" role="status" aria-live="polite"></p>`;

  return `
    <section id="measurement-form-card" class="meas-card meas-form-card ${isEdit ? "is-editing" : ""}" aria-labelledby="measurement-form-heading">
      <div class="meas-card-head">
        <div>
          <h3 id="measurement-form-heading" class="meas-card-title">
            ${lucideIcon(isEdit ? "pencil" : "plus", { size: 18 })}
            <span>${isEdit ? "Ölçümü Düzenle" : "Yeni Ölçüm Ekle"}</span>
          </h3>
          <p class="meas-card-sub">
            ${
              isEdit
                ? `${escapeHtml(editingLog.date)} tarihli kaydı güncelliyorsun.`
                : "Ölçüm eklediğinde beslenme hedeflerin ve öğün gramajların otomatik uyarlanır."
            }
          </p>
        </div>
        ${isEdit ? `<span class="meas-edit-pill">Düzenleme Modu</span>` : ""}
      </div>

      <form id="measurement-form" class="meas-form" novalidate>
        <input type="hidden" name="id" value="${escapeHtml(isEdit ? editingLog.id : "")}" />

        <div class="meas-form-grid">
          <label class="meas-field">
            <span>Tarih</span>
            <input type="date" name="date" value="${escapeHtml(dateVal)}" required />
          </label>

          <label class="meas-field">
            <span>Kilo (kg)</span>
            <input
              type="number"
              name="weightKg"
              step="0.1"
              min="30"
              max="250"
              inputmode="decimal"
              value="${escapeHtml(weightVal)}"
              placeholder="Örn. ${fmtOne(profile.weightKg)}"
              required
            />
          </label>

          <label class="meas-field">
            <span>Bel (cm)</span>
            <input
              type="number"
              name="waistCm"
              step="0.1"
              min="45"
              max="200"
              inputmode="decimal"
              value="${escapeHtml(waistVal)}"
              placeholder="Örn. ${fmtOne(profile.waistCm)}"
              required
            />
          </label>

          <label class="meas-field">
            <span>Yağ Oranı (%) <em class="meas-opt">opsiyonel</em></span>
            <input
              type="number"
              name="bodyFatPct"
              step="0.1"
              min="3"
              max="60"
              inputmode="decimal"
              value="${escapeHtml(bodyFatVal)}"
              placeholder="Örn. ${fmtOne(profile.bodyFatPct)}"
            />
          </label>
        </div>

        <details class="meas-details" ${hasOptionalData ? "open" : ""}>
          <summary class="meas-details-summary">
            <span class="meas-details-label">
              ${lucideIcon("ruler", { size: 15 })}
              <span>Çevre Ölçüleri &amp; Not (İsteğe Bağlı)</span>
            </span>
            ${lucideIcon("chevron-down", { size: 15, className: "meas-chevron" })}
          </summary>

          <div class="meas-details-body">
            <div class="meas-form-grid meas-circum-grid">
              <label class="meas-field">
                <span>Göğüs (cm)</span>
                <input type="number" name="chestCm" step="0.1" min="50" max="200" inputmode="decimal" value="${escapeHtml(chestVal)}" placeholder="—" />
              </label>
              <label class="meas-field">
                <span>Kol (cm)</span>
                <input type="number" name="armCm" step="0.1" min="15" max="75" inputmode="decimal" value="${escapeHtml(armVal)}" placeholder="—" />
              </label>
              <label class="meas-field">
                <span>Kalça (cm)</span>
                <input type="number" name="hipCm" step="0.1" min="60" max="200" inputmode="decimal" value="${escapeHtml(hipVal)}" placeholder="—" />
              </label>
              <label class="meas-field">
                <span>Uyluk (cm)</span>
                <input type="number" name="thighCm" step="0.1" min="30" max="120" inputmode="decimal" value="${escapeHtml(thighVal)}" placeholder="—" />
              </label>
            </div>

            <label class="meas-field meas-note-field">
              <span>Kısa Not</span>
              <input
                type="text"
                name="note"
                maxlength="200"
                value="${escapeHtml(noteVal)}"
                placeholder="Örn. Sabah aç karnına mezura ölçümü"
              />
            </label>
          </div>
        </details>

        <div class="meas-form-actions">
          <button type="submit" class="meas-btn-primary">
            ${lucideIcon("check", { size: 16 })}
            <span>${isEdit ? "Değişiklikleri Kaydet" : "Ölçümü Kaydet"}</span>
          </button>
          ${
            isEdit
              ? `<button type="button" id="cancel-edit-log-btn" class="meas-btn-ghost">
                  ${lucideIcon("x", { size: 15 })}
                  <span>İptal</span>
                </button>`
              : ""
          }
        </div>
        ${statusHtml}
      </form>
    </section>
  `;
}

// Geçmiş ölçümler listesini (en yeniden eskiye) oluşturur
function createHistoryListHtml(logs, editingId) {
  const descLogs = [...logs].reverse();

  const bodyHtml =
    descLogs.length === 0
      ? `<div class="meas-empty">
          <p>Henüz kayıtlı ölçümün yok. Formdan ilk ölçümünü eklediğinde tüm geçmişin burada listelenir.</p>
        </div>`
      : `<ul class="meas-log-list">
          ${descLogs
            .map((entry) => {
              const isEditing = editingId === entry.id;
              const circumChips = [
                entry.chestCm !== null ? `Göğüs ${fmtOne(entry.chestCm)} cm` : null,
                entry.armCm !== null ? `Kol ${fmtOne(entry.armCm)} cm` : null,
                entry.hipCm !== null ? `Kalça ${fmtOne(entry.hipCm)} cm` : null,
                entry.thighCm !== null ? `Uyluk ${fmtOne(entry.thighCm)} cm` : null,
              ].filter(Boolean);

              return `
                <li class="meas-log-row ${isEditing ? "is-editing" : ""}" data-log-id="${escapeHtml(entry.id)}" data-log-date="${escapeHtml(entry.date)}">
                  <div class="meas-log-main">
                    <div class="meas-log-top">
                      <span class="meas-log-date tabular">${escapeHtml(entry.date)}</span>
                      <div class="meas-log-metrics tabular">
                        <span class="meas-metric-item">Kilo <strong>${fmtOne(entry.weightKg)} kg</strong></span>
                        <span class="meas-metric-sep" aria-hidden="true">·</span>
                        <span class="meas-metric-item is-waist">Bel <strong>${fmtOne(entry.waistCm)} cm</strong></span>
                        ${
                          entry.bodyFatPct !== null
                            ? `<span class="meas-metric-sep" aria-hidden="true">·</span>
                               <span class="meas-metric-item">Yağ <strong>%${fmtOne(entry.bodyFatPct)}</strong></span>`
                            : ""
                        }
                      </div>
                    </div>
                    ${
                      circumChips.length > 0
                        ? `<div class="meas-log-extras">
                            ${circumChips
                              .map(
                                (chip) =>
                                  `<span class="meas-extra-chip tabular">${escapeHtml(chip)}</span>`
                              )
                              .join("")}
                          </div>`
                        : ""
                    }
                    ${entry.note ? `<p class="meas-log-note">${escapeHtml(entry.note)}</p>` : ""}
                  </div>

                  <div class="meas-log-actions">
                    <button
                      type="button"
                      class="meas-row-btn"
                      data-edit-log="${escapeHtml(entry.id)}"
                      aria-label="${escapeHtml(entry.date)} tarihli ölçümü düzenle"
                    >
                      ${lucideIcon("pencil", { size: 14 })}
                      <span>Düzenle</span>
                    </button>
                    <button
                      type="button"
                      class="meas-row-btn is-danger"
                      data-delete-log="${escapeHtml(entry.id)}"
                      aria-label="${escapeHtml(entry.date)} tarihli ölçümü sil"
                    >
                      ${lucideIcon("trash-2", { size: 14 })}
                      <span>Sil</span>
                    </button>
                  </div>
                </li>
              `;
            })
            .join("")}
        </ul>`;

  return `
    <section class="meas-card meas-history-card" aria-labelledby="measurement-history-heading">
      <div class="meas-card-head">
        <div>
          <h3 id="measurement-history-heading" class="meas-card-title">
            ${lucideIcon("calendar", { size: 18 })}
            <span>Geçmiş Ölçümler</span>
          </h3>
          <p class="meas-card-sub">En son tarihli ölçümün beslenme hedeflerini otomatik belirler.</p>
        </div>
        <span class="meas-count-pill tabular">${logs.length} kayıt</span>
      </div>
      ${bodyHtml}
    </section>
  `;
}

// Bel ve kilo geçmişi için duyarlı SVG trend grafiğini oluşturur
function createTrendChartHtml(logs) {
  let chartInner = "";

  if (!logs || logs.length === 0) {
    chartInner = `
      <div class="meas-empty">
        <p>En az 2 ölçüm eklediğinde bel çevresi ve kilo eğrin burada görünür.</p>
      </div>
    `;
  } else if (logs.length === 1) {
    const single = logs[0];
    chartInner = `
      <div class="meas-empty">
        <p>İlk kayıt alındı (<strong>${escapeHtml(single.date)}</strong> · Bel ${fmtOne(single.waistCm)} cm · Kilo ${fmtOne(single.weightKg)} kg). Trend çizgisi için bir ölçüm daha ekle.</p>
      </div>
    `;
  } else {
    const width = 520;
    const height = 186;
    const padX = 32;
    const padTop = 24;
    const padBottom = 30;
    const plotW = width - padX * 2;
    const plotH = height - padTop - padBottom;

    const waists = logs.map((l) => Number(l.waistCm));
    const weights = logs.map((l) => Number(l.weightKg));
    const minWst = Math.min(...waists) - 1;
    const maxWst = Math.max(...waists) + 1;
    const minWgt = Math.min(...weights) - 1;
    const maxWgt = Math.max(...weights) + 1;

    const mapPoints = (vals, minVal, maxVal) => {
      const span = Math.max(0.5, maxVal - minVal);
      return vals.map((v, idx) => {
        const x = padX + (idx / Math.max(1, vals.length - 1)) * plotW;
        const y = padTop + plotH - ((v - minVal) / span) * plotH;
        return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), v, date: logs[idx].date };
      });
    };

    const waistPts = mapPoints(waists, minWst, maxWst);
    const weightPts = mapPoints(weights, minWgt, maxWgt);
    const toPolyline = (pts) => pts.map((p) => `${p.x},${p.y}`).join(" ");
    const baselineY = height - padBottom;
    const waistAreaPts = [
      `${waistPts[0].x},${baselineY}`,
      ...waistPts.map((p) => `${p.x},${p.y}`),
      `${waistPts[waistPts.length - 1].x},${baselineY}`,
    ].join(" ");
    const guideYs = [0.25, 0.5, 0.75].map((f) => Number((padTop + plotH * f).toFixed(1)));
    const firstLog = logs[0];
    const lastLog = logs[logs.length - 1];

    chartInner = `
      <div class="svg-trend-legend">
        <span class="legend-waist">● Bel: ${fmtOne(firstLog.waistCm)} → ${fmtOne(lastLog.waistCm)} cm</span>
        <span class="legend-weight">● Kilo: ${fmtOne(firstLog.weightKg)} → ${fmtOne(lastLog.weightKg)} kg</span>
      </div>
      <svg class="body-trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Bel çevresi ve kilo trend grafiği">
        <defs>
          <linearGradient id="meas-waist-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--volt)" stop-opacity="0.24" />
            <stop offset="100%" stop-color="var(--volt)" stop-opacity="0" />
          </linearGradient>
        </defs>
        ${guideYs
          .map(
            (gy) =>
              `<line x1="${padX}" y1="${gy}" x2="${width - padX}" y2="${gy}" stroke="var(--line-hairline)" stroke-width="1" stroke-dasharray="3 3" />`
          )
          .join("")}
        <line x1="${padX}" y1="${padTop}" x2="${padX}" y2="${baselineY}" stroke="var(--line-soft)" stroke-width="1" />
        <line x1="${padX}" y1="${baselineY}" x2="${width - padX}" y2="${baselineY}" stroke="var(--line-soft)" stroke-width="1" />
        <polygon points="${escapeHtml(waistAreaPts)}" fill="url(#meas-waist-grad)" />
        <polyline fill="none" stroke="var(--volt)" stroke-width="2.5" points="${escapeHtml(toPolyline(waistPts))}" />
        <polyline fill="none" stroke="var(--set-core)" stroke-width="2.2" stroke-dasharray="5 3" points="${escapeHtml(toPolyline(weightPts))}" />
        ${waistPts
          .map(
            (p) =>
              `<circle cx="${p.x}" cy="${p.y}" r="4" fill="var(--volt)"><title>${escapeHtml(p.date)} · Bel ${fmtOne(p.v)} cm</title></circle>`
          )
          .join("")}
        ${weightPts
          .map(
            (p) =>
              `<circle cx="${p.x}" cy="${p.y}" r="3.5" fill="var(--set-core)"><title>${escapeHtml(p.date)} · Kilo ${fmtOne(p.v)} kg</title></circle>`
          )
          .join("")}
        <text x="${padX}" y="${height - 8}" fill="var(--text-2)" font-size="12">${escapeHtml(firstLog.date)}</text>
        <text x="${width - padX}" y="${height - 8}" text-anchor="end" fill="var(--text-2)" font-size="12">${escapeHtml(lastLog.date)}</text>
      </svg>
    `;
  }

  return `
    <section class="meas-card meas-chart-card" aria-labelledby="measurement-chart-heading">
      <div class="meas-card-head">
        <div>
          <h3 id="measurement-chart-heading" class="meas-card-title">
            ${lucideIcon("trending-down", { size: 18 })}
            <span>Bel &amp; Kilo Trendi</span>
          </h3>
          <p class="meas-card-sub">Haftalık istikrarlı bel düşüşü yağ kaybının en net göstergesidir.</p>
        </div>
      </div>
      <div class="meas-chart-wrap">${chartInner}</div>
    </section>
  `;
}

// Canlı BMR ve kalori önizleme metnini üretir
function formatLiveBmrSummary({
  sex,
  age,
  heightCm,
  weightKg,
  activityMultiplier,
  useCustomBmr,
  customBmrKcal,
}) {
  const autoBmr = calculateMifflinBmr({ sex, weightKg, heightCm, age });
  const activeBmr =
    useCustomBmr && Number.isFinite(Number(customBmrKcal)) && Number(customBmrKcal) >= 950
      ? Math.round(Number(customBmrKcal))
      : autoBmr;
  const previewTargets = calculateProfileTargets({
    sex,
    age,
    heightCm,
    weightKg,
    bmrKcal: activeBmr,
    activityMultiplier,
  });

  if (useCustomBmr) {
    return `Özel BMR aktif: <strong>${previewTargets.bmrKcal} kcal</strong> · Tahmini TDEE: <strong>${previewTargets.estimatedTdeeKcal} kcal</strong> · Hedef: <strong>${previewTargets.targetCalories} kcal/gün</strong>`;
  }
  return `Otomatik BMR (Mifflin-St Jeor): <strong>${previewTargets.bmrKcal} kcal</strong> · Tahmini TDEE: <strong>${previewTargets.estimatedTdeeKcal} kcal</strong> · Hedef: <strong>${previewTargets.targetCalories} kcal/gün</strong>`;
}

// 5 temel alanlı Profil & Hedeflerim kartını oluşturur
function createBaseProfileHtml(profile, storedProfile) {
  const useCustomBmr = Boolean(storedProfile.useCustomBmr);
  const autoBmr = calculateMifflinBmr({
    sex: profile.sex,
    weightKg: profile.weightKg,
    heightCm: profile.heightCm,
    age: profile.age,
  });

  const activityVal = Number(profile.activityMultiplier);
  const hasExactActivity = ACTIVITY_OPTIONS.some(
    (opt) => Math.abs(opt.value - activityVal) < 0.005
  );
  const activityChoices = hasExactActivity
    ? ACTIVITY_OPTIONS
    : [
        ...ACTIVITY_OPTIONS,
        { value: activityVal, label: `Özel Aktivite (${activityVal.toFixed(2)})` },
      ].sort((a, b) => a.value - b.value);

  const livePreviewHtml = formatLiveBmrSummary({
    sex: profile.sex,
    age: profile.age,
    heightCm: profile.heightCm,
    weightKg: profile.weightKg,
    activityMultiplier: profile.activityMultiplier,
    useCustomBmr,
    customBmrKcal: profile.bmrKcal,
  });

  return `
    <section class="meas-card meas-profile-card" aria-labelledby="base-profile-heading">
      <div class="meas-card-head">
        <div>
          <h3 id="base-profile-heading" class="meas-card-title">
            ${lucideIcon("user", { size: 18 })}
            <span>Temel Profil &amp; Hedeflerim</span>
          </h3>
          <p class="meas-card-sub">
            BMR ve günlük kalori hedefin bu bilgiler ile son ölçümünden otomatik hesaplanır.
          </p>
        </div>
        <span class="meas-source-pill">
          ${profile.isCustom ? "Kayıtlı Profilin" : "Örnek Profil"}
        </span>
      </div>

      <form id="base-profile-form" class="meas-form" novalidate>
        <div class="meas-profile-grid">
          <label class="meas-field">
            <span>Cinsiyet</span>
            <select name="sex">
              <option value="male" ${profile.sex === "male" ? "selected" : ""}>Erkek</option>
              <option value="female" ${profile.sex === "female" ? "selected" : ""}>Kadın</option>
            </select>
          </label>

          <label class="meas-field">
            <span>Yaş</span>
            <input type="number" name="age" min="16" max="85" step="1" inputmode="numeric" value="${escapeHtml(profile.age)}" required />
          </label>

          <label class="meas-field">
            <span>Boy (cm)</span>
            <input type="number" name="heightCm" min="140" max="220" step="1" inputmode="numeric" value="${escapeHtml(profile.heightCm)}" required />
          </label>

          <label class="meas-field meas-field-wide">
            <span>Aktivite Düzeyi</span>
            <select name="activityMultiplier">
              ${activityChoices
                .map(
                  (opt) =>
                    `<option value="${opt.value}" ${Math.abs(opt.value - activityVal) < 0.005 ? "selected" : ""}>${escapeHtml(opt.label)}</option>`
                )
                .join("")}
            </select>
          </label>

          <label class="meas-field">
            <span>Hedef Yağ (%)</span>
            <input type="number" name="targetBodyFatPct" min="8" max="30" step="0.5" inputmode="decimal" value="${escapeHtml(profile.targetBodyFatPct)}" required />
          </label>
        </div>

        <div class="meas-bmr-strip" aria-live="polite">
          ${lucideIcon("activity", { size: 16 })}
          <span id="live-bmr-preview">${livePreviewHtml}</span>
        </div>

        <details class="meas-details" id="advanced-profile-details" ${useCustomBmr ? "open" : ""}>
          <summary class="meas-details-summary">
            <span class="meas-details-label">
              ${lucideIcon("sliders-horizontal", { size: 15 })}
              <span>Gelişmiş (Özel BMR &amp; Kas Kütlesi)</span>
            </span>
            ${lucideIcon("chevron-down", { size: 15, className: "meas-chevron" })}
          </summary>

          <div class="meas-details-body">
            <label class="meas-toggle-row">
              <input type="checkbox" name="useCustomBmr" ${useCustomBmr ? "checked" : ""} />
              <span>BMR'ı kendim girmek istiyorum</span>
            </label>

            <div class="meas-form-grid meas-adv-grid">
              <label class="meas-field">
                <span>Özel BMR (kcal)</span>
                <input
                  type="number"
                  name="bmrKcal"
                  min="950"
                  max="3500"
                  step="10"
                  inputmode="numeric"
                  value="${escapeHtml(useCustomBmr ? profile.bmrKcal : autoBmr)}"
                  ${useCustomBmr ? "" : "disabled"}
                />
              </label>

              <label class="meas-field">
                <span>Kas Kütlesi (kg) <em class="meas-opt">opsiyonel</em></span>
                <input
                  type="number"
                  name="muscleMassKg"
                  min="20"
                  max="120"
                  step="0.1"
                  inputmode="decimal"
                  value="${escapeHtml(profile.hasCustomMuscle ? profile.muscleMassKg : "")}"
                  placeholder="BIA ölçümü varsa"
                />
              </label>
            </div>
          </div>
        </details>

        <div class="meas-form-actions">
          <button type="submit" class="meas-btn-primary">
            ${lucideIcon("check", { size: 16 })}
            <span>Profili Kaydet</span>
          </button>
          <button type="button" id="reset-profile-btn" class="meas-btn-ghost">
            Örnek Veriye Dön
          </button>
        </div>

        <p id="profile-save-status" class="meas-status ${uiState.profileStatus ? "is-ok" : ""}" role="status" aria-live="polite">
          ${escapeHtml(uiState.profileStatus)}
        </p>
      </form>

      <p class="meas-standard-note">
        ${lucideIcon("ruler", { size: 15 })}
        <span><strong>Ölçüm Standardı:</strong> ${escapeHtml(profile.biaMeasurementNote)}</span>
      </p>
    </section>
  `;
}

// JSON veri yedekleme ve geri yükleme alt şeridini oluşturur
function createBackupStripHtml() {
  return `
    <section class="meas-backup-strip" aria-labelledby="backup-strip-heading">
      <div class="meas-backup-copy">
        <h3 id="backup-strip-heading" class="meas-backup-title">Veri Yedeği (JSON)</h3>
        <p class="meas-backup-sub">Tüm ölçümlerin, profilin ve set kayıtların yalnızca bu cihazda saklanır.</p>
      </div>

      <div class="meas-backup-actions">
        <button type="button" id="export-backup-btn" class="meas-btn-ghost">
          ${lucideIcon("download", { size: 15 })}
          <span>JSON İndir</span>
        </button>
        <label class="meas-btn-ghost meas-file-label">
          ${lucideIcon("upload", { size: 15 })}
          <span>JSON Yükle</span>
          <input type="file" id="import-backup-input" accept="application/json,.json" hidden />
        </label>
      </div>

      <p id="backup-status" class="meas-status meas-backup-status ${uiState.backupStatus ? "is-ok" : ""}" role="status" aria-live="polite">
        ${escapeHtml(uiState.backupStatus)}
      </p>
    </section>
  `;
}

// Ölçülerim sekmesini verilen kapsayıcıya render eder ve tüm form/liste olaylarını bağlar
export function renderMeasurementsTab(containerEl, { onDataChange } = {}) {
  if (!containerEl) return;

  const notifyChange = () => {
    if (typeof onDataChange === "function") {
      onDataChange();
    }
  };

  const rerender = () => {
    renderMeasurementsTab(containerEl, { onDataChange });
  };

  const logs = loadBodyLogs();
  const storedProfile = loadStoredProfile();
  const profile = getActiveProfileTargets();

  // Düzenlenen kayıt artık mevcut değilse düzenleme modundan çık
  const editingLog = uiState.editingId
    ? logs.find((item) => item.id === uiState.editingId) || null
    : null;
  if (uiState.editingId && !editingLog) {
    uiState.editingId = null;
  }

  containerEl.innerHTML = `
    <div class="meas-page">
      <header class="meas-header">
        <div>
          <h2 class="meas-page-title display-type">ÖLÇÜLERİM</h2>
          <p class="meas-page-sub">
            ${
              profile.isCustom
                ? "Kayıtlı ölçümlerin ve hedeflerin (bu cihazda saklanır)"
                : "Örnek değerler gösteriliyor — ilk ölçümünü ekleyerek kişiselleştir"
            }
          </p>
        </div>
        <button type="button" id="jump-new-measurement-btn" class="meas-btn-primary meas-header-cta">
          ${lucideIcon("plus", { size: 16 })}
          <span>Yeni Ölçüm</span>
        </button>
      </header>

      ${createSummaryCardsHtml(profile, logs)}

      <div class="meas-records-grid">
        ${createMeasurementFormHtml(profile, editingLog)}
        ${createHistoryListHtml(logs, uiState.editingId)}
        ${createTrendChartHtml(logs)}
      </div>

      ${createBaseProfileHtml(profile, storedProfile)}

      ${createBackupStripHtml()}
    </div>
  `;

  // Üstteki "+ Yeni Ölçüm" kısayolu: formu ekleme moduna alır ve kilo alanına odaklar
  const jumpBtn = containerEl.querySelector("#jump-new-measurement-btn");
  if (jumpBtn) {
    jumpBtn.addEventListener("click", () => {
      if (uiState.editingId !== null) {
        uiState.editingId = null;
        uiState.logStatus = "";
        rerender();
      }
      const card = containerEl.querySelector("#measurement-form-card");
      const weightInput = containerEl.querySelector('#measurement-form input[name="weightKg"]');
      card?.scrollIntoView({ behavior: "smooth", block: "start" });
      weightInput?.focus({ preventScroll: true });
    });
  }

  // Ölçüm ekleme / güncelleme formu
  const measForm = containerEl.querySelector("#measurement-form");
  if (measForm) {
    measForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const fd = new FormData(measForm);
      const id = String(fd.get("id") || "").trim();
      const date = String(fd.get("date") || "").trim();
      const weightKg = Number(fd.get("weightKg"));
      const waistCm = Number(fd.get("waistCm"));

      if (
        !date ||
        !Number.isFinite(weightKg) ||
        weightKg <= 0 ||
        !Number.isFinite(waistCm) ||
        waistCm <= 0
      ) {
        uiState.logStatus = "Lütfen geçerli tarih, kilo (kg) ve bel (cm) değeri gir.";
        uiState.logStatusTone = "error";
        const statusEl = containerEl.querySelector("#measurement-form-status");
        if (statusEl) {
          statusEl.textContent = uiState.logStatus;
          statusEl.className = "meas-status is-error";
        }
        return;
      }

      const result = upsertBodyLog({
        id: id || undefined,
        date,
        weightKg,
        waistCm,
        bodyFatPct: fd.get("bodyFatPct"),
        chestCm: fd.get("chestCm"),
        armCm: fd.get("armCm"),
        hipCm: fd.get("hipCm"),
        thighCm: fd.get("thighCm"),
        note: String(fd.get("note") || ""),
      });

      if (!result.ok) {
        uiState.logStatus = "Ölçüm kaydedilirken bir sorun oluştu.";
        uiState.logStatusTone = "error";
        rerender();
        return;
      }

      uiState.editingId = null;
      uiState.logStatusTone = "ok";
      uiState.logStatus = result.isUpdate
        ? "Ölçüm güncellendi — profil ve beslenme hedeflerin yeni veriye uyarlandı."
        : "Ölçüm kaydedildi — profil ve beslenme hedeflerin otomatik güncellendi.";
      uiState.profileStatus = "";
      uiState.backupStatus = "";

      rerender();
      notifyChange();
    });
  }

  // Düzenleme iptal butonu
  const cancelEditBtn = containerEl.querySelector("#cancel-edit-log-btn");
  if (cancelEditBtn) {
    cancelEditBtn.addEventListener("click", () => {
      uiState.editingId = null;
      uiState.logStatus = "";
      rerender();
    });
  }

  // Geçmiş kayıtları düzenleme butonları
  containerEl.querySelectorAll("[data-edit-log]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.editLog;
      if (!targetId) return;
      uiState.editingId = targetId;
      uiState.logStatus = "";
      rerender();
      const card = containerEl.querySelector("#measurement-form-card");
      const weightInput = containerEl.querySelector('#measurement-form input[name="weightKg"]');
      card?.scrollIntoView({ behavior: "smooth", block: "start" });
      weightInput?.focus({ preventScroll: true });
    });
  });

  // Geçmiş kayıtları silme butonları
  containerEl.querySelectorAll("[data-delete-log]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.deleteLog;
      if (!targetId) return;
      const result = deleteBodyLog(targetId);
      if (uiState.editingId === targetId) {
        uiState.editingId = null;
      }
      uiState.logStatusTone = "ok";
      uiState.logStatus =
        result.logs.length > 0
          ? "Ölçüm silindi — hedeflerin kalan son ölçüme göre güncellendi."
          : "Ölçüm kaydı silindi.";
      uiState.profileStatus = "";
      uiState.backupStatus = "";

      rerender();
      notifyChange();
    });
  });

  // Temel profil formu ve canlı BMR önizlemesi
  const profileForm = containerEl.querySelector("#base-profile-form");
  if (profileForm) {
    const customBmrCheckbox = profileForm.elements.namedItem("useCustomBmr");
    const bmrInput = profileForm.elements.namedItem("bmrKcal");
    const previewEl = containerEl.querySelector("#live-bmr-preview");

    const syncLiveBmrPreview = () => {
      const fd = new FormData(profileForm);
      const sex = String(fd.get("sex") || profile.sex);
      const age = Number(fd.get("age")) || profile.age;
      const heightCm = Number(fd.get("heightCm")) || profile.heightCm;
      const activityMultiplier = Number(fd.get("activityMultiplier")) || profile.activityMultiplier;
      const useCustom = Boolean(customBmrCheckbox?.checked);
      const autoBmrVal = calculateMifflinBmr({
        sex,
        weightKg: profile.weightKg,
        heightCm,
        age,
      });

      if (bmrInput) {
        bmrInput.disabled = !useCustom;
        if (!useCustom) {
          bmrInput.value = String(autoBmrVal);
        }
      }

      if (previewEl) {
        previewEl.innerHTML = formatLiveBmrSummary({
          sex,
          age,
          heightCm,
          weightKg: profile.weightKg,
          activityMultiplier,
          useCustomBmr: useCustom,
          customBmrKcal: bmrInput ? Number(bmrInput.value) : autoBmrVal,
        });
      }
    };

    profileForm.addEventListener("input", syncLiveBmrPreview);
    profileForm.addEventListener("change", syncLiveBmrPreview);

    profileForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const fd = new FormData(profileForm);
      const useCustom = Boolean(customBmrCheckbox?.checked);
      const rawMuscle = String(fd.get("muscleMassKg") || "").trim();

      const res = saveBaseProfile({
        sex: String(fd.get("sex") || "male"),
        age: Number(fd.get("age")),
        heightCm: Number(fd.get("heightCm")),
        activityMultiplier: Number(fd.get("activityMultiplier")),
        targetBodyFatPct: Number(fd.get("targetBodyFatPct")),
        useCustomBmr: useCustom,
        bmrKcal: useCustom ? Number(bmrInput?.value) : undefined,
        muscleMassKg: rawMuscle !== "" ? Number(rawMuscle) : null,
      });

      uiState.profileStatus = res.ok
        ? "Temel profil kaydedildi — günlük kalori ve makro hedeflerin güncellendi."
        : "Hedefler geçici olarak güncellendi (tarayıcı depolaması kapalı).";
      uiState.logStatus = "";
      uiState.backupStatus = "";

      rerender();
      notifyChange();
    });
  }

  // Örnek veriye sıfırla butonu
  const resetBtn = containerEl.querySelector("#reset-profile-btn");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      clearStoredProfile();
      uiState.profileStatus = "Örnek profil değerlerine dönüldü.";
      uiState.logStatus = "";
      uiState.backupStatus = "";
      rerender();
      notifyChange();
    });
  }

  // JSON yedek indirme
  const exportBtn = containerEl.querySelector("#export-backup-btn");
  if (exportBtn) {
    exportBtn.addEventListener("click", () => {
      const payload = exportAllUserData();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `kravitz-lean-fit-yedek-${getTodayIsoDate()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      uiState.backupStatus = "JSON yedeği indirildi.";
      const statusEl = containerEl.querySelector("#backup-status");
      if (statusEl) {
        statusEl.textContent = uiState.backupStatus;
        statusEl.className = "meas-status meas-backup-status is-ok";
      }
    });
  }

  // JSON yedek geri yükleme
  const importInput = containerEl.querySelector("#import-backup-input");
  if (importInput) {
    importInput.addEventListener("change", async () => {
      const file = importInput.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const result = importUserData(parsed);
        uiState.editingId = null;
        uiState.backupStatus = result.message;
        uiState.logStatus = "";
        uiState.profileStatus = "";
        rerender();
        if (result.ok) {
          notifyChange();
        }
      } catch {
        uiState.backupStatus = "JSON dosyası okunamadı.";
        const statusEl = containerEl.querySelector("#backup-status");
        if (statusEl) {
          statusEl.textContent = uiState.backupStatus;
          statusEl.className = "meas-status meas-backup-status is-error";
        }
      } finally {
        importInput.value = "";
      }
    });
  }
}
