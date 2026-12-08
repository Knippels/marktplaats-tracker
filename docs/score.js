"use strict";
/*
 * Deal-score, weging, harde filters en "lijkt op je favorieten".
 * Geen DOM hier, zodat dit ook met Node te testen is (tests/js/score.test.js).
 *
 * Score = gewogen gemiddelde van deelscores van 0 tot 10. Elke kolom die meetelt is een "criterium"
 * met een eigen gewicht (0 tot 5). Prijsscores zijn relatief ten opzichte van de advertenties van vandaag:
 * de goedkoopste vijf procent krijgt 10, de duurste vijf procent 0.
 */
const Score = (() => {
  const nl = (n, d = 2) => Number(n).toLocaleString("nl-NL", { minimumFractionDigits: d, maximumFractionDigits: d });
  const eur = (n) => `€ ${nl(n, Number.isInteger(n) ? 0 : 2)}`;
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const sizeText = (tb) => (tb == null ? "onbekend" : tb < 1 ? `${Math.round(tb * 1000)} GB` : `${nl(tb, tb % 1 ? 1 : 0)} TB`);

  function percentile(sorted, p) {
    if (!sorted.length) return null;
    const k = (sorted.length - 1) * p / 100, lo = Math.floor(k), hi = Math.min(lo + 1, sorted.length - 1);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (k - lo);
  }

  /* Deelscore voor "lager is beter": goedkoopste 5% = 10, duurste 5% = 0 */
  function cheapScore(v, range) {
    if (v == null || !range) return null;
    if (range.hi === range.lo) return 5;
    return clamp(10 * (range.hi - v) / (range.hi - range.lo), 0, 10);
  }

  const IFACE = { "PCIe 5.0": 10, "PCIe 4.0": 10, "PCIe 3.0": 7, NVMe: 6, "M.2 SATA": 2 };
  const FORMAT = { 2280: 10, 2242: 6, 2260: 5, 2230: 5, 22110: 5 };
  const IFACE_RANK = { "PCIe 5.0": 5, "PCIe 4.0": 4, "PCIe 3.0": 3, NVMe: 2, "M.2 SATA": 1 };

  /* Een criterium: id, label, standaardgewicht (0 tot 5), kolom waar het gewicht bij hoort en een rekenfunctie.
     calc(item, rng) geeft { pts: 0..10 of null (onbekend), text } */
  const price = (key, label, text) => ({ id: key, label, col: key, calc: (i, r) => {
    const v = key === "metric" ? i.metric : (i.price_each ?? i.price);
    return { pts: cheapScore(v, r[key]), text: v == null ? "geen prijs" : text(v) };
  }, range: (i) => (key === "metric" ? i.metric : (i.price_each ?? i.price)) });
  const isNew = { id: "new", label: "Nieuw", col: "seen", calc: (i) => ({ pts: i.isNew ? 10 : 0, text: i.isNew ? "nieuw in de laatste 48 uur" : "al langer online" }) };

  const CRITERIA = {
    nvme: [
      { ...price("metric", "Prijs per TB", (v) => `${eur(v)} per TB`), w: 5 },
      { id: "interface", label: "Interface", col: "interface", w: 4, calc: (i) => (i.interface ? { pts: IFACE[i.interface] ?? 5, text: i.interface } : { pts: null, text: "interface onbekend" }) },
      { id: "capacity", label: "Capaciteit", col: "size", w: 3, calc: (i) => (i.size_tb ? { pts: clamp(10 * Math.log2(i.size_tb / 0.125) / 4, 0, 10), text: sizeText(i.size_tb) } : { pts: null, text: "capaciteit onbekend" }) },
      { id: "format", label: "Formaat", col: "format", w: 2, calc: (i) => (i.form_factor ? { pts: FORMAT[i.form_factor] ?? 5, text: i.form_factor } : { pts: null, text: "formaat onbekend" }) },
      { id: "dram", label: "DRAM", col: "dram", w: 1, calc: (i) => (i.dram === true ? { pts: 10, text: "met DRAM" } : i.dram === false ? { pts: 3, text: "zonder DRAM" } : { pts: null, text: "DRAM onbekend" }) },
      { ...isNew, w: 1 },
      { ...price("price", "Prijs", eur), w: 0 },
    ],
    hdd: [
      { ...price("metric", "Prijs per TB", (v) => `${eur(v)} per TB`), w: 5 },
      { id: "capacity", label: "Capaciteit", col: "size", w: 3, calc: (i) => (i.size_tb ? { pts: clamp(10 * Math.log2(i.size_tb / 2) / Math.log2(10), 0, 10), text: sizeText(i.size_tb) } : { pts: null, text: "capaciteit onbekend" }) },
      { ...isNew, w: 1 },
      { ...price("price", "Prijs per stuk", eur), col: "each", w: 0 },
    ],
    minipc: [
      { ...price("metric", "Prijs per scorepunt", (v) => `${eur(v)} per punt`), w: 5 },
      { id: "score", label: "Geschiktheid", col: "score", w: 3, calc: (i) => (i.score == null ? { pts: null, text: "model niet herkend" } : { pts: clamp(i.score, 0, 10), text: `score ${nl(i.score, 1)}` }) },
      { id: "ram", label: "RAM", col: "ram", w: 2, calc: (i) => (i.ram_gb == null ? { pts: null, text: "RAM niet vermeld" } : { pts: clamp(10 * i.ram_gb / 32, 0, 10), text: `${i.ram_gb} GB` }) },
      { ...isNew, w: 1 },
      { ...price("price", "Prijs", eur), w: 0 },
    ],
    algemeen: [{ ...price("price", "Prijs", eur), w: 5 }, { ...isNew, w: 1 }],
    enclosure: [{ ...price("price", "Prijs", eur), w: 5 }, { ...isNew, w: 1 }],
  };
  const criteriaFor = (cat) => CRITERIA[cat.kind] || CRITERIA.algemeen;

  /* Gewichten van de bezoeker over de standaard heen; alleen gehele getallen van 0 tot 5 */
  function weightsFor(cat, saved) {
    const out = {};
    for (const c of criteriaFor(cat)) {
      const v = saved && saved[c.id];
      out[c.id] = Number.isInteger(v) && v >= 0 && v <= 5 ? v : c.w;
    }
    return out;
  }
  const defaults = (cat) => Object.fromEntries(criteriaFor(cat).map((c) => [c.id, c.w]));

  /* Zet i.dscore (0 tot 10 of null) en i.dparts bij elke advertentie. Retourneert de gebruikte gewichten en aandelen. */
  function annotate(items, cat, saved) {
    const crit = criteriaFor(cat), w = weightsFor(cat, saved);
    const pool = items.filter((i) => i.active && !i.reserved);
    const rng = {};
    for (const c of crit) {
      if (!c.range) continue;
      const vals = pool.map(c.range).filter((v) => v != null).sort((a, b) => a - b);
      rng[c.id === "metric" ? "metric" : c.id] = vals.length ? (vals.length < 5 ? { lo: vals[0], hi: vals[vals.length - 1] } : { lo: percentile(vals, 5), hi: percentile(vals, 95) }) : null;
    }
    const total = crit.reduce((s, c) => s + w[c.id], 0);
    for (const i of items) {
      const parts = crit.map((c) => {
        const r = c.calc(i, rng);
        const guess = r.pts == null;
        const pts = guess ? 5 : r.pts;
        return { id: c.id, label: c.label, w: w[c.id], pts, guess, text: r.text, contrib: total ? w[c.id] * pts / total : 0 };
      });
      i.dparts = parts;
      i.dscore = total ? parts.reduce((s, p) => s + p.contrib, 0) : null;
    }
    return { weights: w, total, share: Object.fromEntries(crit.map((c) => [c.id, total ? w[c.id] / total : 0])) };
  }

  /* ---- harde eisen ---- */
  const EMPTY_HARD = () => ({ maxPrice: null, minTb: null, iface: [], fmt: [], onlyNew: false });
  function normHard(h) {
    const o = { ...EMPTY_HARD(), ...(h || {}) };
    const n = (v) => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
    o.maxPrice = n(o.maxPrice); o.minTb = n(o.minTb);
    o.iface = Array.isArray(o.iface) ? o.iface : []; o.fmt = Array.isArray(o.fmt) ? o.fmt : [];
    o.onlyNew = Boolean(o.onlyNew);
    return o;
  }
  function passesHard(i, h) {
    if (h.maxPrice != null) { const p = i.price_each ?? i.price; if (p == null || p > h.maxPrice) return false; }
    if (h.minTb != null && !(i.size_tb != null && i.size_tb >= h.minTb)) return false;
    if (h.iface.length && !h.iface.includes(i.interface)) return false;
    if (h.fmt.length && !h.fmt.includes(i.form_factor)) return false;
    if (h.onlyNew && !i.isNew) return false;
    return true;
  }
  const hardCount = (h) => (h.maxPrice != null) + (h.minTb != null) + (h.iface.length > 0) + (h.fmt.length > 0) + Boolean(h.onlyNew);

  /* ---- prijsverandering ---- */
  function priceChange(i) {
    const h = i.price_history || [];
    if (h.length < 2) return null;
    const [t, now] = h[h.length - 1], prev = h[h.length - 2][1];
    return now === prev ? null : { delta: now - prev, from: prev, to: now, when: t };
  }

  /* ---- lijkt op je favorieten ---- */
  function traits(i, kind) {
    if (kind === "nvme") return [["brand", "zelfde merk", i.brand], ["interface", "zelfde interface", i.interface], ["form_factor", "zelfde formaat", i.form_factor], ["size_tb", "zelfde capaciteit", i.size_tb]];
    if (kind === "hdd") return [["brand", "zelfde merk", i.brand], ["size_tb", "zelfde grootte", i.size_tb], ["type", "zelfde type", i.type]];
    if (kind === "minipc") return [["brand", "zelfde merk", i.brand], ["model", "zelfde model", i.model], ["cpu_gen", "zelfde processorgeneratie", i.cpu_gen]];
    return [["brand", "zelfde merk", i.brand]];
  }
  /* Beste match tussen een advertentie en de favorieten: { fav, same: [...], diff: [...] } of null */
  function similar(i, favs, cat) {
    let best = null;
    const mine = traits(i, cat.kind);
    for (const f of favs) {
      if (f.id === i.id) continue;
      const theirs = traits(f, cat.kind);
      const same = mine.filter((m, n) => m[2] != null && m[2] === theirs[n][2]).map((m) => m[1]);
      if (!best || same.length > best.same.length) best = { fav: f, same };
    }
    const need = cat.kind === "algemeen" ? 1 : 2;
    if (!best || best.same.length < need) return null;
    const f = best.fav, diff = [];
    if (cat.kind === "nvme" && i.interface && f.interface && IFACE_RANK[i.interface] < IFACE_RANK[f.interface]) diff.push(`${i.interface}, je favoriet heeft ${f.interface}`);
    if (cat.kind === "nvme" && i.dram === false && f.dram === true) diff.push("zonder DRAM, je favoriet heeft DRAM");
    if (i.metric != null && f.metric != null && i.metric > f.metric * 1.1) diff.push(`${Math.round((i.metric / f.metric - 1) * 100)}% duurder dan je favoriet`);
    return { fav: f, same: best.same, diff };
  }

  return { CRITERIA, criteriaFor, defaults, weightsFor, annotate, normHard, passesHard, hardCount, EMPTY_HARD, priceChange, similar, percentile, eur, sizeText, IFACE_RANK };
})();

if (typeof module !== "undefined") module.exports = Score;
