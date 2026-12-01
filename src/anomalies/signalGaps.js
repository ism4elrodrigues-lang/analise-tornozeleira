// Lacunas de sinal: trechos do rastro em que não se pode afirmar onde o
// monitorado estava. Dois tipos:
//
//  - "noRecord" (sem registro): o equipamento ficou mais tempo que o
//    normal sem enviar posição — intervalo entre dois registros
//    consecutivos acima do limite (e bem acima do intervalo típico do
//    próprio arquivo, para não inundar de alertas logs que já são esparsos).
//
//  - "frozen" (posição repetida): registros consecutivos com coordenadas
//    EXATAMENTE iguais por muito tempo. Com 5 casas decimais (~1 m), um GPS
//    fazendo leituras novas oscila mesmo com a pessoa parada; coordenada
//    idêntica minuto a minuto indica que o equipamento está repetindo a
//    última posição conhecida, sem nova leitura. Nos relatórios SAC24
//    analisados, isso coincide com a marca "gps" na coluna Eventos (o
//    significado oficial do código não foi confirmado) — por isso o trecho
//    informa quantos registros traziam essa marca, sem interpretá-la.
import { haversineKm } from "../util/geo.js";

export const DEFAULT_GAP_MIN = 5;
export const DEFAULT_FROZEN_MIN = 10;

const GPS_TAG_RE = /(^|,)\s*gps\s*(,|$)/i;

/**
 * @param {Array} recordsSorted registros do caso (com createdAt), ordenados.
 * @param {{gapMin?: number, frozenMin?: number}} opts
 * @returns {Array<{type, start, end, durationMin, before, after, records, distanceM, gpsTagCount}>}
 */
export function detectSignalGaps(recordsSorted, opts = {}) {
  const gapMin = opts.gapMin ?? DEFAULT_GAP_MIN;
  const frozenMin = opts.frozenMin ?? DEFAULT_FROZEN_MIN;
  const recs = recordsSorted.filter((r) => r.createdAt);
  const gaps = [];
  if (recs.length < 2) return gaps;

  // --- Sem registro ---
  const deltas = [];
  for (let i = 1; i < recs.length; i++) deltas.push(recs[i].createdAt - recs[i - 1].createdAt);
  const typicalMs = median(deltas.filter((d) => d > 0)) || 0;
  const gapThresholdMs = Math.max(gapMin * 60_000, typicalMs * 3);
  for (let i = 1; i < recs.length; i++) {
    const before = recs[i - 1];
    const after = recs[i];
    const dt = after.createdAt - before.createdAt;
    if (dt <= gapThresholdMs) continue;
    gaps.push({
      type: "noRecord",
      start: before.createdAt,
      end: after.createdAt,
      durationMin: dt / 60_000,
      before,
      after,
      records: [before, after],
      distanceM: before.hasGeo && after.hasGeo ? haversineKm(before, after) * 1000 : null,
      gpsTagCount: null,
    });
  }

  // --- Posição repetida ---
  const geo = recs.filter((r) => r.hasGeo);
  let runStart = 0;
  for (let i = 1; i <= geo.length; i++) {
    const same = i < geo.length && geo[i].lat === geo[i - 1].lat && geo[i].lon === geo[i - 1].lon;
    if (same) continue;
    const run = geo.slice(runStart, i);
    // O primeiro ponto do trecho é a última leitura "nova"; a repetição
    // começa a contar a partir dele.
    if (run.length >= 2) {
      const durationMin = (run[run.length - 1].createdAt - run[0].createdAt) / 60_000;
      if (durationMin >= frozenMin) {
        gaps.push({
          type: "frozen",
          start: run[0].createdAt,
          end: run[run.length - 1].createdAt,
          durationMin,
          before: run[0],
          after: geo[i] || null,
          records: run,
          distanceM: geo[i] ? haversineKm(run[0], geo[i]) * 1000 : null,
          gpsTagCount: run.slice(1).filter((r) => GPS_TAG_RE.test(r.signalTags || "")).length,
        });
      }
    }
    runStart = i;
  }

  gaps.sort((a, b) => a.start - b.start);
  return gaps;
}

export function summarizeSignalGaps(gaps) {
  const sum = (type) => gaps.filter((g) => g.type === type).reduce((acc, g) => acc + g.durationMin, 0);
  return {
    noRecordCount: gaps.filter((g) => g.type === "noRecord").length,
    noRecordMin: sum("noRecord"),
    frozenCount: gaps.filter((g) => g.type === "frozen").length,
    frozenMin: sum("frozen"),
  };
}

/** Texto de uma lacuna, usado no painel, na narrativa e no relatório. */
export function describeSignalGap(g, formatDateTime) {
  const dur = formatDuration(g.durationMin);
  const addr = (r) => (r?.address ? ` (${r.address})` : "");
  if (g.type === "noRecord") {
    const moved =
      g.distanceM != null
        ? ` Reapareceu a ${formatDistance(g.distanceM)} da última posição.`
        : "";
    return (
      `Sem registro por ${dur}: de ${formatDateTime(g.start)} a ${formatDateTime(g.end)}.` +
      ` Última posição antes${addr(g.before)}.${moved}`
    );
  }
  const n = g.records.length - 1;
  const gpsTxt = g.gpsTagCount != null && n > 0 ? ` Marca "gps" nos Eventos em ${g.gpsTagCount} de ${n} registros repetidos.` : "";
  const after =
    g.after && g.distanceM != null
      ? ` Próxima leitura nova a ${formatDistance(g.distanceM)} dali.`
      : !g.after
        ? " Seguiu assim até o último registro do período."
        : "";
  return (
    `Posição repetida (sem leitura nova) por ${dur}: de ${formatDateTime(g.start)} a ${formatDateTime(g.end)}` +
    `${addr(g.before)}.${gpsTxt}${after}`
  );
}

function formatDuration(min) {
  if (min < 60) return `${Math.round(min)} min`;
  const h = Math.floor(min / 60);
  const m = Math.round(min - h * 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

function formatDistance(m) {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
}

function median(arr) {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
