// Berechnungen für Statistik und Verlaufsdiagramm.
export const WERTE = [8, 15, 25];
const DAY = 86400000;

const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const eurShort = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const num1 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });

export const fmtEuro = (cent) => eur.format(cent / 100);
export const fmtNum1 = (n) => num1.format(n);
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fmtDayKey = (k) => { const [y, m, d] = k.split('-'); return `${d}.${m}.${y}`; };
const fmtShortDate = (d) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`;

/** Gewinne haben nur ein Datum; für Zeitvergleiche zählt die Tagesmitte. */
export function winTime(w) {
  const [y, m, d] = w.datum.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
}

const sum = (arr, key) => arr.reduce((s, x) => s + x[key], 0);

/** Pfand, Guthaben und Lottoscheine nach Spezifikation (F-20, F-24). */
export function derive(state) {
  const pfand = sum(state.entries, 'wertCent');
  const reinvestiert = sum(state.wins.filter((w) => w.reinvestiert), 'betragCent');
  const einsatz = sum(state.purchases, 'preisCent');
  const guthabenRaw = pfand + reinvestiert - einsatz;
  const guthaben = Math.max(0, guthabenRaw);
  const preis = state.preisCent;
  return { pfand, reinvestiert, einsatz, guthabenRaw, guthaben, preis, tickets: Math.floor(guthaben / preis), rest: guthaben % preis };
}

export function computeStats(state, now = Date.now()) {
  const { entries, wins } = state;
  const d = derive(state);
  const gewinne = sum(wins, 'betragCent');
  const bottles = entries.length;

  const perCat = WERTE.map((wert) => {
    const count = entries.reduce((n, e) => n + (e.wertCent === wert ? 1 : 0), 0);
    return { wert, count, cent: count * wert, share: bottles ? count / bottles : 0 };
  });

  let avgWeekBottles = null, avgWeekCent = null;
  if (bottles) {
    const first = entries.reduce((m, e) => Math.min(m, e.ts), Infinity);
    const weeks = Math.max(1, (now - first) / (7 * DAY));
    avgWeekBottles = bottles / weeks;
    avgWeekCent = d.pfand / weeks;
  }

  const byDay = new Map();
  for (const e of entries) {
    const k = dayKey(new Date(e.ts));
    const v = byDay.get(k) || { count: 0, cent: 0 };
    v.count += 1; v.cent += e.wertCent;
    byDay.set(k, v);
  }
  let record = null;
  for (const [day, v] of byDay) if (!record || v.count > record.count) record = { day, ...v };

  return {
    ...d,
    gewinne,
    ausgezahlt: gewinne - d.reinvestiert,
    saldo: gewinne - d.einsatz,
    quote: d.einsatz > 0 ? (gewinne / d.einsatz) * 100 : null,
    winCount: wins.length,
    maxWin: wins.length ? Math.max(...wins.map((w) => w.betragCent)) : null,
    bottles, perCat, avgWeekBottles, avgWeekCent, record,
  };
}

/**
 * Kumulierte Werte (Pfand, Einsatz, Gewinne) je Zeitabschnitt.
 * woche = 7 Tage, monat = 30 Tage, gesamt = ab erstem Eintrag (täglich, ab 120 Tagen wöchentlich).
 */
export function buildSeries(state, range, now = new Date()) {
  const events = [
    ...state.entries.map((e) => ({ t: e.ts, k: 'pfand', v: e.wertCent })),
    ...state.purchases.map((p) => ({ t: p.ts, k: 'einsatz', v: p.preisCent })),
    ...state.wins.map((w) => ({ t: winTime(w), k: 'gewinne', v: w.betragCent })),
  ].sort((a, b) => a.t - b.t);

  const y = now.getFullYear(), m = now.getMonth(), dd = now.getDate();
  let startOffset, stepDays = 1, n;
  if (range === 'woche') { startOffset = -6; n = 7; }
  else if (range === 'monat') { startOffset = -29; n = 30; }
  else {
    const today = new Date(y, m, dd);
    const firstT = events.length ? events[0].t : today.getTime();
    const f = new Date(firstT);
    const firstDay = new Date(f.getFullYear(), f.getMonth(), f.getDate());
    const days = Math.round((today - firstDay) / DAY) + 1;
    stepDays = days > 120 ? 7 : 1;
    n = Math.max(1, Math.ceil(days / stepDays));
    startOffset = -(n * stepDays - 1);
  }
  const dateAt = (offsetDays) => new Date(y, m, dd + startOffset + offsetDays);

  const acc = { pfand: 0, einsatz: 0, gewinne: 0 };
  const points = [];
  let i = 0;
  for (let b = 0; b < n; b++) {
    const end = dateAt((b + 1) * stepDays).getTime();
    while (i < events.length && events[i].t < end) { acc[events[i].k] += events[i].v; i++; }
    points.push({ date: dateAt(b * stepDays), ...acc });
  }
  return { points, stepDays };
}

const LINES = [
  { key: 'pfand', color: 'var(--pfand)', label: 'Pfand' },
  { key: 'einsatz', color: 'var(--einsatz)', label: 'Einsatz' },
  { key: 'gewinne', color: 'var(--gewinn)', label: 'Gewinne' },
];

function niceStep(max) {
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const f = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return Math.max(1, f * mag);
}

/** Zeichnet das Vergleichsdiagramm als SVG (keine externe Bibliothek). */
export function renderChart(el, { points }) {
  const max = Math.max(0, ...points.flatMap((p) => LINES.map((l) => p[l.key])));
  if (max === 0) {
    el.innerHTML = '<p class="empty">Noch keine Daten in diesem Zeitraum.</p>';
    return;
  }
  const W = 340, H = 190, pl = 50, pr = 12, pt = 10, pb = 24;
  const step = niceStep(max);
  const yMax = step * Math.ceil(max / step);
  const n = points.length;
  const x = (i) => (n === 1 ? pl + (W - pl - pr) / 2 : pl + (i * (W - pl - pr)) / (n - 1));
  const yy = (v) => pt + (H - pt - pb) * (1 - v / yMax);

  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${LINES.map((l) => `${l.label} ${fmtEuro(points[n - 1][l.key])}`).join(', ')}">`;
  for (let v = 0; v <= yMax + 0.001; v += step) {
    const py = yy(v).toFixed(1);
    svg += `<line x1="${pl}" x2="${W - pr}" y1="${py}" y2="${py}" style="stroke:var(--border)" stroke-width="1"/>`;
    svg += `<text x="${pl - 6}" y="${py}" dy="3.5" text-anchor="end" font-size="10" style="fill:var(--muted)">${eurShort.format(v / 100)}</text>`;
  }
  const labelIdx = [...new Set([0, Math.floor((n - 1) / 2), n - 1])];
  for (const i of labelIdx) {
    const anchor = n === 1 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle';
    svg += `<text x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="${anchor}" font-size="10" style="fill:var(--muted)">${fmtShortDate(points[i].date)}</text>`;
  }
  for (const l of LINES) {
    const pts = points.map((p, i) => `${x(i).toFixed(1)},${yy(p[l.key]).toFixed(1)}`).join(' ');
    if (n > 1) svg += `<polyline points="${pts}" fill="none" style="stroke:${l.color}" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round"/>`;
    const last = points[n - 1][l.key];
    svg += `<circle cx="${x(n - 1).toFixed(1)}" cy="${yy(last).toFixed(1)}" r="3.5" style="fill:${l.color}"/>`;
  }
  svg += '</svg>';
  el.innerHTML = svg;
}
