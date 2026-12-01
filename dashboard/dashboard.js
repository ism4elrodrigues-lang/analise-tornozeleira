import { parseCsvFile } from "../src/parsers/csvParser.js";
import { parsePdfFile } from "../src/parsers/pdfParser.js";
import { parseXlsxFile } from "../src/parsers/xlsxParser.js";
import { sortRecordsByDate } from "../src/parsers/normalize.js";
import { MapView } from "../src/map/mapView.js";
import { TimelineView } from "../src/timeline/timelineView.js";
import { PlaybackController } from "../src/playback/playbackController.js";
import { detectSpeedAnomalies } from "../src/anomalies/anomalyDetector.js";
import { detectZoneViolationEpisodes } from "../src/anomalies/zoneViolations.js";
import {
  detectSignalGaps,
  describeSignalGap,
  summarizeSignalGaps,
  DEFAULT_GAP_MIN,
  DEFAULT_FROZEN_MIN,
} from "../src/anomalies/signalGaps.js";
import { detectAllConnections } from "../src/anomalies/caseConnections.js";
import { exportVideo, DEFAULT_PHOTO_HOLD_MS } from "../src/report/videoExporter.js";
import { openVideoSettingsModal } from "../src/report/videoSettingsModal.js";
import { exportReportPdf, exportReportImage } from "../src/report/reportExporter.js";
import { lookupIp } from "../src/ipgeo/ipGeolocation.js";
import { formatDateTime, toDatetimeLocalValue, parseDatetimeLocal } from "../src/util/format.js";
import {
  buildRecordKey,
  buildViolationKey,
  buildGapKey,
  buildConnectionKey,
  buildPlaceKey,
  buildPoiKey,
  getAnnotation,
  hasAnnotation,
  setAnnotation,
  deleteAnnotation,
  listAnnotations,
  listAnnotationsForCase,
} from "../src/annotations/annotationStore.js";
import { openNoteModal } from "../src/annotations/noteModal.js";
import { detectFrequentPlaces } from "../src/patterns/frequentPlaces.js";
import {
  computeTransportSegments,
  summarizeTransportSegments,
  buildRecordModeIndex,
  TRANSPORT_MODES,
} from "../src/patterns/transportMode.js";
import { buildNarrative } from "../src/narrative/narrativeBuilder.js";

const CASE_COLORS = ["#1e3a5f", "#2e8b57", "#b8860b", "#6a5acd", "#c2185b", "#00838f", "#8d6e63", "#5d4037"];

const el = (id) => document.getElementById(id);

const fileInput = el("file-input");
const fileStatus = el("file-status");
const warningsBox = el("warnings");
const casesSection = el("cases-section");
const casesList = el("cases-list");
const caseHeader = el("case-header");
const caseName = el("case-name");
const caseSubtitle = el("case-subtitle");
const caseZone = el("case-zone");
const caseLegal = el("case-legal");
const mapModeAllRadio = el("map-mode-all");
const mapModeTrailRadio = el("map-mode-trail");
const trailCountInput = el("trail-count-input");
const colorByModeToggle = el("color-by-mode-toggle");
const modeLegend = el("mode-legend");
const transportModeList = el("transport-mode-list");
const filterStart = el("filter-start");
const filterEnd = el("filter-end");
const applyFilterBtn = el("apply-filter");
const clearFilterBtn = el("clear-filter");
const statsBox = el("stats");
const playBtn = el("play-btn");
const pauseBtn = el("pause-btn");
const scrubber = el("scrubber");
const playbackTimeLabel = el("playback-time");
const speedSelect = el("speed-select");
const exportVideoBtn = el("export-video-btn");
const videoSettingsBtn = el("video-settings-btn");
const videoProgress = el("video-progress");
const exportPdfBtn = el("export-pdf-btn");
const exportImageBtn = el("export-image-btn");
const connectionsSection = el("connections-section");
const connectionsList = el("connections-list");
const zoneViolationsBlock = el("zone-violations-block");
const zoneViolationsList = el("zone-violations-list");
const anomaliesList = el("anomalies-list");
const signalGapsList = el("signal-gaps-list");
const gapMinInput = el("gap-min-input");
const frozenMinInput = el("frozen-min-input");
const frequentPlacesList = el("frequent-places-list");
const recordsCount = el("records-count");
const recordsTbody = el("records-tbody");
const addPoiBtn = el("add-poi-btn");
const poiList = el("poi-list");
const generateNarrativeBtn = el("generate-narrative-btn");
const copyNarrativeBtn = el("copy-narrative-btn");
const narrativeText = el("narrative-text");
const annotationsListEl = el("annotations-list");

const mapView = new MapView("map");
const timelineView = new TimelineView(el("timeline"));
const playback = new PlaybackController();

let cases = [];
let activeCaseId = null;
let caseSeq = 0;
let colorSeq = 0;
let scrubbing = false;
let pois = [];
let poiSeq = 0;
let poiPlacementMode = false;
let lastConnections = [];
let hiddenPlaceKeys = new Set();
let mapDisplayMode = "trail"; // "all" | "trail" (padrão: rastro dos últimos N pontos)
let trailCount = 10;
let gapMin = DEFAULT_GAP_MIN;
let frozenMin = DEFAULT_FROZEN_MIN;
let colorByMode = false;
let photoHoldMs = DEFAULT_PHOTO_HOLD_MS;

function caseLabel(c) {
  return c.caseMeta?.name || c.fileName;
}

function getActiveCase() {
  return cases.find((c) => c.id === activeCaseId) || null;
}

function setControlsEnabled(enabled) {
  applyFilterBtn.disabled = !enabled;
  clearFilterBtn.disabled = !enabled;
  exportPdfBtn.disabled = !enabled;
  exportImageBtn.disabled = !enabled;
}

fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  if (!file) return;
  fileStatus.textContent = `Lendo "${file.name}"...`;
  warningsBox.hidden = true;
  try {
    const ext = file.name.split(".").pop().toLowerCase();
    let result;
    let caseMeta = null;
    if (ext === "csv" || file.type === "text/csv") {
      result = await parseCsvFile(file);
    } else if (ext === "xlsx" || file.type.includes("spreadsheetml")) {
      result = await parseXlsxFile(file);
      caseMeta = result.meta;
    } else if (ext === "pdf" || file.type === "application/pdf") {
      result = await parsePdfFile(file);
      caseMeta = result.meta || null;
    } else {
      throw new Error("Formato não reconhecido. Use um arquivo .csv, .xlsx ou .pdf.");
    }

    // Um arquivo pode trazer vários monitorados (ex.: relatório SAC24 de
    // consulta por área): cada um vira um caso, com sua cor.
    const parts =
      result.cases && result.cases.length > 0
        ? result.cases
        : [{ records: result.records, meta: caseMeta }];
    let firstNewId = null;
    let totalEvents = 0;
    for (const part of parts) {
      const newCase = {
        id: `case-${caseSeq++}`,
        fileName: file.name,
        color: CASE_COLORS[colorSeq++ % CASE_COLORS.length],
        records: part.records,
        caseMeta: part.meta || null,
        visible: true,
      };
      cases.push(newCase);
      firstNewId ||= newCase.id;
      totalEvents += newCase.records.length;
    }
    activeCaseId = firstNewId;

    const monitoredTxt = parts.length > 1 ? ` de ${parts.length} monitorados` : "";
    fileStatus.textContent = `${file.name} — ${totalEvents} eventos${monitoredTxt} carregados. (${cases.length} caso${
      cases.length > 1 ? "s" : ""
    } carregado${cases.length > 1 ? "s" : ""})`;

    if (result.warnings && result.warnings.length > 0) {
      warningsBox.hidden = false;
      warningsBox.textContent = result.warnings.join(" ");
    }

    setControlsEnabled(true);
    resetFilterToFullRange();
    renderCasesMenu();
    applyFilter();
    mapView.fitToVisible();
  } catch (err) {
    console.error(err);
    fileStatus.textContent = "";
    warningsBox.hidden = false;
    warningsBox.textContent = `Erro ao processar arquivo: ${err.message}`;
  } finally {
    fileInput.value = "";
  }
});

function resetFilterToFullRange() {
  const allTimes = cases.flatMap((c) => c.records.map((r) => r.createdAt).filter(Boolean).map((d) => d.getTime()));
  if (allTimes.length === 0) return;
  filterStart.value = toDatetimeLocalValue(new Date(Math.min(...allTimes)));
  filterEnd.value = toDatetimeLocalValue(new Date(Math.max(...allTimes)));
}

applyFilterBtn.addEventListener("click", applyFilter);
clearFilterBtn.addEventListener("click", () => {
  resetFilterToFullRange();
  applyFilter();
});

// --- Modo de exibição do mapa: tudo de uma vez ou só um rastro recente ---

mapModeAllRadio.addEventListener("change", () => {
  if (mapModeAllRadio.checked) {
    mapDisplayMode = "all";
    render();
  }
});
mapModeTrailRadio.addEventListener("change", () => {
  if (mapModeTrailRadio.checked) {
    mapDisplayMode = "trail";
    render();
  }
});
function readMinutes(input, fallback) {
  const n = parseInt(input.value, 10);
  const v = Number.isFinite(n) && n >= 1 ? n : fallback;
  input.value = String(v);
  return v;
}
gapMinInput.addEventListener("change", () => {
  gapMin = readMinutes(gapMinInput, DEFAULT_GAP_MIN);
  render();
});
frozenMinInput.addEventListener("change", () => {
  frozenMin = Math.max(2, readMinutes(frozenMinInput, DEFAULT_FROZEN_MIN));
  frozenMinInput.value = String(frozenMin);
  render();
});

trailCountInput.addEventListener("change", () => {
  const n = parseInt(trailCountInput.value, 10);
  trailCount = Number.isFinite(n) && n >= 2 ? n : 10;
  trailCountInput.value = String(trailCount);
  if (mapDisplayMode === "trail") render();
});

colorByModeToggle.addEventListener("change", () => {
  colorByMode = colorByModeToggle.checked;
  render();
});

function renderModeLegend() {
  if (!colorByMode) {
    modeLegend.hidden = true;
    return;
  }
  modeLegend.hidden = false;
  modeLegend.innerHTML = "";
  for (const mode of Object.values(TRANSPORT_MODES)) {
    const span = document.createElement("span");
    const swatch = document.createElement("span");
    swatch.className = "mode-swatch";
    swatch.style.background = mode.color;
    span.appendChild(swatch);
    span.appendChild(document.createTextNode(mode.label));
    modeLegend.appendChild(span);
  }
}

function applyFilter() {
  if (cases.length === 0) return;
  // O fim do intervalo é tratado como inclusive até o fim do minuto escolhido
  // (o <input type="datetime-local"> só tem granularidade de minuto).
  const startDate = parseDatetimeLocal(filterStart.value);
  const endDate = parseDatetimeLocal(filterEnd.value);
  const startMs = startDate ? startDate.getTime() : -Infinity;
  const endMs = endDate ? endDate.getTime() + 59_999 : Infinity;
  for (const c of cases) {
    c.filteredRecords = c.records.filter((r) => {
      if (!r.createdAt) return false;
      const t = r.createdAt.getTime();
      return t >= startMs && t <= endMs;
    });
  }
  render();
}

// --- Menu de casos ---

function renderCasesMenu() {
  casesSection.hidden = cases.length === 0;
  casesList.innerHTML = "";
  for (const c of cases) {
    const li = document.createElement("li");
    li.className = "case-row" + (c.id === activeCaseId ? " is-active" : "");

    const swatch = document.createElement("span");
    swatch.className = "case-swatch";
    swatch.style.background = c.color;

    const visToggle = document.createElement("input");
    visToggle.type = "checkbox";
    visToggle.checked = c.visible;
    visToggle.title = "Mostrar no mapa e na linha do tempo";
    visToggle.addEventListener("change", () => {
      c.visible = visToggle.checked;
      mapView.setCaseVisible(c.id, c.visible);
      mapView.fitToVisible();
      render();
    });

    const info = document.createElement("div");
    info.className = "case-row-info";
    const name = document.createElement("div");
    name.className = "case-row-name";
    name.textContent = caseLabel(c);
    const sub = document.createElement("div");
    sub.className = "case-row-sub";
    const count = c.filteredRecords ? c.filteredRecords.length : c.records.length;
    sub.textContent = `${count} eventos` + (c.caseMeta?.cpf ? ` · CPF ${c.caseMeta.cpf}` : "") + ` · ${c.fileName}`;
    info.appendChild(name);
    info.appendChild(sub);

    const actions = document.createElement("div");
    actions.className = "case-row-actions";

    const activeBtn = document.createElement("button");
    activeBtn.className = "case-active-btn";
    activeBtn.textContent = c.id === activeCaseId ? "Ativo" : "Tornar ativo";
    activeBtn.disabled = c.id === activeCaseId;
    activeBtn.title = "Define este caso como o usado no cabeçalho, reprodução e exportação";
    activeBtn.addEventListener("click", () => {
      activeCaseId = c.id;
      renderCasesMenu();
      render();
    });

    const removeBtn = document.createElement("button");
    removeBtn.className = "case-remove-btn";
    removeBtn.textContent = "Remover";
    removeBtn.addEventListener("click", () => {
      mapView.removeCase(c.id);
      cases = cases.filter((x) => x.id !== c.id);
      if (activeCaseId === c.id) activeCaseId = cases[0]?.id || null;
      if (cases.length === 0) {
        setControlsEnabled(false);
        fileStatus.textContent = "";
      }
      resetFilterToFullRange();
      renderCasesMenu();
      applyFilter();
      mapView.fitToVisible();
    });

    actions.appendChild(activeBtn);
    actions.appendChild(removeBtn);

    li.appendChild(swatch);
    li.appendChild(visToggle);
    li.appendChild(info);
    li.appendChild(actions);
    casesList.appendChild(li);
  }
}

function renderCaseHeader() {
  const active = getActiveCase();
  const meta = active?.caseMeta;
  if (!meta || (!meta.name && !meta.zone?.lat)) {
    caseHeader.hidden = true;
    return;
  }
  caseHeader.hidden = false;
  caseName.textContent = meta.name || "Monitorado não identificado";
  caseSubtitle.textContent = [
    meta.monitoredId ? `ID ${meta.monitoredId}` : null,
    meta.cpf ? `CPF ${meta.cpf}` : null,
    meta.equipment,
  ]
    .filter(Boolean)
    .join(" · ");

  const zone = meta.zone || {};
  caseZone.innerHTML = "";
  if (zone.address || (zone.label && zone.lat != null)) {
    const where =
      zone.address || `${zone.lat.toFixed(5)}, ${zone.lon.toFixed(5)} (coordenadas da consulta)`;
    caseZone.appendChild(labelLine(zone.label || "Zona de exclusão", where));
    caseZone.appendChild(
      labelLine(
        zone.label ? "Raio" : "Raio de restrição",
        zone.radiusM ? `${zone.radiusM.toFixed(0)} m${zone.type ? ` — ${zone.type}` : ""}` : "-"
      )
    );
  }

  const legal = meta.legal || {};
  caseLegal.innerHTML = "";
  if (legal.processNumber) caseLegal.appendChild(labelLine("Processo", legal.processNumber));
  if (meta.periodRaw) caseLegal.appendChild(labelLine("Período do relatório", meta.periodRaw));
  if (legal.issuedAt) caseLegal.appendChild(labelLine("Relatório emitido em", legal.issuedAt));
}

// --- Anotações (texto/foto) reutilizáveis em eventos, violações, encontros, locais e POIs ---

async function annotateTarget(key, ctx, onSaved, iconOpts) {
  const existing = getAnnotation(key);
  const result = await openNoteModal({
    title: `Anotação — ${ctx.targetLabel}`,
    initialText: existing?.text || "",
    initialPhoto: existing?.photoDataUrl || null,
    initialIcon: existing?.icon || iconOpts?.defaultIcon || null,
    showIconPicker: !!iconOpts?.showIconPicker,
    allowDelete: !!existing,
  });
  if (result === null) return;
  if (!result.text.trim() && !result.photoDataUrl) {
    deleteAnnotation(key);
  } else {
    setAnnotation(key, { ...ctx, text: result.text, photoDataUrl: result.photoDataUrl, icon: result.icon });
  }
  if (onSaved) onSaved();
  renderAnnotations();
}

function makeNoteButton(key, ctx, onSaved, iconOpts) {
  const btn = document.createElement("button");
  btn.className = "note-btn" + (hasAnnotation(key) ? " has-annotation" : "");
  btn.textContent = hasAnnotation(key) ? "📝 nota" : "+ nota";
  btn.title = "Anotação (texto/foto)";
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    annotateTarget(key, ctx, onSaved, iconOpts);
  });
  return btn;
}

function targetTypeLabel(t) {
  return (
    { record: "Evento", violation: "Violação de zona", gap: "Lacuna de sinal", connection: "Possível encontro", place: "Local frequente", poi: "Ponto de interesse" }[
      t
    ] || t
  );
}

function renderAnnotations() {
  const anns = listAnnotations();
  annotationsListEl.innerHTML = "";
  if (anns.length === 0) {
    const li = document.createElement("li");
    li.className = "annotation-row";
    li.textContent = "Nenhuma anotação ainda.";
    annotationsListEl.appendChild(li);
    return;
  }
  for (const a of anns) {
    const li = document.createElement("li");
    li.className = "annotation-row";
    if (a.photoDataUrl) {
      const img = document.createElement("img");
      img.className = "annotation-thumb";
      img.src = a.photoDataUrl;
      li.appendChild(img);
    }
    const body = document.createElement("div");
    body.className = "annotation-body";
    const target = document.createElement("div");
    target.className = "annotation-target";
    target.textContent = `${targetTypeLabel(a.targetType)}${a.targetLabel ? ` — ${a.targetLabel}` : ""}`;
    body.appendChild(target);
    if (a.text) {
      const text = document.createElement("div");
      text.className = "annotation-text";
      text.textContent = a.text;
      body.appendChild(text);
    }
    li.appendChild(body);

    const actions = document.createElement("div");
    actions.className = "annotation-actions";
    const editBtn = document.createElement("button");
    editBtn.textContent = "Editar";
    editBtn.addEventListener("click", async () => {
      const showIconPicker = a.targetType === "poi" || a.targetType === "place";
      const result = await openNoteModal({
        title: `Anotação — ${a.targetLabel}`,
        initialText: a.text,
        initialPhoto: a.photoDataUrl,
        initialIcon: a.icon,
        showIconPicker,
        allowDelete: true,
      });
      if (result === null) return;
      if (!result.text.trim() && !result.photoDataUrl) deleteAnnotation(a.key);
      else setAnnotation(a.key, { ...a, text: result.text, photoDataUrl: result.photoDataUrl, icon: result.icon });
      if (a.targetType === "poi") renderPois();
      renderAnnotations();
      render();
    });
    const removeBtn = document.createElement("button");
    removeBtn.className = "case-remove-btn";
    removeBtn.textContent = "Remover";
    removeBtn.addEventListener("click", () => {
      deleteAnnotation(a.key);
      if (a.targetType === "poi") {
        pois = pois.filter((p) => buildPoiKey(p.id) !== a.key);
        renderPois();
      }
      renderAnnotations();
      render();
    });
    actions.append(editBtn, removeBtn);
    li.appendChild(actions);
    annotationsListEl.appendChild(li);
  }
}

// --- Pontos de interesse (manuais, globais) ---

addPoiBtn.addEventListener("click", () => {
  poiPlacementMode = !poiPlacementMode;
  addPoiBtn.textContent = poiPlacementMode ? "Clique no mapa para posicionar..." : "+ Adicionar ponto de interesse";
  mapView.setClickToPlaceMode(poiPlacementMode, poiPlacementMode ? handleMapClickForPoi : null);
});

async function handleMapClickForPoi(latlng) {
  poiPlacementMode = false;
  addPoiBtn.textContent = "+ Adicionar ponto de interesse";
  mapView.setClickToPlaceMode(false, null);

  const result = await openNoteModal({ title: "Novo ponto de interesse", showIconPicker: true, initialIcon: "📍" });
  if (!result || (!result.text.trim() && !result.photoDataUrl)) return;

  const poi = { id: `poi-${poiSeq++}`, lat: latlng.lat, lon: latlng.lng };
  pois.push(poi);
  setAnnotation(buildPoiKey(poi.id), {
    caseId: null,
    targetType: "poi",
    targetLabel: "Ponto de interesse",
    time: null,
    text: result.text,
    photoDataUrl: result.photoDataUrl,
    icon: result.icon,
  });
  renderPois();
  renderAnnotations();
}

function poiLabel(poi) {
  const ann = getAnnotation(buildPoiKey(poi.id));
  const firstLine = ann?.text?.split("\n")[0]?.trim();
  return firstLine || "Ponto de interesse";
}

function poiIcon(poi) {
  return getAnnotation(buildPoiKey(poi.id))?.icon || "📍";
}

function renderPois() {
  mapView.setPois(
    pois.map((p) => ({ ...p, label: poiLabel(p), icon: poiIcon(p) })),
    (p) => mapView.panTo([p.lat, p.lon]),
    (p) =>
      annotateTarget(
        buildPoiKey(p.id),
        { caseId: null, targetType: "poi", targetLabel: "Ponto de interesse", time: null },
        () => renderPois(),
        { showIconPicker: true, defaultIcon: "📍" }
      )
  );

  poiList.innerHTML = "";
  if (pois.length === 0) {
    const li = document.createElement("li");
    li.className = "case-row";
    li.textContent = "Nenhum ponto de interesse marcado.";
    poiList.appendChild(li);
    return;
  }
  for (const p of pois) {
    const li = document.createElement("li");
    li.className = "case-row";

    const info = document.createElement("div");
    info.className = "case-row-info";
    const name = document.createElement("div");
    name.className = "case-row-name";
    name.textContent = poiLabel(p);
    info.appendChild(name);

    const actions = document.createElement("div");
    actions.className = "case-row-actions";
    const key = buildPoiKey(p.id);
    actions.appendChild(
      makeNoteButton(key, { caseId: null, targetType: "poi", targetLabel: "Ponto de interesse", time: null }, () => renderPois(), {
        showIconPicker: true,
        defaultIcon: "📍",
      })
    );
    const goBtn = document.createElement("button");
    goBtn.textContent = "Ver no mapa";
    goBtn.addEventListener("click", () => mapView.panTo([p.lat, p.lon]));
    const removeBtn = document.createElement("button");
    removeBtn.className = "case-remove-btn";
    removeBtn.textContent = "Remover";
    removeBtn.addEventListener("click", () => {
      pois = pois.filter((x) => x.id !== p.id);
      deleteAnnotation(key);
      renderPois();
      renderAnnotations();
    });
    actions.append(goBtn, removeBtn);

    li.append(info, actions);
    poiList.appendChild(li);
  }
}

// --- Locais frequentes (padrão de vida) ---

function renderFrequentPlacesList(active) {
  const places = active?.frequentPlaces || [];
  frequentPlacesList.innerHTML = "";
  if (places.length === 0) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Nenhum local frequente identificado no intervalo selecionado.";
    frequentPlacesList.appendChild(li);
    return;
  }
  places.forEach((p) => {
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.className = "anomaly-text";
    span.style.color = "var(--navy)";
    const durationTxt =
      p.totalDurationMin < 60 ? `${Math.round(p.totalDurationMin)} min` : `${(p.totalDurationMin / 60).toFixed(1)} h`;
    span.textContent =
      `${p.label} — ${durationTxt} em ${p.visitCount} visita(s), ${p.daysCount} dia(s)` + (p.address ? ` — ${p.address}` : "");
    span.addEventListener("click", () => mapView.panTo([p.lat, p.lon]));
    const key = buildPlaceKey(active.id, p.lat, p.lon);
    const noteBtn = makeNoteButton(
      key,
      { caseId: active.id, targetType: "place", targetLabel: p.label, time: null },
      () => render(),
      { showIconPicker: true, defaultIcon: "⭐" }
    );
    const hideBtn = document.createElement("button");
    hideBtn.className = "hide-place-btn";
    hideBtn.textContent = "Ocultar";
    hideBtn.title = "Remover este local da lista e do mapa (não apaga os eventos, só o marcador)";
    hideBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      hiddenPlaceKeys.add(key);
      render();
    });
    li.append(span, noteBtn, hideBtn);
    frequentPlacesList.appendChild(li);
  });
}

// --- Modo de deslocamento (estimado por velocidade) ---

function renderTransportModeList(active) {
  transportModeList.innerHTML = "";
  const segments = active?.transportSegments || [];
  if (segments.length === 0) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Sem pontos suficientes para estimar o modo de deslocamento no intervalo selecionado.";
    transportModeList.appendChild(li);
    return;
  }
  const totals = summarizeTransportSegments(segments);
  const totalKm = totals.reduce((sum, t) => sum + t.distanceKm, 0);
  for (const t of totals) {
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.className = "anomaly-text";
    span.style.color = t.mode.color;
    const durationTxt = t.hours < 1 ? `${Math.round(t.hours * 60)} min` : `${t.hours.toFixed(1)} h`;
    const pct = totalKm > 0 ? Math.round((t.distanceKm / totalKm) * 100) : 0;
    span.textContent = `${t.mode.label} — ${t.distanceKm.toFixed(1)} km em ${durationTxt} (${pct}% do trajeto)`;
    li.appendChild(span);
    transportModeList.appendChild(li);
  }
}

// --- Narrativa automática ---

generateNarrativeBtn.addEventListener("click", () => {
  const active = getActiveCase();
  if (!active) return;
  narrativeText.value = buildNarrativeForCase(active);
  copyNarrativeBtn.disabled = false;
});

copyNarrativeBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(narrativeText.value);
    copyNarrativeBtn.textContent = "Copiado!";
    setTimeout(() => (copyNarrativeBtn.textContent = "Copiar"), 1500);
  } catch (err) {
    console.error(err);
    alert("Não foi possível copiar automaticamente. Selecione o texto manualmente.");
  }
});

function buildNarrativeForCase(active) {
  const connectionsForCase = lastConnections.filter((c) => c.caseAId === active.id || c.caseBId === active.id);
  const notesForCase = listAnnotationsForCase(active.id)
    .filter((a) => (a.targetType === "record" || a.targetType === "violation" || a.targetType === "gap") && a.text)
    .map((a) => ({ time: a.time, text: a.text, targetLabel: a.targetLabel }));
  return buildNarrative(active, connectionsForCase, notesForCase);
}

function labelLine(label, value) {
  const div = document.createElement("div");
  const strong = document.createElement("strong");
  strong.textContent = `${label}: `;
  div.appendChild(strong);
  div.appendChild(document.createTextNode(value));
  return div;
}

// --- Render principal ---

function render() {
  if (cases.length === 0) {
    mapView.fitToVisible();
    timelineView.setCases([]);
    renderCaseHeader();
    connectionsSection.hidden = true;
    zoneViolationsBlock.hidden = true;
    anomaliesList.innerHTML = "";
    signalGapsList.innerHTML = "";
    frequentPlacesList.innerHTML = "";
    transportModeList.innerHTML = "";
    renderModeLegend();
    recordsTbody.innerHTML = "";
    recordsCount.textContent = "0";
    statsBox.innerHTML = "";
    generateNarrativeBtn.disabled = true;
    copyNarrativeBtn.disabled = true;
    narrativeText.value = "";
    playback.setRecords([]);
    updatePlaybackControls();
    renderAnnotations();
    return;
  }

  for (const c of cases) {
    c.geoRecords = sortRecordsByDate((c.filteredRecords || []).filter((r) => r.hasGeo));
    c.speedAnomalies = detectSpeedAnomalies(c.geoRecords);
    c.signalGaps = detectSignalGaps(sortRecordsByDate((c.filteredRecords || []).filter((r) => r.createdAt)), {
      gapMin,
      frozenMin,
    });
    c.hasZone = !!(c.caseMeta && c.caseMeta.zone && c.caseMeta.zone.lat != null && c.caseMeta.zone.lon != null);
    c.zoneEpisodes = c.hasZone
      ? detectZoneViolationEpisodes(sortRecordsByDate((c.filteredRecords || []).filter((r) => r.createdAt)))
      : [];

    c.highlightIds = new Set();
    for (const a of c.speedAnomalies) {
      c.highlightIds.add(a.from.id);
      c.highlightIds.add(a.to.id);
    }
    for (const ep of c.zoneEpisodes) {
      for (const r of ep.records) c.highlightIds.add(r.id);
    }

    // Calculado sobre o rastro inteiro do período filtrado (não só o que está
    // visível no modo "rastro") — a tabela/resumo/narrativa refletem a
    // análise do período todo; só o desenho no mapa é que respeita o recorte.
    c.transportSegments = computeTransportSegments(c.geoRecords);
    c.recordModeById = buildRecordModeIndex(c.transportSegments);

    const staticPoints = mapDisplayMode === "trail" ? c.geoRecords.slice(-trailCount) : c.geoRecords;
    const segmentsForMap = mapDisplayMode === "trail" ? computeTransportSegments(staticPoints) : c.transportSegments;
    mapView.setCase(c.id, {
      records: staticPoints,
      color: c.color,
      zone: c.hasZone ? c.caseMeta.zone : null,
      visible: c.visible,
      label: caseLabel(c),
      onSelect: (r) => onRecordSelect(c.id, r),
      onAnnotate: (r) =>
        annotateTarget(
          buildRecordKey(r.id),
          { caseId: c.id, targetType: "record", targetLabel: formatDateTime(r.createdAt), time: r.createdAt },
          () => render()
        ),
      transportSegments: segmentsForMap,
      colorByMode,
    });
    mapView.setCaseAnomalies(c.id, c.speedAnomalies);

    // Locais frequentes só são calculados/exibidos para o caso ativo, para não
    // poluir o mapa com marcadores de todos os casos visíveis ao mesmo tempo.
    const isActive = c.id === activeCaseId;
    if (isActive) {
      c.frequentPlaces = detectFrequentPlaces(c.geoRecords).filter(
        (p) => !hiddenPlaceKeys.has(buildPlaceKey(c.id, p.lat, p.lon))
      );
    }
    const placesForMap = isActive
      ? (c.frequentPlaces || []).map((p) => ({ ...p, icon: getAnnotation(buildPlaceKey(c.id, p.lat, p.lon))?.icon }))
      : [];
    mapView.setCasePlaces(
      c.id,
      placesForMap,
      (p) => mapView.panTo([p.lat, p.lon]),
      (p) =>
        annotateTarget(
          buildPlaceKey(c.id, p.lat, p.lon),
          { caseId: c.id, targetType: "place", targetLabel: p.label, time: null },
          () => render(),
          { showIconPicker: true, defaultIcon: "⭐" }
        )
    );
  }

  timelineView.setCases(
    cases
      .filter((c) => c.visible)
      .map((c) => ({
        id: c.id,
        color: c.color,
        label: caseLabel(c),
        records: c.filteredRecords || [],
        highlightIds: c.highlightIds,
      }))
  );
  timelineView.onPick = onRecordSelect;

  renderCaseHeader();
  renderConnections();

  const active = getActiveCase();
  playback.setRecords(active ? active.geoRecords : []);
  updatePlaybackControls();

  renderStats(active);
  const showZoneBlock = !!active?.hasZone;
  zoneViolationsBlock.hidden = !showZoneBlock;
  if (showZoneBlock) renderZoneViolations(active);
  renderSpeedAnomalies(active);
  renderSignalGaps(active);
  renderFrequentPlacesList(active);
  renderTransportModeList(active);
  renderModeLegend();
  renderTable(active);
  renderCasesMenu();
  renderAnnotations();

  generateNarrativeBtn.disabled = !active;
  copyNarrativeBtn.disabled = !active || !narrativeText.value;
}

function renderConnections() {
  const visible = cases.filter((c) => c.visible && (c.filteredRecords || []).length > 0);
  if (visible.length < 2) {
    connectionsSection.hidden = true;
    return;
  }
  const inputs = visible.map((c) => ({ id: c.id, label: caseLabel(c), records: c.filteredRecords }));
  const connections = detectAllConnections(inputs);
  lastConnections = connections;

  connectionsSection.hidden = false;
  connectionsList.innerHTML = "";
  if (connections.length === 0) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Nenhuma coincidência de tempo/local entre os casos visíveis no intervalo selecionado.";
    connectionsList.appendChild(li);
    return;
  }
  for (const conn of connections) {
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.className = "anomaly-text";
    span.textContent =
      `${conn.caseALabel} ↔ ${conn.caseBLabel}: ${formatDateTime(conn.start)} → ${formatDateTime(conn.end)}` +
      ` — mín. ${conn.minDistanceM.toFixed(0)} m de distância`;
    span.addEventListener("click", () => {
      mapView.setCursor([conn.lat, conn.lon]);
      mapView.panTo([conn.lat, conn.lon]);
      timelineView.setCursorTime(conn.start);
    });
    const key = buildConnectionKey(conn.caseAId, conn.caseBId, conn.start.getTime());
    const noteBtn = makeNoteButton(
      key,
      { caseId: null, targetType: "connection", targetLabel: `${conn.caseALabel} ↔ ${conn.caseBLabel}`, time: conn.start },
      () => render()
    );
    li.append(span, noteBtn);
    connectionsList.appendChild(li);
  }
}

function renderStats(active) {
  if (!active) {
    statsBox.innerHTML = "";
    return;
  }
  const records = active.filteredRecords || [];
  const first = records[0]?.createdAt;
  const last = records[records.length - 1]?.createdAt;
  const chips = [
    `${records.length} eventos`,
    `${active.geoRecords.length} com geolocalização`,
    active.hasZone ? `${active.zoneEpisodes.length} violações de zona` : `${active.speedAnomalies.length} anomalias de velocidade`,
    gapsChip(active),
    first && last ? `${formatDateTime(first)} — ${formatDateTime(last)}` : "",
    cases.length > 1 ? `${cases.length} casos carregados` : "",
  ].filter(Boolean);
  statsBox.innerHTML = "";
  for (const c of chips) {
    const span = document.createElement("span");
    span.className = "stat-chip";
    span.textContent = c;
    statsBox.appendChild(span);
  }
}

function gapsChip(active) {
  const s = summarizeSignalGaps(active.signalGaps || []);
  const n = s.noRecordCount + s.frozenCount;
  if (n === 0) return "0 lacunas de sinal";
  const totalMin = Math.round(s.noRecordMin + s.frozenMin);
  const dur = totalMin < 60 ? `${totalMin} min` : `${Math.floor(totalMin / 60)} h ${totalMin % 60} min`;
  return `${n} lacuna${n > 1 ? "s" : ""} de sinal (${dur})`;
}

function renderZoneViolations(active) {
  zoneViolationsList.innerHTML = "";
  if (active.zoneEpisodes.length === 0) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Nenhuma violação da zona de exclusão no intervalo selecionado.";
    zoneViolationsList.appendChild(li);
    return;
  }
  for (const ep of active.zoneEpisodes) {
    const li = document.createElement("li");
    const durationTxt = ep.durationMin < 1 ? "menos de 1 min" : `${Math.round(ep.durationMin)} min`;
    const distTxt = ep.minDistanceM != null ? ` — mín. ${ep.minDistanceM.toFixed(0)} m da referência` : "";
    const addrTxt = ep.addresses.length > 0 ? ` (${ep.addresses[0]})` : "";
    const span = document.createElement("span");
    span.className = "anomaly-text";
    span.textContent = `${formatDateTime(ep.start)} → ${formatDateTime(ep.end)} (${durationTxt})${distTxt}${addrTxt}`;
    span.addEventListener("click", () => onRecordSelect(active.id, ep.records[0]));
    const key = buildViolationKey(active.id, ep.start.getTime());
    const noteBtn = makeNoteButton(
      key,
      { caseId: active.id, targetType: "violation", targetLabel: `Violação ${formatDateTime(ep.start)}`, time: ep.start },
      () => render()
    );
    li.append(span, noteBtn);
    zoneViolationsList.appendChild(li);
  }
}

function renderSpeedAnomalies(active) {
  anomaliesList.innerHTML = "";
  if (!active || active.speedAnomalies.length === 0) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Nenhuma anomalia de velocidade detectada no intervalo selecionado.";
    anomaliesList.appendChild(li);
    return;
  }
  for (const a of active.speedAnomalies) {
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.className = "anomaly-text";
    span.textContent = `${formatDateTime(a.from.createdAt)} → ${formatDateTime(a.to.createdAt)}: ${a.distanceKm.toFixed(
      1
    )} km em ${a.hours.toFixed(2)} h (${a.speedKmh.toFixed(0)} km/h)`;
    span.addEventListener("click", () => onRecordSelect(active.id, a.to));
    li.appendChild(span);
    anomaliesList.appendChild(li);
  }
}

function renderSignalGaps(active) {
  signalGapsList.innerHTML = "";
  const gaps = active?.signalGaps || [];
  if (gaps.length === 0) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Nenhuma lacuna de sinal no intervalo selecionado com os limites atuais.";
    signalGapsList.appendChild(li);
    return;
  }
  for (const g of gaps) {
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.className = "anomaly-text";
    span.textContent = describeSignalGap(g, formatDateTime);
    span.addEventListener("click", () => onRecordSelect(active.id, g.before));
    const label = g.type === "noRecord" ? "Sem registro" : "Posição repetida";
    const noteBtn = makeNoteButton(
      buildGapKey(active.id, g.type, g.start.getTime()),
      { caseId: active.id, targetType: "gap", targetLabel: `${label} ${formatDateTime(g.start)}`, time: g.start },
      () => render()
    );
    li.append(span, noteBtn);
    signalGapsList.appendChild(li);
  }
}

function renderTable(active) {
  const records = active?.filteredRecords || [];
  recordsCount.textContent = String(records.length);
  const highlightIds = active?.highlightIds || new Set();

  const frag = document.createDocumentFragment();
  for (const r of records) {
    const tr = document.createElement("tr");
    if (r.hasGeo) tr.classList.add("has-geo");
    if (r.isViolation || highlightIds.has(r.id)) tr.classList.add("anomaly-row");

    tr.appendChild(td(formatDateTime(r.createdAt)));
    tr.appendChild(td(r.status || r.action || "-"));
    tr.appendChild(td(detailsText(r)));
    tr.appendChild(modeTd(active?.recordModeById?.get(r.id)));
    tr.appendChild(td(r.lat != null ? r.lat.toFixed(6) : "-"));
    tr.appendChild(td(r.lon != null ? r.lon.toFixed(6) : "-"));

    const actionTd = document.createElement("td");
    if (!r.hasGeo && r.ip) {
      const btn = document.createElement("button");
      btn.className = "ip-geo-btn";
      btn.textContent = "Buscar geo por IP";
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        btn.textContent = "Buscando...";
        try {
          const geo = await lookupIp(r.ip);
          r.lat = geo.lat;
          r.lon = geo.lon;
          r.hasGeo = true;
          r.geoFromIp = true;
          render();
        } catch (err) {
          btn.disabled = false;
          btn.textContent = "Buscar geo por IP";
          alert(`Não foi possível localizar o IP ${r.ip}: ${err.message}`);
        }
      });
      actionTd.appendChild(btn);
    }
    actionTd.appendChild(
      makeNoteButton(
        buildRecordKey(r.id),
        { caseId: active.id, targetType: "record", targetLabel: formatDateTime(r.createdAt), time: r.createdAt },
        () => render()
      )
    );
    tr.appendChild(actionTd);
    frag.appendChild(tr);
  }
  recordsTbody.innerHTML = "";
  recordsTbody.appendChild(frag);
}

function detailsText(r) {
  const parts = [];
  if (r.address) parts.push(r.address);
  if (r.deviceModel) parts.push(r.deviceModel);
  if (r.ip) parts.push(`IP ${r.ip}`);
  if (r.distanceToZoneM != null) parts.push(`${r.distanceToZoneM.toFixed(0)} m da zona`);
  return parts.length > 0 ? parts.join(" · ") : "-";
}

function td(text) {
  const cell = document.createElement("td");
  cell.textContent = text;
  return cell;
}

function modeTd(mode) {
  const cell = document.createElement("td");
  if (!mode) {
    cell.textContent = "-";
    return cell;
  }
  const dot = document.createElement("span");
  dot.className = "mode-swatch";
  dot.style.background = mode.color;
  cell.appendChild(dot);
  cell.appendChild(document.createTextNode(mode.label));
  return cell;
}

function onRecordSelect(caseId, record) {
  if (record.hasGeo) {
    mapView.setCursor([record.lat, record.lon]);
    mapView.panTo([record.lat, record.lon]);
  }
  timelineView.setCursorTime(record.createdAt);
}

// --- Playback (sempre sobre o caso ativo) ---

function updatePlaybackControls() {
  const active = getActiveCase();
  const enabled = playback.hasAnimation;
  playBtn.disabled = !enabled;
  pauseBtn.disabled = !enabled;
  scrubber.disabled = !enabled;
  exportVideoBtn.disabled = !active || active.geoRecords.length === 0;
  scrubber.value = 0;
  playbackTimeLabel.textContent = active && active.geoRecords.length > 0 ? formatDateTime(active.geoRecords[0].createdAt) : "-";
}

playback.onFrame = (frame) => {
  if (!frame) return;
  mapView.setCursor([frame.lat, frame.lon]);
  timelineView.setCursorTime(frame.time);
  playbackTimeLabel.textContent = formatDateTime(frame.time);
  if (!scrubbing) scrubber.value = String(Math.round(playback.fraction * 1000));
  // playback.setRecords() (chamado a cada render()) dispara um "quadro zero"
  // automático mesmo parado, pra resetar cursor/timeline — sem esse guard,
  // isso sobrescreveria o rastro estático (já desenhado certo no render())
  // com uma janela de só 2 pontos (o primeiro registro + sua cópia
  // interpolada), que era exatamente o bug relatado: o modo "rastro" só
  // parecia funcionar com o trajeto completo, nunca sozinho.
  if (mapDisplayMode === "trail" && activeCaseId && (playback.playing || scrubbing)) {
    const trailRecords = computeTrailWindow(playback.records, frame, trailCount);
    mapView.setCaseTrailWindow(activeCaseId, trailRecords, computeTransportSegments(trailRecords));
  }
};

/** Últimos `count` pontos reais até o momento do quadro, mais a posição interpolada atual como ponta do rastro. */
function computeTrailWindow(geoRecordsSorted, frame, count) {
  const upToNow = geoRecordsSorted.filter((r) => r.createdAt.getTime() <= frame.time.getTime());
  const windowRecords = upToNow.slice(-Math.max(1, count - 1));
  const head = { ...frame.record, lat: frame.lat, lon: frame.lon, createdAt: frame.time, id: `${frame.record.id}-interp` };
  return [...windowRecords, head];
}

playBtn.addEventListener("click", () => playback.play());
pauseBtn.addEventListener("click", () => playback.pause());
speedSelect.addEventListener("change", () => playback.setSpeed(parseFloat(speedSelect.value)));

scrubber.addEventListener("input", () => {
  scrubbing = true;
  playback.pause();
  playback.seekFraction(parseInt(scrubber.value, 10) / 1000);
});
scrubber.addEventListener("change", () => {
  scrubbing = false;
});

// --- Exportação (sempre sobre o caso ativo) ---

videoSettingsBtn.addEventListener("click", async () => {
  const result = await openVideoSettingsModal({ initialPhotoHoldSeconds: Math.round(photoHoldMs / 1000) });
  if (result) photoHoldMs = result.photoHoldSeconds * 1000;
});

exportVideoBtn.addEventListener("click", async () => {
  const active = getActiveCase();
  if (!active) return;
  exportVideoBtn.disabled = true;
  videoProgress.textContent = "Gravando 0%...";
  try {
    await exportVideo({
      mapView,
      playback,
      zone: active.hasZone ? active.caseMeta.zone : null,
      photoHoldMs,
      trailWindow: mapDisplayMode === "trail" ? trailCount : null,
      getPhotoForRecord: (r) => getAnnotation(buildRecordKey(r.id))?.photoDataUrl || null,
      onProgress: (f) => {
        videoProgress.textContent = `Gravando ${Math.round(f * 100)}%...`;
      },
    });
    videoProgress.textContent = "Vídeo gerado com sucesso.";
  } catch (err) {
    console.error(err);
    videoProgress.textContent = "";
    alert(`Falha ao gerar vídeo: ${err.message}`);
  } finally {
    exportVideoBtn.disabled = !active || active.geoRecords.length === 0;
    setTimeout(() => (videoProgress.textContent = ""), 4000);
  }
});

exportPdfBtn.addEventListener("click", async () => {
  const active = getActiveCase();
  if (!active) return;
  exportPdfBtn.disabled = true;
  try {
    await exportReportPdf({
      mapView,
      geoRecords: active.geoRecords,
      anomalies: active.speedAnomalies,
      signalGaps: active.signalGaps,
      zoneEpisodes: active.zoneEpisodes,
      caseMeta: active.caseMeta,
      meta: buildMeta(active),
      narrativeText: buildNarrativeForCase(active),
      annotations: listAnnotationsForCase(active.id),
    });
  } catch (err) {
    console.error(err);
    alert(`Falha ao gerar relatório PDF: ${err.message}`);
  } finally {
    exportPdfBtn.disabled = false;
  }
});

exportImageBtn.addEventListener("click", async () => {
  const active = getActiveCase();
  if (!active) return;
  exportImageBtn.disabled = true;
  try {
    await exportReportImage({
      mapView,
      geoRecords: active.geoRecords,
      anomalies: active.speedAnomalies,
      signalGaps: active.signalGaps,
      zoneEpisodes: active.zoneEpisodes,
      caseMeta: active.caseMeta,
      meta: buildMeta(active),
      narrativeText: buildNarrativeForCase(active),
    });
  } catch (err) {
    console.error(err);
    alert(`Falha ao gerar relatório em imagem: ${err.message}`);
  } finally {
    exportImageBtn.disabled = false;
  }
});

function buildMeta(active) {
  const records = active.filteredRecords || [];
  const first = records[0];
  return {
    accountNumber: first?.accountNumber,
    cpf: first?.cpf,
    periodStart: records[0]?.createdAt,
    periodEnd: records[records.length - 1]?.createdAt,
    totalEvents: records.length,
    geoEvents: active.geoRecords.length,
    anomaliesCount: active.speedAnomalies.length,
  };
}

window.addEventListener("resize", () => mapView.invalidateSize());

renderPois();
renderAnnotations();
