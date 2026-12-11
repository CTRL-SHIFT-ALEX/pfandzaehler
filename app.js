import * as db from './db.js';
import { WERTE, derive, computeStats, buildSeries, renderChart, fmtEuro, fmtNum1, fmtDayKey, dayKey } from './stats.js';

const APP_VERSION = '1.1.0'; // bei Änderungen auch VERSION in sw.js erhöhen
const DEFAULT_PREIS = 850;
const LONG_PRESS_MS = 600;

const state = {
  entries: [], purchases: [], wins: [],
  preisCent: DEFAULT_PREIS, lastExport: null, persisted: null,
  range: 'woche',
};
let lastTickets = null;

const $ = (s) => document.querySelector(s);
const vibrate = (p) => { try { navigator.vibrate?.(p); } catch { /* nicht unterstützt */ } };

// ---------- Schreibvorgänge nacheinander ausführen ----------
let queue = Promise.resolve();
function enqueue(fn) {
  queue = queue.then(fn).catch((err) => {
    console.error(err);
    toast('Speichern fehlgeschlagen. Bitte erneut versuchen.');
  });
  return queue;
}

// ---------- Hilfsfunktionen ----------
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function flash(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
}

/** "5,90" | "5.9" | "5" → Cent, sonst null. */
function parseEuro(str) {
  const s = String(str).trim().replace(/\s|€/g, '');
  if (!/^\d{1,6}([.,]\d{1,2})?$/.test(s)) return null;
  return Math.round(parseFloat(s.replace(',', '.')) * 100);
}
const centToInput = (c) => (c / 100).toFixed(2).replace('.', ',');
const ticketLabel = (n) => (n === 1 ? 'Lottoschein verfügbar' : 'Lottoscheine verfügbar');

function confirmDialog({ title, text, ok = 'OK', danger = false }) {
  return new Promise((resolve) => {
    const dlg = $('#confirm-dialog');
    $('#confirm-title').textContent = title;
    $('#confirm-text').textContent = text;
    const okBtn = $('#confirm-ok');
    okBtn.textContent = ok;
    okBtn.classList.toggle('danger', danger);
    dlg.returnValue = '';
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
    dlg.showModal();
  });
}

// ---------- Rendering ----------
function setProgress(bar, d, gained) {
  const pct = `${(d.rest / d.preis) * 100}%`;
  if (gained) {
    bar.style.width = '100%';
    setTimeout(() => {
      bar.classList.add('no-anim');
      bar.style.width = pct;
      void bar.offsetWidth;
      bar.classList.remove('no-anim');
    }, 380);
  } else {
    bar.style.width = pct;
  }
}

function render() {
  const d = derive(state);
  const gained = lastTickets !== null && d.tickets > lastTickets;

  // Startansicht
  $('#home-tickets').textContent = d.tickets;
  $('#home-tickets-label').textContent = ticketLabel(d.tickets);
  $('#home-rest').textContent = fmtEuro(d.rest);
  $('#home-price').textContent = fmtEuro(d.preis);
  $('#home-progress').setAttribute('aria-valuenow', Math.round((d.rest / d.preis) * 100));
  setProgress($('#home-bar'), d, gained);
  for (const w of WERTE) {
    document.querySelector(`[data-count="${w}"]`).textContent =
      state.entries.reduce((n, e) => n + (e.wertCent === w ? 1 : 0), 0);
  }
  $('#undo-btn').disabled = state.entries.length === 0;

  if (gained) {
    flash($('#home-hero'), 'pop');
    vibrate([40, 60, 40]);
    toast(d.tickets - lastTickets === 1 ? 'Neuer Lottoschein verdient!' : `${d.tickets - lastTickets} neue Lottoscheine verdient!`);
  }
  lastTickets = d.tickets;

  if (!$('#view-stats').hidden) renderStats();
  if (!$('#view-settings').hidden) renderSettings();
}

function renderStats() {
  const s = computeStats(state);

  $('#st-tickets').textContent = s.tickets;
  $('#st-tickets-label').textContent = ticketLabel(s.tickets);
  $('#st-rest').textContent = fmtEuro(s.rest);
  $('#st-price').textContent = fmtEuro(s.preis);
  $('#st-bar').style.width = `${(s.rest / s.preis) * 100}%`;
  $('#buy-btn').disabled = s.tickets < 1;

  $('#st-einsatz').textContent = fmtEuro(s.einsatz);
  $('#st-gewinne').textContent = fmtEuro(s.gewinne);
  $('#st-reinvest').textContent = fmtEuro(s.reinvestiert);
  $('#st-ausgezahlt').textContent = fmtEuro(s.ausgezahlt);
  const saldo = $('#st-saldo');
  saldo.textContent = (s.saldo > 0 ? '+' : '') + fmtEuro(s.saldo);
  saldo.className = s.saldo > 0 ? 'pos' : s.saldo < 0 ? 'neg' : '';
  $('#st-quote').textContent = s.quote === null ? '–' : `${fmtNum1(s.quote)} %`;
  $('#st-wincount').textContent = s.winCount;
  $('#st-maxwin').textContent = s.maxWin === null ? '–' : fmtEuro(s.maxWin);

  const cats = $('#st-cats');
  cats.replaceChildren(...s.perCat.map((c) => {
    const row = document.createElement('div');
    row.style.setProperty('--cat', `var(--c${c.wert})`);
    row.innerHTML = `
      <div class="cat-head">
        <span><span class="cat-name">${c.wert} ct</span> · ${c.count} Fl.</span>
        <span>${fmtEuro(c.cent)} · ${fmtNum1(c.share * 100)} %</span>
      </div>
      <div class="cat-bar"><div style="width:${c.share * 100}%"></div></div>`;
    return row;
  }));

  $('#st-bottles').textContent = s.bottles;
  $('#st-pfand').textContent = fmtEuro(s.pfand);
  $('#st-avg').textContent = s.avgWeekBottles === null ? '–'
    : `${fmtNum1(s.avgWeekBottles)} Fl. · ${fmtEuro(Math.round(s.avgWeekCent))}`;
  $('#st-record').textContent = s.record
    ? `${fmtDayKey(s.record.day)} · ${s.record.count} Fl. · ${fmtEuro(s.record.cent)}` : '–';

  for (const b of document.querySelectorAll('.segmented button')) {
    b.setAttribute('aria-selected', String(b.dataset.range === state.range));
  }
  renderChart($('#chart'), buildSeries(state, state.range));

  const list = $('#wins-list');
  const order = new Map(state.wins.map((w, i) => [w, i]));
  const wins = [...state.wins].sort((a, b) => b.datum.localeCompare(a.datum) || order.get(b) - order.get(a));
  list.replaceChildren(...wins.map((w) => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'win-item';
    btn.setAttribute('aria-label', `Gewinn vom ${fmtDayKey(w.datum)} bearbeiten`);
    const meta = document.createElement('span');
    meta.className = 'win-meta';
    const date = document.createElement('span');
    date.textContent = fmtDayKey(w.datum);
    if (w.reinvestiert) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = 'reinvestiert';
      date.append(tag);
    }
    meta.append(date);
    if (w.notiz) {
      const note = document.createElement('span');
      note.className = 'win-note';
      note.textContent = w.notiz;
      meta.append(note);
    }
    const amount = document.createElement('span');
    amount.className = 'win-amount';
    amount.textContent = `+${fmtEuro(w.betragCent)}`;
    btn.append(meta, amount);
    btn.addEventListener('click', () => openWinDialog(w));
    li.append(btn);
    return li;
  }));
  $('#wins-empty').hidden = wins.length > 0;
}

function renderSettings() {
  const input = $('#price-input');
  if (document.activeElement !== input) input.value = centToInput(state.preisCent);
  $('#last-export').textContent = state.lastExport
    ? `Letzter Export: ${new Date(state.lastExport).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}`
    : 'Noch kein Export erstellt.';
  $('#persist-status').textContent = state.persisted === true
    ? 'Dauerhafter Speicher ist aktiv – der Browser löscht die Daten nicht automatisch.'
    : state.persisted === false
      ? 'Dauerhafter Speicher wurde nicht gewährt. Füge die App zum Startbildschirm hinzu und exportiere regelmäßig.'
      : '';
  $('#app-version').textContent = `Pfandzähler ${APP_VERSION} · funktioniert komplett offline`;
}

// ---------- Zählen ----------
/** Guthaben darf nie negativ werden (F-07, F-33, F-35). */
function canReduceGuthaben(cent) {
  return derive(state).guthabenRaw - cent >= 0;
}
const canRemove = (wertCent) => canReduceGuthaben(wertCent);
const reinvestCent = (w) => (w && w.reinvestiert ? w.betragCent : 0);

function increment(wert, btn) {
  const entry = { wertCent: wert, ts: Date.now() };
  state.entries.push(entry);
  render();
  flash(btn, 'bump');
  vibrate(15);
  enqueue(async () => { entry.id = await db.add('entries', entry); });
}

function removeEntry(entry, btn) {
  if (!canRemove(entry.wertCent)) {
    if (btn) flash(btn, 'shake');
    toast('Nicht möglich: Dieses Guthaben ist schon für gekaufte Lottoscheine verbucht.');
    return;
  }
  state.entries.splice(state.entries.lastIndexOf(entry), 1);
  render();
  // Die Warteschlange garantiert, dass das Speichern des Eintrags (und damit entry.id) vorher abgeschlossen ist.
  enqueue(() => db.remove('entries', entry.id));
}

function decrement(wert, btn) {
  const entry = state.entries.findLast((e) => e.wertCent === wert);
  if (!entry) { flash(btn, 'shake'); return; }
  vibrate([30, 40, 30]);
  if (canRemove(wert)) flash(btn, 'shake');
  removeEntry(entry, btn);
}

function undo() {
  const entry = state.entries.at(-1);
  if (!entry) return;
  const btn = document.querySelector(`.pfand-btn[data-wert="${entry.wertCent}"]`);
  if (canRemove(entry.wertCent)) {
    flash(btn, 'shake');
    toast(`${entry.wertCent} ct rückgängig gemacht`);
  }
  removeEntry(entry, btn);
}

function bindPfandButton(btn) {
  const wert = Number(btn.dataset.wert);
  let timer = null, fired = false, active = false;

  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    active = true; fired = false;
    btn.classList.add('pressed');
    timer = setTimeout(() => {
      fired = true;
      btn.classList.remove('pressed');
      decrement(wert, btn);
    }, LONG_PRESS_MS);
  });
  const end = (commit) => {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    btn.classList.remove('pressed');
    if (commit && !fired) increment(wert, btn);
  };
  btn.addEventListener('pointerup', () => end(true));
  btn.addEventListener('pointercancel', () => end(false));
  btn.addEventListener('pointerleave', () => end(false));
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('click', (e) => e.preventDefault());
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!e.repeat) increment(wert, btn); }
    if (e.key === '-' || e.key === 'Backspace') { e.preventDefault(); decrement(wert, btn); }
  });
}

// ---------- Lottoscheine ----------
async function buyTicket() {
  const d = derive(state);
  if (d.tickets < 1) return; // F-22
  const ok = await confirmDialog({
    title: 'Lottoschein gekauft?',
    text: `Es werden ${fmtEuro(d.preis)} vom Pfand-Guthaben abgezogen. Ein Kauf kann nicht rückgängig gemacht werden.`,
    ok: 'Kauf buchen',
  });
  if (!ok || derive(state).tickets < 1) return;
  const purchase = { preisCent: state.preisCent, ts: Date.now() };
  state.purchases.push(purchase);
  lastTickets = null; // kein "Neuer Schein"-Effekt beim Abbuchen
  render();
  toast('Lottoschein gebucht. Viel Glück!');
  enqueue(async () => { purchase.id = await db.add('purchases', purchase); });
}

// ---------- Gewinne ----------
let editingWin = null;

function openWinDialog(win = null) {
  editingWin = win;
  $('#win-title').textContent = win ? 'Gewinn bearbeiten' : 'Gewinn eintragen';
  $('#win-amount').value = win ? centToInput(win.betragCent) : '';
  $('#win-date').value = win ? win.datum : dayKey(new Date());
  $('#win-note').value = win ? win.notiz || '' : '';
  $('#win-reinvest').checked = win ? !!win.reinvestiert : true;
  $('#win-delete').hidden = !win;
  $('#win-error').hidden = true;
  $('#win-dialog').showModal();
  if (!win) $('#win-amount').focus();
}

function bindWinDialog() {
  const dlg = $('#win-dialog');
  $('#win-form').addEventListener('submit', (e) => {
    if (e.submitter?.value !== 'save') return;
    e.preventDefault();
    const err = $('#win-error');
    const betragCent = parseEuro($('#win-amount').value);
    const datum = $('#win-date').value;
    if (betragCent === null || betragCent <= 0) {
      err.textContent = 'Bitte einen Betrag größer 0 eingeben, z. B. 5,90.';
      err.hidden = false;
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) {
      err.textContent = 'Bitte ein Datum wählen.';
      err.hidden = false;
      return;
    }
    const notiz = $('#win-note').value.trim();
    const reinvestiert = $('#win-reinvest').checked;
    // Weniger Reinvestition darf das Guthaben nicht ins Minus drücken (F-33, F-35)
    const delta = (reinvestiert ? betragCent : 0) - reinvestCent(editingWin);
    if (delta < 0 && !canReduceGuthaben(-delta)) {
      err.textContent = 'Nicht möglich: Von diesem Gewinn wurden schon Lottoscheine gekauft.';
      err.hidden = false;
      return;
    }
    dlg.close('save');
    if (editingWin) {
      Object.assign(editingWin, { betragCent, datum, notiz, reinvestiert });
      const w = editingWin;
      enqueue(() => db.put('wins', w));
      toast('Gewinn aktualisiert');
    } else {
      const w = { betragCent, datum, notiz, reinvestiert };
      state.wins.push(w);
      enqueue(async () => { w.id = await db.add('wins', w); });
      toast(reinvestiert ? `${fmtEuro(betragCent)} reinvestiert` : `Gewinn von ${fmtEuro(betragCent)} eingetragen`);
    }
    render();
  });

  $('#win-delete').addEventListener('click', async () => {
    const w = editingWin;
    if (!canReduceGuthaben(reinvestCent(w))) {
      const err = $('#win-error');
      err.textContent = 'Nicht möglich: Von diesem Gewinn wurden schon Lottoscheine gekauft.';
      err.hidden = false;
      return;
    }
    dlg.close('cancel');
    const ok = await confirmDialog({
      title: 'Gewinn löschen?',
      text: `Der Gewinn von ${fmtEuro(w.betragCent)} vom ${fmtDayKey(w.datum)} wird entfernt.${w.reinvestiert ? ' Die Reinvestition wird dabei zurückgenommen.' : ''}`,
      ok: 'Löschen', danger: true,
    });
    if (!ok) return;
    if (!canReduceGuthaben(reinvestCent(w))) return;
    state.wins.splice(state.wins.indexOf(w), 1);
    lastTickets = null;
    render();
    enqueue(() => db.remove('wins', w.id));
    toast('Gewinn gelöscht');
  });
}

// ---------- Einstellungen ----------
function bindSettings() {
  $('#price-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const err = $('#price-error');
    const cent = parseEuro($('#price-input').value);
    if (cent === null || cent <= 0 || cent > 100000) {
      err.textContent = 'Bitte einen Preis zwischen 0,01 € und 1.000 € eingeben, z. B. 8,50.';
      err.hidden = false;
      return;
    }
    err.hidden = true;
    $('#price-input').blur();
    state.preisCent = cent;
    lastTickets = null;
    render();
    enqueue(() => db.setSetting('lottoPreisCent', cent));
    toast(`Lottoschein-Preis: ${fmtEuro(cent)}`);
  });

  $('#export-btn').addEventListener('click', exportData);
  $('#import-btn').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) await importData(file);
  });

  $('#reset-btn').addEventListener('click', async () => {
    const first = await confirmDialog({
      title: 'Alle Daten löschen?',
      text: 'Flaschen, Lottoschein-Käufe, Gewinne und Einstellungen werden von diesem Gerät gelöscht.',
      ok: 'Weiter', danger: true,
    });
    if (!first) return;
    const second = await confirmDialog({
      title: 'Wirklich alles löschen?',
      text: `${state.entries.length} Flaschen, ${state.purchases.length} Käufe und ${state.wins.length} Gewinne gehen unwiderruflich verloren. Tipp: Vorher exportieren.`,
      ok: 'Endgültig löschen', danger: true,
    });
    if (!second) return;
    await queue;
    await db.clearAll();
    Object.assign(state, { entries: [], purchases: [], wins: [], preisCent: DEFAULT_PREIS, lastExport: null });
    lastTickets = null;
    render();
    toast('Alle Daten gelöscht');
  });
}

async function exportData() {
  await queue;
  const data = {
    app: 'pfandzaehler',
    schema: 1,
    exportedAt: new Date().toISOString(),
    settings: { lottoPreisCent: state.preisCent },
    entries: state.entries,
    purchases: state.purchases,
    wins: state.wins,
  };
  const json = JSON.stringify(data, null, 2);
  const name = `pfandzaehler-backup-${dayKey(new Date())}.json`;
  const file = new File([json], name, { type: 'application/json' });

  let shared = false;
  // iOS-Web-Apps können nicht direkt herunterladen → Teilen-Menü ("In Dateien sichern")
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Pfandzähler-Backup' });
      shared = true;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  if (!shared) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  state.lastExport = Date.now();
  enqueue(() => db.setSetting('lastExport', state.lastExport));
  renderSettings();
  toast('Export erstellt');
}

function validateImport(d) {
  const isInt = (n) => Number.isInteger(n);
  if (!d || typeof d !== 'object' || d.app !== 'pfandzaehler') throw new Error('Keine Pfandzähler-Sicherung.');
  if (!Array.isArray(d.entries) || !Array.isArray(d.purchases) || !Array.isArray(d.wins)) throw new Error('Datei ist unvollständig.');
  const entries = d.entries.map((e) => {
    if (!WERTE.includes(e.wertCent) || !Number.isFinite(e.ts)) throw new Error('Ungültiger Flaschen-Eintrag.');
    return { wertCent: e.wertCent, ts: e.ts };
  }).sort((a, b) => a.ts - b.ts);
  const purchases = d.purchases.map((p) => {
    if (!isInt(p.preisCent) || p.preisCent <= 0 || !Number.isFinite(p.ts)) throw new Error('Ungültiger Lottoschein-Kauf.');
    return { preisCent: p.preisCent, ts: p.ts };
  }).sort((a, b) => a.ts - b.ts);
  const wins = d.wins.map((w) => {
    if (!isInt(w.betragCent) || w.betragCent <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(w.datum)) throw new Error('Ungültiger Gewinn-Eintrag.');
    return { betragCent: w.betragCent, datum: w.datum, notiz: typeof w.notiz === 'string' ? w.notiz.slice(0, 100) : '', reinvestiert: w.reinvestiert === true };
  });
  const preis = d.settings?.lottoPreisCent;
  return { entries, purchases, wins, preisCent: isInt(preis) && preis > 0 ? preis : DEFAULT_PREIS };
}

async function importData(file) {
  let data;
  try {
    data = validateImport(JSON.parse(await file.text()));
  } catch (err) {
    toast(`Import fehlgeschlagen: ${err instanceof SyntaxError ? 'Datei ist kein gültiges JSON.' : err.message}`);
    return;
  }
  const ok = await confirmDialog({
    title: 'Daten importieren?',
    text: `Die Sicherung enthält ${data.entries.length} Flaschen, ${data.purchases.length} Käufe und ${data.wins.length} Gewinne. Sie ersetzt alle aktuellen Daten auf diesem Gerät.`,
    ok: 'Importieren', danger: true,
  });
  if (!ok) return;
  try {
    await queue;
    await db.replaceAll({
      entries: data.entries, purchases: data.purchases, wins: data.wins,
      settings: { lottoPreisCent: data.preisCent, lastExport: state.lastExport },
    });
    await load();
    lastTickets = null;
    render();
    toast('Import abgeschlossen');
  } catch (err) {
    console.error(err);
    toast('Import fehlgeschlagen. Die bisherigen Daten sind unverändert.');
  }
}

// ---------- Navigation ----------
function route() {
  const h = location.hash.replace('#', '');
  const view = h === 'statistik' ? 'stats' : h === 'einstellungen' ? 'settings' : 'home';
  for (const v of ['home', 'stats', 'settings']) $(`#view-${v}`).hidden = v !== view;
  if (view === 'stats') renderStats();
  if (view === 'settings') renderSettings();
  window.scrollTo(0, 0);
}

// ---------- Start ----------
async function load() {
  const [entries, purchases, wins, preis, lastExport] = await Promise.all([
    db.getAll('entries'), db.getAll('purchases'), db.getAll('wins'),
    db.getSetting('lottoPreisCent', DEFAULT_PREIS), db.getSetting('lastExport', null),
  ]);
  Object.assign(state, { entries, purchases, wins, preisCent: preis, lastExport });
}

async function requestPersistence() {
  try {
    if (!navigator.storage?.persist) return;
    state.persisted = (await navigator.storage.persisted()) || (await navigator.storage.persist());
    if (!$('#view-settings').hidden) renderSettings();
  } catch { /* nicht unterstützt */ }
}

async function init() {
  document.querySelectorAll('.pfand-btn').forEach(bindPfandButton);
  $('#undo-btn').addEventListener('click', undo);
  $('#buy-btn').addEventListener('click', buyTicket);
  $('#add-win-btn').addEventListener('click', () => openWinDialog());
  document.querySelectorAll('.segmented button').forEach((b) => b.addEventListener('click', () => {
    state.range = b.dataset.range;
    renderStats();
  }));
  bindWinDialog();
  bindSettings();
  window.addEventListener('hashchange', route);

  try {
    await load();
  } catch (err) {
    console.error(err);
    toast('Lokaler Speicher nicht verfügbar. Ist der private Modus aktiv?');
  }
  render();
  route();

  requestPersistence();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service Worker:', err));
  }
}

init();
